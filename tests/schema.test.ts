import { createDefaultVaseDesign } from "@/domain/default-vase";
import { sampleAngularBodyProfileScale } from "@/domain/angular-profile";
import {
  LOCAL_SECTOR_COUNT,
  migrateVaseDesign,
  parseVaseDesign,
  vaseDesignSchema,
} from "@/domain/vase-design";
import { describe, expect, it } from "vitest";
import { applyDesignCommand } from "@/editor/commands";
import { getCrossSectionPoints } from "@/geometry/vase-mesh";

function phaseTwoDesign() {
  const current = createDefaultVaseDesign();
  const phaseTwo = {
    ...current,
    bodyProfile: undefined,
    customCrossSection: undefined,
  };
  const radii = [42, 45, 49, 53, 55, 52, 47, 42, 39];
  return {
    ...phaseTwo,
    schemaVersion: 2,
    mode: "freeform",
    crossSection: "oval",
    rings: phaseTwo.rings.map((ring, index) => ({
      ...ring,
      radiusX: radii[index],
      radiusY: radii[index] * 0.76,
    })),
    twist: { amount: 42, influence: "top" },
    surface: {
      pattern: "wideRibs",
      frequency: 9,
      depth: 1.2,
      direction: "spiral",
    },
    color: "iceBlue",
  } as const;
}

function phaseOneDesign() {
  const legacy = phaseTwoDesign();
  return {
    schemaVersion: 1,
    mode: "freeform",
    height: legacy.height,
    maxWidth: legacy.maxWidth,
    wallThickness: legacy.wallThickness,
    baseThickness: legacy.baseThickness,
    crossSection: "roundedSquare",
    crossSectionRoundness: 0.6,
    rings: legacy.rings.map((ring, index) => ({
      normalizedHeight: ring.normalizedHeight,
      radiusX: ring.radiusX,
      radiusY: ring.radiusY,
      centerX: index === 4 ? 2 : 0,
      centerY: 0,
      rotation: 0,
      localOffsets: index === 4 ? [{ angle: 0, radialOffset: 2 }] : [],
    })),
    twist: 24,
    lean: { x: 4, y: 3 },
    taper: 0.1,
    geometryStyle: "smooth",
    surfacePattern: "none",
    rimType: "soft",
    baseType: "soft",
    color: "#b96f4d",
    material: "matteCeramic",
  } as const;
}

describe("VaseDesign schema v7", () => {
  it("accepts and round-trips the current default design", () => {
    const design = createDefaultVaseDesign();
    expect(vaseDesignSchema.safeParse(design).success).toBe(true);
    expect(parseVaseDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("migrates Phase 2 rings into continuous Body Profile points", () => {
    const legacy = phaseTwoDesign();
    const migrated = migrateVaseDesign(legacy);
    expect(migrated.schemaVersion).toBe(7);
    expect(migrated.baseTransform).toEqual({
      version: 1,
      scale: { x: 1, z: 1 },
      rotation: 0,
    });
    expect(migrated.bodyProfile).toHaveLength(legacy.rings.length);
    expect(migrated.bodyProfile.map((point) => point.scale)).toEqual(
      legacy.rings.map((ring) => ring.radiusX),
    );
    expect(migrated.rings).toEqual(legacy.rings);
    expect(migrated.crossSection).toBe("oval");
    expect(migrated.twist).toEqual(legacy.twist);
    expect(migrated.surface).toEqual({
      ...legacy.surface,
      intensity: "defined",
    });
    expect(migrated.color).toBe("iceBlue");
    expect(migrated.customCrossSection).toHaveLength(8);
    expect(parseVaseDesign(legacy)).toEqual(migrated);
  });

  it("continues to migrate Phase 1 saves through the Phase 2 model", () => {
    const legacy = phaseOneDesign();
    const migrated = migrateVaseDesign(legacy);
    expect(migrated.schemaVersion).toBe(7);
    expect(migrated.crossSection).toBe("square");
    expect(migrated.cornerRadius).toBe(12);
    expect(migrated.rings[4].localOffsets).toHaveLength(LOCAL_SECTOR_COUNT);
    expect(migrated.bodyProfile[4].scale).toBeCloseTo(
      (legacy.rings[4].radiusX + legacy.rings[4].radiusY) / 2,
    );
    expect(migrated.twist).toEqual({ amount: 24, influence: "whole" });
    expect(migrated.lean.amount).toBe(5);
    expect(migrated.taper.amount).toBe(-0.1);
    expect(migrated.material).toBe("translucentPLA");
  });

  it("rejects unsupported versions and invalid stored data", () => {
    const design = createDefaultVaseDesign();
    expect(
      vaseDesignSchema.safeParse({ ...design, schemaVersion: 8 }).success,
    ).toBe(false);
    expect(() =>
      parseVaseDesign({ schemaVersion: 2, rings: "invalid" }),
    ).toThrow();
  });

  it("migrates Version 3 designs as symmetric without changing their profile", () => {
    const current = createDefaultVaseDesign();
    const legacy = {
      ...current,
      schemaVersion: 3,
      profileSymmetry: undefined,
      leftBodyProfile: undefined,
      rightBodyProfile: undefined,
      angularBodyProfiles: undefined,
      gradient: undefined,
      surface: {
        pattern: current.surface.pattern,
        frequency: current.surface.frequency,
        depth: current.surface.depth,
        direction: current.surface.direction,
      },
      color: "softLavender",
      material: "translucentPLA",
    };
    const migrated = parseVaseDesign(legacy);
    expect(migrated.schemaVersion).toBe(7);
    expect(migrated.profileSymmetry).toBe("symmetric");
    expect(
      migrated.angularBodyProfiles.every((angularProfile) =>
        angularProfile.profile.every(
          (point, index) => point.scale === current.bodyProfile[index].scale,
        ),
      ),
    ).toBe(true);
    expect(migrated.color).toBe("lavender");
    expect(migrated.gradient).toBe("none");
  });

  it("migrates Version 4 fixed sides into the equivalent periodic angular field", () => {
    const current = createDefaultVaseDesign();
    const shared = structuredClone(current.bodyProfile);
    const left = shared.map((point) => ({
      ...point,
      id: `left-${point.id}`,
      scale: point.normalizedHeight === 0.5 ? 70 : point.scale,
    }));
    const right = shared.map((point) => ({
      ...point,
      id: `right-${point.id}`,
      scale: point.normalizedHeight === 0.5 ? 40 : point.scale,
    }));
    const migrated = parseVaseDesign({
      ...current,
      schemaVersion: 4,
      angularBodyProfiles: undefined,
      mode: "freeform",
      profileSymmetry: "independent",
      leftBodyProfile: left,
      rightBodyProfile: right,
    });
    expect(migrated.schemaVersion).toBe(7);
    expect(migrated.profileSymmetry).toBe("independent");
    expect(
      sampleAngularBodyProfileScale(migrated.angularBodyProfiles, 0.5, Math.PI),
    ).toBeCloseTo(70);
    expect(
      sampleAngularBodyProfileScale(migrated.angularBodyProfiles, 0.5, 0),
    ).toBeCloseTo(40);
    expect(
      sampleAngularBodyProfileScale(
        migrated.angularBodyProfiles,
        0.5,
        Math.PI / 2,
      ),
    ).toBeCloseTo(50);
    expect(migrated.angularBodyProfiles[0].angle).toBe(0);
    expect(migrated.angularBodyProfiles.at(-1)!.angle).toBeLessThan(
      Math.PI * 2,
    );
  });

  it("rejects unordered or duplicate Body Profile points", () => {
    const design = createDefaultVaseDesign();
    const unordered = design.bodyProfile.map((point) => ({ ...point }));
    unordered[1].normalizedHeight = 0;
    expect(
      vaseDesignSchema.safeParse({ ...design, bodyProfile: unordered }).success,
    ).toBe(false);
    const duplicateId = design.bodyProfile.map((point) => ({ ...point }));
    duplicateId[1].id = duplicateId[0].id;
    expect(
      vaseDesignSchema.safeParse({ ...design, bodyProfile: duplicateId })
        .success,
    ).toBe(false);
  });

  it("persists material, solid color, gradient, and pattern intensity", () => {
    const design = {
      ...createDefaultVaseDesign(),
      material: "silkPLA" as const,
      color: "sage" as const,
      gradient: "rainbow" as const,
      surface: {
        ...createDefaultVaseDesign().surface,
        pattern: "waves" as const,
        depth: 1.8,
        intensity: "bold" as const,
      },
    };
    expect(parseVaseDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("rejects invalid or duplicate Version 5 rim controls", () => {
    const design = createDefaultVaseDesign();
    const point = {
      id: "rim-duplicate",
      angle: 0,
      offset: { x: 1, y: 2, z: 3 },
      angularFalloff: 0.5,
      verticalFalloff: 0.3,
    };
    expect(
      vaseDesignSchema.safeParse({
        ...design,
        mode: "freeform",
        rim: { ...design.rim, sculptPoints: [point, point] },
      }).success,
    ).toBe(false);
    expect(
      vaseDesignSchema.safeParse({
        ...design,
        rim: {
          ...design.rim,
          offset: { x: Number.NaN, y: 0, z: 0 },
        },
      }).success,
    ).toBe(false);
    expect(
      vaseDesignSchema.safeParse({
        ...design,
        lean: { amount: 12, direction: 0 },
      }).success,
    ).toBe(false);
  });

  it("rejects unordered custom points and asymmetric Wheel local detail", () => {
    const freeform = {
      ...createDefaultVaseDesign(),
      mode: "freeform" as const,
      crossSection: "custom" as const,
    };
    const custom = freeform.customCrossSection.map((point) => ({ ...point }));
    custom[2].angle = custom[1].angle;
    expect(
      vaseDesignSchema.safeParse({ ...freeform, customCrossSection: custom })
        .success,
    ).toBe(false);

    const wheel = createDefaultVaseDesign();
    const rings = wheel.rings.map((ring, index) =>
      index === 3 ? { ...ring, centerX: 1 } : ring,
    );
    expect(vaseDesignSchema.safeParse({ ...wheel, rings }).success).toBe(false);
  });

  it("migrates Version 6 with a neutral Base transform and rejects invalid Version 7 transforms", () => {
    const current = createDefaultVaseDesign();
    const legacy: Record<string, unknown> = structuredClone(current);
    delete legacy.baseTransform;
    legacy.schemaVersion = 6;
    const migrated = parseVaseDesign(legacy);
    expect(migrated.baseTransform).toEqual({
      version: 1,
      scale: { x: 1, z: 1 },
      rotation: 0,
    });
    expect(
      vaseDesignSchema.safeParse({
        ...migrated,
        baseTransform: {
          ...migrated.baseTransform,
          scale: { x: Number.NaN, z: 1 },
        },
      }).success,
    ).toBe(false);
    expect(
      vaseDesignSchema.safeParse({
        ...migrated,
        baseTransform: {
          ...migrated.baseTransform,
          rotation: 240,
        },
      }).success,
    ).toBe(false);
  });

  it("loads a legacy Oval with geometry identical to the Version 6 design", () => {
    const oval = applyDesignCommand(
      applyDesignCommand(createDefaultVaseDesign(), {
        type: "SET_MODE",
        mode: "freeform",
      }),
      { type: "SET_CROSS_SECTION_PRESET", crossSection: "oval" },
    );
    const legacy: Record<string, unknown> = structuredClone(oval);
    delete legacy.baseTransform;
    legacy.schemaVersion = 6;
    const migrated = parseVaseDesign(legacy);
    expect(migrated.crossSection).toBe("oval");
    expect(getCrossSectionPoints(migrated, 0.5, 96)).toEqual(
      getCrossSectionPoints(oval, 0.5, 96),
    );
  });
});

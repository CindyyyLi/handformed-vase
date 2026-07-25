import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  LOCAL_SECTOR_COUNT,
  migrateVaseDesign,
  parseVaseDesign,
  vaseDesignSchema,
} from "@/domain/vase-design";
import { describe, expect, it } from "vitest";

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

describe("VaseDesign schema v3", () => {
  it("accepts and round-trips the Phase 3 default design", () => {
    const design = createDefaultVaseDesign();
    expect(vaseDesignSchema.safeParse(design).success).toBe(true);
    expect(parseVaseDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("migrates Phase 2 rings into continuous Body Profile points", () => {
    const legacy = phaseTwoDesign();
    const migrated = migrateVaseDesign(legacy);
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.bodyProfile).toHaveLength(legacy.rings.length);
    expect(migrated.bodyProfile.map((point) => point.scale)).toEqual(
      legacy.rings.map((ring) => ring.radiusX),
    );
    expect(migrated.rings).toEqual(legacy.rings);
    expect(migrated.crossSection).toBe("oval");
    expect(migrated.twist).toEqual(legacy.twist);
    expect(migrated.surface).toEqual(legacy.surface);
    expect(migrated.color).toBe("iceBlue");
    expect(migrated.customCrossSection).toHaveLength(8);
    expect(parseVaseDesign(legacy)).toEqual(migrated);
  });

  it("continues to migrate Phase 1 saves through the Phase 2 model", () => {
    const legacy = phaseOneDesign();
    const migrated = migrateVaseDesign(legacy);
    expect(migrated.schemaVersion).toBe(3);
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
      vaseDesignSchema.safeParse({ ...design, schemaVersion: 4 }).success,
    ).toBe(false);
    expect(() =>
      parseVaseDesign({ schemaVersion: 2, rings: "invalid" }),
    ).toThrow();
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
});

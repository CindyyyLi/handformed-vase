import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  LOCAL_SECTOR_COUNT,
  migrateVaseDesign,
  parseVaseDesign,
  vaseDesignSchema,
} from "@/domain/vase-design";
import { describe, expect, it } from "vitest";

function phaseOneDesign() {
  const current = createDefaultVaseDesign();
  return {
    schemaVersion: 1,
    mode: "freeform",
    height: current.height,
    maxWidth: current.maxWidth,
    wallThickness: current.wallThickness,
    baseThickness: current.baseThickness,
    crossSection: "roundedSquare",
    crossSectionRoundness: 0.6,
    rings: current.rings.map((ring, index) => ({
      normalizedHeight: ring.normalizedHeight,
      radiusX: ring.radiusX,
      radiusY: ring.radiusY - 3,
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

describe("VaseDesign schema", () => {
  it("accepts the Phase 2 default design", () => {
    expect(vaseDesignSchema.safeParse(createDefaultVaseDesign()).success).toBe(
      true,
    );
  });

  it("round-trips saved Phase 2 schema data", () => {
    const design = createDefaultVaseDesign();
    expect(parseVaseDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("migrates Phase 1 saves without dropping parametric rings", () => {
    const legacy = phaseOneDesign();
    const migrated = migrateVaseDesign(legacy);
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.crossSection).toBe("square");
    expect(migrated.cornerRadius).toBe(12);
    expect(migrated.rings).toHaveLength(legacy.rings.length);
    expect(migrated.rings[4].radiusY).toBe(legacy.rings[4].radiusY);
    expect(migrated.rings[4].localOffsets).toHaveLength(LOCAL_SECTOR_COUNT);
    expect(migrated.twist).toEqual({ amount: 24, influence: "whole" });
    expect(migrated.lean.amount).toBe(5);
    expect(migrated.taper.amount).toBe(-0.1);
    expect(migrated.material).toBe("translucentPLA");
    expect(parseVaseDesign(legacy)).toEqual(migrated);
  });

  it("rejects unsupported versions, invalid stored data, and unordered rings", () => {
    const design = createDefaultVaseDesign();
    expect(
      vaseDesignSchema.safeParse({ ...design, schemaVersion: 3 }).success,
    ).toBe(false);
    expect(() =>
      parseVaseDesign({ schemaVersion: 2, rings: "invalid" }),
    ).toThrow();
    const rings = design.rings.map((ring) => ({ ...ring }));
    rings[2].normalizedHeight = rings[1].normalizedHeight;
    expect(vaseDesignSchema.safeParse({ ...design, rings }).success).toBe(
      false,
    );
  });

  it("safely clamps legacy transform ranges during migration", () => {
    const legacy = { ...phaseOneDesign(), twist: 360, taper: 0.7 };
    const migrated = migrateVaseDesign(legacy);
    expect(migrated.twist.amount).toBe(180);
    expect(migrated.taper.amount).toBe(-0.45);
  });

  it("rejects asymmetric Wheel designs at the schema boundary", () => {
    const design = createDefaultVaseDesign();
    const rings = design.rings.map((ring, index) =>
      index === 3 ? { ...ring, radiusY: ring.radiusX - 1 } : ring,
    );
    expect(vaseDesignSchema.safeParse({ ...design, rings }).success).toBe(
      false,
    );
  });
});

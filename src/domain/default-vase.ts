import {
  createLocalOffsets,
  SCHEMA_VERSION,
  type VaseDesign,
  vaseDesignSchema,
} from "./vase-design";

const radii = [42, 45, 49, 53, 55, 52, 47, 42, 39];

export function createDefaultVaseDesign(): VaseDesign {
  return vaseDesignSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    mode: "wheel",
    height: 200,
    maxWidth: 110,
    wallThickness: 2.8,
    baseThickness: 4,
    crossSection: "round",
    cornerRadius: 9,
    rings: radii.map((radius, index) => ({
      normalizedHeight: index / (radii.length - 1),
      radiusX: radius,
      radiusY: radius,
      centerX: 0,
      centerY: 0,
      rotation: 0,
      localOffsets: createLocalOffsets(),
    })),
    twist: { amount: 0, influence: "whole" },
    lean: { amount: 0, direction: 0 },
    taper: { amount: 0 },
    geometryStyle: "smooth",
    surface: {
      pattern: "none",
      frequency: 8,
      depth: 0,
      direction: "vertical",
    },
    rimStyle: "straight",
    baseStyle: "flat",
    color: "frostClear",
    material: "translucentPLA",
  });
}

export const DEFAULT_VASE_DESIGN = createDefaultVaseDesign();

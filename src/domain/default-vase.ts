import {
  createCircularCrossSectionPoints,
  createLocalOffsets,
  SCHEMA_VERSION,
  type VaseDesign,
  vaseDesignSchema,
} from "./vase-design";

const DEFAULT_BODY_SCALE = 50;
const LOCAL_RING_COUNT = 9;

export function createDefaultVaseDesign(): VaseDesign {
  return vaseDesignSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    mode: "wheel",
    height: 200,
    maxWidth: DEFAULT_BODY_SCALE * 2,
    wallThickness: 2.8,
    baseThickness: 4,
    crossSection: "round",
    cornerRadius: 9,
    bodyProfile: [
      { id: "profile-bottom", normalizedHeight: 0, scale: DEFAULT_BODY_SCALE },
      {
        id: "profile-middle",
        normalizedHeight: 0.5,
        scale: DEFAULT_BODY_SCALE,
      },
      { id: "profile-top", normalizedHeight: 1, scale: DEFAULT_BODY_SCALE },
    ],
    customCrossSection: createCircularCrossSectionPoints(),
    rings: Array.from({ length: LOCAL_RING_COUNT }, (_, index) => ({
      normalizedHeight: index / (LOCAL_RING_COUNT - 1),
      radiusX: DEFAULT_BODY_SCALE,
      radiusY: DEFAULT_BODY_SCALE,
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

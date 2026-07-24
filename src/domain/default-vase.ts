import {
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
    crossSectionRoundness: 0.72,
    rings: radii.map((radius, index) => ({
      normalizedHeight: index / (radii.length - 1),
      radiusX: radius,
      radiusY: radius,
      centerX: 0,
      centerY: 0,
      rotation: 0,
      localOffsets: [],
    })),
    twist: 0,
    lean: { x: 0, y: 0 },
    taper: 0,
    geometryStyle: "smooth",
    surfacePattern: "none",
    rimType: "soft",
    baseType: "flat",
    color: "#b96f4d",
    material: "matteCeramic",
  });
}

export const DEFAULT_VASE_DESIGN = createDefaultVaseDesign();

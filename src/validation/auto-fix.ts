import type { VaseDesign } from "@/domain/vase-design";
import { PRINT_LIMITS } from "./print-validation";

export function applyMinimumThicknesses(design: VaseDesign): VaseDesign {
  return {
    ...design,
    wallThickness: Math.max(
      PRINT_LIMITS.minimumWallThickness,
      design.wallThickness,
    ),
    baseThickness: Math.max(
      PRINT_LIMITS.minimumBaseThickness,
      design.baseThickness,
    ),
  };
}

export function applyPrintableFeatureLimits(design: VaseDesign): VaseDesign {
  return {
    ...design,
    cornerRadius:
      design.crossSection === "square"
        ? Math.max(PRINT_LIMITS.minimumCornerRadius, design.cornerRadius)
        : design.cornerRadius,
    surface: {
      ...design.surface,
      depth: Math.min(PRINT_LIMITS.maximumPatternDepth, design.surface.depth),
    },
  };
}

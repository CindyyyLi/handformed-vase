import type { VaseDesign } from "@/domain/vase-design";

export function applyMinimumThicknesses(design: VaseDesign): VaseDesign {
  return {
    ...design,
    wallThickness: Math.max(2.4, design.wallThickness),
    baseThickness: Math.max(3, design.baseThickness),
  };
}

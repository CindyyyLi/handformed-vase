import { FILAMENT_COLORS, type VaseDesign } from "@/domain/vase-design";

export interface MaterialPreset {
  opacity: number;
  roughness: number;
  metalness: number;
  transmission: number;
  clearcoat: number;
  clearcoatRoughness: number;
  attenuationDistance: number;
  layerStrength: number;
}

export const MATERIAL_PRESETS: Record<VaseDesign["material"], MaterialPreset> =
  {
    translucentPLA: {
      opacity: 0.88,
      roughness: 0.43,
      metalness: 0.02,
      transmission: 0.18,
      clearcoat: 0.22,
      clearcoatRoughness: 0.55,
      attenuationDistance: 2.4,
      layerStrength: 0.015,
    },
    mattePLA: {
      opacity: 1,
      roughness: 0.82,
      metalness: 0,
      transmission: 0,
      clearcoat: 0.03,
      clearcoatRoughness: 0.9,
      attenuationDistance: 1,
      layerStrength: 0.008,
    },
    silkPLA: {
      opacity: 1,
      roughness: 0.23,
      metalness: 0.16,
      transmission: 0,
      clearcoat: 0.68,
      clearcoatRoughness: 0.18,
      attenuationDistance: 1.5,
      layerStrength: 0.006,
    },
  };

export const GRADIENT_STOPS: Record<
  Exclude<VaseDesign["gradient"], "none">,
  readonly string[]
> = {
  iceLavender: ["#8dc7df", "#b6a3cf"],
  amberRose: ["#d89a4e", "#d6878f"],
  limeBlue: ["#a9e34b", "#5998d1"],
  smokeClear: ["#69747c", "#e7f0f1"],
  rainbow: ["#ef746f", "#efbd57", "#a9e34b", "#72c7d9", "#9b86d7"],
};

export function finishStops(design: VaseDesign): readonly string[] {
  return design.gradient === "none"
    ? [FILAMENT_COLORS[design.color]]
    : GRADIENT_STOPS[design.gradient];
}

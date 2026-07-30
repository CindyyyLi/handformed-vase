import type { VaseDesign } from "@/domain/vase-design";
import { getCrossSectionPoint } from "@/geometry/vase-mesh";

export const BASE_TARGET_FILL_RATIO = 0.7;
export const BASE_MINIMUM_FILL_RATIO = 0.68;
export const BASE_MAXIMUM_FILL_RATIO = 0.72;
// The DOM contour includes projected stroke/contact extents beyond mesh bounds.
export const BASE_PROJECTED_OUTLINE_SCALE = 1.047;

/** Slightly relaxes the fill on extreme aspect ratios while centering on 70%. */
export function baseTargetFillRatio(
  safeWidth: number,
  safeHeight: number,
): number {
  const shorter = Math.max(1, Math.min(safeWidth, safeHeight));
  const longer = Math.max(safeWidth, safeHeight);
  const aspectRatio = longer / shorter;
  if (aspectRatio >= 1.8) return BASE_MINIMUM_FILL_RATIO;
  if (aspectRatio <= 1.12) return BASE_MAXIMUM_FILL_RATIO;
  return BASE_TARGET_FILL_RATIO;
}

export function baseOutlineDiameterMm(design: VaseDesign): number {
  let minimumX = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let minimumZ = Number.POSITIVE_INFINITY;
  let maximumZ = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < 192; index += 1) {
    const point = getCrossSectionPoint(design, 0, (index / 192) * Math.PI * 2);
    minimumX = Math.min(minimumX, point.x);
    maximumX = Math.max(maximumX, point.x);
    minimumZ = Math.min(minimumZ, point.z);
    maximumZ = Math.max(maximumZ, point.z);
  }
  return Math.max(maximumX - minimumX, maximumZ - minimumZ);
}

export function computeBaseFitZoom({
  safeWidth,
  safeHeight,
  outlineDiameterMm,
  fill = baseTargetFillRatio(safeWidth, safeHeight),
}: {
  safeWidth: number;
  safeHeight: number;
  outlineDiameterMm: number;
  fill?: number;
}): number {
  const shorterSide = Math.max(1, Math.min(safeWidth, safeHeight));
  return Math.min(
    1_200,
    Math.max(
      90,
      (shorterSide * fill) /
        Math.max(0.01, outlineDiameterMm * 0.01 * BASE_PROJECTED_OUTLINE_SCALE),
    ),
  );
}

export function baseNeedsSafetyRefit({
  currentZoom,
  safeWidth,
  safeHeight,
  outlineDiameterMm,
}: {
  currentZoom: number;
  safeWidth: number;
  safeHeight: number;
  outlineDiameterMm: number;
}): boolean {
  const renderedDiameter =
    outlineDiameterMm * 0.01 * BASE_PROJECTED_OUTLINE_SCALE * currentZoom;
  const shorterSide = Math.max(1, Math.min(safeWidth, safeHeight));
  const fill = renderedDiameter / shorterSide;
  return fill < 0.64 || fill > 0.76;
}

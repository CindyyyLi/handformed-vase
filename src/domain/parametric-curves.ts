import type { BodyProfilePoint, CustomCrossSectionPoint } from "./vase-design";

const TAU = Math.PI * 2;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

interface CurvePoint {
  x: number;
  y: number;
}

function endpointSlope(
  h0: number,
  h1: number,
  delta0: number,
  delta1: number,
): number {
  let slope = ((2 * h0 + h1) * delta0 - h0 * delta1) / (h0 + h1);
  if (Math.sign(slope) !== Math.sign(delta0)) slope = 0;
  else if (
    Math.sign(delta0) !== Math.sign(delta1) &&
    Math.abs(slope) > Math.abs(3 * delta0)
  ) {
    slope = 3 * delta0;
  }
  return slope;
}

/**
 * Shape-preserving piecewise cubic Hermite interpolation (PCHIP).
 * It follows every control point without overshooting either endpoint of a
 * segment, so narrow waists and wide shoulders cannot create negative radii.
 */
export function sampleMonotoneCubic(
  source: CurvePoint[],
  requestedX: number,
): number {
  const points = [...source].sort((a, b) => a.x - b.x);
  if (points.length === 0) return 0;
  if (points.length === 1) return points[0].y;
  const x = clamp(requestedX, points[0].x, points.at(-1)!.x);
  const h = points.slice(0, -1).map((point, index) => {
    return Math.max(Number.EPSILON, points[index + 1].x - point.x);
  });
  const delta = h.map(
    (span, index) => (points[index + 1].y - points[index].y) / span,
  );
  const slopes = new Array<number>(points.length).fill(0);
  if (points.length === 2) {
    slopes[0] = delta[0];
    slopes[1] = delta[0];
  } else {
    slopes[0] = endpointSlope(h[0], h[1], delta[0], delta[1]);
    slopes[points.length - 1] = endpointSlope(
      h[h.length - 1],
      h[h.length - 2],
      delta[delta.length - 1],
      delta[delta.length - 2],
    );
    for (let index = 1; index < points.length - 1; index += 1) {
      const before = delta[index - 1];
      const after = delta[index];
      if (
        before === 0 ||
        after === 0 ||
        Math.sign(before) !== Math.sign(after)
      ) {
        slopes[index] = 0;
      } else {
        const beforeWeight = 2 * h[index] + h[index - 1];
        const afterWeight = h[index] + 2 * h[index - 1];
        slopes[index] =
          (beforeWeight + afterWeight) /
          (beforeWeight / before + afterWeight / after);
      }
    }
  }

  let segment = points.length - 2;
  for (let index = 0; index < points.length - 1; index += 1) {
    if (x <= points[index + 1].x) {
      segment = index;
      break;
    }
  }
  const amount = (x - points[segment].x) / h[segment];
  const amount2 = amount * amount;
  const amount3 = amount2 * amount;
  const lower = points[segment];
  const upper = points[segment + 1];
  const value =
    (2 * amount3 - 3 * amount2 + 1) * lower.y +
    (amount3 - 2 * amount2 + amount) * h[segment] * slopes[segment] +
    (-2 * amount3 + 3 * amount2) * upper.y +
    (amount3 - amount2) * h[segment] * slopes[segment + 1];
  return clamp(value, Math.min(lower.y, upper.y), Math.max(lower.y, upper.y));
}

export function sampleBodyProfileScale(
  points: BodyProfilePoint[],
  normalizedHeight: number,
): number {
  return sampleMonotoneCubic(
    points.map((point) => ({ x: point.normalizedHeight, y: point.scale })),
    clamp(normalizedHeight, 0, 1),
  );
}

export function normalizeAngle(angle: number): number {
  return ((angle % TAU) + TAU) % TAU;
}

export function sampleCustomCrossSectionRadius(
  points: CustomCrossSectionPoint[],
  requestedAngle: number,
): number {
  const ordered = [...points].sort((a, b) => a.angle - b.angle);
  if (ordered.length === 0) return 1;
  if (ordered.length === 1) return ordered[0].radiusScale;
  const extended = [
    {
      x: ordered.at(-1)!.angle - TAU,
      y: ordered.at(-1)!.radiusScale,
    },
    ...ordered.map((point) => ({ x: point.angle, y: point.radiusScale })),
    { x: ordered[0].angle + TAU, y: ordered[0].radiusScale },
  ];
  let angle = normalizeAngle(requestedAngle);
  if (angle < ordered[0].angle) angle += TAU;
  return sampleMonotoneCubic(extended, angle);
}

export function createAvailablePointId(
  prefix: string,
  existingIds: string[],
): string {
  const occupied = new Set(existingIds);
  let index = 1;
  while (occupied.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

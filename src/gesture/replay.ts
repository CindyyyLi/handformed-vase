import type { DetectedHand, GestureLandmark, Handedness } from "./types";

const OPEN_HAND: Array<[number, number]> = [
  [0, 0.2],
  [-0.12, 0.08],
  [-0.2, -0.02],
  [-0.26, -0.12],
  [-0.3, -0.23],
  [-0.15, -0.02],
  [-0.17, -0.2],
  [-0.18, -0.36],
  [-0.19, -0.52],
  [-0.03, -0.05],
  [-0.03, -0.25],
  [-0.03, -0.43],
  [-0.03, -0.6],
  [0.08, -0.02],
  [0.1, -0.22],
  [0.12, -0.39],
  [0.14, -0.54],
  [0.18, 0.03],
  [0.22, -0.14],
  [0.25, -0.28],
  [0.28, -0.4],
];

export function syntheticHand({
  centerX = 0.5,
  centerY = 0.56,
  scale = 0.34,
  pinch = false,
  handedness = "Right",
  confidence = 0.98,
}: {
  centerX?: number;
  centerY?: number;
  scale?: number;
  pinch?: boolean;
  handedness?: Handedness;
  confidence?: number;
} = {}): DetectedHand {
  const points = OPEN_HAND.map(([x, y]) => ({
    x: centerX + x * scale * (handedness === "Left" ? -1 : 1),
    y: centerY + y * scale,
    z: 0,
    visibility: 1,
  }));
  if (pinch) {
    const pinchX = (points[4].x + points[8].x) / 2;
    const pinchY = (points[4].y + points[8].y) / 2;
    const halfGap = scale * 0.01;
    points[4] = { ...points[4], x: pinchX - halfGap, y: pinchY };
    points[8] = { ...points[8], x: pinchX + halfGap, y: pinchY };
  }
  const worldLandmarks: GestureLandmark[] = points.map((point) => ({
    ...point,
    x: (point.x - centerX) * 0.22,
    y: (point.y - centerY) * 0.22,
  }));
  return {
    landmarks: points,
    worldLandmarks,
    handedness,
    handednessScore: confidence,
  };
}

export type ReplayGesture = "pinch-drag" | "open-palm";

export function replayHands(
  gesture: ReplayGesture,
  elapsedMs: number,
): DetectedHand[] {
  const cycle = elapsedMs % 6_000;
  if (gesture === "open-palm") {
    const x = 0.65 - Math.min(1, cycle / 4_500) * 0.3;
    return [syntheticHand({ centerX: x, centerY: 0.58 })];
  }
  const pinching = cycle >= 1_000 && cycle < 4_400;
  const progress = Math.min(1, Math.max(0, (cycle - 1_400) / 2_600));
  return [
    syntheticHand({
      centerX: 0.62 - progress * 0.25,
      centerY: 0.58 - progress * 0.12,
      pinch: pinching,
    }),
  ];
}

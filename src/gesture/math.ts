import { GESTURE_CONFIG } from "./config";
import type { GestureLandmark, Handedness, ReachBounds } from "./types";

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

export function landmarkDistance(
  first: GestureLandmark,
  second: GestureLandmark,
): number {
  return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
}

export function palmSize(landmarks: GestureLandmark[]): number {
  if (landmarks.length < 21) return 0;
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  return (
    (landmarkDistance(wrist, indexMcp) +
      landmarkDistance(wrist, pinkyMcp) +
      landmarkDistance(indexMcp, pinkyMcp)) /
    3
  );
}

export function pinchPoint(landmarks: GestureLandmark[]): GestureLandmark {
  const thumb = landmarks[4] ?? { x: 0.5, y: 0.5, z: 0 };
  const index = landmarks[8] ?? thumb;
  return {
    x: (thumb.x + index.x) / 2,
    y: (thumb.y + index.y) / 2,
    z: (thumb.z + index.z) / 2,
  };
}

/** Palm center for movement uses only camera-plane x/y landmarks. */
export function palmCenter(
  landmarks: GestureLandmark[],
): Pick<GestureLandmark, "x" | "y"> {
  const indices = [0, 5, 9, 13, 17];
  const points = indices
    .map((index) => landmarks[index])
    .filter((point): point is GestureLandmark => Boolean(point));
  if (points.length === 0) return { x: 0.5, y: 0.5 };
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

export function normalizedPinchRatio(
  landmarks: GestureLandmark[],
  palmReference = palmSize(landmarks),
): number {
  if (landmarks.length < 21 || palmReference <= 0.0001) return Infinity;
  return landmarkDistance(landmarks[4], landmarks[8]) / palmReference;
}

function dot(
  first: { x: number; y: number; z: number },
  second: { x: number; y: number; z: number },
): number {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

function normalizedDirection(
  from: GestureLandmark,
  to: GestureLandmark,
): { x: number; y: number; z: number } {
  const length = Math.max(0.000001, landmarkDistance(from, to));
  return {
    x: (to.x - from.x) / length,
    y: (to.y - from.y) / length,
    z: (to.z - from.z) / length,
  };
}

function fingerIsExtended(
  landmarks: GestureLandmark[],
  mcp: number,
  pip: number,
  tip: number,
): boolean {
  const wrist = landmarks[0];
  const proximal = normalizedDirection(landmarks[mcp], landmarks[pip]);
  const distal = normalizedDirection(landmarks[pip], landmarks[tip]);
  return (
    landmarkDistance(wrist, landmarks[tip]) >
      landmarkDistance(wrist, landmarks[pip]) * 1.12 &&
    dot(proximal, distal) > 0.52
  );
}

export function isOpenPalm(landmarks: GestureLandmark[]): boolean {
  if (landmarks.length < 21) return false;
  const extended = [
    fingerIsExtended(landmarks, 5, 6, 8),
    fingerIsExtended(landmarks, 9, 10, 12),
    fingerIsExtended(landmarks, 13, 14, 16),
    fingerIsExtended(landmarks, 17, 18, 20),
  ].filter(Boolean).length;
  const reference = palmSize(landmarks);
  const spread = landmarkDistance(landmarks[8], landmarks[20]);
  return (
    extended === 4 &&
    reference > 0 &&
    spread > reference * 0.58 &&
    normalizedPinchRatio(landmarks, reference) > 0.52
  );
}

export function mirroredX(x: number): number {
  return 1 - x;
}

/**
 * MediaPipe handedness is defined for selfie-style mirrored input. Camera
 * frames are inferred unmirrored, so swap the label once while mirroring the
 * display coordinates.
 */
export function correctedHandedness(
  handedness: string | undefined,
): Handedness {
  return handedness?.toLowerCase() === "left" ? "Right" : "Left";
}

export function mapCameraPointToViewport(
  point: Pick<GestureLandmark, "x" | "y">,
  reach: ReachBounds,
): { x: number; y: number } {
  const displayedX = mirroredX(point.x);
  const width = Math.max(0.08, reach.maxX - reach.minX);
  const height = Math.max(0.08, reach.maxY - reach.minY);
  return {
    x: clamp((displayedX - reach.minX) / width, 0, 1),
    y: clamp((point.y - reach.minY) / height, 0, 1),
  };
}

export function viewportClientPoint(
  normalized: { x: number; y: number },
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
): { x: number; y: number } {
  return {
    x: bounds.left + normalized.x * bounds.width,
    y: bounds.top + normalized.y * bounds.height,
  };
}

export function pinchEngaged(
  ratio: number,
  threshold = GESTURE_CONFIG.pinchEngageRatio,
): boolean {
  return ratio <= threshold;
}

export function pinchReleased(
  ratio: number,
  threshold = GESTURE_CONFIG.pinchReleaseRatio,
): boolean {
  return ratio >= threshold;
}

export function gestureOrbitDelta(
  previous: { x: number; y: number },
  current: { x: number; y: number },
): { deltaAzimuth: number; deltaElevation: number } | null {
  const deltaX = current.x - previous.x;
  const deltaY = current.y - previous.y;
  if (Math.hypot(deltaX, deltaY) < GESTURE_CONFIG.orbitDeadZone) return null;
  return {
    deltaAzimuth: -deltaX * GESTURE_CONFIG.orbitRadiansPerNormalizedUnit,
    deltaElevation: deltaY * GESTURE_CONFIG.orbitRadiansPerNormalizedUnit,
  };
}

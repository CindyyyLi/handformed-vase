import { GESTURE_CONFIG } from "./config";
import type { GestureCalibration, ReachBounds } from "./types";

export const GESTURE_CALIBRATION_STORAGE_KEY =
  "handformed:gesture-calibration:v1";

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

export function defaultGestureCalibration(
  now = Date.now(),
): GestureCalibration {
  return {
    version: 1,
    completed: false,
    primaryHand: null,
    palmSize: 0.18,
    pinchEngageRatio: GESTURE_CONFIG.pinchEngageRatio,
    pinchReleaseRatio: GESTURE_CONFIG.pinchReleaseRatio,
    reach: { minX: 0.14, maxX: 0.86, minY: 0.12, maxY: 0.88 },
    cameraDeviceId: null,
    previewCollapsed: false,
    updatedAt: now,
  };
}

function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function derivePinchThresholds(
  pinchedRatios: number[],
  releasedRatios: number[],
): { engage: number; release: number } {
  const engage = clamp(
    median(pinchedRatios, GESTURE_CONFIG.pinchEngageRatio) * 1.2,
    0.18,
    0.38,
  );
  const release = clamp(
    Math.max(
      engage + 0.08,
      median(releasedRatios, GESTURE_CONFIG.pinchReleaseRatio) * 0.72,
    ),
    0.3,
    0.62,
  );
  return { engage, release };
}

export function deriveReachBounds(
  samples: Array<{ x: number; y: number }>,
): ReachBounds {
  if (samples.length < 4) return defaultGestureCalibration().reach;
  const xs = samples.map((point) => point.x);
  const ys = samples.map((point) => point.y);
  const minX = clamp(Math.min(...xs), 0.02, 0.42);
  const maxX = clamp(Math.max(...xs), 0.58, 0.98);
  const minY = clamp(Math.min(...ys), 0.02, 0.42);
  const maxY = clamp(Math.max(...ys), 0.58, 0.98);
  if (maxX - minX < 0.2 || maxY - minY < 0.2) {
    return defaultGestureCalibration().reach;
  }
  return { minX, maxX, minY, maxY };
}

export function sanitizeGestureCalibration(value: unknown): GestureCalibration {
  const fallback = defaultGestureCalibration();
  if (!value || typeof value !== "object") return fallback;
  const candidate = value as Partial<GestureCalibration>;
  if (candidate.version !== 1) return fallback;
  const reach = candidate.reach;
  const validReach =
    reach &&
    [reach.minX, reach.maxX, reach.minY, reach.maxY].every(Number.isFinite) &&
    reach.maxX - reach.minX >= 0.08 &&
    reach.maxY - reach.minY >= 0.08;
  const engage = Number.isFinite(candidate.pinchEngageRatio)
    ? clamp(candidate.pinchEngageRatio!, 0.12, 0.5)
    : fallback.pinchEngageRatio;
  const release = Number.isFinite(candidate.pinchReleaseRatio)
    ? clamp(candidate.pinchReleaseRatio!, engage + 0.05, 0.75)
    : Math.max(fallback.pinchReleaseRatio, engage + 0.05);
  return {
    ...fallback,
    completed: candidate.completed === true,
    primaryHand:
      candidate.primaryHand === "Left" || candidate.primaryHand === "Right"
        ? candidate.primaryHand
        : null,
    palmSize: Number.isFinite(candidate.palmSize)
      ? clamp(candidate.palmSize!, 0.03, 0.7)
      : fallback.palmSize,
    pinchEngageRatio: engage,
    pinchReleaseRatio: release,
    reach: validReach ? reach : fallback.reach,
    cameraDeviceId:
      typeof candidate.cameraDeviceId === "string"
        ? candidate.cameraDeviceId
        : null,
    previewCollapsed: candidate.previewCollapsed === true,
    updatedAt: Number.isFinite(candidate.updatedAt)
      ? candidate.updatedAt!
      : fallback.updatedAt,
  };
}

export function loadGestureCalibration(): GestureCalibration {
  if (typeof localStorage === "undefined") return defaultGestureCalibration();
  try {
    const saved = localStorage.getItem(GESTURE_CALIBRATION_STORAGE_KEY);
    return saved
      ? sanitizeGestureCalibration(JSON.parse(saved))
      : defaultGestureCalibration();
  } catch {
    return defaultGestureCalibration();
  }
}

export function saveGestureCalibration(
  calibration: GestureCalibration,
): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    localStorage.setItem(
      GESTURE_CALIBRATION_STORAGE_KEY,
      JSON.stringify({ ...calibration, version: 1, updatedAt: Date.now() }),
    );
    return true;
  } catch {
    return false;
  }
}

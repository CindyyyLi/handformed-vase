import { LOCAL_SQUEEZE_CONFIG } from "./base-clay";

export const CLAY_SQUEEZE_CALIBRATION_KEY =
  "handformed:clay-squeeze-calibration:v1";

export interface ClaySqueezeCalibration {
  version: 1;
  openGap: number;
  closedGap: number;
  reopenGap: number;
  pinchEngageRatio: number;
  minimumOpenGapRatio: number;
  maximumOpenGapRatio: number;
  meaningfulCompression: number;
  releaseFraction: number;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

const validGap = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value > 0.05 &&
  value < 2.5;

const validFraction = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0.02 &&
  value <= 1;

export function defaultClaySqueezeCalibration(): ClaySqueezeCalibration {
  return {
    version: 1,
    openGap: 0.82,
    closedGap: 0.2,
    reopenGap: 0.8,
    pinchEngageRatio: 0.29,
    minimumOpenGapRatio: LOCAL_SQUEEZE_CONFIG.minimumOpenGapRatio,
    maximumOpenGapRatio: LOCAL_SQUEEZE_CONFIG.maximumOpenGapRatio,
    meaningfulCompression: LOCAL_SQUEEZE_CONFIG.meaningfulCompression,
    releaseFraction: LOCAL_SQUEEZE_CONFIG.releaseFraction,
  };
}

export function deriveClaySqueezeCalibration(
  openGap: number,
  closedGap: number,
  reopenGap: number,
): ClaySqueezeCalibration {
  const open = clamp((openGap + reopenGap) / 2, 0.18, 1.8);
  const closed = clamp(closedGap, 0.06, open - 0.04);
  const travel = Math.max(0.04, open - closed);
  const normalizedTravel = travel / open;
  return {
    version: 1,
    openGap: clamp(openGap, 0.08, 2),
    closedGap: closed,
    reopenGap: clamp(reopenGap, 0.08, 2),
    pinchEngageRatio: clamp(closed + travel * 0.18, 0.1, open * 0.55),
    minimumOpenGapRatio: clamp(closed + travel * 0.42, 0.18, 1.35),
    maximumOpenGapRatio: clamp(open * 1.4, 0.55, 2),
    meaningfulCompression: clamp(normalizedTravel * 0.1, 0.035, 0.1),
    releaseFraction: clamp((reopenGap / open) * 0.88, 0.76, 0.96),
  };
}

export function parseClaySqueezeCalibration(
  value: unknown,
): ClaySqueezeCalibration | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<ClaySqueezeCalibration>;
  if (
    candidate.version !== 1 ||
    !validGap(candidate.openGap) ||
    !validGap(candidate.closedGap) ||
    !validGap(candidate.reopenGap) ||
    !validGap(candidate.pinchEngageRatio) ||
    !validGap(candidate.minimumOpenGapRatio) ||
    !validGap(candidate.maximumOpenGapRatio) ||
    !validFraction(candidate.meaningfulCompression) ||
    !validFraction(candidate.releaseFraction) ||
    candidate.closedGap >= candidate.openGap ||
    candidate.minimumOpenGapRatio >= candidate.maximumOpenGapRatio ||
    candidate.releaseFraction > 1
  ) {
    return null;
  }
  return candidate as ClaySqueezeCalibration;
}

export function clayCShapeConfidence(
  gapRatio: number,
  openPalm: boolean,
  calibration: ClaySqueezeCalibration,
): number {
  if (!Number.isFinite(gapRatio) || openPalm) return 0;
  const lower = calibration.minimumOpenGapRatio;
  const upper = calibration.maximumOpenGapRatio;
  if (gapRatio < lower * 0.72 || gapRatio > upper * 1.12) return 0;
  const center = clamp(calibration.openGap, lower, upper);
  const span = Math.max(
    0.08,
    gapRatio <= center ? center - lower : upper - center,
  );
  return clamp(1 - Math.abs(gapRatio - center) / span, 0, 1);
}

export function loadClaySqueezeCalibration(): ClaySqueezeCalibration {
  if (typeof window === "undefined") return defaultClaySqueezeCalibration();
  try {
    const saved = localStorage.getItem(CLAY_SQUEEZE_CALIBRATION_KEY);
    if (!saved) return defaultClaySqueezeCalibration();
    return (
      parseClaySqueezeCalibration(JSON.parse(saved)) ??
      defaultClaySqueezeCalibration()
    );
  } catch {
    return defaultClaySqueezeCalibration();
  }
}

export function saveClaySqueezeCalibration(
  calibration: ClaySqueezeCalibration,
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    CLAY_SQUEEZE_CALIBRATION_KEY,
    JSON.stringify(calibration),
  );
}

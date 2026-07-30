import { sampleBodyProfileScale } from "@/domain/parametric-curves";
import {
  BODY_PROFILE_MAX_POINTS,
  type BodyProfilePoint,
} from "@/domain/vase-design";
import { BODY_PROFILE_HEIGHT_GAP } from "@/editor/commands";

export type ProfileInsertionReason =
  "eligible" | "maximum-points" | "endpoint-buffer" | "point-spacing";

export interface ProfileInsertionCandidate {
  eligible: boolean;
  reason: ProfileInsertionReason;
  normalizedHeight: number;
  scale: number | null;
}

/** Validates the command-layer spacing rule before an insert target is exposed. */
export function profileInsertionCandidate(
  profile: readonly BodyProfilePoint[],
  normalizedHeight: number,
): ProfileInsertionCandidate {
  const height = Math.min(1, Math.max(0, normalizedHeight));
  if (profile.length >= BODY_PROFILE_MAX_POINTS) {
    return {
      eligible: false,
      reason: "maximum-points",
      normalizedHeight: height,
      scale: null,
    };
  }
  if (
    height < BODY_PROFILE_HEIGHT_GAP ||
    height > 1 - BODY_PROFILE_HEIGHT_GAP
  ) {
    return {
      eligible: false,
      reason: "endpoint-buffer",
      normalizedHeight: height,
      scale: null,
    };
  }
  if (
    profile.some(
      (point) =>
        Math.abs(point.normalizedHeight - height) < BODY_PROFILE_HEIGHT_GAP,
    )
  ) {
    return {
      eligible: false,
      reason: "point-spacing",
      normalizedHeight: height,
      scale: null,
    };
  }
  return {
    eligible: true,
    reason: "eligible",
    normalizedHeight: height,
    scale: sampleBodyProfileScale([...profile], height),
  };
}

export function profileInsertionReasonText(reason: ProfileInsertionReason) {
  if (reason === "maximum-points") return "Maximum Shape points reached";
  if (reason === "endpoint-buffer") {
    return "Insert is unavailable at the fixed top and bottom endpoints";
  }
  if (reason === "point-spacing") {
    return "Insert is too close to an existing Shape point";
  }
  return "Insert available";
}

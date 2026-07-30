import type { GestureLandmark } from "./types";

export const DWELL_TOUCH_CONFIG = {
  pointDwellMs: { fast: 550, normal: 800, deliberate: 1_100 },
  outlineDwellMs: { fast: 550, normal: 800, deliberate: 1_100 },
  movementTolerancePx: 12,
  targetLeaveTolerancePx: 22,
  releaseCurlMs: 200,
  uncertainPoseGraceMs: 180,
  briefLossMs: 150,
  cancelAfterLossMs: 900,
  acquisitionRadiusPx: 58,
  meaningfulMovementPx: 1.5,
} as const;

export const LOCAL_SQUEEZE_CONFIG = {
  acquisitionRadiusPx: 84,
  stableDwellMs: 240,
  stableMovementPx: 22,
  orientationToleranceRadians: 1.2,
  minimumOpenGapRatio: 0.38,
  maximumOpenGapRatio: 1.65,
  meaningfulCompression: 0.055,
  releaseFraction: 0.88,
  briefLossMs: 150,
  cancelAfterLossMs: 900,
} as const;

export const PINCH_PULL_CONFIG = {
  acquisitionRadiusPx: 58,
  stablePinchMs: 120,
  startOutwardPixels: 7,
  releaseStableMs: 110,
  cancelAfterLossMs: 900,
} as const;

export type PinchPullState =
  | "Idle"
  | "Near"
  | "Attached"
  | "Pulling"
  | "Released"
  | "Cancelled"
  | "Tracking Lost";

export interface PinchPullSample {
  timestampMs: number;
  detected: boolean;
  confidence: number;
  pinching: boolean;
  released: boolean;
  cursor: { x: number; y: number };
  contact: {
    id: string;
    angle: number;
    x: number;
    y: number;
    distance: number;
  } | null;
}

export interface PinchPullResult {
  state: PinchPullState;
  event: "none" | "attach" | "preview" | "commit" | "cancel";
  start: { x: number; y: number } | null;
  contact: PinchPullSample["contact"];
}

export class PinchPullStateMachine {
  private current: PinchPullState = "Idle";
  private pinchStartedAt: number | null = null;
  private releaseStartedAt: number | null = null;
  private lastSeenAt = 0;
  private start: { x: number; y: number } | null = null;
  private contact: PinchPullSample["contact"] = null;
  private maximumMovement = 0;

  get state() {
    return this.current;
  }

  private result(event: PinchPullResult["event"]): PinchPullResult {
    return {
      state: this.current,
      event,
      start: this.start,
      contact: this.contact,
    };
  }

  reset(state: PinchPullState = "Idle") {
    this.current = state;
    this.pinchStartedAt = null;
    this.releaseStartedAt = null;
    this.start = null;
    this.contact = null;
    this.maximumMovement = 0;
  }

  update(sample: PinchPullSample): PinchPullResult {
    if (!sample.detected || sample.confidence < 0.55) {
      if (
        (this.current === "Attached" || this.current === "Pulling") &&
        sample.timestampMs - this.lastSeenAt >=
          PINCH_PULL_CONFIG.cancelAfterLossMs
      ) {
        this.reset("Tracking Lost");
        return this.result("cancel");
      }
      return this.result("none");
    }
    this.lastSeenAt = sample.timestampMs;
    if (this.current === "Attached" || this.current === "Pulling") {
      if (sample.released) {
        this.releaseStartedAt ??= sample.timestampMs;
        if (
          sample.timestampMs - this.releaseStartedAt >=
          PINCH_PULL_CONFIG.releaseStableMs
        ) {
          this.current = "Released";
          return this.result(
            this.maximumMovement >= PINCH_PULL_CONFIG.startOutwardPixels
              ? "commit"
              : "cancel",
          );
        }
        return this.result("none");
      }
      this.releaseStartedAt = null;
      const movement = this.start
        ? Math.hypot(
            sample.cursor.x - this.start.x,
            sample.cursor.y - this.start.y,
          )
        : 0;
      this.maximumMovement = Math.max(this.maximumMovement, movement);
      this.current =
        this.maximumMovement >= PINCH_PULL_CONFIG.startOutwardPixels
          ? "Pulling"
          : "Attached";
      return this.result(this.current === "Pulling" ? "preview" : "none");
    }
    if (
      this.current === "Released" ||
      this.current === "Cancelled" ||
      this.current === "Tracking Lost"
    ) {
      this.reset("Idle");
    }
    if (
      !sample.pinching ||
      !sample.contact ||
      sample.contact.distance > PINCH_PULL_CONFIG.acquisitionRadiusPx
    ) {
      this.reset("Idle");
      return this.result("none");
    }
    if (!this.contact || this.contact.id !== sample.contact.id) {
      this.contact = sample.contact;
      this.pinchStartedAt = sample.timestampMs;
      this.current = "Near";
      return this.result("none");
    }
    if (
      sample.timestampMs - (this.pinchStartedAt ?? sample.timestampMs) >=
      PINCH_PULL_CONFIG.stablePinchMs
    ) {
      this.current = "Attached";
      this.start = { ...sample.cursor };
      return this.result("attach");
    }
    return this.result("none");
  }

  cancel(): PinchPullResult {
    const active = this.current === "Attached" || this.current === "Pulling";
    this.reset("Cancelled");
    return this.result(active ? "cancel" : "none");
  }
}

export const TWO_HAND_BASE_CONFIG = {
  acquisitionRadiusPx: 108,
  projectedRadiusPaddingPx: 50,
  stableDwellMs: 320,
  stableMovementPx: 20,
  minimumOppositionRadians: 2.15,
  releaseDistancePx: 112,
  meaningfulRatioDelta: 0.012,
  distanceDeadZone: 0.025,
  angleDeadZoneRadians: 0.105,
  cancelAfterLossMs: 900,
} as const;

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

function vector(
  from: GestureLandmark,
  to: GestureLandmark,
): { x: number; y: number; z: number } {
  return { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
}

function length(value: { x: number; y: number; z: number }): number {
  return Math.hypot(value.x, value.y, value.z);
}

function cosine(
  first: { x: number; y: number; z: number },
  second: { x: number; y: number; z: number },
): number {
  return (
    (first.x * second.x + first.y * second.y + first.z * second.z) /
    Math.max(0.000001, length(first) * length(second))
  );
}

export type IndexPose = "extended" | "curled" | "open-palm" | "uncertain";

export type ClayLocalEngagement = "pinch" | "squeeze" | "dwell" | null;

export function chooseClayLocalEngagement({
  handCount,
  indexPose,
  pinchBegan,
  pendingEngagement,
  cShapeConfidence,
  cShapeHasOutlineContact,
}: {
  handCount: number;
  indexPose: IndexPose;
  pinchBegan: boolean;
  pendingEngagement?: Exclude<ClayLocalEngagement, "dwell">;
  cShapeConfidence: number;
  cShapeHasOutlineContact: boolean;
}): ClayLocalEngagement {
  if (handCount !== 1) return null;
  if (pinchBegan) return "pinch";
  if (pendingEngagement) return pendingEngagement;
  if (cShapeHasOutlineContact && cShapeConfidence >= 0.12) return "squeeze";
  return indexPose === "extended" ? "dwell" : null;
}

export function classifyIndexPose(
  landmarks: GestureLandmark[],
  openPalm = false,
): IndexPose {
  if (landmarks.length < 21) return "uncertain";
  const wrist = landmarks[0];
  const mcp = landmarks[5];
  const pip = landmarks[6];
  const dip = landmarks[7];
  const tip = landmarks[8];
  const first = vector(mcp, pip);
  const second = vector(dip, tip);
  const alignment2d =
    (first.x * second.x + first.y * second.y) /
    Math.max(
      0.000001,
      Math.hypot(first.x, first.y) * Math.hypot(second.x, second.y),
    );
  const alignment = cosine(first, second);
  const tipReach = length(vector(wrist, tip));
  const pipReach = length(vector(wrist, pip));
  const curledOthers = [
    [10, 12],
    [14, 16],
    [18, 20],
  ].filter(([joint, fingertip]) => {
    const jointReach = length(vector(wrist, landmarks[joint]));
    const fingertipReach = length(vector(wrist, landmarks[fingertip]));
    return fingertipReach <= jointReach * 1.09;
  }).length;
  if (
    alignment2d > 0.35 &&
    alignment > 0.18 &&
    tipReach > pipReach * 1.055 &&
    curledOthers >= 1
  ) {
    return "extended";
  }
  if (openPalm) return "open-palm";
  if (alignment < 0.2 || tipReach < pipReach * 1.02) return "curled";
  return "uncertain";
}

export function fingerPairOrientation(landmarks: GestureLandmark[]): number {
  const thumb = landmarks[4];
  const index = landmarks[8];
  if (!thumb || !index) return 0;
  return Math.atan2(index.y - thumb.y, index.x - thumb.x);
}

export interface DwellTarget {
  id: string;
  kind: "point" | "outline" | "view";
  x: number;
  y: number;
  distance: number;
}

export type DwellTouchState =
  | "Idle"
  | "Near"
  | "Dwelling"
  | "Attached"
  | "Dragging"
  | "Released"
  | "Dwell Cancelled"
  | "Tracking Lost"
  | "Interaction Cancelled";

export type DwellTouchEvent = "none" | "attach" | "drag" | "commit" | "cancel";

export interface DwellTouchSample {
  timestampMs: number;
  detected: boolean;
  confidence: number;
  pose: IndexPose;
  cursor: { x: number; y: number };
  target: DwellTarget | null;
  dwellMs: number;
}

export interface DwellTouchResult {
  state: DwellTouchState;
  event: DwellTouchEvent;
  progress: number;
  target: DwellTarget | null;
}

export class DwellTouchStateMachine {
  private current: DwellTouchState = "Idle";
  private target: DwellTarget | null = null;
  private dwellStartedAt: number | null = null;
  private anchor: { x: number; y: number } | null = null;
  private curlStartedAt: number | null = null;
  private lastCertainPoseAt = 0;
  private lastSeenAt = 0;
  private attachedAt: { x: number; y: number } | null = null;

  get state(): DwellTouchState {
    return this.current;
  }

  reset(state: DwellTouchState = "Idle") {
    this.current = state;
    this.target = null;
    this.dwellStartedAt = null;
    this.anchor = null;
    this.curlStartedAt = null;
    this.attachedAt = null;
  }

  private result(
    event: DwellTouchEvent,
    timestampMs: number,
  ): DwellTouchResult {
    const progress =
      this.dwellStartedAt === null || !this.target
        ? 0
        : clamp(
            (timestampMs - this.dwellStartedAt) / 1,
            0,
            Number.MAX_SAFE_INTEGER,
          );
    return { state: this.current, event, progress, target: this.target };
  }

  update(sample: DwellTouchSample): DwellTouchResult {
    if (!sample.detected || sample.confidence < 0.55) {
      const missing = sample.timestampMs - this.lastSeenAt;
      if (missing <= DWELL_TOUCH_CONFIG.briefLossMs)
        return this.result("none", sample.timestampMs);
      if (
        (this.current === "Attached" || this.current === "Dragging") &&
        missing >= DWELL_TOUCH_CONFIG.cancelAfterLossMs
      ) {
        this.reset("Tracking Lost");
        return this.result("cancel", sample.timestampMs);
      }
      if (missing >= DWELL_TOUCH_CONFIG.cancelAfterLossMs)
        this.reset("Tracking Lost");
      return this.result("none", sample.timestampMs);
    }
    this.lastSeenAt = sample.timestampMs;

    if (this.current === "Attached" || this.current === "Dragging") {
      if (sample.pose === "curled" || sample.pose === "open-palm") {
        this.curlStartedAt ??= sample.timestampMs;
        if (
          sample.timestampMs - this.curlStartedAt >=
          DWELL_TOUCH_CONFIG.releaseCurlMs
        ) {
          this.current = "Released";
          return this.result("commit", sample.timestampMs);
        }
        return this.result("none", sample.timestampMs);
      }
      if (sample.pose === "uncertain") {
        if (
          sample.timestampMs - this.lastCertainPoseAt >
          DWELL_TOUCH_CONFIG.uncertainPoseGraceMs
        ) {
          this.curlStartedAt = null;
        }
        return this.result("none", sample.timestampMs);
      }
      this.lastCertainPoseAt = sample.timestampMs;
      this.curlStartedAt = null;
      const moved = this.attachedAt
        ? Math.hypot(
            sample.cursor.x - this.attachedAt.x,
            sample.cursor.y - this.attachedAt.y,
          )
        : 0;
      this.current =
        moved >= DWELL_TOUCH_CONFIG.meaningfulMovementPx
          ? "Dragging"
          : "Attached";
      return this.result("drag", sample.timestampMs);
    }

    if (this.current === "Released" || this.current === "Tracking Lost") {
      this.reset("Idle");
    }
    if (sample.pose !== "extended" || !sample.target) {
      this.reset(sample.target ? "Dwell Cancelled" : "Idle");
      return this.result("none", sample.timestampMs);
    }
    if (sample.target.distance > DWELL_TOUCH_CONFIG.acquisitionRadiusPx) {
      this.reset("Idle");
      return this.result("none", sample.timestampMs);
    }
    if (!this.target || this.target.id !== sample.target.id) {
      this.target = sample.target;
      this.anchor = { ...sample.cursor };
      this.dwellStartedAt = sample.timestampMs;
      this.current = "Near";
      return { ...this.result("none", sample.timestampMs), progress: 0 };
    }
    const movement = this.anchor
      ? Math.hypot(
          sample.cursor.x - this.anchor.x,
          sample.cursor.y - this.anchor.y,
        )
      : 0;
    if (movement > DWELL_TOUCH_CONFIG.targetLeaveTolerancePx) {
      this.reset("Dwell Cancelled");
      return this.result("none", sample.timestampMs);
    }
    if (movement > DWELL_TOUCH_CONFIG.movementTolerancePx) {
      const excess = movement - DWELL_TOUCH_CONFIG.movementTolerancePx;
      if (this.dwellStartedAt !== null) this.dwellStartedAt += excess * 8;
    }
    this.current = "Dwelling";
    const elapsed =
      sample.timestampMs - (this.dwellStartedAt ?? sample.timestampMs);
    if (elapsed >= sample.dwellMs) {
      this.current = "Attached";
      this.attachedAt = { ...sample.cursor };
      this.dwellStartedAt = null;
      return { ...this.result("attach", sample.timestampMs), progress: 1 };
    }
    return {
      ...this.result("none", sample.timestampMs),
      progress: clamp(elapsed / sample.dwellMs, 0, 1),
    };
  }

  cancel(): DwellTouchResult {
    const active = this.current === "Attached" || this.current === "Dragging";
    this.reset("Interaction Cancelled");
    return this.result(active ? "cancel" : "none", this.lastSeenAt);
  }
}

export type LocalSqueezeState =
  | "Idle"
  | "Near Surface"
  | "Armed"
  | "Squeezing"
  | "Releasing"
  | "Committed"
  | "Cancelled"
  | "Hand Lost";

export interface LocalSqueezeSample {
  timestampMs: number;
  detected: boolean;
  confidence: number;
  cShape: boolean;
  gapRatio: number;
  orientation: number;
  contact: {
    id: string;
    angle: number;
    x: number;
    y: number;
    distance: number;
  } | null;
  thresholds?: {
    minimumOpenGapRatio: number;
    maximumOpenGapRatio: number;
    meaningfulCompression: number;
    releaseFraction: number;
  };
}

export interface LocalSqueezeResult {
  state: LocalSqueezeState;
  event: "none" | "arm" | "preview" | "commit" | "cancel";
  compression: number;
  maximumCompression: number;
  baselineGap: number | null;
  contact: LocalSqueezeSample["contact"];
  dwellProgress: number;
}

export class LocalSqueezeStateMachine {
  private current: LocalSqueezeState = "Idle";
  private contact: LocalSqueezeSample["contact"] = null;
  private nearStartedAt: number | null = null;
  private nearAnchor: { x: number; y: number } | null = null;
  private baselineGap: number | null = null;
  private orientation = 0;
  private maximumCompression = 0;
  private lastSeenAt = 0;
  private freshApproachRequired = false;

  get state() {
    return this.current;
  }

  reset(state: LocalSqueezeState = "Idle") {
    this.current = state;
    this.contact = null;
    this.nearStartedAt = null;
    this.nearAnchor = null;
    this.baselineGap = null;
    this.maximumCompression = 0;
  }

  private result(
    event: LocalSqueezeResult["event"],
    timestampMs: number,
  ): LocalSqueezeResult {
    const compression = this.baselineGap
      ? clamp(
          (this.baselineGap - (this.lastGap ?? this.baselineGap)) /
            this.baselineGap,
          0,
          1,
        )
      : 0;
    return {
      state: this.current,
      event,
      compression,
      maximumCompression: this.maximumCompression,
      baselineGap: this.baselineGap,
      contact: this.contact,
      dwellProgress:
        this.nearStartedAt === null
          ? this.current === "Armed" || this.current === "Squeezing"
            ? 1
            : 0
          : clamp(
              (timestampMs - this.nearStartedAt) /
                LOCAL_SQUEEZE_CONFIG.stableDwellMs,
              0,
              1,
            ),
    };
  }

  private lastGap: number | null = null;

  update(sample: LocalSqueezeSample): LocalSqueezeResult {
    const thresholds = sample.thresholds ?? LOCAL_SQUEEZE_CONFIG;
    this.lastGap = sample.gapRatio;
    if (!sample.detected || sample.confidence < 0.55) {
      const missing = sample.timestampMs - this.lastSeenAt;
      if (
        missing >= LOCAL_SQUEEZE_CONFIG.cancelAfterLossMs &&
        (this.current === "Armed" || this.current === "Squeezing")
      ) {
        this.reset("Hand Lost");
        this.freshApproachRequired = true;
        return this.result("cancel", sample.timestampMs);
      }
      return this.result("none", sample.timestampMs);
    }
    this.lastSeenAt = sample.timestampMs;
    if (this.freshApproachRequired) {
      if (!sample.cShape || !sample.contact) this.freshApproachRequired = false;
      return this.result("none", sample.timestampMs);
    }
    if (this.current === "Armed" || this.current === "Squeezing") {
      if (
        !sample.contact ||
        Math.abs(
          Math.atan2(
            Math.sin(sample.orientation - this.orientation),
            Math.cos(sample.orientation - this.orientation),
          ),
        ) > LOCAL_SQUEEZE_CONFIG.orientationToleranceRadians
      ) {
        this.reset("Cancelled");
        this.freshApproachRequired = true;
        return this.result("cancel", sample.timestampMs);
      }
      const compression = this.baselineGap
        ? clamp((this.baselineGap - sample.gapRatio) / this.baselineGap, 0, 1)
        : 0;
      this.maximumCompression = Math.max(this.maximumCompression, compression);
      if (compression >= thresholds.meaningfulCompression) {
        this.current = "Squeezing";
        return this.result("preview", sample.timestampMs);
      }
      if (
        this.maximumCompression >= thresholds.meaningfulCompression &&
        this.baselineGap !== null &&
        sample.gapRatio >= this.baselineGap * thresholds.releaseFraction
      ) {
        this.current = "Committed";
        this.freshApproachRequired = true;
        return this.result("commit", sample.timestampMs);
      }
      if (
        this.maximumCompression < thresholds.meaningfulCompression &&
        this.baselineGap !== null &&
        sample.gapRatio >= this.baselineGap * 1.08
      ) {
        this.reset("Cancelled");
        this.freshApproachRequired = true;
        return this.result("cancel", sample.timestampMs);
      }
      return this.result("none", sample.timestampMs);
    }
    if (
      this.current === "Committed" ||
      this.current === "Cancelled" ||
      this.current === "Hand Lost"
    )
      this.reset("Idle");
    const validOpenShape =
      sample.cShape &&
      sample.gapRatio >= thresholds.minimumOpenGapRatio &&
      sample.gapRatio <= thresholds.maximumOpenGapRatio;
    if (
      !validOpenShape ||
      !sample.contact ||
      sample.contact.distance > LOCAL_SQUEEZE_CONFIG.acquisitionRadiusPx
    ) {
      this.reset("Idle");
      return this.result("none", sample.timestampMs);
    }
    if (!this.contact || this.contact.id !== sample.contact.id) {
      this.contact = sample.contact;
      this.nearStartedAt = sample.timestampMs;
      this.nearAnchor = { x: sample.contact.x, y: sample.contact.y };
      this.orientation = sample.orientation;
      this.current = "Near Surface";
      return this.result("none", sample.timestampMs);
    }
    const movement = this.nearAnchor
      ? Math.hypot(
          sample.contact.x - this.nearAnchor.x,
          sample.contact.y - this.nearAnchor.y,
        )
      : 0;
    if (movement > LOCAL_SQUEEZE_CONFIG.stableMovementPx) {
      this.contact = sample.contact;
      this.nearStartedAt = sample.timestampMs;
      this.nearAnchor = { x: sample.contact.x, y: sample.contact.y };
      return this.result("none", sample.timestampMs);
    }
    if (
      sample.timestampMs - (this.nearStartedAt ?? sample.timestampMs) >=
      LOCAL_SQUEEZE_CONFIG.stableDwellMs
    ) {
      this.current = "Armed";
      this.baselineGap = sample.gapRatio;
      this.orientation = sample.orientation;
      this.nearStartedAt = null;
      return this.result("arm", sample.timestampMs);
    }
    return this.result("none", sample.timestampMs);
  }

  cancel(): LocalSqueezeResult {
    const active = this.current === "Armed" || this.current === "Squeezing";
    this.reset("Cancelled");
    this.freshApproachRequired = true;
    return this.result(active ? "cancel" : "none", this.lastSeenAt);
  }
}

export type TwoHandBaseState =
  | "Idle"
  | "Near"
  | "Armed"
  | "Shaping"
  | "Released"
  | "Cancelled"
  | "Tracking Lost";

export interface TwoHandContactSample {
  trackingId: string;
  x: number;
  y: number;
  angle: number;
  distanceToOutline: number;
}

export interface TwoHandBaseEligibilitySample extends TwoHandContactSample {
  openPalm: boolean;
  confidence: number;
}

export interface TwoHandBaseEligibility {
  eligibleContacts: TwoHandContactSample[];
  pair: [TwoHandContactSample, TwoHandContactSample] | null;
  oppositeSideEligible: boolean;
}

export function resolveTwoHandBaseEligibility(
  samples: TwoHandBaseEligibilitySample[],
): TwoHandBaseEligibility {
  const eligibleContacts = samples
    .filter(
      (sample) =>
        sample.openPalm &&
        sample.confidence >= 0.55 &&
        sample.distanceToOutline <= TWO_HAND_BASE_CONFIG.acquisitionRadiusPx,
    )
    .map(({ trackingId, x, y, angle, distanceToOutline }) => ({
      trackingId,
      x,
      y,
      angle,
      distanceToOutline,
    }));
  const pair =
    eligibleContacts.length >= 2
      ? (eligibleContacts
          .slice(0, 2)
          .sort((first, second) =>
            first.trackingId.localeCompare(second.trackingId),
          ) as [TwoHandContactSample, TwoHandContactSample])
      : null;
  const oppositeSideEligible = Boolean(
    pair &&
    Math.abs(
      Math.atan2(
        Math.sin(pair[0].angle - pair[1].angle),
        Math.cos(pair[0].angle - pair[1].angle),
      ),
    ) >= TWO_HAND_BASE_CONFIG.minimumOppositionRadians,
  );
  return { eligibleContacts, pair, oppositeSideEligible };
}

export interface TwoHandBaseResult {
  state: TwoHandBaseState;
  event: "none" | "arm" | "preview" | "commit" | "cancel";
  ratio: number;
  baselineDistance: number | null;
  axisAngle: number | null;
  angleDelta: number;
  progress: number;
}

export class TwoHandBaseStateMachine {
  private current: TwoHandBaseState = "Idle";
  private nearStartedAt: number | null = null;
  private baselineDistance: number | null = null;
  private axisAngle: number | null = null;
  private identities: [string, string] | null = null;
  private nearAnchors:
    [{ x: number; y: number }, { x: number; y: number }] | null = null;
  private lastSeenAt = 0;
  private maximumDelta = 0;
  private maximumAngleDelta = 0;

  get state() {
    return this.current;
  }

  reset(state: TwoHandBaseState = "Idle") {
    this.current = state;
    this.nearStartedAt = null;
    this.baselineDistance = null;
    this.axisAngle = null;
    this.identities = null;
    this.nearAnchors = null;
    this.maximumDelta = 0;
    this.maximumAngleDelta = 0;
  }

  update(
    timestampMs: number,
    contacts: [TwoHandContactSample, TwoHandContactSample] | null,
    trackedHandCount: number,
  ): TwoHandBaseResult {
    if (
      this.current === "Released" ||
      this.current === "Cancelled" ||
      this.current === "Tracking Lost"
    ) {
      this.reset("Idle");
    }
    if (trackedHandCount >= 2) this.lastSeenAt = timestampMs;
    if (!contacts) {
      if (
        (this.current === "Armed" || this.current === "Shaping") &&
        trackedHandCount >= 2
      ) {
        this.current = "Released";
        const commit =
          this.maximumDelta >= TWO_HAND_BASE_CONFIG.meaningfulRatioDelta ||
          this.maximumAngleDelta >= TWO_HAND_BASE_CONFIG.angleDeadZoneRadians;
        return this.result(commit ? "commit" : "cancel", timestampMs, 1);
      }
      if (
        (this.current === "Armed" || this.current === "Shaping") &&
        timestampMs - this.lastSeenAt >= TWO_HAND_BASE_CONFIG.cancelAfterLossMs
      ) {
        this.reset("Tracking Lost");
        return this.result("cancel", timestampMs, 1);
      }
      if (this.current !== "Armed" && this.current !== "Shaping")
        this.reset("Idle");
      return this.result("none", timestampMs, 1);
    }
    this.lastSeenAt = timestampMs;
    const [first, second] = contacts;
    const separation = Math.hypot(second.x - first.x, second.y - first.y);
    const opposition = Math.abs(
      Math.atan2(
        Math.sin(first.angle - second.angle),
        Math.cos(first.angle - second.angle),
      ),
    );
    const valid =
      first.distanceToOutline <= TWO_HAND_BASE_CONFIG.acquisitionRadiusPx &&
      second.distanceToOutline <= TWO_HAND_BASE_CONFIG.acquisitionRadiusPx &&
      opposition >= TWO_HAND_BASE_CONFIG.minimumOppositionRadians;
    if (!valid) {
      if (this.current === "Armed" || this.current === "Shaping") {
        this.current = "Released";
        const commit =
          this.maximumDelta >= TWO_HAND_BASE_CONFIG.meaningfulRatioDelta ||
          this.maximumAngleDelta >= TWO_HAND_BASE_CONFIG.angleDeadZoneRadians;
        return this.result(commit ? "commit" : "cancel", timestampMs, 1);
      }
      this.reset("Idle");
      return this.result("none", timestampMs, 1);
    }
    const ids = [first.trackingId, second.trackingId].sort() as [
      string,
      string,
    ];
    if (this.current === "Armed" || this.current === "Shaping") {
      if (
        !this.identities ||
        ids[0] !== this.identities[0] ||
        ids[1] !== this.identities[1]
      ) {
        this.reset("Cancelled");
        return this.result("cancel", timestampMs, 1);
      }
      const ratio =
        separation / Math.max(1, this.baselineDistance ?? separation);
      const currentAxis = Math.atan2(second.y - first.y, second.x - first.x);
      const rawAngleDelta = Math.atan2(
        Math.sin(currentAxis - (this.axisAngle ?? currentAxis)),
        Math.cos(currentAxis - (this.axisAngle ?? currentAxis)),
      );
      const angleDelta =
        rawAngleDelta > Math.PI / 2
          ? rawAngleDelta - Math.PI
          : rawAngleDelta < -Math.PI / 2
            ? rawAngleDelta + Math.PI
            : rawAngleDelta;
      const effectiveRatio =
        Math.abs(ratio - 1) >= TWO_HAND_BASE_CONFIG.distanceDeadZone
          ? ratio
          : 1;
      const effectiveAngleDelta =
        Math.abs(angleDelta) >= TWO_HAND_BASE_CONFIG.angleDeadZoneRadians
          ? angleDelta
          : 0;
      this.maximumDelta = Math.max(
        this.maximumDelta,
        Math.abs(effectiveRatio - 1),
      );
      this.maximumAngleDelta = Math.max(
        this.maximumAngleDelta,
        Math.abs(effectiveAngleDelta),
      );
      this.current =
        this.maximumDelta >= TWO_HAND_BASE_CONFIG.meaningfulRatioDelta ||
        this.maximumAngleDelta >= TWO_HAND_BASE_CONFIG.angleDeadZoneRadians
          ? "Shaping"
          : "Armed";
      return this.result(
        this.current === "Shaping" ? "preview" : "none",
        timestampMs,
        effectiveRatio,
        effectiveAngleDelta,
      );
    }
    if (
      !this.identities ||
      ids[0] !== this.identities[0] ||
      ids[1] !== this.identities[1]
    ) {
      this.identities = ids;
      this.nearStartedAt = timestampMs;
      this.nearAnchors = [
        { x: first.x, y: first.y },
        { x: second.x, y: second.y },
      ];
      this.current = "Near";
      return this.result("none", timestampMs, 1);
    }
    const moved = this.nearAnchors
      ? Math.max(
          Math.hypot(
            first.x - this.nearAnchors[0].x,
            first.y - this.nearAnchors[0].y,
          ),
          Math.hypot(
            second.x - this.nearAnchors[1].x,
            second.y - this.nearAnchors[1].y,
          ),
        )
      : 0;
    if (moved > TWO_HAND_BASE_CONFIG.stableMovementPx) {
      this.nearStartedAt = timestampMs;
      this.nearAnchors = [
        { x: first.x, y: first.y },
        { x: second.x, y: second.y },
      ];
      return this.result("none", timestampMs, 1);
    }
    this.current = "Near";
    if (
      timestampMs - (this.nearStartedAt ?? timestampMs) >=
      TWO_HAND_BASE_CONFIG.stableDwellMs
    ) {
      this.current = "Armed";
      this.baselineDistance = separation;
      this.axisAngle = Math.atan2(second.y - first.y, second.x - first.x);
      return this.result("arm", timestampMs, 1);
    }
    return this.result("none", timestampMs, 1);
  }

  private result(
    event: TwoHandBaseResult["event"],
    timestampMs: number,
    ratio: number,
    angleDelta = 0,
  ): TwoHandBaseResult {
    return {
      state: this.current,
      event,
      ratio,
      baselineDistance: this.baselineDistance,
      axisAngle: this.axisAngle,
      angleDelta,
      progress:
        this.nearStartedAt === null
          ? this.current === "Armed" || this.current === "Shaping"
            ? 1
            : 0
          : clamp(
              (timestampMs - this.nearStartedAt) /
                TWO_HAND_BASE_CONFIG.stableDwellMs,
              0,
              1,
            ),
    };
  }

  cancel(): TwoHandBaseResult {
    const active = this.current === "Armed" || this.current === "Shaping";
    this.reset("Cancelled");
    return this.result(active ? "cancel" : "none", this.lastSeenAt, 1);
  }
}

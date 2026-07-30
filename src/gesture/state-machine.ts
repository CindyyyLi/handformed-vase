import { GESTURE_CONFIG } from "./config";
import type { GestureInteractionState } from "./types";

export interface GestureStateSample {
  detected: boolean;
  timestampMs: number;
  pinchRatio: number;
  confidence: number;
  openPalm: boolean;
  orbitAllowed: boolean;
  leanAllowed: boolean;
  engageThreshold: number;
  releaseThreshold: number;
}

export type GestureStateEvent =
  | "none"
  | "begin-drag"
  | "update-drag"
  | "commit-drag"
  | "cancel-drag"
  | "begin-orbit"
  | "update-orbit"
  | "end-orbit"
  | "begin-lean"
  | "update-lean"
  | "end-lean";

export interface GestureStateResult {
  state: GestureInteractionState;
  event: GestureStateEvent;
  handLost: boolean;
  openPalmDwellProgress: number;
  leanArmed: boolean;
}

export class GestureHandStateMachine {
  private current: GestureInteractionState = "Idle";
  private lastSeenAt = 0;
  private pinchFrames = 0;
  private releaseFrames = 0;
  private openPalmStartedAt: number | null = null;
  private requiresFreshRelease = false;

  get state(): GestureInteractionState {
    return this.current;
  }

  private result(
    event: GestureStateEvent,
    handLost: boolean,
    timestampMs = this.lastSeenAt,
  ): GestureStateResult {
    const dwell =
      this.openPalmStartedAt === null
        ? 0
        : Math.min(
            1,
            Math.max(0, timestampMs - this.openPalmStartedAt) /
              GESTURE_CONFIG.openPalmDwellMs,
          );
    return {
      state: this.current,
      event,
      handLost,
      openPalmDwellProgress:
        this.current === "Leaning" || this.current === "Orbiting" ? 1 : dwell,
      leanArmed: this.current === "Leaning",
    };
  }

  update(sample: GestureStateSample): GestureStateResult {
    if (
      !sample.detected ||
      sample.confidence < GESTURE_CONFIG.minimumConfidence
    ) {
      const missingFor = Math.max(0, sample.timestampMs - this.lastSeenAt);
      if (missingFor <= GESTURE_CONFIG.briefLossMs) {
        return this.result("none", false, sample.timestampMs);
      }
      if (
        this.current === "Dragging" &&
        missingFor >= GESTURE_CONFIG.cancelDragAfterLossMs
      ) {
        this.current = "Cancelled";
        this.requiresFreshRelease = true;
        this.resetCounters();
        return this.result("cancel-drag", true, sample.timestampMs);
      }
      if (this.current === "Orbiting") {
        this.current = "Lost";
        this.requiresFreshRelease = true;
        this.resetCounters();
        return this.result("end-orbit", true, sample.timestampMs);
      }
      if (this.current === "Leaning") {
        this.current = "Lost";
        this.requiresFreshRelease = true;
        this.resetCounters();
        return this.result("end-lean", true, sample.timestampMs);
      }
      if (missingFor >= GESTURE_CONFIG.handLostMs) {
        this.current = "Lost";
      }
      return this.result("none", true, sample.timestampMs);
    }

    const returning = this.current === "Lost" || this.current === "Cancelled";
    this.lastSeenAt = sample.timestampMs;
    if (returning) {
      this.current = "Hover";
      this.requiresFreshRelease = true;
      this.resetCounters();
    }

    const released = sample.pinchRatio >= sample.releaseThreshold;
    const pinching = sample.pinchRatio <= sample.engageThreshold;

    if (this.requiresFreshRelease) {
      this.releaseFrames = released ? this.releaseFrames + 1 : 0;
      if (this.releaseFrames >= GESTURE_CONFIG.stableReleaseFrames) {
        this.requiresFreshRelease = false;
        this.releaseFrames = 0;
      }
      return this.result("none", false, sample.timestampMs);
    }

    if (this.current === "Dragging") {
      this.releaseFrames = released ? this.releaseFrames + 1 : 0;
      if (this.releaseFrames >= GESTURE_CONFIG.stableReleaseFrames) {
        this.current = "Released";
        this.releaseFrames = 0;
        return this.result("commit-drag", false, sample.timestampMs);
      }
      return this.result("update-drag", false, sample.timestampMs);
    }

    if (this.current === "Orbiting") {
      if (!sample.orbitAllowed || !sample.openPalm) {
        this.current = "Hover";
        this.openPalmStartedAt = null;
        this.requiresFreshRelease = true;
        return this.result("end-orbit", false, sample.timestampMs);
      }
      return this.result("update-orbit", false, sample.timestampMs);
    }

    if (this.current === "Leaning") {
      if (!sample.leanAllowed || !sample.openPalm) {
        this.current = "Hover";
        this.openPalmStartedAt = null;
        this.requiresFreshRelease = true;
        return this.result("end-lean", false, sample.timestampMs);
      }
      return this.result("update-lean", false, sample.timestampMs);
    }

    if (this.current === "Released") this.current = "Hover";
    if (this.current === "Idle") this.current = "Hover";

    const palmEligible =
      (sample.orbitAllowed || sample.leanAllowed) && sample.openPalm;
    if (!palmEligible) {
      this.openPalmStartedAt = null;
    } else if (this.openPalmStartedAt === null) {
      this.openPalmStartedAt = sample.timestampMs;
    }
    if (
      this.openPalmStartedAt !== null &&
      sample.timestampMs - this.openPalmStartedAt >=
        GESTURE_CONFIG.openPalmDwellMs
    ) {
      this.current = sample.orbitAllowed ? "Orbiting" : "Leaning";
      this.openPalmStartedAt = null;
      return this.result(
        sample.orbitAllowed ? "begin-orbit" : "begin-lean",
        false,
        sample.timestampMs,
      );
    }

    if (pinching) {
      this.pinchFrames += 1;
      this.current =
        this.pinchFrames >= GESTURE_CONFIG.stablePinchFrames
          ? "Dragging"
          : "Armed";
      if (this.current === "Dragging") {
        this.pinchFrames = 0;
        return this.result("begin-drag", false, sample.timestampMs);
      }
    } else {
      this.pinchFrames = 0;
      this.current = "Hover";
    }
    return this.result("none", false, sample.timestampMs);
  }

  cancel(): GestureStateResult {
    const event =
      this.current === "Dragging"
        ? "cancel-drag"
        : this.current === "Orbiting"
          ? "end-orbit"
          : this.current === "Leaning"
            ? "end-lean"
            : "none";
    this.current = "Cancelled";
    this.requiresFreshRelease = true;
    this.resetCounters();
    return this.result(event, false);
  }

  reset(): void {
    this.current = "Idle";
    this.lastSeenAt = 0;
    this.requiresFreshRelease = false;
    this.resetCounters();
  }

  private resetCounters(): void {
    this.pinchFrames = 0;
    this.releaseFrames = 0;
    this.openPalmStartedAt = null;
  }
}

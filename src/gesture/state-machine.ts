import { GESTURE_CONFIG } from "./config";
import type { GestureInteractionState } from "./types";

export interface GestureStateSample {
  detected: boolean;
  timestampMs: number;
  pinchRatio: number;
  confidence: number;
  openPalm: boolean;
  orbitAllowed: boolean;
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
  | "end-orbit";

export interface GestureStateResult {
  state: GestureInteractionState;
  event: GestureStateEvent;
  handLost: boolean;
}

export class GestureHandStateMachine {
  private current: GestureInteractionState = "Idle";
  private lastSeenAt = 0;
  private pinchFrames = 0;
  private releaseFrames = 0;
  private openPalmFrames = 0;
  private requiresFreshRelease = false;

  get state(): GestureInteractionState {
    return this.current;
  }

  update(sample: GestureStateSample): GestureStateResult {
    if (
      !sample.detected ||
      sample.confidence < GESTURE_CONFIG.minimumConfidence
    ) {
      const missingFor = Math.max(0, sample.timestampMs - this.lastSeenAt);
      if (missingFor <= GESTURE_CONFIG.briefLossMs) {
        return { state: this.current, event: "none", handLost: false };
      }
      if (
        this.current === "Dragging" &&
        missingFor >= GESTURE_CONFIG.cancelDragAfterLossMs
      ) {
        this.current = "Cancelled";
        this.requiresFreshRelease = true;
        this.resetCounters();
        return {
          state: this.current,
          event: "cancel-drag",
          handLost: true,
        };
      }
      if (this.current === "Orbiting") {
        this.current = "Lost";
        this.requiresFreshRelease = true;
        this.resetCounters();
        return { state: this.current, event: "end-orbit", handLost: true };
      }
      if (missingFor >= GESTURE_CONFIG.handLostMs) {
        this.current = "Lost";
      }
      return { state: this.current, event: "none", handLost: true };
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
      return { state: this.current, event: "none", handLost: false };
    }

    if (this.current === "Dragging") {
      this.releaseFrames = released ? this.releaseFrames + 1 : 0;
      if (this.releaseFrames >= GESTURE_CONFIG.stableReleaseFrames) {
        this.current = "Released";
        this.releaseFrames = 0;
        return { state: this.current, event: "commit-drag", handLost: false };
      }
      return { state: this.current, event: "update-drag", handLost: false };
    }

    if (this.current === "Orbiting") {
      if (!sample.orbitAllowed || !sample.openPalm) {
        this.current = "Hover";
        this.openPalmFrames = 0;
        return { state: this.current, event: "end-orbit", handLost: false };
      }
      return { state: this.current, event: "update-orbit", handLost: false };
    }

    if (this.current === "Released") this.current = "Hover";
    if (this.current === "Idle") this.current = "Hover";

    this.openPalmFrames =
      sample.orbitAllowed && sample.openPalm ? this.openPalmFrames + 1 : 0;
    if (this.openPalmFrames >= GESTURE_CONFIG.stableOpenPalmFrames) {
      this.current = "Orbiting";
      this.openPalmFrames = 0;
      return { state: this.current, event: "begin-orbit", handLost: false };
    }

    if (pinching) {
      this.pinchFrames += 1;
      this.current =
        this.pinchFrames >= GESTURE_CONFIG.stablePinchFrames
          ? "Dragging"
          : "Armed";
      if (this.current === "Dragging") {
        this.pinchFrames = 0;
        return { state: this.current, event: "begin-drag", handLost: false };
      }
    } else {
      this.pinchFrames = 0;
      this.current = "Hover";
    }
    return { state: this.current, event: "none", handLost: false };
  }

  cancel(): GestureStateResult {
    const event =
      this.current === "Dragging"
        ? "cancel-drag"
        : this.current === "Orbiting"
          ? "end-orbit"
          : "none";
    this.current = "Cancelled";
    this.requiresFreshRelease = true;
    this.resetCounters();
    return { state: this.current, event, handLost: false };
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
    this.openPalmFrames = 0;
  }
}

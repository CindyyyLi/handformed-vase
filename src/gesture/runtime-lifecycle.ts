import { InferenceGate } from "./inference-gate";

export type MediaPipeLifecycleState =
  | "off"
  | "requesting"
  | "loading"
  | "ready"
  | "running"
  | "paused"
  | "stopping"
  | "error";

export type FrameSkipReason =
  | "stale-session"
  | "not-running"
  | "video-not-ready"
  | "invalid-frame-size"
  | "stale-video-frame"
  | "inference-busy";

export interface FrameReadiness {
  readyState: number;
  minimumReadyState: number;
  videoWidth: number;
  videoHeight: number;
  mediaTimeMs: number;
  nowMs: number;
}

export type FrameDecision =
  | { allowed: false; reason: FrameSkipReason }
  | { allowed: true; timestampMs: number };

export interface MediaPipeLifecycleSnapshot {
  sessionId: number;
  state: MediaPipeLifecycleState;
  loopActive: boolean;
  inferenceInFlight: boolean;
  consecutiveFailures: number;
  droppedFrames: number;
  lastTimestampMs: number;
  lastSkipReason: FrameSkipReason | null;
  lastError: string | null;
}

const MINIMUM_TIMESTAMP_STEP_MS = 0.001;

export class MediaPipeRuntimeLifecycle {
  private sessionId = 0;
  private state: MediaPipeLifecycleState = "off";
  private loopActive = false;
  private inferenceInFlight = false;
  private consecutiveFailures = 0;
  private droppedFrames = 0;
  private lastTimestampMs = -Infinity;
  private lastMediaTimeMs = -Infinity;
  private lastSkipReason: FrameSkipReason | null = null;
  private lastError: string | null = null;
  private readonly gate = new InferenceGate();

  constructor(private readonly maximumConsecutiveFailures = 3) {}

  beginSession(): number {
    this.sessionId += 1;
    this.state = "requesting";
    this.loopActive = false;
    this.inferenceInFlight = false;
    this.consecutiveFailures = 0;
    this.droppedFrames = 0;
    this.lastTimestampMs = -Infinity;
    this.lastMediaTimeMs = -Infinity;
    this.lastSkipReason = null;
    this.lastError = null;
    this.gate.reset();
    return this.sessionId;
  }

  isCurrent(sessionId: number): boolean {
    return sessionId === this.sessionId && this.state !== "stopping";
  }

  markLoading(sessionId: number): boolean {
    if (!this.isCurrent(sessionId)) return false;
    this.state = "loading";
    return true;
  }

  markReady(sessionId: number): boolean {
    if (!this.isCurrent(sessionId)) return false;
    this.state = "ready";
    return true;
  }

  startLoop(sessionId: number): boolean {
    if (
      !this.isCurrent(sessionId) ||
      this.state !== "ready" ||
      this.loopActive
    ) {
      return false;
    }
    this.loopActive = true;
    this.state = "running";
    return true;
  }

  pause(sessionId: number): boolean {
    if (!this.isCurrent(sessionId) || this.state !== "running") return false;
    this.gate.setPaused(true);
    this.state = "paused";
    return true;
  }

  resume(sessionId: number): boolean {
    if (!this.isCurrent(sessionId) || this.state !== "paused") return false;
    this.gate.setPaused(false);
    this.state = "running";
    return true;
  }

  prepareFrame(sessionId: number, frame: FrameReadiness): FrameDecision {
    if (!this.isCurrent(sessionId)) return this.skip("stale-session");
    if (this.state !== "running" || !this.loopActive) {
      return this.skip("not-running");
    }
    if (frame.readyState < frame.minimumReadyState) {
      return this.skip("video-not-ready");
    }
    if (frame.videoWidth <= 0 || frame.videoHeight <= 0) {
      return this.skip("invalid-frame-size");
    }
    if (
      !Number.isFinite(frame.mediaTimeMs) ||
      frame.mediaTimeMs <= this.lastMediaTimeMs
    ) {
      return this.skip("stale-video-frame");
    }
    if (!this.gate.begin()) return this.skip("inference-busy");

    this.inferenceInFlight = true;
    this.lastMediaTimeMs = frame.mediaTimeMs;
    this.lastTimestampMs = Math.max(
      frame.nowMs,
      this.lastTimestampMs + MINIMUM_TIMESTAMP_STEP_MS,
    );
    this.lastSkipReason = null;
    return { allowed: true, timestampMs: this.lastTimestampMs };
  }

  acceptResult(sessionId: number): boolean {
    return (
      this.isCurrent(sessionId) &&
      (this.state === "running" || this.state === "paused")
    );
  }

  completeFrame(sessionId: number): void {
    if (sessionId !== this.sessionId) return;
    this.inferenceInFlight = false;
    this.gate.complete();
  }

  recordSuccess(sessionId: number): boolean {
    if (!this.acceptResult(sessionId)) return false;
    this.consecutiveFailures = 0;
    this.lastError = null;
    return true;
  }

  recordFailure(sessionId: number, error: unknown): "stale" | "drop" | "fatal" {
    if (!this.isCurrent(sessionId)) return "stale";
    this.consecutiveFailures += 1;
    this.lastError =
      error instanceof Error
        ? error.message
        : "Unknown MediaPipe inference error";
    if (this.consecutiveFailures < this.maximumConsecutiveFailures) {
      return "drop";
    }
    this.state = "error";
    this.loopActive = false;
    return "fatal";
  }

  failInitialization(sessionId: number, error: unknown): boolean {
    if (!this.isCurrent(sessionId)) return false;
    this.lastError =
      error instanceof Error
        ? error.message
        : "MediaPipe initialization failed";
    this.state = "error";
    this.loopActive = false;
    return true;
  }

  stop(sessionId?: number, nextState: "off" | "error" = "off"): boolean {
    if (sessionId !== undefined && sessionId !== this.sessionId) return false;
    this.state = "stopping";
    this.loopActive = false;
    this.inferenceInFlight = false;
    this.gate.reset();
    this.sessionId += 1;
    this.state = nextState;
    return true;
  }

  snapshot(): MediaPipeLifecycleSnapshot {
    return {
      sessionId: this.sessionId,
      state: this.state,
      loopActive: this.loopActive,
      inferenceInFlight: this.inferenceInFlight,
      consecutiveFailures: this.consecutiveFailures,
      droppedFrames: this.droppedFrames,
      lastTimestampMs: Number.isFinite(this.lastTimestampMs)
        ? this.lastTimestampMs
        : 0,
      lastSkipReason: this.lastSkipReason,
      lastError: this.lastError,
    };
  }

  private skip(reason: FrameSkipReason): FrameDecision {
    this.lastSkipReason = reason;
    if (reason === "stale-video-frame" || reason === "inference-busy") {
      this.droppedFrames += 1;
    }
    return { allowed: false, reason };
  }
}

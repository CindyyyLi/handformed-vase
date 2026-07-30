export type GestureInferenceMode = "idle" | "worker" | "main-thread" | "failed";

export interface GestureLatencySnapshot {
  cameraToResultMs: number;
  inferenceMs: number;
  workerMessageMs: number;
  landmarkFilterMs: number;
  gestureStateMs: number;
  controllerToGeometryMs: number;
  geometryToRenderMs: number;
  totalMs: number;
  inferenceFps: number;
  renderFps: number;
  previewFps: number;
  inFlightFrames: number;
  droppedFrames: number;
  queuedFrames: number;
  activeRenderLoops: number;
  inferenceMode: GestureInferenceMode;
}

interface FrameTrace {
  capturedAt: number;
  queuedAt: number;
  inferenceStartedAt?: number;
  inferenceCompletedAt?: number;
  resultReceivedAt?: number;
  landmarkFilterStartedAt?: number;
  landmarkFilterCompletedAt?: number;
  gestureStateUpdatedAt?: number;
  previewIssuedAt?: number;
  geometryCompletedAt?: number;
  renderedAt?: number;
}

const EMPTY_SNAPSHOT: GestureLatencySnapshot = {
  cameraToResultMs: 0,
  inferenceMs: 0,
  workerMessageMs: 0,
  landmarkFilterMs: 0,
  gestureStateMs: 0,
  controllerToGeometryMs: 0,
  geometryToRenderMs: 0,
  totalMs: 0,
  inferenceFps: 0,
  renderFps: 0,
  previewFps: 0,
  inFlightFrames: 0,
  droppedFrames: 0,
  queuedFrames: 0,
  activeRenderLoops: 0,
  inferenceMode: "idle",
};

const RATE_WINDOW_MS = 1_000;
export const LATENCY_PANEL_UPDATE_MS = 500;

function average(previous: number, next: number): number {
  if (!Number.isFinite(next) || next < 0) return previous;
  return previous === 0 ? next : previous * 0.78 + next * 0.22;
}

function recentRate(events: number[], now: number): number {
  while (events.length > 0 && now - events[0] > RATE_WINDOW_MS) events.shift();
  return events.length;
}

/**
 * A mutable, low-overhead performance trace shared by the camera, controller,
 * geometry generator, and renderer. React reads it only twice per second.
 */
export class GestureLatencyMonitor {
  private readonly frames = new Map<number, FrameTrace>();
  private latestFrameId: number | null = null;
  private latestPreviewFrameId: number | null = null;
  private readonly inferenceEvents: number[] = [];
  private readonly renderEvents: number[] = [];
  private readonly previewEvents: number[] = [];
  private values: GestureLatencySnapshot = { ...EMPTY_SNAPSHOT };

  beginFrame(frameId: number, capturedAt: number): void {
    this.latestFrameId = frameId;
    this.frames.set(frameId, { capturedAt, queuedAt: capturedAt });
    this.trimFrames();
  }

  markInferenceQueued(frameId: number, queuedAt: number): void {
    const trace = this.frames.get(frameId);
    if (trace) trace.queuedAt = queuedAt;
  }

  markInferenceStarted(frameId: number, startedAt: number): void {
    const trace = this.frames.get(frameId);
    if (trace) trace.inferenceStartedAt = startedAt;
  }

  markInferenceCompleted(frameId: number, completedAt: number): void {
    const trace = this.frames.get(frameId);
    if (!trace) return;
    trace.inferenceCompletedAt = completedAt;
    if (trace.inferenceStartedAt !== undefined) {
      this.values.inferenceMs = average(
        this.values.inferenceMs,
        completedAt - trace.inferenceStartedAt,
      );
    }
  }

  markResultReceived(frameId: number, receivedAt: number): void {
    const trace = this.frames.get(frameId);
    if (!trace) return;
    trace.resultReceivedAt = receivedAt;
    trace.landmarkFilterStartedAt = receivedAt;
    this.values.cameraToResultMs = average(
      this.values.cameraToResultMs,
      receivedAt - trace.capturedAt,
    );
    const inferenceDuration =
      trace.inferenceStartedAt !== undefined &&
      trace.inferenceCompletedAt !== undefined
        ? trace.inferenceCompletedAt - trace.inferenceStartedAt
        : 0;
    this.values.workerMessageMs = average(
      this.values.workerMessageMs,
      Math.max(0, receivedAt - trace.queuedAt - inferenceDuration),
    );
    this.inferenceEvents.push(receivedAt);
  }

  markLandmarksFiltered(frameId: number, completedAt: number): void {
    const trace = this.frames.get(frameId);
    if (!trace) return;
    trace.landmarkFilterCompletedAt = completedAt;
    this.values.landmarkFilterMs = average(
      this.values.landmarkFilterMs,
      completedAt - (trace.landmarkFilterStartedAt ?? completedAt),
    );
  }

  markGestureStateUpdated(frameId: number, completedAt: number): void {
    const trace = this.frames.get(frameId);
    if (!trace) return;
    trace.gestureStateUpdatedAt = completedAt;
    this.values.gestureStateMs = average(
      this.values.gestureStateMs,
      completedAt - (trace.landmarkFilterCompletedAt ?? completedAt),
    );
  }

  markPreviewIssued(at: number): void {
    const frameId = this.latestFrameId;
    if (frameId === null) return;
    const trace = this.frames.get(frameId);
    if (!trace) return;
    trace.previewIssuedAt = at;
    this.latestPreviewFrameId = frameId;
    this.previewEvents.push(at);
  }

  markGeometryCompleted(at: number): void {
    const frameId = this.latestPreviewFrameId;
    if (frameId === null) return;
    const trace = this.frames.get(frameId);
    if (!trace?.previewIssuedAt) return;
    trace.geometryCompletedAt = at;
    this.values.controllerToGeometryMs = average(
      this.values.controllerToGeometryMs,
      at - trace.previewIssuedAt,
    );
  }

  markRendered(at: number): void {
    this.renderEvents.push(at);
    const frameId = this.latestPreviewFrameId;
    if (frameId === null) return;
    const trace = this.frames.get(frameId);
    if (!trace?.geometryCompletedAt || trace.renderedAt) return;
    trace.renderedAt = at;
    this.values.geometryToRenderMs = average(
      this.values.geometryToRenderMs,
      at - trace.geometryCompletedAt,
    );
    this.values.totalMs = average(this.values.totalMs, at - trace.capturedAt);
  }

  updateRuntime(
    update: Partial<
      Pick<
        GestureLatencySnapshot,
        | "inFlightFrames"
        | "droppedFrames"
        | "queuedFrames"
        | "activeRenderLoops"
        | "inferenceMode"
      >
    >,
  ): void {
    this.values = { ...this.values, ...update };
  }

  snapshot(now = performance.now()): GestureLatencySnapshot {
    return {
      ...this.values,
      inferenceFps: recentRate(this.inferenceEvents, now),
      renderFps: recentRate(this.renderEvents, now),
      previewFps: recentRate(this.previewEvents, now),
    };
  }

  reset(): void {
    this.frames.clear();
    this.inferenceEvents.length = 0;
    this.renderEvents.length = 0;
    this.previewEvents.length = 0;
    this.latestFrameId = null;
    this.latestPreviewFrameId = null;
    this.values = { ...EMPTY_SNAPSHOT };
  }

  private trimFrames(): void {
    while (this.frames.size > 24) {
      const first = this.frames.keys().next().value as number | undefined;
      if (first === undefined) return;
      this.frames.delete(first);
    }
  }
}

export const gestureLatencyMonitor = new GestureLatencyMonitor();

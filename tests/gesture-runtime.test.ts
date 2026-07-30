import { MediaPipeRuntimeLifecycle } from "@/gesture/runtime-lifecycle";
import { describe, expect, it } from "vitest";

const readyFrame = (
  update: Partial<
    Parameters<MediaPipeRuntimeLifecycle["prepareFrame"]>[1]
  > = {},
) => ({
  readyState: 2,
  minimumReadyState: 2,
  videoWidth: 640,
  videoHeight: 480,
  mediaTimeMs: 1_000,
  nowMs: 2_000,
  ...update,
});

function runningRuntime(maximumFailures = 3) {
  const runtime = new MediaPipeRuntimeLifecycle(maximumFailures);
  const sessionId = runtime.beginSession();
  runtime.markLoading(sessionId);
  runtime.markReady(sessionId);
  runtime.startLoop(sessionId);
  return { runtime, sessionId };
}

describe("Version 6.1 MediaPipe lifecycle", () => {
  it("starts only one inference loop per session", () => {
    const runtime = new MediaPipeRuntimeLifecycle();
    const sessionId = runtime.beginSession();
    runtime.markReady(sessionId);
    expect(runtime.startLoop(sessionId)).toBe(true);
    expect(runtime.startLoop(sessionId)).toBe(false);
    expect(runtime.snapshot().loopActive).toBe(true);
  });

  it("does not infer before task and video readiness", () => {
    const runtime = new MediaPipeRuntimeLifecycle();
    const sessionId = runtime.beginSession();
    expect(runtime.prepareFrame(sessionId, readyFrame())).toEqual({
      allowed: false,
      reason: "not-running",
    });
    runtime.markReady(sessionId);
    runtime.startLoop(sessionId);
    expect(
      runtime.prepareFrame(sessionId, readyFrame({ readyState: 1 })),
    ).toEqual({ allowed: false, reason: "video-not-ready" });
    expect(
      runtime.prepareFrame(sessionId, readyFrame({ videoWidth: 0 })),
    ).toEqual({ allowed: false, reason: "invalid-frame-size" });
  });

  it("drops repeated video frames and produces monotonic timestamps", () => {
    const { runtime, sessionId } = runningRuntime();
    const first = runtime.prepareFrame(sessionId, readyFrame());
    expect(first).toEqual({ allowed: true, timestampMs: 2_000 });
    runtime.completeFrame(sessionId);
    expect(runtime.prepareFrame(sessionId, readyFrame())).toEqual({
      allowed: false,
      reason: "stale-video-frame",
    });
    const second = runtime.prepareFrame(
      sessionId,
      readyFrame({ mediaTimeMs: 1_016, nowMs: 1_999 }),
    );
    expect(second.allowed && second.timestampMs).toBeGreaterThan(2_000);
  });

  it("ignores stale session frames and results", () => {
    const { runtime, sessionId } = runningRuntime();
    runtime.stop(sessionId);
    const nextSession = runtime.beginSession();
    expect(runtime.prepareFrame(sessionId, readyFrame())).toEqual({
      allowed: false,
      reason: "stale-session",
    });
    expect(runtime.acceptResult(sessionId)).toBe(false);
    expect(nextSession).not.toBe(sessionId);
  });

  it("cancels inference before disposal and rejects late completion", () => {
    const { runtime, sessionId } = runningRuntime();
    expect(runtime.prepareFrame(sessionId, readyFrame()).allowed).toBe(true);
    expect(runtime.snapshot().inferenceInFlight).toBe(true);
    runtime.stop(sessionId);
    runtime.completeFrame(sessionId);
    expect(runtime.snapshot()).toMatchObject({
      state: "off",
      inferenceInFlight: false,
      loopActive: false,
    });
  });

  it("rapid off and on cannot invoke the disposed session", () => {
    const first = runningRuntime();
    first.runtime.stop(first.sessionId);
    const nextSession = first.runtime.beginSession();
    first.runtime.markReady(nextSession);
    first.runtime.startLoop(nextSession);
    expect(
      first.runtime.prepareFrame(first.sessionId, readyFrame()).allowed,
    ).toBe(false);
    expect(first.runtime.prepareFrame(nextSession, readyFrame()).allowed).toBe(
      true,
    );
  });

  it("Strict Mode-style duplicate initialization cannot duplicate the loop", () => {
    const runtime = new MediaPipeRuntimeLifecycle();
    const abandoned = runtime.beginSession();
    const current = runtime.beginSession();
    expect(runtime.markReady(abandoned)).toBe(false);
    expect(runtime.startLoop(abandoned)).toBe(false);
    expect(runtime.markReady(current)).toBe(true);
    expect(runtime.startLoop(current)).toBe(true);
  });

  it("drops an isolated failed frame and recovers on success", () => {
    const { runtime, sessionId } = runningRuntime();
    expect(runtime.recordFailure(sessionId, new Error("bad frame"))).toBe(
      "drop",
    );
    expect(runtime.recordSuccess(sessionId)).toBe(true);
    expect(runtime.snapshot()).toMatchObject({
      state: "running",
      consecutiveFailures: 0,
      lastError: null,
    });
  });

  it("transitions repeated inference failures to a recoverable error", () => {
    const { runtime, sessionId } = runningRuntime(2);
    expect(runtime.recordFailure(sessionId, new Error("first"))).toBe("drop");
    expect(runtime.recordFailure(sessionId, new Error("second"))).toBe("fatal");
    expect(runtime.snapshot()).toMatchObject({
      state: "error",
      loopActive: false,
      consecutiveFailures: 2,
      lastError: "second",
    });
  });

  it("Retry starts a clean session after an initialization failure", () => {
    const runtime = new MediaPipeRuntimeLifecycle();
    const failed = runtime.beginSession();
    expect(runtime.failInitialization(failed, new Error("model load"))).toBe(
      true,
    );
    const retry = runtime.beginSession();
    expect(retry).not.toBe(failed);
    expect(runtime.snapshot()).toMatchObject({
      sessionId: retry,
      state: "requesting",
      consecutiveFailures: 0,
      lastError: null,
    });
  });
});

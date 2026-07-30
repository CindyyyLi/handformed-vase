import { readFileSync } from "node:fs";
import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { CursorFilter } from "@/gesture/filter";
import {
  GestureLatencyMonitor,
  LATENCY_PANEL_UPDATE_MS,
} from "@/gesture/latency-monitor";
import { PreviewFrameCoalescer } from "@/input/preview-coalescer";
import { PreviewDesignStore } from "@/input/preview-design-store";
import {
  basePreviewSilhouette,
  shouldRenderBasePreviews,
} from "@/render/base-previews";
import { describe, expect, it, vi } from "vitest";

describe("gesture latency pipeline", () => {
  it("keeps only the newest modeling update and emits once per animation frame", () => {
    let scheduled: FrameRequestCallback | null = null;
    const emit = vi.fn();
    const coalescer = new PreviewFrameCoalescer(emit, {
      request(callback) {
        scheduled = callback;
        return 1;
      },
      cancel() {
        scheduled = null;
      },
    });
    coalescer.schedule("old");
    coalescer.schedule("newest");
    expect(coalescer.queuedUpdates).toBe(1);
    expect(emit).not.toHaveBeenCalled();
    const callback = scheduled as FrameRequestCallback | null;
    expect(callback).not.toBeNull();
    callback?.(16);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith("newest");
  });

  it("measures the complete result-to-render path without React subscriptions", () => {
    const monitor = new GestureLatencyMonitor();
    monitor.beginFrame(7, 100);
    monitor.markInferenceQueued(7, 102);
    monitor.markInferenceStarted(7, 104);
    monitor.markInferenceCompleted(7, 124);
    monitor.markResultReceived(7, 128);
    monitor.markLandmarksFiltered(7, 130);
    monitor.markPreviewIssued(132);
    monitor.markGestureStateUpdated(7, 133);
    monitor.markGeometryCompleted(138);
    monitor.markRendered(145);
    const snapshot = monitor.snapshot(145);
    expect(snapshot).toMatchObject({
      cameraToResultMs: 28,
      inferenceMs: 20,
      workerMessageMs: 6,
      landmarkFilterMs: 2,
      gestureStateMs: 3,
      controllerToGeometryMs: 6,
      geometryToRenderMs: 7,
      totalMs: 45,
    });
    expect(LATENCY_PANEL_UPDATE_MS).toBeGreaterThanOrEqual(400);
  });

  it("stops hidden or collapsed Base previews", () => {
    expect(
      shouldRenderBasePreviews({
        documentVisible: false,
        intersecting: true,
        collapsed: false,
      }),
    ).toBe(false);
    expect(
      shouldRenderBasePreviews({
        documentVisible: true,
        intersecting: true,
        collapsed: true,
      }),
    ).toBe(false);
    expect(
      shouldRenderBasePreviews({
        documentVisible: true,
        intersecting: true,
        collapsed: false,
      }),
    ).toBe(true);
  });

  it("switches to a responsive velocity-aware filter after acquisition", () => {
    const filter = new CursorFilter();
    expect(filter.filter({ x: 0, y: 0 }, 0)).toEqual({ x: 0, y: 0 });
    const hover = filter.filter({ x: 1, y: 1 }, 16);
    expect(hover.x).toBeLessThan(1);
    expect(filter.filter({ x: 1, y: 1 }, 32, true)).toEqual({ x: 1, y: 1 });
  });

  it("publishes preview commands outside the editor React state and resets cleanly", () => {
    const committed = createDefaultVaseDesign();
    const store = new PreviewDesignStore(committed);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.publishCommand({
      type: "SET_DIMENSIONS",
      dimensions: { height: 240 },
    });
    expect(store.getSnapshot().height).toBe(240);
    expect(store.getSnapshot()).not.toBe(committed);
    expect(listener).toHaveBeenCalledTimes(1);
    store.reset();
    expect(store.getSnapshot()).toBe(committed);
    unsubscribe();
  });

  it("projects both live thumbnails from the shared deterministic mesh", () => {
    const round = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    const stretched = applyDesignCommand(round, {
      type: "SET_BASE_PROPORTIONS",
      scaleX: 1.3,
      scaleZ: 0.8,
    });
    const roundMesh = generateVaseMesh(round, {
      radialSegments: 24,
      heightSegments: 12,
    });
    const stretchedMesh = generateVaseMesh(stretched, {
      radialSegments: 24,
      heightSegments: 12,
    });
    expect(basePreviewSilhouette(roundMesh, "front")).toMatch(/^M /);
    expect(basePreviewSilhouette(stretchedMesh, "front")).not.toBe(
      basePreviewSilhouette(roundMesh, "front"),
    );
    expect(basePreviewSilhouette(stretchedMesh, "side")).not.toBe(
      basePreviewSilhouette(stretchedMesh, "front"),
    );
  });
});

describe("camera and rendering performance contracts", () => {
  it("runs MediaPipe in one transferable-frame worker with a main-thread fallback", () => {
    const gestureMode = readFileSync(
      new URL("../src/components/studio/GestureMode.tsx", import.meta.url),
      "utf8",
    );
    const worker = readFileSync(
      new URL("../src/workers/hand-landmarker.worker.ts", import.meta.url),
      "utf8",
    );
    expect(gestureMode).toContain("createImageBitmap(video)");
    expect(gestureMode).toContain("lifecycleRef.current.prepareFrame");
    expect(gestureMode).toContain("worker.postMessage");
    expect(worker).toContain("bitmap.close()");
    expect(worker).toContain("message.sessionId !== activeSessionId");
  });

  it("shares one mesh generation across the main, Front, and Side views", () => {
    const viewport = readFileSync(
      new URL("../src/components/studio/VaseViewport.tsx", import.meta.url),
      "utf8",
    );
    expect(viewport.match(/generateVaseMesh\(design/g)).toHaveLength(1);
    expect(viewport).toContain("basePreviewSilhouette");
    expect(viewport).toContain("BASE_PREVIEW_INTERVAL_MS");
  });

  it("unmounts closed tutorial animations and provides compact camera recovery", () => {
    const tutorial = readFileSync(
      new URL("../src/components/studio/BaseClayTutorial.tsx", import.meta.url),
      "utf8",
    );
    const gestureMode = readFileSync(
      new URL("../src/components/studio/GestureMode.tsx", import.meta.url),
      "utf8",
    );
    expect(tutorial).toContain("if (!active || !open) return null");
    expect(gestureMode).toContain("Retry Camera");
    expect(gestureMode).toContain("Choose Camera");
    expect(gestureMode).toContain("Continue Without Camera");
    expect(gestureMode).toContain('stopResources("Camera Error")');
  });
});

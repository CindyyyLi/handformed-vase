/// <reference lib="webworker" />

import { compactHandLandmarkerResult } from "../gesture/mediapipe-result";
import type {
  HandLandmarkerWorkerRequest,
  HandLandmarkerWorkerResponse,
} from "../gesture/mediapipe-worker-protocol";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

let handLandmarker: HandLandmarker | null = null;
let activeSessionId = 0;

function respond(message: HandLandmarkerWorkerResponse): void {
  self.postMessage(message);
}

self.onmessage = async (event: MessageEvent<HandLandmarkerWorkerRequest>) => {
  const message = event.data;
  if (message.type === "initialize") {
    activeSessionId = message.sessionId;
    try {
      handLandmarker?.close();
      const fileset = await FilesetResolver.forVisionTasks(message.wasmRoot);
      const next = await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: message.modelPath, delegate: "CPU" },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: message.minimumConfidence,
        minHandPresenceConfidence: 0.52,
        minTrackingConfidence: 0.5,
      });
      if (activeSessionId !== message.sessionId) {
        next.close();
        return;
      }
      handLandmarker = next;
      respond({ type: "ready", sessionId: message.sessionId });
    } catch (error) {
      respond({
        type: "initialization-error",
        sessionId: message.sessionId,
        message:
          error instanceof Error
            ? error.message
            : "Worker initialization failed",
      });
    }
    return;
  }

  const bitmap = message.bitmap;
  try {
    if (message.sessionId !== activeSessionId || !handLandmarker) return;
    const inferenceStartedAt = performance.now();
    const result = handLandmarker.detectForVideo(bitmap, message.timestampMs);
    const inferenceCompletedAt = performance.now();
    respond({
      type: "result",
      sessionId: message.sessionId,
      frameId: message.frameId,
      inferenceStartedAt,
      inferenceCompletedAt,
      hands: compactHandLandmarkerResult(result),
    });
  } catch (error) {
    respond({
      type: "frame-error",
      sessionId: message.sessionId,
      frameId: message.frameId,
      message:
        error instanceof Error ? error.message : "Worker inference failed",
    });
  } finally {
    bitmap.close();
  }
};

export {};

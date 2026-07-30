import type { DetectedHand } from "./types";

export type HandLandmarkerWorkerRequest =
  | {
      type: "initialize";
      sessionId: number;
      wasmRoot: string;
      modelPath: string;
      minimumConfidence: number;
    }
  | {
      type: "frame";
      sessionId: number;
      frameId: number;
      timestampMs: number;
      bitmap: ImageBitmap;
    };

export type HandLandmarkerWorkerResponse =
  | { type: "ready"; sessionId: number }
  | {
      type: "initialization-error";
      sessionId: number;
      message: string;
    }
  | {
      type: "result";
      sessionId: number;
      frameId: number;
      inferenceStartedAt: number;
      inferenceCompletedAt: number;
      hands: DetectedHand[];
    }
  | {
      type: "frame-error";
      sessionId: number;
      frameId: number;
      message: string;
    };

export type Handedness = "Left" | "Right";

export interface GestureLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface DetectedHand {
  landmarks: GestureLandmark[];
  worldLandmarks: GestureLandmark[];
  handedness: Handedness;
  handednessScore: number;
}

export interface TrackedHand extends DetectedHand {
  trackingId: string;
  lastSeenAt: number;
}

export interface ReachBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface GestureCalibration {
  version: 1;
  completed: boolean;
  primaryHand: Handedness | null;
  palmSize: number;
  pinchEngageRatio: number;
  pinchReleaseRatio: number;
  reach: ReachBounds;
  cameraDeviceId: string | null;
  previewCollapsed: boolean;
  updatedAt: number;
}

export type GestureCameraStatus =
  | "Off"
  | "Requesting Permission"
  | "Loading Model"
  | "Calibrating"
  | "Ready"
  | "Hand Lost"
  | "Paused"
  | "Camera Error"
  | "Unsupported";

export type GestureInteractionState =
  | "Idle"
  | "Hover"
  | "Armed"
  | "Dragging"
  | "Released"
  | "Lost"
  | "Cancelled"
  | "Orbiting"
  | "Leaning";

export interface GestureCursor {
  trackingId: string;
  handedness: Handedness;
  normalizedX: number;
  normalizedY: number;
  clientX: number;
  clientY: number;
  state: GestureInteractionState;
  visible: boolean;
}

export interface GesturePerformance {
  detectionFps: number;
  inferenceMs: number;
  droppedFrames: number;
  workerStatus: "idle" | "loading" | "worker" | "main-thread" | "failed";
}

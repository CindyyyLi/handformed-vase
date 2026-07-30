export const GESTURE_CONFIG = {
  cameraWidth: 640,
  cameraHeight: 480,
  cameraFrameRate: 24,
  workerInferenceFps: 24,
  mainThreadInferenceFps: 15,
  minimumMainThreadInferenceFps: 10,
  slowMainThreadFrameMs: 64,
  minimumConfidence: 0.55,
  pinchEngageRatio: 0.3,
  pinchReleaseRatio: 0.44,
  stablePinchFrames: 3,
  stableReleaseFrames: 2,
  openPalmDwellMs: 400,
  briefLossMs: 150,
  handLostMs: 420,
  cancelDragAfterLossMs: 900,
  identityRetentionMs: 1_100,
  identityMaximumDistance: 0.34,
  orbitDeadZone: 0.012,
  orbitRadiansPerNormalizedUnit: 2.25,
  cursorSnapRadiusPx: 28,
} as const;

export const MEDIAPIPE_ASSETS = {
  packageVersion: "0.10.35",
  wasmRoot: "/mediapipe/wasm",
  modelPath: "/mediapipe/models/hand_landmarker.task",
  modelSource:
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
} as const;

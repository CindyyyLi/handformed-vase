# Version 6 Gesture Mode

Gesture Mode is an optional, client-only input adapter for the existing
parametric editor. It does not add geometry fields to `VaseDesign`, mutate mesh
vertices, or attach camera data to orders.

## MediaPipe assets

- Package: `@mediapipe/tasks-vision` `0.10.35` (exactly pinned in
  `package.json` and `package-lock.json`).
- Task: MediaPipe Hand Landmarker in `VIDEO` mode with `numHands: 2`.
- Model:
  `public/mediapipe/models/hand_landmarker.task`.
- Official model source:
  `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`.
- Model SHA-256:
  `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
- WASM loaders and binaries:
  `public/mediapipe/wasm/`, copied without renaming from the pinned NPM package.

The browser loads the model and WASM from the application origin. There is no
unversioned CDN or external runtime script.

## Measured main-thread fallback

MediaPipe Tasks Vision `0.10.35` cannot initialize reliably inside a module Web
Worker. The browser build fails with `ModuleFactory not set`; the upstream
project tracks the same worker incompatibility in
`google-ai-edge/mediapipe#5257`. Version 6 therefore uses the brief's explicit
fallback instead of presenting a non-working worker path as supported.

The pinned package is dynamically loaded on the client and runs synchronous
`detectForVideo` calls against the camera video. Calls are capped at 12 FPS and
automatically reduced to 8 FPS when a measured inference takes 72 ms or longer.
An inference gate guarantees that no second frame is queued while a call is in
progress. The Three.js render loop remains independent, although an individual
synchronous inference can briefly occupy the main thread; measured inference
time and runtime status are visible in the development debug panel.

Inference pauses while the page is hidden. Disabling Gesture Mode, closing the
preview, an unrecoverable error, or unmounting the Studio stops every media
track, disposes the task, terminates the worker, cancels any gesture preview,
and clears landmark state.

## Interaction architecture

`createInteractionController` is the shared typed lifecycle:

1. `beginInteraction`
2. `updateInteraction`
3. `commitInteraction`
4. `cancelInteraction`

It accepts `pointer`, `touch`, and `gesture` sources and permits only one owner
at a time. Pointer and gesture drags call the same Body Profile and Rim mapping
functions. Live frames only update one preview command; release dispatches that
final command once. Cancellation clears the preview, while camera-only Orbit
sessions never dispatch a design command.

The first Version 6 release intentionally allows one modeling gesture at a
time. The one exception is uniform Rim Resize, where two stable Pinches form
one session with a captured baseline distance. Releasing either hand commits
the current scale; tracking-loss cancellation restores the pre-gesture design.

## Calibration and local preferences

Non-sensitive preferences use
`handformed:gesture-calibration:v1` in `localStorage`. They include:

- primary hand;
- normalized palm size;
- Pinch engage/release thresholds;
- comfortable mirrored reach bounds;
- selected camera device ID;
- collapsed-preview preference.

Calibration is not part of `VaseDesign`, checkout data, or order metadata.
Frames, landmark sequences, and biometric recordings are never persisted.

## Privacy and deployment

Camera frames are processed locally and are not recorded or uploaded. Camera
access requires HTTPS in production; supported localhost origins work during
development. A restrictive deployment CSP should retain these same-origin
paths:

```text
default-src 'self';
media-src 'self' blob:;
connect-src 'self';
```

If a deployment already permits commerce providers, add these directives
without removing the existing Stripe/Supabase/Resend allowances.

## Browser support and replay

Desktop Chromium and Safari are the primary targets. The browser must provide
`getUserMedia`, WebAssembly, and a secure context. Mobile remains experimental
and always retains the standard touch editor.

Development builds expose landmark replay for deterministic browser QA without
claiming physical-camera coverage. Replay can exercise Pinch/Drag and Open Palm
Orbit, but permission prompts, lighting, camera contention, device switching,
and real two-hand identity still require physical-camera testing.

# Version 6.1 Hand Shaping

Hand Shaping is an optional, client-only input adapter for the existing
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

## Worker-first inference and measured fallback

Version 6.1 first initializes MediaPipe Tasks Vision `0.10.35` in a module Web
Worker and sends transferable `ImageBitmap` frames at up to 24 FPS. Browsers
that cannot initialize MediaPipe in the worker terminate that worker and load
the same pinned package on the client as a guarded fallback. Main-thread
`detectForVideo` calls start at 15 FPS and reduce toward 10 FPS when measured
inference exceeds 64 ms.

Both paths use an explicit session generation, one animation loop, one
in-flight call, positive video dimensions, newly advanced video time, and
monotonic MediaPipe timestamps. Stale results from stopped or superseded
sessions are ignored. Busy or stale frames are dropped rather than queued. An
isolated frame failure is dropped; three consecutive frame failures stop
tracking in a compact recoverable error with **Retry Camera**. The Three.js
render loop remains independent, although a fallback inference can briefly
occupy the main thread. Measured inference time, frame counts, and lifecycle
diagnostics are available only in development builds.

Inference pauses while the page is hidden. Turning Hand Shaping off, closing the
preview, an unrecoverable error, or unmounting the Studio first invalidates the
session, then cancels its frame loop, disposes the task, stops every media
track, cancels any gesture preview, and clears landmark state.

## Interaction architecture

`createInteractionController` is the shared typed lifecycle:

1. `beginInteraction`
2. `updateInteraction`
3. `commitInteraction`
4. `cancelInteraction`

It accepts `pointer`, `touch`, and `gesture` sources and permits only one owner
at a time. A projected-control registry supplies the same visible Base, Body
Profile, Transform, Rim, and View Cube targets to pointer/touch and Pinch hit
testing. Body Profile targets are projected from the deterministic 3D
silhouette into CSS client coordinates after camera, resize, and geometry
changes. Eligible gaps are registered as sampled screen-space silhouette
segments, so their nearest projection supplies an exact normalized height and
profile value rather than a fixed midpoint. Live frames only update one preview command; release
dispatches that final command once. Cancellation clears the preview, while
camera-only Orbit and View Cube sessions never dispatch a design command.

Base automatically enters Top View. Custom contour points and eligible gap
targets edit the fixed angular-sector model directly over the vase, while the
precision panel remains available. A gap reveals `+` only while hovered and
arms after 320 ms; one Pinch creates and drags the point in one command. Shape
profile points and gap targets follow the visible vase silhouette. Twist,
Lean, and Taper expose only the selected direct handle. Open Palm can drive
Lean only while the Lean tool is active, Orbit is off, and the filtered palm
center remains inside the projected vase region for 400 ms. `PALM LEAN READY`
marks the captured neutral baseline. Closing the hand commits a valid change;
loss or tool/view changes cancel it. Explicit Orbit Mode always owns Open Palm.

Modeling gesture motion is start-relative in CSS pixels and never uses
landmark Z or `devicePixelRatio`. A 6 px dead zone precedes gesture-only gains
of 0.25 (Low), 0.45 (Medium), and 0.70 (High), followed by tool multipliers and
a 12 px maximum effective cursor step per video frame. Pointer sensitivity is
unchanged.

Target acquisition also stays in CSS pixels: projected points/handles use a
30–32 px gesture radius and 24 px pointer radius; profile segments use 24 px
for gestures and 18 px for pointers. Strong magnetic easing begins within
12–14 px. Existing points have priority over insert segments, and an acquired
target remains locked through a 10 px release-hysteresis band. Magnetic cursor
display never emits a geometry command before Pinch.

The first Version 6 release intentionally allows one modeling gesture at a
time. The one exception is uniform Rim Resize, where two stable Pinches form
one session with a captured baseline distance. Releasing either hand commits
the current scale; tracking-loss cancellation restores the pre-gesture design.

## Unified Base Freeform Hand Shaping

Base → Freeform → Top View automatically enables one gesture vocabulary. There
is no user-facing Clay/Precision selector: index dwell, immediate Pinch on an
existing handle, C-shape Squeeze, Pinch-and-Pull, and Two-Hand Shape are routed
from the current pose and target. Once Armed, a semantic gesture lock prevents
the action from switching type before commit or cancellation.

Dwell Touch maps the filtered index fingertip through the same mirrored
viewport result used by hit testing and the virtual hand. Point dwell is
550/800/1100 ms for Fast/Normal/Deliberate. Jitter inside 12 CSS px is tolerated; leaving 22 CSS px
cancels acquisition. Completion captures one design snapshot and owner. A
stable 200 ms index curl commits; one uncertain frame does not. An empty-edge
dwell creates and immediately moves one point through a single pending
`ADD_CROSS_SECTION_POINT`, so creation plus motion is one Undo entry.

Local Squeeze uses thumb and index independently. The normalized aperture is
thumb/index distance divided by palm size. A stable open C shape within 64 CSS
px of the outline dwells for 320 ms, capturing contact angle, pair orientation,
baseline gap, falloff, and the original design. Compression is
`(baselineGap - currentGap) / baselineGap`, clamped to 0–1 and passed through a
material-dependent power curve. Every preview is regenerated from the captured
design, and the largest valid compression is retained. Reopening to 92% of the
baseline commits once. Pair-orientation drift beyond 0.48 radians, unsafe tool
changes, or tracking loss cancels.

A closed Pinch near the outline is deterministically classified as Pull before
Squeeze can arm. After 120 ms it sticks to the outline; outward radial motion
deforms a cosine-falloff arc, while tangential motion moves that arc's center.
The classifier remains locked until a stable release. It never switches to
Squeeze in the same interaction.

Two-Hand Shape requires two stable, confident Open Palms on opposing outline
regions for 320 ms. It captures both stable IDs, the original design,
hand-to-hand axis, baseline angle, and baseline distance, then maps the distance
ratio to an anisotropic polar scale. A restrained perpendicular compensation
suggests approximate clay area conservation. Distance and angle dead zones
remove jitter; meaningful axis rotation rotates the Base rather than the
camera. A tracked hand deliberately curling or leaving contact commits exactly
one command; loss of tracking cancels after the shared safe timeout and restores
the captured design preview.

Soft, Balanced, and Firm responses change maximum deformation, nonlinear
response, falloff width, and perpendicular compensation without exposing raw
sensitivity numbers. The viewport hand can be Full Hand, Fingertips, or Hidden.
It is a pointer-transparent fixed overlay made from translucent
palm and finger primitives, supports two hands, fades with confidence, and
uses the interaction's filtered fingertip coordinates for active contact.
Neither frames nor landmarks are persisted.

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
The first-entry input choice is stored separately under
`handformed:studio-input-choice:v1`. Choosing gestures opens the privacy step;
it does not request camera permission until the user explicitly continues.
Gesture Sensitivity is stored under `handformed:gesture-sensitivity:v1`;
Medium is the default. Base Hand Shaping stores Clay response, Virtual hand,
and Touch hold time separately under
`handformed:hand-shaping-preferences:v1`; defaults are Balanced, Full Hand, and
Normal.

Contextual tutorial completion is stored separately under
`handformed:gesture-context-onboarding:v2`. Base, Body Profile, Local Detail,
each Rim and Transform subtool, and Orbit show one compact tip when gestures
are active and no edit owns the interaction controller. The Studio header and
persistent **Hand Shaping** control open a replay library; its reset removes
only tutorial keys, never the input choice, calibration, sensitivity, or saved
vase. Animations honor reduced-motion preferences.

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
claiming physical-camera coverage. Replay can exercise Pinch/Drag, Open Palm
Orbit, and Palm Lean arming/commit, but permission prompts, lighting, camera
contention, device switching, comfortable gain, palm-region alignment, and
real two-hand identity still require physical-camera testing.

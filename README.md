# Handformed

Handformed is a desktop-first parametric studio for designing expressive,
3D-printable vases. Phase 2 provides a complete mouse-based workflow while
keeping the editor ready for a future gesture adapter.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), then choose **Start
designing**.

## Studio workflow

The editor follows one continuous flow while keeping the Three.js viewport and
camera mounted:

`Base → Shape → Transform → Surface → Finish → Review`

- **Base** separates the round, rotationally symmetric Wheel experience from
  Freeform Round, Oval, and printable Square starting sections.
- **Shape** provides Band editing in both modes and a 16-sector parametric Point
  tool in Freeform. Orbit is an explicit, non-editing interaction mode.
- **Transform** applies height-dependent Twist, Lean, and Taper without rewriting
  source mesh vertices.
- **Surface** changes actual printable resolution and adds deterministic ribs or
  waves to both the viewport and exported STL.
- **Finish** generates connected rim and stable base profiles, then previews six
  translucent PLA tints with a separate visual layer-line treatment.
- **Review** provides a rotating preview, production dimensions, a complete
  design summary, current warnings, local save, and STL export.

Print validation remains visible throughout the workflow. Every committed
design edit is serializable, undoable, persisted locally, regenerated, and
revalidated.

## Quality checks

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

## Architecture

- `src/domain` — versioned Zod schema, Phase 1 migration, and default
  `VaseDesign`
- `src/geometry` — framework-independent sampling and deterministic closed mesh
  generation
- `src/editor` — serializable command reducer plus bounded undo/redo history
- `src/validation` — customer-facing print checks; auto-fixes remain separate
- `src/export` — browser-safe ASCII STL conversion
- `src/store` — Zustand history, derived validation, automatic local
  persistence, and UI selection state
- `src/input` — shared command lifecycle and projected controls for pointer,
  touch, and gesture input
- `src/components/studio` — persistent viewport, six workflow panels, direct
  projected controls, and optional local hand tracking

The editable source of truth is always `VaseDesign`, never the generated vertex
array. The complete edit path is:

`Input → command → VaseDesign → mesh regeneration → validation → rendering/export`

Measurements are stored in millimetres. Surface point edits are stored as
smooth ring-local angular offsets across 16 fixed sectors. Mesh style, surface
pattern, rim, and base parameters are evaluated deterministically by the same
generator used for STL export. The translucent filament shader and visual FDM
layer lines are presentation-only and do not alter printable geometry.

Older local saves are migrated through the versioned schema chain and written
to `handformed:vase-design:v7`. Invalid saved data is ignored without replacing
the current default design.

Version 6.1 adds a guarded MediaPipe lifecycle, first-entry input choice,
versioned contextual gesture coaching, magnetic projected Base/Shape/Transform
controls, continuous Shape insertion, View Cube, adaptive Orbit actions, and
Lean-only Palm Lean. Camera frames remain local and are never part of
`VaseDesign`, saves, checkout, or orders. See
[`docs/GESTURE_MODE.md`](docs/GESTURE_MODE.md).

## Intentionally deferred

Authentication, Voronoi patterns, voxel sculpting, holes, handles, and
additional manufacturing materials remain out of scope until their modeling
and print-strength requirements are ready.

# Handformed

Handformed is a desktop-first parametric studio for designing expressive, 3D-printable vases. Phase 1 uses mouse and UI controls; future gesture input can dispatch the same serializable editor commands without changing the geometry engine.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), then choose **Start designing**.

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

- `src/domain` — versioned Zod schema and default `VaseDesign`
- `src/geometry` — framework-independent cross-section sampling and deterministic mesh generation
- `src/editor` — serializable commands plus bounded undo/redo history
- `src/validation` — customer-facing print checks; auto-fixes are kept separate
- `src/export` — browser-safe ASCII STL conversion
- `src/store` — Zustand editor state, derived validation, history, and local persistence
- `src/input` — command adapter boundary shared by UI and future gesture input
- `src/components/studio` — 3D presentation and focused control panels

The editable source of truth is always `VaseDesign`, never the generated vertex array. The full edit path is:

`Input → command → VaseDesign → mesh regeneration → validation → rendering`

Measurements are stored in millimetres. Saved data is parsed through the current schema version before entering editor state.

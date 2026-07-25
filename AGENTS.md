# Handformed engineering rules

- The parametric `VaseDesign` is the editable source of truth.
- Inputs generate editor commands; UI and future MediaPipe adapters never mutate mesh geometry.
- Keep geometry generation framework-independent where practical.
- Every committed edit must support Undo/Redo.
- Print validation updates after every committed edit.
- Extend the versioned schema and command system for new features rather than bypassing them.
- Every schema version change must include a migration for locally saved designs and tests for invalid stored data.
- Local sculpting uses the fixed ring-local angular sector model; never persist arbitrary raw vertex edits.
- Camera orbit and geometry editing must be explicit, mutually exclusive interaction modes.
- Geometry style, printable surface patterns, rims, bases, and transforms must be evaluated by the deterministic mesh generator used for STL export.
- Visual material effects such as filament transmission and FDM layer lines stay separate from printable geometry.
- Run relevant tests, lint, formatting, type checks, and the production build before work is complete.

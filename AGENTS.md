# Handformed engineering rules

- The parametric `VaseDesign` is the editable source of truth.
- Inputs generate editor commands; UI and future MediaPipe adapters never mutate mesh geometry.
- Keep geometry generation framework-independent where practical.
- Every committed edit must support Undo/Redo.
- Print validation updates after every committed edit.
- Extend the versioned schema and command system for new features rather than bypassing them.
- Run relevant tests, lint, formatting, type checks, and the production build before work is complete.

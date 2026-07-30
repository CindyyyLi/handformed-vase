"use client";

export function StudioWelcome({
  open,
  onChooseGestures,
  onChoosePointer,
}: {
  open: boolean;
  onChooseGestures: () => void;
  onChoosePointer: () => void;
}) {
  if (!open) return null;
  return (
    <div className="studio-welcome-backdrop">
      <section
        aria-labelledby="studio-welcome-title"
        aria-modal="true"
        className="studio-welcome"
        role="dialog"
      >
        <div className="studio-welcome-visual" aria-hidden="true">
          <span className="welcome-hand">🤏</span>
          <span className="welcome-vase" />
          <i />
        </div>
        <p className="gesture-eyebrow">A hands-on design studio</p>
        <h1 id="studio-welcome-title">Shape in your hands</h1>
        <p>
          Use your camera to pinch, pull, resize, and sculpt the vase
          directly—or continue with mouse and touch controls.
        </p>
        <p className="studio-welcome-privacy">
          Hand tracking runs locally in this browser. Camera frames are never
          recorded, uploaded, or saved.
        </p>
        <div className="studio-welcome-actions">
          <button
            className="primary gesture-choice"
            data-testid="welcome-try-gestures"
            onClick={onChooseGestures}
            type="button"
          >
            <span aria-hidden="true">✋</span>
            Try Hand Shaping
          </button>
          <button
            data-testid="welcome-continue-pointer"
            onClick={onChoosePointer}
            type="button"
          >
            Continue with Mouse
          </button>
        </div>
      </section>
    </div>
  );
}

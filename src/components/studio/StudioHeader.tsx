import Link from "next/link";
import type { ReactNode } from "react";

export const STUDIO_STEPS = [
  "base",
  "shape",
  "transform",
  "surface",
  "finish",
  "review",
] as const;

export type StudioStep = (typeof STUDIO_STEPS)[number];

interface StudioHeaderProps {
  activeStep: StudioStep;
  canUndo: boolean;
  canRedo: boolean;
  saved: boolean;
  onStepChange: (step: StudioStep) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onSave: () => void;
  onOpenTutorial?: () => void;
  gestureControl?: ReactNode;
}

export function StudioHeader({
  activeStep,
  canUndo,
  canRedo,
  saved,
  onStepChange,
  onUndo,
  onRedo,
  onReset,
  onSave,
  onOpenTutorial,
  gestureControl,
}: StudioHeaderProps) {
  const activeIndex = STUDIO_STEPS.indexOf(activeStep);
  return (
    <header className="studio-header">
      <Link className="wordmark studio-wordmark" href="/">
        Handformed<span className="brand-dot">.</span>
      </Link>
      <nav className="studio-steps" aria-label="Design steps">
        {STUDIO_STEPS.map((step, index) => (
          <div className="studio-step-wrap" key={step}>
            <button
              aria-current={activeStep === step ? "step" : undefined}
              className={`studio-step ${
                activeStep === step
                  ? "active"
                  : index < activeIndex
                    ? "complete"
                    : ""
              }`}
              data-testid={`step-${step}`}
              onClick={() => onStepChange(step)}
              type="button"
            >
              {step}
            </button>
            {index < STUDIO_STEPS.length - 1 ? (
              <span className="studio-step-line" />
            ) : null}
          </div>
        ))}
      </nav>
      <div className="studio-actions">
        {gestureControl}
        {onOpenTutorial ? (
          <button
            aria-label="Open Hand Gesture tutorial"
            className="studio-icon-button studio-help-button"
            data-testid="open-gesture-tutorial"
            onClick={onOpenTutorial}
            type="button"
          >
            ?
          </button>
        ) : null}
        <button
          className="studio-icon-button"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label="Undo"
          data-testid="undo-button"
          type="button"
        >
          ↶
        </button>
        <button
          className="studio-icon-button"
          disabled={!canRedo}
          onClick={onRedo}
          aria-label="Redo"
          data-testid="redo-button"
          type="button"
        >
          ↷
        </button>
        <button className="studio-text-button" onClick={onReset} type="button">
          Reset
        </button>
        <button className="studio-save-button" onClick={onSave} type="button">
          {saved ? "Saved" : "Save design"}
        </button>
      </div>
    </header>
  );
}

"use client";

import {
  GESTURE_ONBOARDING_VERSION,
  GESTURE_TUTORIAL_IDS,
  completeGestureTutorial,
  gestureOnboardingDecision,
  loadGestureOnboarding,
  resetGestureOnboarding,
  saveGestureOnboarding,
  type GestureOnboardingDecision,
  type GestureOnboardingState,
  type GestureTutorialId,
} from "@/gesture/onboarding";
import { useEffect, useMemo, useState } from "react";

export const GESTURE_LESSONS: Record<
  GestureTutorialId,
  { title: string; copy: string; gesture: string; effect: string }
> = {
  base: {
    title: "Shape the Base",
    copy: "Hover a contour point, then Pinch and drag. Hold on an empty curve gap until + appears to add there.",
    gesture: "🤏",
    effect: "Base",
  },
  "shape-profile": {
    title: "Shape the Profile",
    copy: "The cursor settles toward the visible silhouette. Pinch a point to move it, or hold between points for +, then Pinch and drag.",
    gesture: "☝️",
    effect: "Profile",
  },
  "shape-local-detail": {
    title: "Add Local Detail",
    copy: "Choose Detail Size, hover the vase surface, then Pinch and pull outward or inward. Release once to apply one Undo step.",
    gesture: "🤏",
    effect: "Local",
  },
  "rim-move": {
    title: "Move the Rim",
    copy: "Hover the center rim handle, Pinch, move, and release. The highlighted handle stays locked during the drag.",
    gesture: "🤏",
    effect: "Move",
  },
  "rim-tilt": {
    title: "Tilt the Rim",
    copy: "Hover the rim normal handle, Pinch, and move along the guide to tilt the printable rim.",
    gesture: "🤏",
    effect: "Tilt",
  },
  "rim-resize": {
    title: "Resize the Rim",
    copy: "Pinch a resize handle, or use two stable Pinches and change the distance between your hands.",
    gesture: "🤏  🤏",
    effect: "Resize",
  },
  "rim-sculpt": {
    title: "Sculpt the Rim",
    copy: "Hover a rim point until its halo grows, Pinch to select it, then drag while the start-to-current guide is visible.",
    gesture: "🤏",
    effect: "Sculpt",
  },
  "transform-twist": {
    title: "Twist",
    copy: "Hover the Twist handle, Pinch, and move sideways. Release to apply the whole motion once.",
    gesture: "🤏",
    effect: "Twist",
  },
  "transform-lean": {
    title: "Palm Lean",
    copy: "Keep an open palm over the vase until PALM LEAN READY appears, then move sideways. This is distinct from Pinch dragging.",
    gesture: "✋",
    effect: "Palm Lean",
  },
  "transform-taper": {
    title: "Taper",
    copy: "Hover the left or right Taper handle, Pinch, and move sideways. The side you acquire remains selected.",
    gesture: "🤏",
    effect: "Taper",
  },
  orbit: {
    title: "Open Palm Orbit",
    copy: "Orbit Mode pauses modeling. Hold an open palm, then move to inspect the vase; choose Edit This View when ready.",
    gesture: "✋",
    effect: "Orbit",
  },
};

export interface GestureTutorialReplayRequest {
  id: GestureTutorialId;
  nonce: number;
}

export function GestureContextCoach({
  contextId,
  enabled,
  interactionActive,
  replayRequest,
  onDiagnostics,
}: {
  contextId: GestureTutorialId | null;
  enabled: boolean;
  interactionActive: boolean;
  replayRequest: GestureTutorialReplayRequest;
  onDiagnostics?: (
    state: GestureOnboardingState,
    decision: GestureOnboardingDecision,
  ) => void;
}) {
  const [state, setState] = useState<GestureOnboardingState>(() =>
    loadGestureOnboarding(),
  );
  const [replay, setReplay] = useState(0);
  const [dismissedReplayNonce, setDismissedReplayNonce] = useState(0);
  const requestedId =
    replayRequest.nonce > dismissedReplayNonce ? replayRequest.id : null;
  const activeId = requestedId ?? contextId;
  const decision = useMemo(
    () =>
      requestedId
        ? !enabled
          ? ({ show: false, reason: "gestures-off" } as const)
          : interactionActive
            ? ({ show: false, reason: "interaction-active" } as const)
            : ({ show: true, reason: "eligible" } as const)
        : activeId
          ? gestureOnboardingDecision(
              state,
              activeId,
              enabled,
              interactionActive,
            )
          : ({ show: false, reason: "completed" } as const),
    [activeId, enabled, interactionActive, requestedId, state],
  );

  useEffect(() => {
    const reset = () => setState(loadGestureOnboarding());
    window.addEventListener("gesture-onboarding-reset", reset);
    return () => window.removeEventListener("gesture-onboarding-reset", reset);
  }, []);

  useEffect(() => {
    onDiagnostics?.(state, decision);
  }, [decision, onDiagnostics, state]);

  if (!activeId || !decision.show) return null;
  const lesson = GESTURE_LESSONS[activeId];
  const finish = (suppress: boolean) => {
    const next = completeGestureTutorial(state, activeId, suppress);
    setState(next);
    saveGestureOnboarding(next);
    setDismissedReplayNonce(replayRequest.nonce);
  };
  return (
    <aside
      aria-labelledby="gesture-coach-title"
      className="gesture-context-coach"
      data-tutorial-id={activeId}
      data-testid="gesture-context-coach"
    >
      <div
        className="gesture-context-demo"
        key={`${activeId}-${replayRequest.nonce}-${replay}`}
      >
        <span aria-hidden="true">{lesson.gesture}</span>
        <b>{lesson.effect}</b>
      </div>
      <div>
        <p>Hand Shaping · contextual tip</p>
        <h2 id="gesture-coach-title">{lesson.title}</h2>
        <span>{lesson.copy}</span>
      </div>
      <footer>
        <button className="primary" onClick={() => finish(false)} type="button">
          Got it
        </button>
        <button onClick={() => setReplay((value) => value + 1)} type="button">
          Replay
        </button>
        <button onClick={() => finish(true)} type="button">
          Don&apos;t show again
        </button>
      </footer>
    </aside>
  );
}

export function GestureTutorial({
  open,
  onClose,
  onReplay,
}: {
  open: boolean;
  onClose: () => void;
  onReplay: (id: GestureTutorialId) => void;
}) {
  const [resetNotice, setResetNotice] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);
  if (!open) return null;
  return (
    <div className="gesture-modal-backdrop tutorial-backdrop">
      <section
        aria-labelledby="gesture-tutorial-title"
        aria-modal="true"
        className="gesture-tutorial gesture-help-library"
        data-testid="gesture-tutorial"
        role="dialog"
      >
        <header>
          <div>
            <p className="gesture-eyebrow">Hand Shaping</p>
            <span>Context tutorial v{GESTURE_ONBOARDING_VERSION}</span>
          </div>
          <button
            aria-label="Close gesture help"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </header>
        <div className="gesture-help-intro">
          <h2 id="gesture-tutorial-title">Replay a section tip</h2>
          <p>
            Tips appear only when gestures are on and the matching tool is
            active. They pause during an edit.
          </p>
        </div>
        <div className="gesture-help-grid">
          {GESTURE_TUTORIAL_IDS.map((id) => (
            <button
              data-replay-tutorial={id}
              key={id}
              onClick={() => {
                onReplay(id);
                onClose();
              }}
              type="button"
            >
              <span>{GESTURE_LESSONS[id].gesture}</span>
              <strong>{GESTURE_LESSONS[id].title}</strong>
              <small>Replay this section tutorial</small>
            </button>
          ))}
        </div>
        <footer>
          <span role="status">
            {resetNotice
              ? "Context tips reset; vase data was not changed."
              : ""}
          </span>
          <button
            onClick={() => {
              resetGestureOnboarding();
              window.dispatchEvent(new Event("gesture-onboarding-reset"));
              setResetNotice(true);
            }}
            type="button"
          >
            Reset all gesture tips
          </button>
          <button className="primary" onClick={onClose} type="button">
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}

"use client";

import type { BaseClayFeedback } from "@/gesture/base-clay-types";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

export const BASE_CLAY_TUTORIAL_VERSION = 3;
const TUTORIAL_KEY = `handformed:hand-shaping-tutorial:v${BASE_CLAY_TUTORIAL_VERSION}`;

const LESSONS = [
  {
    id: "touch",
    title: "Lesson 1 — Touch",
    primary: "Hold one finger near the clay to touch it.",
    secondary: "Move to shape. Curl your finger to release.",
  },
  {
    id: "squeeze",
    title: "Lesson 2 — Squeeze and pull",
    primary: "Close your fingers to squeeze.",
    secondary: "Pinch and pull outward to stretch.",
  },
  {
    id: "two-hands",
    title: "Lesson 3 — Two hands",
    primary: "Place both hands around the clay.",
    secondary: "Move together to compress. Move apart to expand.",
  },
] as const;

export function BaseClayTutorial({
  active,
  open,
  onOpenChange,
  feedback,
  interactionActive,
  returnFocusRef,
}: {
  active: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feedback: BaseClayFeedback;
  interactionActive: boolean;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const [step, setStep] = useState(0);
  const [trying, setTrying] = useState(false);
  const [animationNonce, setAnimationNonce] = useState(0);
  const dialogRef = useRef<HTMLElement | null>(null);
  const lesson = LESSONS[step];

  useEffect(() => {
    if (!active) {
      onOpenChange(false);
      return;
    }
    if (interactionActive) return;
    try {
      if (localStorage.getItem(TUTORIAL_KEY) !== "done") onOpenChange(true);
    } catch {
      onOpenChange(true);
    }
  }, [active, interactionActive, onOpenChange]);

  const isTrying = trying || interactionActive;

  const liveProgress = useMemo(() => {
    if (lesson.id === "touch") {
      return [
        ["one hand detected", feedback.hands.length >= 1],
        ["near a touch target", feedback.targetClientX !== null],
        ["hold steady", feedback.dwellProgress > 0],
        ["touching", ["attached", "dragging"].includes(feedback.phase)],
      ] as const;
    }
    if (lesson.id === "squeeze") {
      return [
        ["one hand detected", feedback.hands.length >= 1],
        ["near the clay", feedback.contactDistance !== null],
        [
          "C shape or Pinch recognized",
          ["squeeze", "pull"].includes(feedback.recognizedGesture ?? ""),
        ],
        ["shape moving", ["squeezing", "pulling"].includes(feedback.phase)],
      ] as const;
    }
    return [
      ["one hand detected", feedback.twoHand.detectedHandCount >= 1],
      ["two hands detected", feedback.twoHand.detectedHandCount >= 2],
      ["move hands to opposite sides", feedback.twoHand.oppositeSideEligible],
      ["hold steady", feedback.twoHand.dwellProgress > 0],
      ["ready", ["armed", "shaping"].includes(feedback.phase)],
      ["compress or expand", feedback.phase === "shaping"],
    ] as const;
  }, [feedback, lesson.id]);

  const close = useCallback(() => {
    try {
      localStorage.setItem(TUTORIAL_KEY, "done");
    } catch {
      // The tutorial remains dismissible when storage is unavailable.
    }
    setTrying(false);
    onOpenChange(false);
    window.requestAnimationFrame(() => returnFocusRef.current?.focus());
  }, [onOpenChange, returnFocusRef]);

  useEffect(() => {
    if (!active || !open) return;
    const dialog = dialogRef.current;
    const frame = window.requestAnimationFrame(() => {
      dialog?.querySelector<HTMLElement>("[data-tutorial-autofocus]")?.focus();
    });
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keyDown);
    };
  }, [active, close, open]);

  if (!active || !open) return null;
  return (
    <div
      className="base-clay-tutorial-backdrop"
      data-testid="base-clay-tutorial-modal"
    >
      <section
        aria-labelledby="hand-shaping-lesson-title"
        aria-modal="true"
        className={`base-clay-tutorial lesson-${lesson.id} ${isTrying ? "trying" : ""}`}
        data-lesson={lesson.id}
        data-testid="base-clay-tutorial"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <p>{lesson.title}</p>
          <button
            aria-label="Close Hand Shaping tutorial"
            data-tutorial-autofocus
            onClick={close}
            type="button"
          >
            Close
          </button>
        </header>
        <div
          aria-hidden="true"
          className="base-clay-tutorial-demo"
          key={`${lesson.id}-${animationNonce}`}
        >
          <span className="tutorial-outline" />
          <span className="tutorial-contact contact-left" />
          <span className="tutorial-contact contact-right" />
          <span className="tutorial-ready-label">BOTH HANDS READY</span>
          <span className="tutorial-hand tutorial-hand-one">
            <i className="tutorial-palm" />
            <i className="tutorial-index" />
            <i className="tutorial-thumb" />
          </span>
          <span className="tutorial-hand tutorial-hand-two">
            <i className="tutorial-palm" />
            <i className="tutorial-index" />
            <i className="tutorial-thumb" />
          </span>
          <span className="tutorial-dwell" />
        </div>
        <div className="base-clay-tutorial-copy">
          <h3 id="hand-shaping-lesson-title">{lesson.primary}</h3>
          <p>{lesson.secondary}</p>
        </div>
        {isTrying ? (
          <ol className="tutorial-live-progress" aria-label="Try It progress">
            {liveProgress.map(([label, complete]) => (
              <li className={complete ? "complete" : ""} key={label}>
                {complete ? "✓" : "○"} {label}
              </li>
            ))}
          </ol>
        ) : null}
        <footer>
          <button
            disabled={step === 0}
            onClick={() => {
              setTrying(false);
              setStep((current) => Math.max(0, current - 1));
              setAnimationNonce((current) => current + 1);
            }}
            type="button"
          >
            Back
          </button>
          <button
            onClick={() => setTrying((current) => !current)}
            type="button"
          >
            {trying ? "Stop Trying" : "Try It"}
          </button>
          <button
            onClick={() => {
              setTrying(false);
              setAnimationNonce((current) => current + 1);
            }}
            type="button"
          >
            Replay
          </button>
          <button
            className="primary"
            onClick={() => {
              setTrying(false);
              if (step === LESSONS.length - 1) close();
              else {
                setStep((current) => current + 1);
                setAnimationNonce((current) => current + 1);
              }
            }}
            type="button"
          >
            Next
          </button>
          <button onClick={close} type="button">
            Skip
          </button>
        </footer>
      </section>
    </div>
  );
}

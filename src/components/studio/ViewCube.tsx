"use client";

import type { ProjectedControl } from "@/input/projected-controls";
import type {
  ViewportGestureTarget,
  ViewportInteractionBridge,
} from "@/input/viewport-bridge";
import { useEffect, useRef } from "react";

export type CubeViewPreset = "front" | "back" | "left" | "right" | "top";

const FACES: Array<{ preset: CubeViewPreset; label: string }> = [
  { preset: "top", label: "Top" },
  { preset: "left", label: "Left" },
  { preset: "front", label: "Front" },
  { preset: "right", label: "Right" },
  { preset: "back", label: "Back" },
];

export function ViewCube({
  bridge,
  onView,
}: {
  bridge: ViewportInteractionBridge;
  onView: (preset: CubeViewPreset) => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const updateControls = () => {
      const root = rootRef.current;
      if (!root) return;
      const controls: ProjectedControl<ViewportGestureTarget>[] = Array.from(
        root.querySelectorAll<HTMLButtonElement>("[data-view-face]"),
      ).map((button) => {
        const bounds = button.getBoundingClientRect();
        const preset = button.dataset.viewFace as CubeViewPreset;
        return {
          target: { kind: "view", id: `view-${preset}`, preset },
          clientX: bounds.left + bounds.width / 2,
          clientY: bounds.top + bounds.height / 2,
          hitRadius: Math.max(24, Math.hypot(bounds.width, bounds.height) / 2),
          priority: 2,
        };
      });
      bridge.updateProjectedControls("view-cube", controls);
    };
    updateControls();
    const observer = new ResizeObserver(updateControls);
    if (rootRef.current) observer.observe(rootRef.current);
    window.addEventListener("resize", updateControls);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateControls);
      bridge.clearProjectedControls("view-cube");
    };
  }, [bridge]);

  return (
    <div
      aria-label="View Cube"
      className="view-cube"
      data-testid="view-cube"
      ref={rootRef}
      role="group"
    >
      <span className="view-cube-title">View Cube</span>
      <div className="view-cube-faces">
        {FACES.map(({ preset, label }) => (
          <button
            aria-label={`${label} View`}
            className={`view-cube-${preset}`}
            data-view-face={preset}
            key={preset}
            onClick={() => onView(preset)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      <small>Click · tap · Pinch</small>
    </div>
  );
}

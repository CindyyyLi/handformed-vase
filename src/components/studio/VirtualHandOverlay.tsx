"use client";

import type { VirtualHandMode } from "@/gesture/base-clay-types";
import { virtualHandOpacity } from "@/gesture/base-clay-types";
import { virtualHandDisplayPlan } from "@/gesture/base-clay-types";
import type { VirtualHandStore } from "@/gesture/virtual-hand-store";
import { useSyncExternalStore } from "react";

const CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
] as const;

const PALM = [0, 5, 9, 13, 17] as const;

export function VirtualHandOverlay({
  store,
  mode,
  visible,
}: {
  store: VirtualHandStore;
  mode: VirtualHandMode;
  visible: boolean;
}) {
  const feedback = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  const display = virtualHandDisplayPlan(mode);
  if (!visible) return null;
  const progressCircumference = 2 * Math.PI * 19;
  return (
    <svg
      aria-hidden="true"
      className={`virtual-hand-overlay mode-${mode} phase-${feedback.phase}`}
      data-testid="virtual-hand-overlay"
    >
      {feedback.axis ? (
        <line
          className="virtual-hand-axis"
          x1={feedback.axis.x1}
          x2={feedback.axis.x2}
          y1={feedback.axis.y1}
          y2={feedback.axis.y2}
        />
      ) : null}
      {display.showOverlay
        ? feedback.hands.map((hand) => {
            const opacity = virtualHandOpacity(hand.confidence);
            const palmPoints = PALM.map((index) => hand.landmarks[index])
              .filter(Boolean)
              .map((point) => `${point.x},${point.y}`)
              .join(" ");
            return (
              <g
                className={`virtual-hand ${hand.handedness.toLowerCase()}`}
                key={hand.trackingId}
                opacity={opacity}
              >
                {display.showBones && palmPoints ? (
                  <polygon className="virtual-hand-palm" points={palmPoints} />
                ) : null}
                {display.showBones
                  ? CONNECTIONS.map(([from, to]) => {
                      const first = hand.landmarks[from];
                      const second = hand.landmarks[to];
                      return first && second ? (
                        <line
                          className="virtual-hand-bone"
                          key={`${from}-${to}`}
                          x1={first.x}
                          x2={second.x}
                          y1={first.y}
                          y2={second.y}
                        />
                      ) : null;
                    })
                  : null}
                {display.showFingertips
                  ? [4, 8].map((index) => {
                      const point = hand.landmarks[index];
                      return point ? (
                        <g key={index}>
                          <circle
                            className={`virtual-fingertip ${index === 8 ? "index" : "thumb"}`}
                            cx={point.x}
                            cy={point.y}
                            r={index === 8 ? 10 : 8}
                          />
                          <circle
                            className="virtual-fingertip-core"
                            cx={point.x}
                            cy={point.y}
                            r={3.2}
                          />
                        </g>
                      ) : null;
                    })
                  : null}
              </g>
            );
          })
        : null}
      {feedback.twoHand.hands
        .filter((hand) => hand.contactEligible)
        .map((hand) => (
          <g className="virtual-two-hand-contact" key={hand.trackingId}>
            <circle cx={hand.x} cy={hand.y} r={14} />
            <circle
              className="virtual-contact-ripple"
              cx={hand.x}
              cy={hand.y}
              r={24}
            />
          </g>
        ))}
      {feedback.filteredCoordinate ? (
        <g className="virtual-active-contact">
          <circle
            cx={feedback.filteredCoordinate.x}
            cy={feedback.filteredCoordinate.y}
            r={
              feedback.phase === "attached" || feedback.phase === "dragging"
                ? 12
                : 8
            }
          />
          {feedback.phase === "dwelling" || feedback.dwellProgress > 0 ? (
            <circle
              className="virtual-dwell-ring"
              cx={feedback.filteredCoordinate.x}
              cy={feedback.filteredCoordinate.y}
              r={19}
              strokeDasharray={progressCircumference}
              strokeDashoffset={
                progressCircumference * (1 - feedback.dwellProgress)
              }
            />
          ) : null}
        </g>
      ) : null}
      {feedback.targetClientX !== null && feedback.targetClientY !== null ? (
        <g className="virtual-clay-target">
          <circle
            cx={feedback.targetClientX}
            cy={feedback.targetClientY}
            r={6 + feedback.compression * 7}
          />
          {feedback.phase === "attached" ||
          feedback.phase === "dragging" ||
          feedback.phase === "squeezing" ||
          feedback.phase === "pulling" ? (
            <circle
              className="virtual-contact-ripple"
              cx={feedback.targetClientX}
              cy={feedback.targetClientY}
              r={17 + feedback.previewAmount * 18}
            />
          ) : null}
        </g>
      ) : null}
    </svg>
  );
}

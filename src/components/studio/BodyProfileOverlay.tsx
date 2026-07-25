"use client";

import {
  createAvailablePointId,
  sampleBodyProfileScale,
} from "@/domain/parametric-curves";
import type { VaseDesign } from "@/domain/vase-design";
import type { DesignCommand } from "@/editor/commands";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const WIDTH = 1000;
const HEIGHT = 600;
const CENTER_X = WIDTH / 2;
const TOP = 52;
const BOTTOM = 548;
const SCALE_FACTOR = 2.45;

function toScreen(normalizedHeight: number, scale: number) {
  return {
    x: CENTER_X + scale * SCALE_FACTOR,
    y: BOTTOM - normalizedHeight * (BOTTOM - TOP),
  };
}

function fromPointer(event: ReactPointerEvent<SVGSVGElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - bounds.left) / bounds.width) * WIDTH;
  const y = ((event.clientY - bounds.top) / bounds.height) * HEIGHT;
  return {
    normalizedHeight: Math.min(1, Math.max(0, (BOTTOM - y) / (BOTTOM - TOP))),
    scale: Math.min(125, Math.max(8, (x - CENTER_X) / SCALE_FACTOR)),
  };
}

export function BodyProfileOverlay({
  design,
  selectedPointId,
  onSelectPoint,
  onPreview,
  onCommit,
}: {
  design: VaseDesign;
  selectedPointId: string | null;
  onSelectPoint: (pointId: string | null) => void;
  onPreview: (command: DesignCommand | null) => void;
  onCommit: (command: DesignCommand) => void;
}) {
  const draggingId = useRef<string | null>(null);
  const pendingCommand = useRef<DesignCommand | null>(null);
  const [hoverHeight, setHoverHeight] = useState<number | null>(null);

  useEffect(() => {
    const handleDelete = (event: KeyboardEvent) => {
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedPointId &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        onCommit({
          type: "DELETE_BODY_PROFILE_POINT",
          pointId: selectedPointId,
        });
      }
    };
    window.addEventListener("keydown", handleDelete);
    return () => window.removeEventListener("keydown", handleDelete);
  }, [onCommit, selectedPointId]);

  const outline = useMemo(
    () =>
      Array.from({ length: 129 }, (_, index) => {
        const normalizedHeight = index / 128;
        return toScreen(
          normalizedHeight,
          sampleBodyProfileScale(design.bodyProfile, normalizedHeight),
        );
      }),
    [design.bodyProfile],
  );
  const rightPath = outline
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
    )
    .join(" ");
  const leftPath = outline
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"} ${(WIDTH - point.x).toFixed(2)} ${point.y.toFixed(2)}`,
    )
    .join(" ");

  const addAt = (normalizedHeight: number, scale: number) => {
    const id = createAvailablePointId(
      "profile",
      design.bodyProfile.map((point) => point.id),
    );
    onCommit({
      type: "ADD_BODY_PROFILE_POINT",
      point: { id, normalizedHeight, scale },
    });
    onSelectPoint(id);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const requested = fromPointer(event);
    if (draggingId.current) {
      const command: DesignCommand = {
        type: "MOVE_BODY_PROFILE_POINT",
        pointId: draggingId.current,
        normalizedHeight: requested.normalizedHeight,
        scale: requested.scale,
      };
      pendingCommand.current = command;
      onPreview(command);
      return;
    }

    const expectedScale = sampleBodyProfileScale(
      design.bodyProfile,
      requested.normalizedHeight,
    );
    const distance = Math.abs(expectedScale - requested.scale) * SCALE_FACTOR;
    setHoverHeight(distance <= 18 ? requested.normalizedHeight : null);
  };

  const finishDrag = () => {
    if (pendingCommand.current) onCommit(pendingCommand.current);
    draggingId.current = null;
    pendingCommand.current = null;
    onPreview(null);
  };

  const hoverPoint =
    hoverHeight === null
      ? null
      : toScreen(
          hoverHeight,
          sampleBodyProfileScale(design.bodyProfile, hoverHeight),
        );

  return (
    <svg
      aria-label="Body Profile editor aligned to the vase silhouette"
      className="body-profile-overlay"
      data-testid="body-profile-overlay"
      onPointerLeave={() => {
        if (!draggingId.current) setHoverHeight(null);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <path className="body-profile-guide mirrored" d={leftPath} />
      <path
        className="body-profile-hit"
        d={rightPath}
        data-testid="body-profile-curve"
        onClick={(event) => {
          if (draggingId.current) return;
          const svg = event.currentTarget.ownerSVGElement;
          if (!svg) return;
          const bounds = svg.getBoundingClientRect();
          const x = ((event.clientX - bounds.left) / bounds.width) * WIDTH;
          const y = ((event.clientY - bounds.top) / bounds.height) * HEIGHT;
          const normalizedHeight = Math.min(
            1,
            Math.max(0, (BOTTOM - y) / (BOTTOM - TOP)),
          );
          addAt(
            normalizedHeight,
            Math.min(125, Math.max(8, (x - CENTER_X) / SCALE_FACTOR)),
          );
        }}
      />
      <path className="body-profile-guide" d={rightPath} />
      {hoverPoint ? (
        <g className="body-profile-hover">
          <circle cx={hoverPoint.x} cy={hoverPoint.y} r={6} />
          <text x={hoverPoint.x + 13} y={hoverPoint.y - 9}>
            Click to add
          </text>
        </g>
      ) : null}
      {design.bodyProfile.map((point, index) => {
        const screen = toScreen(point.normalizedHeight, point.scale);
        const selected = point.id === selectedPointId;
        return (
          <g
            className={`body-profile-control ${selected ? "selected" : ""}`}
            data-testid={`body-profile-point-${point.id}`}
            key={point.id}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onSelectPoint(point.id);
              draggingId.current = point.id;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            role="button"
            tabIndex={0}
          >
            <line x1={CENTER_X} x2={screen.x} y1={screen.y} y2={screen.y} />
            <circle cx={screen.x} cy={screen.y} r={selected ? 8 : 6} />
            <text x={screen.x + 13} y={screen.y + 4}>
              {index === 0
                ? "Base"
                : index === design.bodyProfile.length - 1
                  ? "Rim"
                  : `${Math.round(point.normalizedHeight * 100)}%`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

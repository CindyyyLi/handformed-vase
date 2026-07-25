"use client";

import {
  createAvailablePointId,
  sampleCustomCrossSectionRadius,
} from "@/domain/parametric-curves";
import {
  CUSTOM_CROSS_SECTION_MAX_POINTS,
  CUSTOM_CROSS_SECTION_MIN_POINTS,
  type VaseDesign,
} from "@/domain/vase-design";
import type { DesignCommand } from "@/editor/commands";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const SIZE = 240;
const CENTER = SIZE / 2;
const RADIUS = 76;

function pointFromPointer(event: ReactPointerEvent<SVGSVGElement>): {
  angle: number;
  radiusScale: number;
} {
  const bounds = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - bounds.left) / bounds.width) * SIZE - CENTER;
  const y = ((event.clientY - bounds.top) / bounds.height) * SIZE - CENTER;
  return {
    angle: Math.atan2(y, x),
    radiusScale: Math.hypot(x, y) / RADIUS,
  };
}

export function CrossSectionEditor({
  design,
  onPreview,
  onCommit,
}: {
  design: VaseDesign;
  onPreview: (command: DesignCommand | null) => void;
  onCommit: (command: DesignCommand) => void;
}) {
  const [selectedId, setSelectedId] = useState(
    design.customCrossSection[0]?.id ?? null,
  );
  const [hoverAngle, setHoverAngle] = useState<number | null>(null);
  const draggingId = useRef<string | null>(null);
  const pendingCommand = useRef<DesignCommand | null>(null);

  const effectiveSelectedId = design.customCrossSection.some(
    (point) => point.id === selectedId,
  )
    ? selectedId
    : (design.customCrossSection[0]?.id ?? null);

  useEffect(() => {
    const handleDelete = (event: KeyboardEvent) => {
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        effectiveSelectedId &&
        design.customCrossSection.length > CUSTOM_CROSS_SECTION_MIN_POINTS &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        onCommit({
          type: "DELETE_CROSS_SECTION_POINT",
          pointId: effectiveSelectedId,
        });
      }
    };
    window.addEventListener("keydown", handleDelete);
    return () => window.removeEventListener("keydown", handleDelete);
  }, [design.customCrossSection.length, effectiveSelectedId, onCommit]);

  const samples = useMemo(
    () =>
      Array.from({ length: 129 }, (_, index) => {
        const angle = (index / 128) * Math.PI * 2;
        const radius =
          sampleCustomCrossSectionRadius(design.customCrossSection, angle) *
          RADIUS;
        return {
          x: CENTER + Math.cos(angle) * radius,
          y: CENTER + Math.sin(angle) * radius,
        };
      }),
    [design.customCrossSection],
  );
  const path = samples
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
    )
    .join(" ");

  const addPoint = (angle: number, radiusScale: number) => {
    if (design.customCrossSection.length >= CUSTOM_CROSS_SECTION_MAX_POINTS) {
      return;
    }
    const id = createAvailablePointId(
      "cross",
      design.customCrossSection.map((point) => point.id),
    );
    onCommit({
      type: "ADD_CROSS_SECTION_POINT",
      point: { id, angle, radiusScale },
    });
    setSelectedId(id);
  };

  const addAtLargestGap = () => {
    const points = design.customCrossSection;
    let bestIndex = 0;
    let bestGap = -Infinity;
    for (let index = 0; index < points.length; index += 1) {
      const current = points[index].angle;
      const next =
        index === points.length - 1
          ? points[0].angle + Math.PI * 2
          : points[index + 1].angle;
      if (next - current > bestGap) {
        bestGap = next - current;
        bestIndex = index;
      }
    }
    const angle =
      design.customCrossSection[bestIndex].angle + Math.max(0, bestGap) / 2;
    addPoint(
      angle,
      sampleCustomCrossSectionRadius(design.customCrossSection, angle),
    );
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const requested = pointFromPointer(event);
    if (draggingId.current) {
      const command: DesignCommand = {
        type: "MOVE_CROSS_SECTION_POINT",
        pointId: draggingId.current,
        angle: requested.angle,
        radiusScale: requested.radiusScale,
      };
      pendingCommand.current = command;
      onPreview(command);
      return;
    }
    const expected =
      sampleCustomCrossSectionRadius(
        design.customCrossSection,
        requested.angle,
      ) * RADIUS;
    const actual = requested.radiusScale * RADIUS;
    setHoverAngle(Math.abs(expected - actual) <= 12 ? requested.angle : null);
  };

  const finishDrag = () => {
    if (pendingCommand.current) onCommit(pendingCommand.current);
    draggingId.current = null;
    pendingCommand.current = null;
    onPreview(null);
  };

  const hoverRadius =
    hoverAngle === null
      ? 0
      : sampleCustomCrossSectionRadius(design.customCrossSection, hoverAngle) *
        RADIUS;

  return (
    <div
      className="cross-section-editor"
      data-testid="custom-cross-section-editor"
    >
      <svg
        aria-label="Custom top-view Cross Section"
        data-testid="custom-cross-section-canvas"
        onPointerLeave={() => {
          if (!draggingId.current) setHoverAngle(null);
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        role="img"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
      >
        <circle
          className="cross-editor-boundary"
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
        />
        <line
          className="cross-editor-axis"
          x1={CENTER}
          x2={CENTER}
          y1={28}
          y2={SIZE - 28}
        />
        <line
          className="cross-editor-axis"
          x1={28}
          x2={SIZE - 28}
          y1={CENTER}
          y2={CENTER}
        />
        <path
          className="cross-editor-hit"
          d={`${path} Z`}
          data-testid="custom-cross-section-curve"
          onClick={(event) => {
            if (draggingId.current) return;
            const svg = event.currentTarget.ownerSVGElement;
            if (!svg) return;
            const bounds = svg.getBoundingClientRect();
            const x =
              ((event.clientX - bounds.left) / bounds.width) * SIZE - CENTER;
            const y =
              ((event.clientY - bounds.top) / bounds.height) * SIZE - CENTER;
            addPoint(Math.atan2(y, x), Math.hypot(x, y) / RADIUS);
          }}
        />
        <path className="cross-editor-curve" d={`${path} Z`} />
        {hoverAngle !== null ? (
          <circle
            className="cross-editor-hover"
            cx={CENTER + Math.cos(hoverAngle) * hoverRadius}
            cy={CENTER + Math.sin(hoverAngle) * hoverRadius}
            r={4}
          />
        ) : null}
        {design.customCrossSection.map((point) => {
          const radius = point.radiusScale * RADIUS;
          return (
            <circle
              aria-label={`Cross Section point ${point.id}`}
              className={`cross-editor-point ${
                effectiveSelectedId === point.id ? "selected" : ""
              }`}
              cx={CENTER + Math.cos(point.angle) * radius}
              cy={CENTER + Math.sin(point.angle) * radius}
              data-testid={`cross-section-point-${point.id}`}
              key={point.id}
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setSelectedId(point.id);
                setHoverAngle(null);
                draggingId.current = point.id;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              r={effectiveSelectedId === point.id ? 6 : 4.5}
            />
          );
        })}
        <circle
          className="cross-editor-center"
          cx={CENTER}
          cy={CENTER}
          r={2.5}
        />
      </svg>
      <div className="cross-editor-actions">
        <button
          data-testid="add-cross-section-point"
          disabled={
            design.customCrossSection.length >= CUSTOM_CROSS_SECTION_MAX_POINTS
          }
          onClick={addAtLargestGap}
          type="button"
        >
          + Add Point
        </button>
        <button
          data-testid="delete-cross-section-point"
          disabled={
            !effectiveSelectedId ||
            design.customCrossSection.length <= CUSTOM_CROSS_SECTION_MIN_POINTS
          }
          onClick={() =>
            effectiveSelectedId &&
            onCommit({
              type: "DELETE_CROSS_SECTION_POINT",
              pointId: effectiveSelectedId,
            })
          }
          type="button"
        >
          Delete
        </button>
        <button
          data-testid="reset-cross-section"
          onClick={() => onCommit({ type: "RESET_CROSS_SECTION" })}
          type="button"
        >
          Reset Circle
        </button>
      </div>
      <p>
        Drag points inward or outward. Click the curve or use Add Point for more
        local control.
      </p>
    </div>
  );
}

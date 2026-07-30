"use client";

import { createAvailablePointId } from "@/domain/parametric-curves";
import type { BodyProfileSide, VaseDesign } from "@/domain/vase-design";
import type { DesignCommand } from "@/editor/commands";
import type {
  InteractionController,
  InteractionSource,
} from "@/input/interaction-controller";
import {
  createProfileDragContext,
  profileAtVisibleSide,
  profileCursorValue,
  profileSilhouettePoint,
  updateProfileDrag,
  type ProfileDragContext,
} from "@/input/modeling-interactions";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const WIDTH = 1000;
const HEIGHT = 600;
const CENTER_X = WIDTH / 2;

function commandSide(
  design: VaseDesign,
  side: "left" | "right",
): BodyProfileSide {
  return design.profileSymmetry === "independent" ? side : "shared";
}

export function BodyProfileOverlay({
  design,
  selectedPointId,
  profileSide,
  cameraAzimuth,
  onSelectPoint,
  onSelectSide,
  onCommit,
  interactionController,
}: {
  design: VaseDesign;
  selectedPointId: string | null;
  profileSide: BodyProfileSide;
  cameraAzimuth: number;
  onSelectPoint: (pointId: string | null) => void;
  onSelectSide: (side: BodyProfileSide) => void;
  onCommit: (command: DesignCommand) => void;
  interactionController: InteractionController;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingId = useRef<string | null>(null);
  const dragContext = useRef<ProfileDragContext | null>(null);
  const addContext = useRef<{
    design: VaseDesign;
    pointId: string;
    side: "left" | "right";
    direction: number;
    bounds: DOMRect;
  } | null>(null);
  const interactionId = useRef<string | null>(null);
  const interactionSource = useRef<InteractionSource>("pointer");
  const [hoverHeight, setHoverHeight] = useState<number | null>(null);
  const activeSide = profileSide === "left" ? "left" : "right";
  const activeProfile = useMemo(
    () => profileAtVisibleSide(design, cameraAzimuth, activeSide),
    [activeSide, cameraAzimuth, design],
  );

  useEffect(() => {
    const handleDelete = (event: KeyboardEvent) => {
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedPointId &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLSelectElement) &&
        !(event.target instanceof HTMLElement && event.target.isContentEditable)
      ) {
        const selected = activeProfile.find(
          (point) => point.id === selectedPointId,
        );
        if (!selected) return;
        event.preventDefault();
        const direction = profileSilhouettePoint(
          design,
          cameraAzimuth,
          activeSide,
          selected.normalizedHeight,
        ).angle;
        onCommit({
          type: "DELETE_BODY_PROFILE_POINT",
          pointId: selectedPointId,
          side: commandSide(design, activeSide),
          directionAngle: direction,
        });
      }
    };
    window.addEventListener("keydown", handleDelete);
    return () => window.removeEventListener("keydown", handleDelete);
  }, [
    activeProfile,
    activeSide,
    cameraAzimuth,
    design,
    onCommit,
    selectedPointId,
  ]);

  const paths = useMemo(() => {
    const makePath = (side: "left" | "right") =>
      Array.from({ length: 129 }, (_, index) =>
        profileSilhouettePoint(design, cameraAzimuth, side, index / 128),
      )
        .map(
          (point, index) =>
            `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
        )
        .join(" ");
    return { left: makePath("left"), right: makePath("right") };
  }, [cameraAzimuth, design]);

  const requestedValue = (clientX: number, clientY: number, bounds: DOMRect) =>
    profileCursorValue(
      design,
      cameraAzimuth,
      activeSide,
      { x: clientX, y: clientY },
      bounds,
    );

  const addAt = (event: ReactPointerEvent<SVGPathElement>) => {
    if (draggingId.current) return;
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const requested = requestedValue(
      event.clientX,
      event.clientY,
      svg.getBoundingClientRect(),
    );
    const id = createAvailablePointId(
      design.profileSymmetry === "independent" ? "profile-angular" : "profile",
      activeProfile.map((point) => point.id),
    );
    onCommit({
      type: "ADD_BODY_PROFILE_POINT",
      point: {
        id,
        normalizedHeight: requested.normalizedHeight,
        scale: requested.scale,
      },
      side: commandSide(design, activeSide),
      directionAngle: requested.direction,
    });
    onSelectPoint(id);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (draggingId.current) {
      if (interactionId.current && addContext.current) {
        const context = addContext.current;
        const requested = profileCursorValue(
          context.design,
          cameraAzimuth,
          context.side,
          { x: event.clientX, y: event.clientY },
          context.bounds,
          context.direction,
        );
        interactionController.updateInteraction(
          interactionSource.current,
          interactionId.current,
          {
            type: "ADD_BODY_PROFILE_POINT",
            point: {
              id: context.pointId,
              normalizedHeight: requested.normalizedHeight,
              scale: requested.scale,
            },
            side: commandSide(context.design, context.side),
            directionAngle: context.direction,
          },
        );
      } else if (interactionId.current && dragContext.current) {
        interactionController.updateInteraction(
          interactionSource.current,
          interactionId.current,
          updateProfileDrag(
            dragContext.current,
            { x: event.clientX, y: event.clientY },
            cameraAzimuth,
          ),
        );
      }
      return;
    }
    const requested = requestedValue(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    );
    setHoverHeight(
      Math.abs(
        ((event.clientX - event.currentTarget.getBoundingClientRect().left) /
          event.currentTarget.getBoundingClientRect().width) *
          WIDTH -
          requested.silhouette.x,
      ) <= 18
        ? requested.normalizedHeight
        : null,
    );
  };

  const finishDrag = () => {
    if (interactionId.current) {
      interactionController.commitInteraction(
        interactionSource.current,
        interactionId.current,
      );
    }
    draggingId.current = null;
    dragContext.current = null;
    addContext.current = null;
    interactionId.current = null;
  };

  const cancelDrag = useCallback(() => {
    if (interactionId.current) {
      interactionController.cancelInteraction(
        interactionSource.current,
        interactionId.current,
      );
    }
    draggingId.current = null;
    dragContext.current = null;
    addContext.current = null;
    interactionId.current = null;
  }, [interactionController]);

  useEffect(() => cancelDrag, [cancelDrag]);

  const hoverPoint =
    hoverHeight === null
      ? null
      : profileSilhouettePoint(design, cameraAzimuth, activeSide, hoverHeight);

  return (
    <svg
      aria-label="Body Profile editor aligned to the current visible silhouette"
      className="body-profile-overlay"
      data-testid="body-profile-overlay"
      onPointerLeave={() => {
        if (!draggingId.current) setHoverHeight(null);
      }}
      onPointerMove={handlePointerMove}
      onPointerCancel={cancelDrag}
      onPointerUp={finishDrag}
      preserveAspectRatio="none"
      ref={svgRef}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <path
        className={`body-profile-guide ${activeSide === "left" ? "active-side" : "mirrored"}`}
        d={paths.left}
      />
      {design.profileSymmetry === "independent" ? (
        <>
          <path
            className="body-profile-side-hit"
            d={paths.left}
            onPointerDown={() => onSelectSide("left")}
          />
          <path
            className="body-profile-side-hit"
            d={paths.right}
            onPointerDown={() => onSelectSide("right")}
          />
        </>
      ) : null}
      <path
        className="body-profile-hit"
        d={activeSide === "left" ? paths.left : paths.right}
        data-testid="body-profile-curve"
        onClick={addAt}
      />
      <path
        className={`body-profile-guide ${activeSide === "right" ? "active-side" : "mirrored"}`}
        d={paths.right}
      />
      {hoverPoint ? (
        <g className="body-profile-hover">
          <circle cx={hoverPoint.x} cy={hoverPoint.y} r={6} />
          <text
            textAnchor={activeSide === "left" ? "end" : "start"}
            x={hoverPoint.x + (activeSide === "left" ? -13 : 13)}
            y={hoverPoint.y - 9}
          >
            Click to add
          </text>
        </g>
      ) : null}
      {activeProfile.map((point, index) => {
        const screen = profileSilhouettePoint(
          design,
          cameraAzimuth,
          activeSide,
          point.normalizedHeight,
        );
        const selected = point.id === selectedPointId;
        return (
          <g
            className={`body-profile-control ${selected ? "selected" : ""}`}
            data-testid={`body-profile-point-${point.id}`}
            key={point.id}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const svg = event.currentTarget.ownerSVGElement;
              if (!svg) return;
              const source: InteractionSource =
                event.pointerType === "touch" ? "touch" : "pointer";
              const nextInteractionId = `profile-${event.pointerId}`;
              if (
                !interactionController.beginInteraction(
                  source,
                  nextInteractionId,
                )
              ) {
                return;
              }
              onSelectPoint(point.id);
              draggingId.current = point.id;
              dragContext.current = createProfileDragContext(
                design,
                {
                  pointId: point.id,
                  side: activeSide,
                  direction: screen.angle,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  distance: 0,
                },
                svg.getBoundingClientRect(),
              );
              interactionSource.current = source;
              interactionId.current = nextInteractionId;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            role="button"
            tabIndex={0}
          >
            <line x1={CENTER_X} x2={screen.x} y1={screen.y} y2={screen.y} />
            <circle cx={screen.x} cy={screen.y} r={selected ? 8 : 6} />
            <text
              textAnchor={activeSide === "left" ? "end" : "start"}
              x={screen.x + (activeSide === "left" ? -1 : 1) * 13}
              y={screen.y + 4}
            >
              {index === 0
                ? "Base"
                : index === activeProfile.length - 1
                  ? "Rim"
                  : `${Math.round(point.normalizedHeight * 100)}%`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

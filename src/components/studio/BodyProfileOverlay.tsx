"use client";

import { sampleAngularBodyProfileScale } from "@/domain/angular-profile";
import {
  createAvailablePointId,
  sampleBodyProfileScale,
} from "@/domain/parametric-curves";
import type { BodyProfileSide, VaseDesign } from "@/domain/vase-design";
import type { DesignCommand } from "@/editor/commands";
import { getViewSilhouetteSample } from "@/geometry/vase-mesh";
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

function screenY(normalizedHeight: number): number {
  return BOTTOM - normalizedHeight * (BOTTOM - TOP);
}

function commandSide(
  design: VaseDesign,
  side: "left" | "right",
): BodyProfileSide {
  return design.profileSymmetry === "independent" ? side : "shared";
}

function profileAtVisibleSide(
  design: VaseDesign,
  cameraAzimuth: number,
  side: "left" | "right",
) {
  if (design.profileSymmetry !== "independent") return design.bodyProfile;
  const reference = design.angularBodyProfiles[0].profile;
  return reference.map((point) => {
    const silhouette = getViewSilhouetteSample(
      design,
      point.normalizedHeight,
      cameraAzimuth,
      side,
    );
    return {
      ...point,
      scale: sampleAngularBodyProfileScale(
        design.angularBodyProfiles,
        point.normalizedHeight,
        silhouette.angle,
      ),
    };
  });
}

function silhouettePoint(
  design: VaseDesign,
  cameraAzimuth: number,
  side: "left" | "right",
  normalizedHeight: number,
) {
  const sample = getViewSilhouetteSample(
    design,
    normalizedHeight,
    cameraAzimuth,
    side,
  );
  return {
    angle: sample.angle,
    x: CENTER_X + sample.screenDistance * SCALE_FACTOR,
    y: screenY(normalizedHeight),
  };
}

export function BodyProfileOverlay({
  design,
  selectedPointId,
  profileSide,
  cameraAzimuth,
  onSelectPoint,
  onSelectSide,
  onPreview,
  onCommit,
}: {
  design: VaseDesign;
  selectedPointId: string | null;
  profileSide: BodyProfileSide;
  cameraAzimuth: number;
  onSelectPoint: (pointId: string | null) => void;
  onSelectSide: (side: BodyProfileSide) => void;
  onPreview: (command: DesignCommand | null) => void;
  onCommit: (command: DesignCommand) => void;
}) {
  const draggingId = useRef<string | null>(null);
  const dragDirection = useRef<number | null>(null);
  const pendingCommand = useRef<DesignCommand | null>(null);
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
        const direction = silhouettePoint(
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
        silhouettePoint(design, cameraAzimuth, side, index / 128),
      )
        .map(
          (point, index) =>
            `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
        )
        .join(" ");
    return { left: makePath("left"), right: makePath("right") };
  }, [cameraAzimuth, design]);

  const requestedValue = (
    clientX: number,
    clientY: number,
    bounds: DOMRect,
  ) => {
    const x = ((clientX - bounds.left) / bounds.width) * WIDTH;
    const y = ((clientY - bounds.top) / bounds.height) * HEIGHT;
    const normalizedHeight = Math.min(
      1,
      Math.max(0, (BOTTOM - y) / (BOTTOM - TOP)),
    );
    const silhouette = silhouettePoint(
      design,
      cameraAzimuth,
      activeSide,
      normalizedHeight,
    );
    const direction = dragDirection.current ?? silhouette.angle;
    const currentScale =
      design.profileSymmetry === "independent"
        ? sampleAngularBodyProfileScale(
            design.angularBodyProfiles,
            normalizedHeight,
            direction,
          )
        : sampleBodyProfileScale(design.bodyProfile, normalizedHeight);
    const sideSign = activeSide === "left" ? -1 : 1;
    return {
      direction,
      normalizedHeight,
      scale: Math.min(
        125,
        Math.max(
          8,
          currentScale + ((x - silhouette.x) / SCALE_FACTOR) * sideSign,
        ),
      ),
      silhouette,
    };
  };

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
    const requested = requestedValue(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    );
    if (draggingId.current) {
      const command: DesignCommand = {
        type: "MOVE_BODY_PROFILE_POINT",
        pointId: draggingId.current,
        normalizedHeight: requested.normalizedHeight,
        scale: requested.scale,
        side: commandSide(design, activeSide),
        directionAngle: requested.direction,
      };
      pendingCommand.current = command;
      onPreview(command);
      return;
    }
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
    if (pendingCommand.current) onCommit(pendingCommand.current);
    draggingId.current = null;
    dragDirection.current = null;
    pendingCommand.current = null;
    onPreview(null);
  };

  const hoverPoint =
    hoverHeight === null
      ? null
      : silhouettePoint(design, cameraAzimuth, activeSide, hoverHeight);

  return (
    <svg
      aria-label="Body Profile editor aligned to the current visible silhouette"
      className="body-profile-overlay"
      data-testid="body-profile-overlay"
      onPointerLeave={() => {
        if (!draggingId.current) setHoverHeight(null);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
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
        const screen = silhouettePoint(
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
              onSelectPoint(point.id);
              draggingId.current = point.id;
              dragDirection.current = screen.angle;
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

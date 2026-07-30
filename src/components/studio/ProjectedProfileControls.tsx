"use client";

import {
  createAvailablePointId,
  sampleBodyProfileScale,
} from "@/domain/parametric-curves";
import { BODY_PROFILE_MAX_POINTS, type VaseDesign } from "@/domain/vase-design";
import { BODY_PROFILE_HEIGHT_GAP } from "@/editor/commands";
import {
  getCrossSectionPoint,
  getViewSilhouetteSample,
} from "@/geometry/vase-mesh";
import type {
  InteractionController,
  InteractionSource,
} from "@/input/interaction-controller";
import {
  createProjectedProfileDragContext,
  profileAtVisibleSide,
  updateProjectedProfileDrag,
  type ClientBounds,
  type ProjectedProfileDragContext,
} from "@/input/modeling-interactions";
import type { ProjectedControl } from "@/input/projected-controls";
import { profileInsertionCandidate } from "@/input/profile-insertion";
import type {
  ProjectedHoverState,
  ViewportGestureTarget,
  ViewportInteractionBridge,
} from "@/input/viewport-bridge";
import { useFrame, useThree } from "@react-three/fiber";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Vector3 } from "three";

export interface ProjectedProfileSnapshot {
  controls: readonly ProjectedControl<ViewportGestureTarget>[];
  canvasBounds: ClientBounds;
  interactionRegion: ClientBounds;
}

function projectionSignature(snapshot: ProjectedProfileSnapshot): string {
  return snapshot.controls
    .map((control) => {
      const geometry =
        control.geometry?.kind === "segment"
          ? `:${control.geometry.startClientX.toFixed(1)}:${control.geometry.startClientY.toFixed(1)}:${control.geometry.endClientX.toFixed(1)}:${control.geometry.endClientY.toFixed(1)}`
          : "";
      return `${control.target.id}:${control.clientX.toFixed(1)}:${control.clientY.toFixed(1)}${geometry}`;
    })
    .join("|");
}

export function ProjectedProfileProjector({
  active,
  cameraAzimuth,
  design,
  onProjection,
  viewportBridge,
}: {
  active: boolean;
  cameraAzimuth: number;
  design: VaseDesign;
  onProjection: (snapshot: ProjectedProfileSnapshot | null) => void;
  viewportBridge: ViewportInteractionBridge;
}) {
  const { camera, gl } = useThree();
  const lastSignature = useRef("");

  useFrame(() => {
    const bounds = gl.domElement.getBoundingClientRect();
    if (bounds.width <= 1 || bounds.height <= 1) return;
    const project = (normalizedHeight: number, angle: number) => {
      const point = getCrossSectionPoint(design, normalizedHeight, angle);
      const projected = new Vector3(
        point.x * 0.01,
        point.y * 0.01 - design.height * 0.005,
        point.z * 0.01,
      ).project(camera);
      return {
        x: bounds.left + ((projected.x + 1) / 2) * bounds.width,
        y: bounds.top + ((1 - projected.y) / 2) * bounds.height,
      };
    };
    const sides = ["left", "right"] as const;
    const pixelsPerModelUnit = Math.max(0.1, camera.zoom * 0.01);
    const profileHeightPx = Math.max(40, design.height * pixelsPerModelUnit);
    const allControls: ProjectedControl<ViewportGestureTarget>[] =
      sides.flatMap((side) => {
        const profile = profileAtVisibleSide(design, cameraAzimuth, side);
        const points: ProjectedControl<ViewportGestureTarget>[] = profile.map(
          (point) => {
            const silhouette = getViewSilhouetteSample(
              design,
              point.normalizedHeight,
              cameraAzimuth,
              side,
            );
            const client = project(point.normalizedHeight, silhouette.angle);
            const oppositeSilhouette = getViewSilhouetteSample(
              design,
              point.normalizedHeight,
              cameraAzimuth,
              side === "left" ? "right" : "left",
            );
            const oppositeClient = project(
              point.normalizedHeight,
              oppositeSilhouette.angle,
            );
            const sideBoundaryX = (client.x + oppositeClient.x) / 2;
            const anchor = {
              clientX: client.x,
              clientY: client.y,
              normalizedHeight: point.normalizedHeight,
              scale: point.scale,
              pixelsPerModelUnit,
              profileHeightPx,
            };
            return {
              target: {
                kind: "profile" as const,
                id: `vase-profile-${side}-${point.id}`,
                handle: {
                  pointId: point.id,
                  side,
                  direction: silhouette.angle,
                  clientX: client.x,
                  clientY: client.y,
                  distance: 0,
                },
                anchor,
              },
              clientX: client.x,
              clientY: client.y,
              hitRadius: 30,
              pointerHitRadius: 24,
              magnetRadius: 14,
              releasePadding: 10,
              priority: 3,
              acceptPoint: (clientX: number) =>
                side === "left"
                  ? clientX <= sideBoundaryX + 4
                  : clientX >= sideBoundaryX - 4,
            };
          },
        );
        if (profile.length >= BODY_PROFILE_MAX_POINTS) return points;
        const pointId = createAvailablePointId(
          design.profileSymmetry === "independent"
            ? "profile-angular"
            : "profile",
          profile.map((point) => point.id),
        );
        const additions = profile.slice(0, -1).flatMap((point, index) => {
          const next = profile[index + 1];
          const minimumHeight =
            point.normalizedHeight + BODY_PROFILE_HEIGHT_GAP;
          const maximumHeight = next.normalizedHeight - BODY_PROFILE_HEIGHT_GAP;
          if (maximumHeight <= minimumHeight) return [];
          const gapId = `vase-profile-add-${side}-${point.id}-${next.id}`;
          const targetAt = (
            normalizedHeight: number,
            clientX: number,
            clientY: number,
          ): Extract<ViewportGestureTarget, { kind: "profile-add" }> => {
            const silhouette = getViewSilhouetteSample(
              design,
              normalizedHeight,
              cameraAzimuth,
              side,
            );
            const candidate = profileInsertionCandidate(
              profile,
              normalizedHeight,
            );
            const scale =
              candidate.scale ??
              sampleBodyProfileScale(profile, normalizedHeight);
            return {
              kind: "profile-add",
              id: gapId,
              pointId,
              side,
              direction: silhouette.angle,
              normalizedHeight,
              scale,
              anchor: {
                clientX,
                clientY,
                normalizedHeight,
                scale,
                pixelsPerModelUnit,
                profileHeightPx,
              },
            };
          };
          const segmentCount = Math.max(
            4,
            Math.ceil((maximumHeight - minimumHeight) * 64),
          );
          const samples = Array.from(
            { length: segmentCount + 1 },
            (_, sampleIndex) => {
              const normalizedHeight =
                minimumHeight +
                (sampleIndex / segmentCount) * (maximumHeight - minimumHeight);
              const silhouette = getViewSilhouetteSample(
                design,
                normalizedHeight,
                cameraAzimuth,
                side,
              );
              return {
                normalizedHeight,
                client: project(normalizedHeight, silhouette.angle),
              };
            },
          );
          return samples.slice(0, -1).map((sample, sampleIndex) => {
            const nextSample = samples[sampleIndex + 1];
            const midpointHeight =
              (sample.normalizedHeight + nextSample.normalizedHeight) / 2;
            const midpoint = {
              x: (sample.client.x + nextSample.client.x) / 2,
              y: (sample.client.y + nextSample.client.y) / 2,
            };
            const oppositeSilhouette = getViewSilhouetteSample(
              design,
              midpointHeight,
              cameraAzimuth,
              side === "left" ? "right" : "left",
            );
            const oppositeClient = project(
              midpointHeight,
              oppositeSilhouette.angle,
            );
            const sideBoundaryX = (midpoint.x + oppositeClient.x) / 2;
            return {
              target: targetAt(midpointHeight, midpoint.x, midpoint.y),
              clientX: midpoint.x,
              clientY: midpoint.y,
              hitRadius: 24,
              pointerHitRadius: 18,
              magnetRadius: 12,
              releasePadding: 10,
              priority: 0,
              acceptPoint: (clientX: number) =>
                side === "left"
                  ? clientX <= sideBoundaryX + 4
                  : clientX >= sideBoundaryX - 4,
              geometry: {
                kind: "segment" as const,
                startClientX: sample.client.x,
                startClientY: sample.client.y,
                endClientX: nextSample.client.x,
                endClientY: nextSample.client.y,
              },
              resolveTarget: (projection: {
                clientX: number;
                clientY: number;
                parameter: number;
              }) => {
                const normalizedHeight =
                  sample.normalizedHeight +
                  (nextSample.normalizedHeight - sample.normalizedHeight) *
                    projection.parameter;
                return targetAt(
                  normalizedHeight,
                  projection.clientX,
                  projection.clientY,
                );
              },
            };
          });
        });
        return [...points, ...additions];
      });
    const controls = active ? allControls : [];
    const edgeSamples = sides.flatMap((side) =>
      Array.from({ length: 33 }, (_, index) => {
        const normalizedHeight = index / 32;
        const silhouette = getViewSilhouetteSample(
          design,
          normalizedHeight,
          cameraAzimuth,
          side,
        );
        return project(normalizedHeight, silhouette.angle);
      }),
    );
    const minX = Math.min(...edgeSamples.map((point) => point.x));
    const maxX = Math.max(...edgeSamples.map((point) => point.x));
    const minY = Math.min(...edgeSamples.map((point) => point.y));
    const maxY = Math.max(...edgeSamples.map((point) => point.y));
    const padding = 30;
    const interactionRegion = {
      left: Math.max(bounds.left, minX - padding),
      top: Math.max(bounds.top, minY - padding),
      width:
        Math.min(bounds.left + bounds.width, maxX + padding) -
        Math.max(bounds.left, minX - padding),
      height:
        Math.min(bounds.top + bounds.height, maxY + padding) -
        Math.max(bounds.top, minY - padding),
    };
    const snapshot = {
      controls,
      canvasBounds: {
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
      },
      interactionRegion,
    };
    if (active)
      viewportBridge.updateProjectedControls("vase-profile", controls);
    else viewportBridge.clearProjectedControls("vase-profile");
    viewportBridge.updateInteractionRegion("vase", interactionRegion);
    const signature = `${projectionSignature(snapshot)}:${bounds.left.toFixed(1)}:${bounds.top.toFixed(1)}:${interactionRegion.left.toFixed(1)}:${interactionRegion.top.toFixed(1)}:${interactionRegion.width.toFixed(1)}:${interactionRegion.height.toFixed(1)}`;
    if (signature !== lastSignature.current) {
      lastSignature.current = signature;
      onProjection(snapshot);
    }
  });

  useEffect(() => {
    lastSignature.current = "";
    if (!active) viewportBridge.clearProjectedControls("vase-profile");
  }, [active, onProjection, viewportBridge]);

  useEffect(
    () => () => {
      viewportBridge.clearProjectedControls("vase-profile");
      viewportBridge.clearInteractionRegion("vase");
      onProjection(null);
    },
    [onProjection, viewportBridge],
  );

  return null;
}

interface PointerDrag {
  interactionId: string;
  source: InteractionSource;
  context: ProjectedProfileDragContext;
}

export function ProjectedProfileOverlay({
  design,
  gestureHover,
  interactionController,
  onSelectPoint,
  onSelectSide,
  selectedPointId,
  showDebugTargets,
  snapshot,
  viewportBridge,
}: {
  design: VaseDesign;
  gestureHover: ProjectedHoverState;
  interactionController: InteractionController;
  onSelectPoint: (pointId: string | null) => void;
  onSelectSide: (side: "shared" | "left" | "right") => void;
  selectedPointId: string | null;
  showDebugTargets: boolean;
  snapshot: ProjectedProfileSnapshot | null;
  viewportBridge: ViewportInteractionBridge;
}) {
  const dragRef = useRef<PointerDrag | null>(null);
  const [pointerHover, setPointerHover] = useState<{
    target: Extract<ViewportGestureTarget, { kind: "profile" | "profile-add" }>;
    clientX: number;
    clientY: number;
  } | null>(null);
  const local = (snapshot?.controls ?? []).map((control) => ({
    ...control,
    x: control.clientX - (snapshot?.canvasBounds.left ?? 0),
    y: control.clientY - (snapshot?.canvasBounds.top ?? 0),
  }));
  const hoveredPointControl = local.find(
    (control) =>
      control.target.kind === "profile" &&
      (control.target.id === pointerHover?.target.id ||
        control.target.id === gestureHover.id),
  );
  const insertionReason = hoveredPointControl
    ? hoveredPointControl.target.kind === "profile" &&
      (hoveredPointControl.target.anchor.normalizedHeight <=
        BODY_PROFILE_HEIGHT_GAP ||
        hoveredPointControl.target.anchor.normalizedHeight >=
          1 - BODY_PROFILE_HEIGHT_GAP)
      ? "Fixed endpoint · insert inside the profile gap"
      : "Too close to an existing Shape point"
    : local.some((control) => control.geometry?.kind === "segment")
      ? null
      : "Maximum Shape points reached";

  const begin = (
    event: ReactPointerEvent<SVGElement>,
    target: Extract<ViewportGestureTarget, { kind: "profile" | "profile-add" }>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const source: InteractionSource =
      event.pointerType === "touch" ? "touch" : "pointer";
    const interactionId = `vase-profile-${event.pointerId}`;
    if (!interactionController.beginInteraction(source, interactionId)) return;
    const add = target.kind === "profile-add";
    const pointId = add ? target.pointId : target.handle.pointId;
    const side = add ? target.side : target.handle.side;
    const direction = add ? target.direction : target.handle.direction;
    const context = createProjectedProfileDragContext(
      design,
      pointId,
      side,
      direction,
      target.anchor,
      add,
    );
    dragRef.current = { interactionId, source, context };
    onSelectPoint(pointId);
    onSelectSide(design.profileSymmetry === "independent" ? side : "shared");
    if (add) {
      interactionController.updateInteraction(
        source,
        interactionId,
        updateProjectedProfileDrag(context, context.start),
      );
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const resolvePointer = (event: ReactPointerEvent<SVGElement>) => {
    const result = viewportBridge.resolve(event.clientX, event.clientY, {
      mode: "pointer",
      accept: (target) =>
        target.kind === "profile" || target.kind === "profile-add",
    });
    if (
      !result ||
      (result.target.kind !== "profile" && result.target.kind !== "profile-add")
    ) {
      setPointerHover(null);
      return null;
    }
    const target = result.target;
    setPointerHover({
      target,
      clientX: result.snapClientX,
      clientY: result.snapClientY,
    });
    return target;
  };

  const finish = (commit: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (commit) {
      interactionController.commitInteraction(drag.source, drag.interactionId);
    } else {
      interactionController.cancelInteraction(drag.source, drag.interactionId);
    }
    dragRef.current = null;
  };

  useEffect(
    () => () => {
      const drag = dragRef.current;
      if (drag) {
        interactionController.cancelInteraction(
          drag.source,
          drag.interactionId,
        );
      }
    },
    [interactionController],
  );
  if (!snapshot) return null;
  return (
    <svg
      aria-label="Shape controls projected on the visible vase silhouette"
      className="projected-profile-overlay"
      data-testid="projected-profile-overlay"
      onPointerCancel={() => finish(false)}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag) return;
        interactionController.updateInteraction(
          drag.source,
          drag.interactionId,
          updateProjectedProfileDrag(drag.context, {
            x: event.clientX,
            y: event.clientY,
          }),
        );
      }}
      onPointerUp={() => finish(true)}
      viewBox={`0 0 ${snapshot.canvasBounds.width} ${snapshot.canvasBounds.height}`}
    >
      {local
        .filter((control) => control.target.kind === "profile")
        .map((control) => {
          const target = control.target as Extract<
            ViewportGestureTarget,
            { kind: "profile" }
          >;
          const pointId = target.handle.pointId;
          const hovered =
            pointerHover?.target.id === target.id ||
            gestureHover.id === target.id;
          const armed = gestureHover.id === target.id && gestureHover.armed;
          return (
            <g
              className={`projected-profile-control point ${hovered ? "hovered" : ""} ${armed ? "armed" : ""} ${selectedPointId === pointId ? "selected" : ""}`}
              data-target-id={target.id}
              data-testid={target.id}
              key={target.id}
            >
              {showDebugTargets ? (
                <>
                  <circle
                    className="projected-profile-debug-radius"
                    cx={control.x}
                    cy={control.y}
                    r={control.hitRadius}
                  />
                  <circle
                    className="projected-profile-debug-magnet"
                    cx={control.x}
                    cy={control.y}
                    r={control.magnetRadius ?? 14}
                  />
                </>
              ) : null}
              <circle
                aria-label={`Shape point ${pointId}`}
                className="projected-profile-hit"
                cx={control.x}
                cy={control.y}
                onPointerDown={(event) => begin(event, target)}
                onPointerEnter={(event) => resolvePointer(event)}
                onPointerLeave={() => setPointerHover(null)}
                onPointerMove={(event) => resolvePointer(event)}
                r={control.pointerHitRadius ?? 24}
                role="button"
                tabIndex={0}
              />
              <circle
                className="projected-profile-dot"
                cx={control.x}
                cy={control.y}
                r={selectedPointId === pointId ? 6 : 4.5}
              />
            </g>
          );
        })}
      {local
        .filter((control) => control.geometry?.kind === "segment")
        .map((control, index) => {
          const geometry = control.geometry as Extract<
            NonNullable<typeof control.geometry>,
            { kind: "segment" }
          >;
          const x1 = geometry.startClientX - snapshot.canvasBounds.left;
          const y1 = geometry.startClientY - snapshot.canvasBounds.top;
          const x2 = geometry.endClientX - snapshot.canvasBounds.left;
          const y2 = geometry.endClientY - snapshot.canvasBounds.top;
          return (
            <g key={`${control.target.id}-${index}`}>
              {showDebugTargets ? (
                <>
                  <line
                    className="projected-profile-debug-segment"
                    x1={x1}
                    x2={x2}
                    y1={y1}
                    y2={y2}
                    style={{ strokeWidth: control.hitRadius * 2 }}
                  />
                  <line
                    className="projected-profile-debug-segment magnet"
                    x1={x1}
                    x2={x2}
                    y1={y1}
                    y2={y2}
                    style={{ strokeWidth: (control.magnetRadius ?? 12) * 2 }}
                  />
                </>
              ) : null}
              <line
                aria-label="Add Shape point"
                className="projected-profile-segment-hit"
                data-profile-height={
                  control.target.kind === "profile-add"
                    ? control.target.normalizedHeight.toFixed(4)
                    : undefined
                }
                onPointerDown={(event) => {
                  const target = resolvePointer(event);
                  if (target) begin(event, target);
                }}
                onPointerEnter={(event) => resolvePointer(event)}
                onPointerLeave={() => setPointerHover(null)}
                onPointerMove={(event) => resolvePointer(event)}
                role="button"
                strokeWidth={(control.pointerHitRadius ?? 18) * 2}
                tabIndex={0}
                x1={x1}
                x2={x2}
                y1={y1}
                y2={y2}
              />
            </g>
          );
        })}
      {(() => {
        const pointerAdd =
          pointerHover?.target.kind === "profile-add" ? pointerHover : null;
        const gestureAdd =
          gestureHover.targetKind === "profile-add" &&
          gestureHover.clientX !== null &&
          gestureHover.clientY !== null
            ? {
                clientX: gestureHover.clientX,
                clientY: gestureHover.clientY,
              }
            : null;
        const add = pointerAdd ?? gestureAdd;
        if (!add) return null;
        const x = add.clientX - snapshot.canvasBounds.left;
        const y = add.clientY - snapshot.canvasBounds.top;
        return (
          <g
            className={`projected-profile-control add hovered ${gestureHover.armed ? "armed" : ""}`}
            data-testid="projected-profile-add-cursor"
          >
            <circle
              className="projected-profile-plus-ring"
              cx={x}
              cy={y}
              r={gestureHover.armed ? 9 : 7}
            />
            <text x={x} y={y + 3.5}>
              +
            </text>
            {showDebugTargets ? (
              <text
                className="projected-profile-debug-label"
                x={x + 12}
                y={y - 10}
              >
                {`${gestureHover.state} · d=${gestureHover.distance?.toFixed(1) ?? "—"} · p=${gestureHover.priority ?? 0}`}
              </text>
            ) : null}
          </g>
        );
      })()}
      {insertionReason ? (
        <g
          className="projected-profile-insertion-reason"
          transform={`translate(${hoveredPointControl?.x ?? 16} ${(hoveredPointControl?.y ?? 18) + 18})`}
        >
          <rect height="20" rx="8" width="190" x="0" y="0" />
          <text x="9" y="13">
            {insertionReason}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

"use client";

import { LOCAL_SECTOR_COUNT, type VaseDesign } from "@/domain/vase-design";
import { createAvailablePointId } from "@/domain/parametric-curves";
import type { DesignCommand } from "@/editor/commands";
import {
  getCrossSectionPoint,
  getCrossSectionPoints,
} from "@/geometry/vase-mesh";
import { createSpineFrames, rimNormal } from "@/geometry/rim-spine";
import type {
  InteractionController,
  InteractionSource,
} from "@/input/interaction-controller";
import {
  createRimDragContext,
  updateRimDrag,
  type RimDragContext,
  type RimInteractionTarget,
} from "@/input/modeling-interactions";
import { Line } from "@react-three/drei";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Vector3 } from "three";
import type { RimMode } from "./StepPanel";
import type { ProjectedHoverState } from "@/input/viewport-bridge";
import {
  deriveRimFeedbackPhase,
  type RimFeedbackPhase,
} from "@/input/rim-feedback";

type ResizeAxis = "x" | "z";

interface DragState {
  pointerId: number;
  source: InteractionSource;
  interactionId: string;
  context: RimDragContext;
  moved: boolean;
}

export interface RimInteractionFeedback {
  phase: RimFeedbackPhase;
  handleId: string | null;
  source: "pointer" | "touch" | "gesture" | null;
}

function tuple(vector: {
  x: number;
  y: number;
  z: number;
}): [number, number, number] {
  return [vector.x, vector.y, vector.z];
}

export function RimSculptHandles({
  design,
  mode,
  linked,
  active,
  selectedPointId,
  onSelectPoint,
  onCommit,
  interactionController,
  gestureFeedback,
  onInteractionFeedback,
}: {
  design: VaseDesign;
  mode: RimMode;
  linked: boolean;
  active: boolean;
  selectedPointId: string | null;
  onSelectPoint: (pointId: string | null) => void;
  onCommit: (command: DesignCommand) => void;
  interactionController: InteractionController;
  gestureFeedback: ProjectedHoverState;
  onInteractionFeedback: (feedback: RimInteractionFeedback) => void;
}) {
  const { camera } = useThree();
  const drag = useRef<DragState | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<string | null>(null);
  const [draggedHandle, setDraggedHandle] = useState<string | null>(null);
  const [releasedHandle, setReleasedHandle] = useState<string | null>(null);
  const [pointerDragMoved, setPointerDragMoved] = useState(false);
  const [sculptDragStart, setSculptDragStart] = useState<
    [number, number, number] | null
  >(null);
  const appliedTimer = useRef<number | null>(null);
  const previousGesture = useRef<{
    state: ProjectedHoverState["state"];
    id: string | null;
  }>({ state: "none", id: null });
  const gestureHoveredHandle =
    gestureFeedback.targetKind === "rim" ||
    gestureFeedback.targetKind === "rim-candidate"
      ? gestureFeedback.id
      : null;
  const center = useMemo(
    () => createSpineFrames(design, [1])[0].point,
    [design],
  );
  const normal = useMemo(() => rimNormal(design), [design]);
  const outline = useMemo(
    () =>
      getCrossSectionPoints(design, 1, 96).map(
        (point) => [point.x, point.y, point.z] as [number, number, number],
      ),
    [design],
  );
  const cardinal = useMemo(
    () => getCrossSectionPoints(design, 1, 4).slice(0, -1),
    [design],
  );
  const selectedPoint =
    design.rim.sculptPoints.find((point) => point.id === selectedPointId) ??
    null;
  const sculptCandidates = useMemo(
    () =>
      Array.from({ length: LOCAL_SECTOR_COUNT }, (_, index) => {
        const angle = (index / LOCAL_SECTOR_COUNT) * Math.PI * 2;
        return { angle, position: getCrossSectionPoint(design, 1, angle) };
      }),
    [design],
  );
  const feedbackPoint =
    design.rim.sculptPoints.find(
      (point) =>
        `sculpt-${point.id}` ===
        (draggedHandle ?? hoveredHandle ?? gestureHoveredHandle),
    ) ?? selectedPoint;
  const affectedArc = useMemo(() => {
    if (!feedbackPoint) return [];
    return Array.from({ length: 49 }, (_, index) => {
      const angle =
        feedbackPoint.angle -
        feedbackPoint.angularFalloff +
        (index / 48) * feedbackPoint.angularFalloff * 2;
      const point = getCrossSectionPoint(design, 1, angle);
      return [point.x, point.y, point.z] as [number, number, number];
    });
  }, [design, feedbackPoint]);
  const tangentGuide = useMemo(() => {
    if (!feedbackPoint) return [];
    return [-0.1, 0.1].map((delta) =>
      tuple(getCrossSectionPoint(design, 1, feedbackPoint.angle + delta)),
    );
  }, [design, feedbackPoint]);
  const feedbackHandle =
    releasedHandle ?? draggedHandle ?? hoveredHandle ?? gestureHoveredHandle;
  const feedbackPhase = deriveRimFeedbackPhase({
    releasedHandle,
    draggedHandle: pointerDragMoved ? draggedHandle : null,
    gestureState: gestureFeedback.state,
    gestureHandle: gestureHoveredHandle,
    hoveredHandle,
    hoveredIsSelected:
      Boolean(selectedPoint) && hoveredHandle === `sculpt-${selectedPoint?.id}`,
    selected: Boolean(selectedPoint || draggedHandle),
  });

  useEffect(() => {
    if (mode !== "sculpt" || !active) return;
    onInteractionFeedback({
      phase: feedbackPhase,
      handleId:
        feedbackHandle ?? (selectedPoint ? `sculpt-${selectedPoint.id}` : null),
      source: gestureHoveredHandle
        ? "gesture"
        : hoveredHandle || draggedHandle
          ? "pointer"
          : null,
    });
  }, [
    active,
    draggedHandle,
    feedbackHandle,
    feedbackPhase,
    gestureHoveredHandle,
    hoveredHandle,
    mode,
    onInteractionFeedback,
    releasedHandle,
    selectedPoint,
  ]);

  useEffect(() => {
    const previous = previousGesture.current;
    if (
      previous.state === "dragging" &&
      gestureFeedback.state !== "dragging" &&
      previous.id?.startsWith("sculpt-")
    ) {
      setReleasedHandle(previous.id);
      if (appliedTimer.current !== null) {
        window.clearTimeout(appliedTimer.current);
      }
      appliedTimer.current = window.setTimeout(() => {
        setReleasedHandle(null);
        setSculptDragStart(null);
      }, 520);
    }
    if (
      previous.state !== "dragging" &&
      gestureFeedback.state === "dragging" &&
      gestureHoveredHandle?.startsWith("sculpt-")
    ) {
      const point = design.rim.sculptPoints.find(
        (entry) => `sculpt-${entry.id}` === gestureHoveredHandle,
      );
      if (point) {
        setSculptDragStart(tuple(getCrossSectionPoint(design, 1, point.angle)));
      }
    }
    previousGesture.current = {
      state: gestureFeedback.state,
      id: gestureHoveredHandle,
    };
  }, [design, gestureFeedback.state, gestureHoveredHandle]);

  useEffect(
    () => () => {
      if (appliedTimer.current !== null) {
        window.clearTimeout(appliedTimer.current);
      }
    },
    [],
  );

  const cancelDrag = useCallback(() => {
    if (drag.current) {
      interactionController.cancelInteraction(
        drag.current.source,
        drag.current.interactionId,
      );
    }
    drag.current = null;
    setHoveredHandle(null);
    setDraggedHandle(null);
    setReleasedHandle(null);
    setPointerDragMoved(false);
    setSculptDragStart(null);
    onInteractionFeedback({ phase: "idle", handleId: null, source: null });
  }, [interactionController, onInteractionFeedback]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) {
        event.preventDefault();
        cancelDrag();
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        mode === "sculpt" &&
        selectedPointId &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        onCommit({
          type: "DELETE_RIM_SCULPT_POINT",
          pointId: selectedPointId,
        });
        onSelectPoint(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelDrag, mode, onCommit, onSelectPoint, selectedPointId]);

  useEffect(() => cancelDrag, [active, cancelDrag, mode]);

  const begin = (
    event: ThreeEvent<PointerEvent>,
    dragMode: RimMode,
    resizeAxis?: ResizeAxis,
    resizeSign?: number,
    sculptPointId?: string,
  ) => {
    if (!active) return;
    event.stopPropagation();
    const source: InteractionSource =
      event.nativeEvent.pointerType === "touch" ? "touch" : "pointer";
    const interactionId = `rim-${event.pointerId}`;
    if (!interactionController.beginInteraction(source, interactionId)) return;
    const target: RimInteractionTarget =
      dragMode === "resize"
        ? {
            mode: "resize",
            id: `resize-${resizeAxis}-${resizeSign}`,
            resizeAxis: resizeAxis ?? "x",
            resizeSign: resizeSign ?? 1,
          }
        : dragMode === "sculpt"
          ? {
              mode: "sculpt",
              id: `sculpt-${sculptPointId}`,
              sculptPointId: sculptPointId ?? "",
            }
          : dragMode === "tilt"
            ? { mode: "tilt", id: "tilt" }
            : { mode: "move", id: "move" };
    drag.current = {
      pointerId: event.pointerId,
      source,
      interactionId,
      context: createRimDragContext(design, target, {
        x: event.nativeEvent.clientX,
        y: event.nativeEvent.clientY,
      }),
      moved: false,
    };
    setPointerDragMoved(false);
    if (dragMode === "sculpt" && sculptPointId) {
      const point = design.rim.sculptPoints.find(
        (entry) => entry.id === sculptPointId,
      );
      if (point) {
        setSculptDragStart(tuple(getCrossSectionPoint(design, 1, point.angle)));
      }
    }
    setDraggedHandle(
      sculptPointId
        ? `sculpt-${sculptPointId}`
        : dragMode === "resize"
          ? `resize-${resizeAxis}-${resizeSign}`
          : dragMode,
    );
    const eventTarget = event.target as unknown as {
      setPointerCapture?: (pointerId: number) => void;
    };
    eventTarget.setPointerCapture?.(event.pointerId);
  };

  const update = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    current.moved = true;
    setPointerDragMoved(true);
    onInteractionFeedback({
      phase: "dragging",
      handleId: draggedHandle,
      source: current.source,
    });
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const forward = new Vector3();
    camera.getWorldDirection(forward);
    interactionController.updateInteraction(
      current.source,
      current.interactionId,
      updateRimDrag(
        current.context,
        { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY },
        { right, up, forward, zoom: camera.zoom },
        linked,
      ),
    );
  };

  const finish = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const completedHandle = draggedHandle;
    drag.current = null;
    setDraggedHandle(null);
    setPointerDragMoved(false);
    setReleasedHandle(completedHandle);
    interactionController.commitInteraction(
      current.source,
      current.interactionId,
    );
    onInteractionFeedback({
      phase: "applied",
      handleId: completedHandle,
      source: current.source,
    });
    appliedTimer.current = window.setTimeout(() => {
      setReleasedHandle(null);
      setSculptDragStart(null);
    }, 520);
  };

  const sharedEvents = {
    onPointerMove: update,
    onPointerUp: finish,
    onPointerCancel: cancelDrag,
  };
  const normalTip = {
    x: center.x + normal.x * 38,
    y: center.y + normal.y * 38,
    z: center.z + normal.z * 38,
  };

  if (!active) return null;
  return (
    <group position={[0, -design.height * 0.005, 0]} scale={0.01}>
      <Line
        color={mode === "tilt" ? "#ff8d5d" : "#63a5b7"}
        depthTest={false}
        lineWidth={mode === "resize" ? 3.4 : 1.8}
        points={outline}
        renderOrder={20}
      />
      {mode === "move" ? (
        <mesh
          {...sharedEvents}
          onPointerDown={(event) => begin(event, "move")}
          onPointerOut={() => setHoveredHandle(null)}
          onPointerOver={(event) => {
            event.stopPropagation();
            setHoveredHandle("move");
          }}
          position={tuple(center)}
          renderOrder={22}
          userData={{
            gestureTarget: {
              kind: "rim",
              id: "move",
              target: { mode: "move", id: "move" },
            },
          }}
        >
          <sphereGeometry
            args={[
              draggedHandle === "move" ||
              hoveredHandle === "move" ||
              gestureHoveredHandle === "move"
                ? 6.2
                : 5.2,
              20,
              20,
            ]}
          />
          <meshBasicMaterial
            color={
              draggedHandle === "move"
                ? "#fff0a8"
                : hoveredHandle === "move" || gestureHoveredHandle === "move"
                  ? "#ffab78"
                  : "#e98050"
            }
            depthTest={false}
          />
        </mesh>
      ) : null}
      {mode === "tilt" ? (
        <>
          <Line
            color="#ff8d5d"
            depthTest={false}
            lineWidth={3}
            points={[tuple(center), tuple(normalTip)]}
            renderOrder={21}
          />
          <mesh
            {...sharedEvents}
            onPointerDown={(event) => begin(event, "tilt")}
            onPointerOut={() => setHoveredHandle(null)}
            onPointerOver={(event) => {
              event.stopPropagation();
              setHoveredHandle("tilt");
            }}
            position={tuple(normalTip)}
            renderOrder={22}
            userData={{
              gestureTarget: {
                kind: "rim",
                id: "tilt",
                target: { mode: "tilt", id: "tilt" },
              },
            }}
          >
            <octahedronGeometry
              args={[
                draggedHandle === "tilt" ||
                hoveredHandle === "tilt" ||
                gestureHoveredHandle === "tilt"
                  ? 7
                  : 6,
                0,
              ]}
            />
            <meshBasicMaterial
              color={
                draggedHandle === "tilt"
                  ? "#fff0a8"
                  : hoveredHandle === "tilt" || gestureHoveredHandle === "tilt"
                    ? "#ffad78"
                    : "#ff6f3c"
              }
              depthTest={false}
            />
          </mesh>
        </>
      ) : null}
      {mode === "resize"
        ? cardinal.map((point, index) => {
            const axis: ResizeAxis = index % 2 === 0 ? "x" : "z";
            const sign = index < 2 ? 1 : -1;
            const handleId = `resize-${axis}-${sign}`;
            return (
              <group key={handleId}>
                <mesh
                  {...sharedEvents}
                  onPointerDown={(event) => begin(event, "resize", axis, sign)}
                  onPointerOut={() => setHoveredHandle(null)}
                  onPointerOver={(event) => {
                    event.stopPropagation();
                    setHoveredHandle(handleId);
                  }}
                  position={[point.x, point.y, point.z]}
                  renderOrder={22}
                  userData={{
                    gestureTarget: {
                      kind: "rim",
                      id: handleId,
                      target: {
                        mode: "resize",
                        id: handleId,
                        resizeAxis: axis,
                        resizeSign: sign,
                      },
                    },
                  }}
                >
                  <boxGeometry
                    args={[
                      draggedHandle === handleId ||
                      hoveredHandle === handleId ||
                      gestureHoveredHandle === handleId
                        ? 9.5
                        : 8,
                      draggedHandle === handleId ||
                      hoveredHandle === handleId ||
                      gestureHoveredHandle === handleId
                        ? 9.5
                        : 8,
                      draggedHandle === handleId ||
                      hoveredHandle === handleId ||
                      gestureHoveredHandle === handleId
                        ? 9.5
                        : 8,
                    ]}
                  />
                  <meshBasicMaterial
                    color={
                      draggedHandle === handleId
                        ? "#fff0a8"
                        : hoveredHandle === handleId ||
                            gestureHoveredHandle === handleId
                          ? "#8ac9d6"
                          : "#4f98aa"
                    }
                    depthTest={false}
                  />
                </mesh>
              </group>
            );
          })
        : null}
      {mode === "sculpt" ? (
        <>
          {affectedArc.length > 1 ? (
            <Line
              color={feedbackPhase === "dragging" ? "#fff0a8" : "#ffb068"}
              depthTest={false}
              lineWidth={
                feedbackPhase === "near"
                  ? 6
                  : feedbackPhase === "dragging"
                    ? 7
                    : 5
              }
              points={affectedArc}
              renderOrder={21}
            />
          ) : null}
          {tangentGuide.length === 2 &&
          (feedbackPhase === "selected" || feedbackPhase === "dragging") ? (
            <Line
              color="#fff6c9"
              dashed
              dashScale={12}
              depthTest={false}
              lineWidth={2.2}
              points={tangentGuide}
              renderOrder={23}
            />
          ) : null}
          {feedbackPhase === "dragging" && sculptDragStart && feedbackPoint ? (
            <Line
              color="#ffffff"
              dashed
              dashScale={10}
              depthTest={false}
              lineWidth={2.8}
              points={[
                sculptDragStart,
                tuple(getCrossSectionPoint(design, 1, feedbackPoint.angle)),
              ]}
              renderOrder={24}
            />
          ) : null}
          {sculptCandidates.map(({ angle, position }, index) => {
            const control = design.rim.sculptPoints.find(
              (point) =>
                Math.round((point.angle / (Math.PI * 2)) * LOCAL_SECTOR_COUNT) %
                  LOCAL_SECTOR_COUNT ===
                index,
            );
            const isSelected = control?.id === selectedPointId;
            const handleId = control
              ? `sculpt-${control.id}`
              : `rim-candidate-${index}`;
            const highlighted =
              isSelected ||
              hoveredHandle === handleId ||
              gestureHoveredHandle === handleId ||
              draggedHandle === handleId ||
              releasedHandle === handleId;
            const markerRadius =
              draggedHandle === handleId
                ? 6.4
                : hoveredHandle === handleId ||
                    gestureHoveredHandle === handleId
                  ? gestureFeedback.state === "armed"
                    ? 5.8
                    : 5.3
                  : isSelected
                    ? 5.2
                    : control
                      ? 4.1
                      : 2.4;
            return (
              <group key={`rim-candidate-${index}`}>
                <mesh
                  {...sharedEvents}
                  onPointerDown={(event) => {
                    if (control) {
                      onSelectPoint(control.id);
                      begin(event, "sculpt", undefined, undefined, control.id);
                      return;
                    }
                    event.stopPropagation();
                    const id = createAvailablePointId(
                      "rim-sculpt",
                      design.rim.sculptPoints.map((point) => point.id),
                    );
                    onCommit({
                      type: "ADD_RIM_SCULPT_POINT",
                      point: {
                        id,
                        angle,
                        offset: { x: 0, y: 0, z: 0 },
                        angularFalloff: Math.PI / 5,
                        verticalFalloff: 0.32,
                      },
                    });
                    onSelectPoint(id);
                    const createdHandle = `sculpt-${id}`;
                    setHoveredHandle(createdHandle);
                    setReleasedHandle(createdHandle);
                    if (appliedTimer.current !== null) {
                      window.clearTimeout(appliedTimer.current);
                    }
                    appliedTimer.current = window.setTimeout(
                      () => setReleasedHandle(null),
                      520,
                    );
                  }}
                  onPointerOut={() => setHoveredHandle(null)}
                  onPointerOver={(event) => {
                    event.stopPropagation();
                    setHoveredHandle(handleId);
                  }}
                  position={[position.x, position.y, position.z]}
                  renderOrder={22}
                  userData={{
                    gestureTarget: control
                      ? {
                          kind: "rim",
                          id: handleId,
                          target: {
                            mode: "sculpt",
                            id: handleId,
                            sculptPointId: control.id,
                          },
                        }
                      : {
                          kind: "rim-candidate",
                          id: handleId,
                          angle,
                          sectorIndex: index,
                        },
                  }}
                >
                  <sphereGeometry args={[markerRadius, 14, 14]} />
                  <meshBasicMaterial
                    color={
                      draggedHandle === handleId
                        ? "#ffffff"
                        : hoveredHandle === handleId ||
                            gestureHoveredHandle === handleId
                          ? "#ffbd87"
                          : isSelected
                            ? "#fff0a8"
                            : control
                              ? "#eb8755"
                              : "#75a9b5"
                    }
                    depthTest={false}
                    opacity={control || isSelected ? 1 : 0.55}
                    transparent={!control && !isSelected}
                  />
                </mesh>
                {highlighted ? (
                  <mesh
                    position={[position.x, position.y, position.z]}
                    renderOrder={24}
                  >
                    <sphereGeometry args={[markerRadius + 1.15, 14, 14]} />
                    <meshBasicMaterial
                      color={
                        feedbackPhase === "dragging" ? "#ffffff" : "#ffdfaa"
                      }
                      depthTest={false}
                      transparent
                      opacity={0.9}
                      wireframe
                    />
                  </mesh>
                ) : null}
              </group>
            );
          })}
        </>
      ) : null}
    </group>
  );
}

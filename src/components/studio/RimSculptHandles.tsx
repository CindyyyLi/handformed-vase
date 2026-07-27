"use client";

import { LOCAL_SECTOR_COUNT, type VaseDesign } from "@/domain/vase-design";
import { createAvailablePointId } from "@/domain/parametric-curves";
import type { DesignCommand } from "@/editor/commands";
import {
  getCrossSectionPoint,
  getCrossSectionPoints,
  sampleProfile,
} from "@/geometry/vase-mesh";
import {
  createSpineFrames,
  rimNormal,
  rotateFrame,
} from "@/geometry/rim-spine";
import { Line } from "@react-three/drei";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Vector3 } from "three";
import type { RimMode } from "./StepPanel";

type ResizeAxis = "x" | "z";

interface DragState {
  pointerId: number;
  mode: RimMode;
  startClientX: number;
  startClientY: number;
  startOffset: VaseDesign["rim"]["offset"];
  startTilt: VaseDesign["rim"]["tilt"];
  startScale: VaseDesign["rim"]["scale"];
  startSculptOffset?: VaseDesign["rim"]["sculptPoints"][number]["offset"];
  sculptPointId?: string;
  resizeAxis?: ResizeAxis;
  resizeSign?: number;
  pending: DesignCommand | null;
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
  onPreview,
  onCommit,
}: {
  design: VaseDesign;
  mode: RimMode;
  linked: boolean;
  active: boolean;
  selectedPointId: string | null;
  onSelectPoint: (pointId: string | null) => void;
  onPreview: (command: DesignCommand | null) => void;
  onCommit: (command: DesignCommand) => void;
}) {
  const { camera } = useThree();
  const drag = useRef<DragState | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<string | null>(null);
  const [draggedHandle, setDraggedHandle] = useState<string | null>(null);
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
  const frame = useMemo(
    () =>
      rotateFrame(
        createSpineFrames(design, [1])[0],
        sampleProfile(design, 1).rotation,
      ),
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
  const affectedArc = useMemo(() => {
    if (!selectedPoint) return [];
    return Array.from({ length: 49 }, (_, index) => {
      const angle =
        selectedPoint.angle -
        selectedPoint.angularFalloff +
        (index / 48) * selectedPoint.angularFalloff * 2;
      const point = getCrossSectionPoint(design, 1, angle);
      return [point.x, point.y, point.z] as [number, number, number];
    });
  }, [design, selectedPoint]);

  const cancelDrag = useCallback(() => {
    drag.current = null;
    setHoveredHandle(null);
    setDraggedHandle(null);
    onPreview(null);
  }, [onPreview]);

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
    dragMode: DragState["mode"],
    resizeAxis?: ResizeAxis,
    resizeSign?: number,
    sculptPointId?: string,
  ) => {
    if (!active) return;
    event.stopPropagation();
    drag.current = {
      pointerId: event.pointerId,
      mode: dragMode,
      startClientX: event.nativeEvent.clientX,
      startClientY: event.nativeEvent.clientY,
      startOffset: structuredClone(design.rim.offset),
      startTilt: structuredClone(design.rim.tilt),
      startScale: structuredClone(design.rim.scale),
      startSculptOffset: sculptPointId
        ? structuredClone(
            design.rim.sculptPoints.find((point) => point.id === sculptPointId)
              ?.offset,
          )
        : undefined,
      sculptPointId,
      resizeAxis,
      resizeSign,
      pending: null,
    };
    setDraggedHandle(
      sculptPointId
        ? `sculpt-${sculptPointId}`
        : dragMode === "resize"
          ? `resize-${resizeAxis}-${resizeSign}`
          : dragMode,
    );
    const target = event.target as unknown as {
      setPointerCapture?: (pointerId: number) => void;
    };
    target.setPointerCapture?.(event.pointerId);
  };

  const update = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const designUnitsPerPixel = 100 / Math.max(1, camera.zoom);
    const worldDelta = right
      .multiplyScalar(
        (event.nativeEvent.clientX - current.startClientX) *
          designUnitsPerPixel,
      )
      .add(
        up.multiplyScalar(
          -(event.nativeEvent.clientY - current.startClientY) *
            designUnitsPerPixel,
        ),
      );
    let command: DesignCommand;
    if (current.mode === "move") {
      command = {
        type: "SET_RIM_MOVE",
        offset: {
          x: current.startOffset.x + worldDelta.x,
          y: current.startOffset.y + worldDelta.y,
          z: current.startOffset.z + worldDelta.z,
        },
      };
    } else if (current.mode === "tilt") {
      const startNormal = rimNormal({
        ...design,
        rim: { ...design.rim, tilt: current.startTilt },
      });
      const requested = new Vector3(
        startNormal.x * 38,
        startNormal.y * 38,
        startNormal.z * 38,
      ).add(worldDelta);
      requested.y = Math.max(14, requested.y);
      command = {
        type: "SET_RIM_TILT",
        tilt: {
          x: (Math.atan2(requested.x, requested.y) * 180) / Math.PI,
          z: (Math.atan2(requested.z, requested.y) * 180) / Math.PI,
        },
      };
    } else if (current.mode === "resize") {
      const axis = current.resizeAxis ?? "x";
      const axisVector = axis === "x" ? frame.xAxis : frame.zAxis;
      const deltaAlongAxis =
        (worldDelta.x * axisVector.x +
          worldDelta.y * axisVector.y +
          worldDelta.z * axisVector.z) *
        (current.resizeSign ?? 1);
      const point = axis === "x" ? cardinal[0] : cardinal[1];
      const currentRadius = Math.max(
        8,
        Math.hypot(point.x - center.x, point.y - center.y, point.z - center.z),
      );
      const startingScale =
        axis === "x" ? current.startScale.x : current.startScale.z;
      const baseRadius = currentRadius / Math.max(0.4, startingScale);
      const requestedScale = startingScale + deltaAlongAxis / baseRadius;
      command = {
        type: "SET_RIM_RESIZE",
        linked,
        ...(linked || axis === "x" ? { scaleX: requestedScale } : {}),
        ...(!linked && axis === "z" ? { scaleZ: requestedScale } : {}),
      };
    } else {
      const startOffset = current.startSculptOffset ?? { x: 0, y: 0, z: 0 };
      const viewDirection = new Vector3();
      camera.getWorldDirection(viewDirection);
      const topView = Math.abs(viewDirection.y) > 0.82;
      command = {
        type: "MOVE_RIM_SCULPT_POINT",
        pointId: current.sculptPointId ?? "",
        offset: {
          x:
            startOffset.x +
            worldDelta.x * frame.xAxis.x +
            worldDelta.y * frame.xAxis.y +
            worldDelta.z * frame.xAxis.z,
          y:
            startOffset.y +
            (topView
              ? 0
              : worldDelta.x * frame.tangent.x +
                worldDelta.y * frame.tangent.y +
                worldDelta.z * frame.tangent.z),
          z:
            startOffset.z +
            worldDelta.x * frame.zAxis.x +
            worldDelta.y * frame.zAxis.y +
            worldDelta.z * frame.zAxis.z,
        },
      };
    }
    current.pending = command;
    onPreview(command);
  };

  const finish = (event: ThreeEvent<PointerEvent>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    drag.current = null;
    setDraggedHandle(null);
    if (current.pending) onCommit(current.pending);
    else onPreview(null);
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
        >
          <sphereGeometry
            args={[
              draggedHandle === "move" || hoveredHandle === "move" ? 6.2 : 5.2,
              20,
              20,
            ]}
          />
          <meshBasicMaterial
            color={
              draggedHandle === "move"
                ? "#fff0a8"
                : hoveredHandle === "move"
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
          >
            <octahedronGeometry
              args={[
                draggedHandle === "tilt" || hoveredHandle === "tilt" ? 7 : 6,
                0,
              ]}
            />
            <meshBasicMaterial
              color={
                draggedHandle === "tilt"
                  ? "#fff0a8"
                  : hoveredHandle === "tilt"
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
                >
                  <boxGeometry
                    args={[
                      draggedHandle === handleId || hoveredHandle === handleId
                        ? 9.5
                        : 8,
                      draggedHandle === handleId || hoveredHandle === handleId
                        ? 9.5
                        : 8,
                      draggedHandle === handleId || hoveredHandle === handleId
                        ? 9.5
                        : 8,
                    ]}
                  />
                  <meshBasicMaterial
                    color={
                      draggedHandle === handleId
                        ? "#fff0a8"
                        : hoveredHandle === handleId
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
              color="#ffb068"
              depthTest={false}
              lineWidth={5}
              points={affectedArc}
              renderOrder={21}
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
                  }}
                  onPointerOut={() => setHoveredHandle(null)}
                  onPointerOver={(event) => {
                    event.stopPropagation();
                    setHoveredHandle(handleId);
                  }}
                  position={[position.x, position.y, position.z]}
                  renderOrder={22}
                >
                  <sphereGeometry
                    args={[
                      draggedHandle === handleId
                        ? 6
                        : hoveredHandle === handleId
                          ? 5.2
                          : isSelected
                            ? 5.2
                            : control
                              ? 4.1
                              : 2.4,
                      14,
                      14,
                    ]}
                  />
                  <meshBasicMaterial
                    color={
                      draggedHandle === handleId
                        ? "#ffffff"
                        : hoveredHandle === handleId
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
              </group>
            );
          })}
        </>
      ) : null}
    </group>
  );
}

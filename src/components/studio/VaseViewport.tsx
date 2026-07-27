"use client";

import {
  FILAMENT_COLORS,
  LOCAL_SECTOR_COUNT,
  type VaseDesign,
} from "@/domain/vase-design";
import { generateVaseMesh, getCrossSectionPoints } from "@/geometry/vase-mesh";
import type { DesignCommand } from "@/editor/commands";
import type {
  InteractionController,
  InteractionSource,
} from "@/input/interaction-controller";
import { localDetailRadialDelta } from "@/input/modeling-interactions";
import {
  ViewportInteractionBridge,
  type SurfaceRegion,
  type ViewportGestureTarget,
  type ViewportProbeResult,
} from "@/input/viewport-bridge";
import { GESTURE_CONFIG } from "@/gesture/config";
import { finishStops, MATERIAL_PRESETS } from "@/render/material-presets";
import { ContactShadows, Grid, Line, OrbitControls } from "@react-three/drei";
import { Canvas, type ThreeEvent, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  Raycaster,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { RimMode, ShapeTool } from "./StepPanel";
import { BodyProfileOverlay } from "./BodyProfileOverlay";
import { RimSculptHandles } from "./RimSculptHandles";

export type { SurfaceRegion } from "@/input/viewport-bridge";

export type ViewPreset = "front" | "side" | "top" | "reset";

export interface CameraView {
  azimuth: number;
  elevation: number;
  zoom: number;
}

export const BODY_PROFILE_MAX_CAMERA_ELEVATION = (Math.PI * 68) / 180;

interface ViewRequest {
  preset: ViewPreset;
  nonce: number;
}

interface DragState extends SurfaceRegion {
  startClientX: number;
  outwardSign: number;
  interactionId: string;
  source: InteractionSource;
}

function nearestRegion(
  design: VaseDesign,
  point: { x: number; y: number; z: number },
): SurfaceRegion {
  const normalizedHeight = Math.min(1, Math.max(0, point.y / design.height));
  let ringIndex = 0;
  let ringDistance = Infinity;
  design.rings.forEach((ring, index) => {
    const distance = Math.abs(ring.normalizedHeight - normalizedHeight);
    if (distance < ringDistance) {
      ringDistance = distance;
      ringIndex = index;
    }
  });
  const angle = Math.atan2(point.z, point.x);
  const normalizedAngle =
    (((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
  const sectorIndex =
    Math.round(normalizedAngle * LOCAL_SECTOR_COUNT) % LOCAL_SECTOR_COUNT;
  return { ringIndex, sectorIndex };
}

function vertexColors(design: VaseDesign, positions: number[]): number[] {
  const stops = finishStops(design).map((value) => new Color(value));
  const colors: number[] = [];
  for (let index = 0; index < positions.length; index += 3) {
    const height = Math.min(
      1,
      Math.max(0, positions[index + 1] / design.height),
    );
    const scaled = height * Math.max(1, stops.length - 1);
    const lowerIndex = Math.min(stops.length - 1, Math.floor(scaled));
    const upperIndex = Math.min(stops.length - 1, lowerIndex + 1);
    const color = stops[lowerIndex]
      .clone()
      .lerp(stops[upperIndex], scaled - lowerIndex);
    colors.push(color.r, color.g, color.b);
  }
  return colors;
}

function VaseModel({
  design,
  selectedRing,
  selectedSector,
  shapeTool,
  orbitActive,
  localEditing,
  onSelectRing,
  onSelectRegion,
  createLocalDetailCommand,
  onLocalDetailLimit,
  interactionController,
}: {
  design: VaseDesign;
  selectedRing: number;
  selectedSector: number;
  shapeTool: ShapeTool;
  orbitActive: boolean;
  localEditing: boolean;
  onSelectRing: (ringIndex: number) => void;
  onSelectRegion: (region: SurfaceRegion) => void;
  createLocalDetailCommand: (
    region: SurfaceRegion,
    radialDelta: number,
  ) => DesignCommand;
  onLocalDetailLimit: () => void;
  interactionController: InteractionController;
}) {
  const meshData = useMemo(
    () => generateVaseMesh(design, { quality: "preview" }),
    [design],
  );
  const dragState = useRef<DragState | null>(null);
  const geometry = useMemo(() => {
    const next = new BufferGeometry();
    next.setAttribute(
      "position",
      new Float32BufferAttribute(meshData.positions, 3),
    );
    next.setAttribute(
      "normal",
      new Float32BufferAttribute(meshData.normals, 3),
    );
    next.setAttribute(
      "color",
      new Float32BufferAttribute(vertexColors(design, meshData.positions), 3),
    );
    next.setIndex(meshData.indices);
    next.computeBoundingSphere();
    return next;
  }, [design, meshData]);

  const material = MATERIAL_PRESETS[design.material];

  useEffect(() => () => geometry.dispose(), [geometry]);

  const selectedHeight = design.rings[selectedRing].normalizedHeight;
  const highlightPoints = useMemo(
    () =>
      getCrossSectionPoints(design, selectedHeight, 128).map(
        (point) => [point.x, point.y, point.z] as [number, number, number],
      ),
    [design, selectedHeight],
  );
  const regionPoint = useMemo(() => {
    const points = getCrossSectionPoints(
      design,
      selectedHeight,
      LOCAL_SECTOR_COUNT,
    );
    const point = points[selectedSector] ?? points[0];
    return [point.x, point.y, point.z] as [number, number, number];
  }, [design, selectedHeight, selectedSector]);

  const regionFromEvent = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const localPoint = (event.object as Mesh).worldToLocal(event.point.clone());
    return nearestRegion(design, localPoint);
  };

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    if (shapeTool !== "point" || orbitActive) return;
    event.stopPropagation();
    const region = regionFromEvent(event);
    onSelectRing(region.ringIndex);
    if (localEditing) onSelectRegion(region);
  };

  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!localEditing || orbitActive) return;
    event.stopPropagation();
    if (dragState.current) {
      const drag = dragState.current;
      const radialDelta = localDetailRadialDelta(
        drag.startClientX,
        event.nativeEvent.clientX,
        drag.outwardSign,
      );
      interactionController.updateInteraction(
        drag.source,
        drag.interactionId,
        Math.abs(radialDelta) >= 0.25
          ? createLocalDetailCommand(drag, radialDelta)
          : null,
      );
      if (Math.abs(radialDelta) >= 5.5) onLocalDetailLimit();
      return;
    }
    const region = regionFromEvent(event);
    onSelectRegion(region);
  };

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (shapeTool !== "point" || orbitActive) return;
    event.stopPropagation();
    const region = regionFromEvent(event);
    onSelectRegion(region);
    const element = event.nativeEvent.target as HTMLElement;
    const bounds = element.getBoundingClientRect();
    const source: InteractionSource =
      event.nativeEvent.pointerType === "touch" ? "touch" : "pointer";
    const interactionId = `local-detail-${event.pointerId}`;
    if (!interactionController.beginInteraction(source, interactionId)) return;
    dragState.current = {
      ...region,
      startClientX: event.nativeEvent.clientX,
      outwardSign:
        event.nativeEvent.clientX >= bounds.left + bounds.width / 2 ? 1 : -1,
      interactionId,
      source,
    };
    const target = event.target as unknown as {
      setPointerCapture?: (pointerId: number) => void;
    };
    target.setPointerCapture?.(event.pointerId);
  };

  const handlePointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!dragState.current) return;
    event.stopPropagation();
    const drag = dragState.current;
    dragState.current = null;
    interactionController.commitInteraction(drag.source, drag.interactionId);
  };

  const handlePointerCancel = useCallback(() => {
    const drag = dragState.current;
    if (!drag) return;
    dragState.current = null;
    interactionController.cancelInteraction(drag.source, drag.interactionId);
  }, [interactionController]);

  useEffect(() => handlePointerCancel, [handlePointerCancel]);

  return (
    <group position={[0, -design.height * 0.005, 0]} scale={0.01}>
      <mesh
        castShadow
        data-testid="vase-mesh"
        geometry={geometry}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerCancel={handlePointerCancel}
        onPointerUp={handlePointerUp}
        receiveShadow
        userData={{ gestureSurface: true }}
      >
        <meshPhysicalMaterial
          attenuationColor={FILAMENT_COLORS[design.color]}
          attenuationDistance={material.attenuationDistance}
          clearcoat={material.clearcoat}
          clearcoatRoughness={material.clearcoatRoughness}
          color="#ffffff"
          flatShading={design.geometryStyle !== "smooth"}
          ior={1.42}
          metalness={material.metalness}
          opacity={material.opacity}
          roughness={material.roughness}
          thickness={0.8}
          transmission={material.transmission}
          transparent={material.opacity < 1}
          vertexColors
          onBeforeCompile={(shader) => {
            shader.vertexShader =
              `varying float vHandformedLayerY;\n${shader.vertexShader}`.replace(
                "#include <begin_vertex>",
                "#include <begin_vertex>\nvHandformedLayerY = position.y;",
              );
            shader.fragmentShader =
              `varying float vHandformedLayerY;\n${shader.fragmentShader}`.replace(
                "#include <dithering_fragment>",
                `float handformedLayer = ${1 - material.layerStrength} + ${material.layerStrength} * sin(vHandformedLayerY * 5.23599);\ngl_FragColor.rgb *= handformedLayer;\n#include <dithering_fragment>`,
              );
          }}
        />
      </mesh>
      {shapeTool === "point" ? (
        <Line
          color="#f4b56f"
          depthTest={false}
          lineWidth={2.6}
          points={highlightPoints}
          renderOrder={10}
        />
      ) : null}
      {localEditing ? (
        <mesh position={regionPoint} renderOrder={12}>
          <sphereGeometry args={[2.4, 16, 16]} />
          <meshBasicMaterial color="#fff1bd" depthTest={false} />
        </mesh>
      ) : null}
    </group>
  );
}

function CameraRig({
  orbitActive,
  autoRotate,
  viewRequest,
  gestureOrbitRequest,
  onCameraViewChange,
}: {
  orbitActive: boolean;
  autoRotate: boolean;
  viewRequest: ViewRequest;
  gestureOrbitRequest: GestureOrbitRequest;
  onCameraViewChange: (view: CameraView) => void;
}) {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  const reportView = useCallback(() => {
    const horizontal = Math.hypot(camera.position.x, camera.position.z);
    onCameraViewChange({
      azimuth: Math.atan2(camera.position.z, camera.position.x),
      elevation: Math.atan2(camera.position.y, horizontal),
      zoom: camera.zoom,
    });
  }, [camera, onCameraViewChange]);

  useEffect(() => {
    const positions: Record<ViewPreset, [number, number, number]> = {
      front: [0, 0.35, 5.2],
      side: [5.2, 0.35, 0],
      top: [0, 5.7, 0.001],
      reset: [3.5, 1.4, 4.5],
    };
    camera.position.set(...positions[viewRequest.preset]);
    camera.up.set(0, 1, 0);
    controls.current?.target.set(0, 0, 0);
    controls.current?.update();
    reportView();
  }, [camera, reportView, viewRequest]);

  useEffect(() => {
    if (gestureOrbitRequest.nonce === 0) return;
    const radius = camera.position.length();
    const horizontal = Math.hypot(camera.position.x, camera.position.z);
    const azimuth =
      Math.atan2(camera.position.z, camera.position.x) +
      gestureOrbitRequest.deltaAzimuth;
    const elevation = Math.min(
      Math.PI / 2 - 0.04,
      Math.max(
        -Math.PI / 2 + 0.04,
        Math.atan2(camera.position.y, horizontal) +
          gestureOrbitRequest.deltaElevation,
      ),
    );
    const nextHorizontal = radius * Math.cos(elevation);
    camera.position.set(
      nextHorizontal * Math.cos(azimuth),
      radius * Math.sin(elevation),
      nextHorizontal * Math.sin(azimuth),
    );
    controls.current?.update();
    reportView();
  }, [camera, gestureOrbitRequest, reportView]);

  return (
    <OrbitControls
      autoRotate={autoRotate}
      autoRotateSpeed={0.7}
      enabled={orbitActive}
      enableDamping={false}
      enablePan={false}
      enableRotate={orbitActive}
      enableZoom={orbitActive}
      makeDefault
      maxDistance={8}
      maxPolarAngle={Math.PI - 0.03}
      minDistance={3}
      minPolarAngle={0.03}
      onChange={reportView}
      ref={controls}
      target={[0, 0, 0]}
    />
  );
}

export interface GestureOrbitRequest {
  deltaAzimuth: number;
  deltaElevation: number;
  nonce: number;
}

function GestureViewportResolver({
  design,
  bridge,
  allowSurface,
}: {
  design: VaseDesign;
  bridge: ViewportInteractionBridge;
  allowSurface: boolean;
}) {
  const { camera, gl, scene } = useThree();

  useEffect(
    () =>
      bridge.register(
        (clientX, clientY) => {
          const bounds = gl.domElement.getBoundingClientRect();
          const pointer = new Vector2(
            ((clientX - bounds.left) / bounds.width) * 2 - 1,
            -((clientY - bounds.top) / bounds.height) * 2 + 1,
          );
          let nearest: ViewportProbeResult | null = null;
          scene.traverse((object) => {
            const target = object.userData.gestureTarget as
              ViewportGestureTarget | undefined;
            if (!target) return;
            const projected = object
              .getWorldPosition(new Vector3())
              .project(camera);
            if (projected.z < -1 || projected.z > 1) return;
            const snapClientX =
              bounds.left + ((projected.x + 1) / 2) * bounds.width;
            const snapClientY =
              bounds.top + ((1 - projected.y) / 2) * bounds.height;
            const distance = Math.hypot(
              clientX - snapClientX,
              clientY - snapClientY,
            );
            if (
              distance <= GESTURE_CONFIG.cursorSnapRadiusPx &&
              (!nearest || distance < nearest.distance)
            ) {
              nearest = {
                target,
                snapClientX,
                snapClientY,
                distance,
              };
            }
          });
          if (nearest) return nearest;
          if (!allowSurface) return null;
          const raycaster = new Raycaster();
          raycaster.setFromCamera(pointer, camera);
          const intersection = raycaster
            .intersectObjects(scene.children, true)
            .find((entry) => entry.object.userData.gestureSurface === true);
          if (!intersection) return null;
          const localPoint = (intersection.object as Mesh).worldToLocal(
            intersection.point.clone(),
          );
          const region = nearestRegion(design, localPoint);
          return {
            target: {
              kind: "surface",
              id: `surface-${region.ringIndex}-${region.sectorIndex}`,
              region,
            },
            snapClientX: clientX,
            snapClientY: clientY,
            distance: 0,
          };
        },
        () => {
          const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
          const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
          const forward = new Vector3();
          camera.getWorldDirection(forward);
          return { right, up, forward, zoom: camera.zoom };
        },
      ),
    [allowSurface, bridge, camera, design, gl.domElement, scene],
  );
  return null;
}

function ViewToolbar({
  orbitActive,
  autoRotate,
  onOrbitChange,
  onView,
  onAutoRotateChange,
}: {
  orbitActive: boolean;
  autoRotate: boolean;
  onOrbitChange: (active: boolean) => void;
  onView: (preset: ViewPreset) => void;
  onAutoRotateChange: (active: boolean) => void;
}) {
  return (
    <div className="view-toolbar" aria-label="View controls">
      <span>View</span>
      <button
        aria-pressed={orbitActive}
        className={orbitActive ? "active" : ""}
        data-testid="view-orbit"
        onClick={() => onOrbitChange(!orbitActive)}
        type="button"
      >
        Orbit
      </button>
      {(["front", "side", "top"] as const).map((preset) => (
        <button key={preset} onClick={() => onView(preset)} type="button">
          {preset[0].toUpperCase() + preset.slice(1)}
        </button>
      ))}
      <button onClick={() => onView("reset")} type="button">
        Reset View
      </button>
      <button
        aria-pressed={autoRotate}
        className={autoRotate ? "active" : ""}
        onClick={() => onAutoRotateChange(!autoRotate)}
        type="button"
      >
        Auto Rotate
      </button>
    </div>
  );
}

export function VaseViewport({
  design,
  selectedRing,
  selectedSector,
  shapeTool,
  rimMode,
  linkRimProportions,
  selectedRimPointId,
  onSelectRimPoint,
  localEditing,
  reviewMode,
  orbitActive,
  orbitButtonActive,
  orbitModeActive,
  canResumeEditing,
  geometryEditingActive,
  cameraView,
  profileAzimuth,
  autoRotate,
  viewRequest,
  onOrbitChange,
  onCameraViewChange,
  onEditThisView,
  onFrontAndEdit,
  onAutoRotateChange,
  onView,
  onSelectRing,
  onSelectRegion,
  createLocalDetailCommand,
  selectedProfilePointId,
  onSelectProfilePoint,
  profileSide,
  onSelectProfileSide,
  onCommit,
  interactionController,
  viewportBridge,
  gestureHoveredHandle,
  gestureOrbitRequest,
}: {
  design: VaseDesign;
  selectedRing: number;
  selectedSector: number;
  shapeTool: ShapeTool;
  rimMode: RimMode;
  linkRimProportions: boolean;
  selectedRimPointId: string | null;
  onSelectRimPoint: (pointId: string | null) => void;
  localEditing: boolean;
  reviewMode: boolean;
  orbitActive: boolean;
  orbitButtonActive: boolean;
  orbitModeActive: boolean;
  canResumeEditing: boolean;
  geometryEditingActive: boolean;
  cameraView: CameraView;
  profileAzimuth: number;
  autoRotate: boolean;
  viewRequest: ViewRequest;
  onOrbitChange: (active: boolean) => void;
  onCameraViewChange: (view: CameraView) => void;
  onEditThisView: () => void;
  onFrontAndEdit: () => void;
  onAutoRotateChange: (active: boolean) => void;
  onView: (preset: ViewPreset) => void;
  onSelectRing: (ringIndex: number) => void;
  onSelectRegion: (region: SurfaceRegion) => void;
  createLocalDetailCommand: (
    region: SurfaceRegion,
    radialDelta: number,
  ) => DesignCommand;
  selectedProfilePointId: string | null;
  onSelectProfilePoint: (pointId: string | null) => void;
  profileSide: import("@/domain/vase-design").BodyProfileSide;
  onSelectProfileSide: (
    side: import("@/domain/vase-design").BodyProfileSide,
  ) => void;
  onCommit: (command: DesignCommand) => void;
  interactionController: InteractionController;
  viewportBridge: ViewportInteractionBridge;
  gestureHoveredHandle: string | null;
  gestureOrbitRequest: GestureOrbitRequest;
}) {
  const floor = -design.height * 0.005;
  const [safeLimitVisible, setSafeLimitVisible] = useState(false);
  const bodyProfileAvailable =
    Math.abs(cameraView.elevation) < BODY_PROFILE_MAX_CAMERA_ELEVATION;
  const instruction = reviewMode
    ? "360° preview · drag to inspect"
    : orbitModeActive
      ? "Orbit active · modeling paused"
      : shapeTool === "point"
        ? "Hover a region · drag outward or inward"
        : shapeTool === "rim"
          ? `Rim Sculpt · ${rimMode[0].toUpperCase() + rimMode.slice(1)}`
          : shapeTool === "profile"
            ? "Pull the outline · click between points to add"
            : "Scroll or pinch to zoom";

  return (
    <div
      aria-label={`${instruction}. Use the labeled view controls and Advanced rim inputs for keyboard-accessible adjustments.`}
      className={`viewport-shell tool-${shapeTool} ${orbitActive ? "orbit-active" : ""}`}
      data-camera-azimuth={cameraView.azimuth.toFixed(4)}
      data-camera-elevation={cameraView.elevation.toFixed(4)}
      data-camera-zoom={cameraView.zoom.toFixed(2)}
      data-interaction-mode={
        reviewMode ? "review" : orbitModeActive ? "orbit" : "edit"
      }
      data-orbit-controls-enabled={orbitActive ? "true" : "false"}
      data-profile-azimuth={profileAzimuth.toFixed(4)}
      data-testid="vase-viewport"
      role="region"
      tabIndex={0}
    >
      <Canvas
        camera={{
          position: [0, 0.35, 5.2],
          zoom: 174,
          near: 0.1,
          far: 100,
        }}
        dpr={[1, 1.75]}
        frameloop={autoRotate || reviewMode ? "always" : "demand"}
        gl={{
          antialias: true,
          outputColorSpace: SRGBColorSpace,
          preserveDrawingBuffer: true,
        }}
        shadows="basic"
        orthographic
      >
        <color attach="background" args={["#e7ecec"]} />
        <fog attach="fog" args={["#e7ecec", 7, 13]} />
        <hemisphereLight
          color="#ffffff"
          groundColor="#6f7a7d"
          intensity={1.85}
        />
        <directionalLight
          castShadow
          color="#f7fbff"
          intensity={3.5}
          position={[-3, 5, 4]}
          shadow-bias={-0.0001}
          shadow-mapSize-height={1024}
          shadow-mapSize-width={1024}
        />
        <directionalLight
          color="#a9d7ed"
          intensity={1.65}
          position={[4, 1, -3]}
        />
        <pointLight color="#d8cfff" intensity={0.75} position={[0, 3, 4]} />
        <VaseModel
          design={design}
          createLocalDetailCommand={createLocalDetailCommand}
          interactionController={interactionController}
          localEditing={localEditing}
          orbitActive={orbitActive}
          onLocalDetailLimit={() => {
            setSafeLimitVisible(true);
            window.setTimeout(() => setSafeLimitVisible(false), 1400);
          }}
          onSelectRegion={onSelectRegion}
          onSelectRing={onSelectRing}
          selectedRing={selectedRing}
          selectedSector={selectedSector}
          shapeTool={shapeTool}
        />
        <RimSculptHandles
          active={geometryEditingActive && shapeTool === "rim"}
          design={design}
          gestureHoveredHandle={gestureHoveredHandle}
          interactionController={interactionController}
          linked={linkRimProportions}
          mode={rimMode}
          selectedPointId={selectedRimPointId}
          onSelectPoint={onSelectRimPoint}
          onCommit={onCommit}
        />
        <GestureViewportResolver
          allowSurface={localEditing}
          bridge={viewportBridge}
          design={design}
        />
        <ContactShadows
          blur={2.8}
          far={5}
          opacity={0.24}
          position={[0, floor + 0.002, 0]}
          resolution={512}
          scale={7}
        />
        <Grid
          cellColor="#b7c1c2"
          cellSize={0.25}
          cellThickness={0.4}
          fadeDistance={6}
          fadeStrength={1.5}
          infiniteGrid
          position={[0, floor, 0]}
          sectionColor="#9da9ab"
          sectionSize={1}
          sectionThickness={0.6}
        />
        <CameraRig
          autoRotate={autoRotate || reviewMode}
          gestureOrbitRequest={gestureOrbitRequest}
          onCameraViewChange={onCameraViewChange}
          orbitActive={orbitActive || reviewMode}
          viewRequest={viewRequest}
        />
      </Canvas>
      {geometryEditingActive &&
      shapeTool === "profile" &&
      bodyProfileAvailable ? (
        <BodyProfileOverlay
          cameraAzimuth={profileAzimuth}
          design={design}
          onCommit={onCommit}
          interactionController={interactionController}
          onSelectPoint={onSelectProfilePoint}
          onSelectSide={onSelectProfileSide}
          profileSide={profileSide}
          selectedPointId={selectedProfilePointId}
        />
      ) : null}
      <ViewToolbar
        autoRotate={autoRotate}
        onAutoRotateChange={onAutoRotateChange}
        onOrbitChange={onOrbitChange}
        onView={onView}
        orbitActive={orbitButtonActive}
      />
      {canResumeEditing && orbitModeActive ? (
        <div
          className="orbit-edit-overlay"
          data-testid="orbit-edit-overlay"
          role="status"
        >
          <strong>ORBIT MODE</strong>
          <span>Choose the angle you want to shape.</span>
          <div>
            <button
              data-testid="edit-this-view"
              onClick={onEditThisView}
              type="button"
            >
              Edit This View
            </button>
            <button onClick={onFrontAndEdit} type="button">
              Front &amp; Edit
            </button>
          </div>
          <small>Esc also returns to editing.</small>
        </div>
      ) : null}
      {geometryEditingActive &&
      shapeTool === "profile" &&
      !bodyProfileAvailable ? (
        <div
          className="body-profile-unavailable"
          data-testid="body-profile-unavailable"
          role="status"
        >
          <strong>Body Profile unavailable</strong>
          <span>
            Body Profile is unavailable from Top or Bottom View. Orbit to a side
            angle to edit the silhouette.
          </span>
          <button onClick={() => onView("side")} type="button">
            Return to Side View
          </button>
        </div>
      ) : null}
      <div className="viewport-badge top-left">
        <span className="h-1.5 w-1.5 rounded-full bg-[#6c9bad]" /> Live
        printable geometry
      </div>
      <div className="viewport-badge bottom-center">{instruction}</div>
      {safeLimitVisible ? (
        <div className="viewport-safe-limit" role="status">
          Safe deformation limit reached
        </div>
      ) : null}
      <div className="viewport-scale" aria-hidden="true">
        <span>{design.height / 10} cm</span>
        <div />
        <span>0</span>
      </div>
    </div>
  );
}

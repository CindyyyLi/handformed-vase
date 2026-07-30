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
  computeOrbitCardPlacement,
  type OrbitCardPlacement,
} from "@/input/orbit-card-placement";
import {
  ViewportInteractionBridge,
  type ProjectedHoverState,
  type SurfaceRegion,
  type ViewportGestureTarget,
  type ViewportProbeResult,
} from "@/input/viewport-bridge";
import { GESTURE_CONFIG } from "@/gesture/config";
import type {
  BaseClayFeedback,
  ClayResponse,
  DwellDuration,
  HandShapingRuntimeState,
  VirtualHandMode,
} from "@/gesture/base-clay-types";
import type { VirtualHandStore } from "@/gesture/virtual-hand-store";
import { viewportDockMode } from "@/layout/viewport-docking";
import { baseOutlineDiameterMm, computeBaseFitZoom } from "@/render/base-fit";
import { gestureLatencyMonitor } from "@/gesture/latency-monitor";
import { finishStops, MATERIAL_PRESETS } from "@/render/material-presets";
import {
  BASE_PREVIEW_CAMERAS,
  BASE_PREVIEW_INTERVAL_MS,
  basePreviewSilhouette,
  basePreviewDesignToken,
  shouldRenderBasePreviews,
  type BasePreviewView,
} from "@/render/base-previews";
import { ContactShadows, Grid, Line, OrbitControls } from "@react-three/drei";
import {
  Canvas,
  type ThreeEvent,
  useFrame,
  useThree,
} from "@react-three/fiber";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  Raycaster,
  SRGBColorSpace,
  Vector2,
  Vector3,
  OrthographicCamera,
} from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { RimMode, ShapeTool, TransformTool } from "./StepPanel";
import { BodyProfileOverlay } from "./BodyProfileOverlay";
import { BaseContourOverlay } from "./BaseContourOverlay";
import {
  RimSculptHandles,
  type RimInteractionFeedback,
} from "./RimSculptHandles";
import { ViewCube } from "./ViewCube";
import type { StudioStep } from "./StudioHeader";
import { TransformOverlay } from "./TransformOverlay";
import {
  ProjectedProfileOverlay,
  ProjectedProfileProjector,
  type ProjectedProfileSnapshot,
} from "./ProjectedProfileControls";
import { BaseClayTutorial } from "./BaseClayTutorial";
import { OptionCards, SegmentedControl } from "./ControlPrimitives";

export type { SurfaceRegion } from "@/input/viewport-bridge";

export type ViewPreset =
  "front" | "back" | "left" | "right" | "side" | "top" | "reset";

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
  meshData,
}: {
  design: VaseDesign;
  meshData: ReturnType<typeof generateVaseMesh>;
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

function BaseMiniPreviews({
  design,
  meshData,
}: {
  design: VaseDesign;
  meshData: ReturnType<typeof generateVaseMesh>;
}) {
  const rootRef = useRef<HTMLElement | null>(null);
  const latestRef = useRef({ design, meshData });
  const [snapshot, setSnapshot] = useState({ design, meshData });
  const [intersecting, setIntersecting] = useState(true);
  const [documentVisible, setDocumentVisible] = useState(true);
  const lastUpdateRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    latestRef.current = { design, meshData };
  }, [design, meshData]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setIntersecting(entry?.isIntersecting ?? false),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const visibilityChange = () => setDocumentVisible(!document.hidden);
    visibilityChange();
    document.addEventListener("visibilitychange", visibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", visibilityChange);
  }, []);

  const rendering = shouldRenderBasePreviews({
    documentVisible,
    intersecting,
    collapsed: false,
  });
  useEffect(() => {
    if (!rendering) return;
    const elapsed = performance.now() - lastUpdateRef.current;
    const update = () => {
      timerRef.current = null;
      lastUpdateRef.current = performance.now();
      setSnapshot(latestRef.current);
    };
    if (elapsed >= BASE_PREVIEW_INTERVAL_MS) update();
    else {
      timerRef.current = window.setTimeout(
        update,
        BASE_PREVIEW_INTERVAL_MS - elapsed,
      );
    }
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [design, meshData, rendering]);

  const token = basePreviewDesignToken(snapshot.design);
  const silhouettes = useMemo(
    () => ({
      front: basePreviewSilhouette(snapshot.meshData, "front"),
      side: basePreviewSilhouette(snapshot.meshData, "side"),
    }),
    [snapshot.meshData],
  );
  const previewColor = FILAMENT_COLORS[snapshot.design.color];
  return (
    <aside
      aria-label="Live Base reference previews"
      className="base-mini-previews"
      data-preview-design={token}
      data-rendering={rendering ? "active" : "paused"}
      data-testid="base-mini-previews"
      ref={rootRef}
    >
      {(
        Object.entries(BASE_PREVIEW_CAMERAS) as Array<
          [BasePreviewView, (typeof BASE_PREVIEW_CAMERAS)[BasePreviewView]]
        >
      ).map(([view, camera]) => (
        <figure data-preview-view={view} key={view}>
          {rendering ? (
            <svg
              aria-label={`${camera.label} live vase preview`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              viewBox="0 0 100 136"
            >
              <path
                className="base-preview-shadow"
                d={silhouettes[view]}
                transform="translate(1.5 1.5)"
              />
              <path
                className="base-preview-silhouette"
                d={silhouettes[view]}
                fill={previewColor}
              />
            </svg>
          ) : null}
          <figcaption>{camera.label}</figcaption>
        </figure>
      ))}
    </aside>
  );
}

function MainRenderProbe() {
  useFrame(() => gestureLatencyMonitor.markRendered(performance.now()));
  return null;
}

function LiveBaseContourOverlay({
  feedbackStore,
  ...props
}: Omit<ComponentProps<typeof BaseContourOverlay>, "clayFeedback"> & {
  feedbackStore: VirtualHandStore;
}) {
  const feedback = useSyncExternalStore(
    feedbackStore.subscribe,
    feedbackStore.getSnapshot,
    feedbackStore.getServerSnapshot,
  );
  return <BaseContourOverlay {...props} clayFeedback={feedback} />;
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
  const transition = useRef<number | null>(null);
  const { camera, invalidate } = useThree();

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
      back: [0, 0.35, -5.2],
      left: [-5.2, 0.35, 0],
      right: [5.2, 0.35, 0],
      side: [5.2, 0.35, 0],
      top: [0, 5.7, 0.001],
      reset: [3.5, 1.4, 4.5],
    };
    if (transition.current !== null) cancelAnimationFrame(transition.current);
    const targetPosition = new Vector3(...positions[viewRequest.preset]);
    const targetUp =
      viewRequest.preset === "top"
        ? new Vector3(0, 0, -1)
        : new Vector3(0, 1, 0);
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const apply = (amount: number) => {
      camera.position.lerp(targetPosition, amount);
      camera.up.lerp(targetUp, amount).normalize();
      controls.current?.target.set(0, 0, 0);
      controls.current?.update();
      reportView();
      invalidate();
    };
    if (reducedMotion) {
      camera.position.copy(targetPosition);
      camera.up.copy(targetUp);
      apply(1);
      return;
    }
    const startedAt = performance.now();
    const fromPosition = camera.position.clone();
    const fromUp = camera.up.clone();
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / 320);
      const eased = 1 - Math.pow(1 - progress, 3);
      camera.position.copy(fromPosition).lerp(targetPosition, eased);
      camera.up.copy(fromUp).lerp(targetUp, eased).normalize();
      controls.current?.target.set(0, 0, 0);
      controls.current?.update();
      reportView();
      invalidate();
      transition.current = progress < 1 ? requestAnimationFrame(animate) : null;
    };
    transition.current = requestAnimationFrame(animate);
    return () => {
      if (transition.current !== null) {
        cancelAnimationFrame(transition.current);
        transition.current = null;
      }
    };
  }, [camera, invalidate, reportView, viewRequest]);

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

function BaseCameraFit({
  active,
  design,
  fitNonce,
  interactionActive,
  onCameraViewChange,
}: {
  active: boolean;
  design: VaseDesign;
  fitNonce: number;
  interactionActive: boolean;
  onCameraViewChange: (view: CameraView) => void;
}) {
  const { camera, invalidate, size } = useThree();
  const cameraRef = useRef(camera);
  const animationRef = useRef<number | null>(null);
  const lastSizeRef = useRef({ width: 0, height: 0 });
  const lastPresetRef = useRef<string | null>(null);
  const lastFitNonceRef = useRef(-1);
  const previousActiveRef = useRef(false);

  useEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  useEffect(() => {
    const fitCamera = cameraRef.current;
    if (!(fitCamera instanceof OrthographicCamera)) return;
    const wasActive = previousActiveRef.current;
    previousActiveRef.current = active;
    if (!active) {
      if (wasActive) {
        fitCamera.zoom = 174;
        fitCamera.updateProjectionMatrix();
        invalidate();
        const horizontal = Math.hypot(
          fitCamera.position.x,
          fitCamera.position.z,
        );
        onCameraViewChange({
          azimuth: Math.atan2(fitCamera.position.z, fitCamera.position.x),
          elevation: Math.atan2(fitCamera.position.y, horizontal),
          zoom: fitCamera.zoom,
        });
      }
      return;
    }
    if (interactionActive) return;
    const diameter = baseOutlineDiameterMm(design);
    const lastSize = lastSizeRef.current;
    const majorResize =
      lastSize.width === 0 ||
      Math.abs(lastSize.width - size.width) >= 40 ||
      Math.abs(lastSize.height - size.height) >= 40;
    const presetKey = `${design.crossSection}:${design.cornerRadius}`;
    const presetChanged = lastPresetRef.current !== presetKey;
    const explicitlyRequested = lastFitNonceRef.current !== fitNonce;
    lastSizeRef.current = { width: size.width, height: size.height };
    lastPresetRef.current = presetKey;
    lastFitNonceRef.current = fitNonce;
    if (!majorResize && !presetChanged && !explicitlyRequested) {
      return;
    }

    const targetZoom = computeBaseFitZoom({
      safeWidth: size.width,
      safeHeight: size.height,
      outlineDiameterMm: diameter,
    });
    const startZoom = fitCamera.zoom;
    if (animationRef.current !== null)
      cancelAnimationFrame(animationRef.current);
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const report = () => {
      const horizontal = Math.hypot(fitCamera.position.x, fitCamera.position.z);
      onCameraViewChange({
        azimuth: Math.atan2(fitCamera.position.z, fitCamera.position.x),
        elevation: Math.atan2(fitCamera.position.y, horizontal),
        zoom: fitCamera.zoom,
      });
    };
    if (reducedMotion || Math.abs(startZoom - targetZoom) < 0.5) {
      fitCamera.zoom = targetZoom;
      fitCamera.updateProjectionMatrix();
      invalidate();
      report();
      return;
    }
    const startedAt = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / 280);
      const eased = 1 - Math.pow(1 - progress, 3);
      fitCamera.zoom = startZoom + (targetZoom - startZoom) * eased;
      fitCamera.updateProjectionMatrix();
      invalidate();
      report();
      if (progress < 1) animationRef.current = requestAnimationFrame(animate);
      else {
        animationRef.current = null;
      }
    };
    animationRef.current = requestAnimationFrame(animate);
    return () => {
      if (animationRef.current !== null)
        cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    };
  }, [
    active,
    design,
    fitNonce,
    interactionActive,
    invalidate,
    onCameraViewChange,
    size.height,
    size.width,
  ]);
  return null;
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
        (clientX, clientY, options = {}) => {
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
            if (options.targetId && target.id !== options.targetId) return;
            if (options.accept && !options.accept(target)) return;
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
              distance <=
                GESTURE_CONFIG.cursorSnapRadiusPx +
                  (options.radiusPadding ?? 0) &&
              (!nearest ||
                distance - (target.kind === "rim" ? 2 : 1) * 1_000 <
                  nearest.distance - nearest.priority * 1_000)
            ) {
              nearest = {
                target,
                snapClientX,
                snapClientY,
                distance,
                hitRadius: GESTURE_CONFIG.cursorSnapRadiusPx,
                magnetRadius: 14,
                priority: target.kind === "rim" ? 2 : 1,
              };
            }
          });
          if (nearest) return nearest;
          if (!allowSurface || options.targetId) return null;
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
          const surfaceTarget: ViewportGestureTarget = {
            kind: "surface",
            id: `surface-${region.ringIndex}-${region.sectorIndex}`,
            region,
          };
          if (options.accept && !options.accept(surfaceTarget)) return null;
          return {
            target: surfaceTarget,
            snapClientX: clientX,
            snapClientY: clientY,
            distance: 0,
            hitRadius: 0,
            magnetRadius: 0,
            priority: 0,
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

function HandShapingUtility({
  design,
  meshData,
  dockMode,
  panel,
  tutorialReplayNonce,
  feedback,
  interactionActive,
  runtime,
  clayResponse,
  dwellDuration,
  virtualHandMode,
  onPanelChange,
  onTutorialOpenChange,
  onTutorialReplay,
  onClayResponseChange,
  onDwellDurationChange,
  onVirtualHandModeChange,
  onTurnOn,
  onTurnOff,
  viewportBridge,
  onView,
  orbitActive,
  autoRotate,
  onOrbitChange,
  onAutoRotateChange,
}: {
  design: VaseDesign;
  meshData: ReturnType<typeof generateVaseMesh>;
  dockMode: "rail" | "tray";
  panel: "tutorial" | "settings" | null;
  tutorialReplayNonce: number;
  feedback: BaseClayFeedback;
  interactionActive: boolean;
  runtime: HandShapingRuntimeState;
  clayResponse: ClayResponse;
  dwellDuration: DwellDuration;
  virtualHandMode: VirtualHandMode;
  onPanelChange: (panel: "tutorial" | "settings" | null) => void;
  onTutorialOpenChange: (open: boolean) => void;
  onTutorialReplay: () => void;
  onClayResponseChange: (response: ClayResponse) => void;
  onDwellDurationChange: (duration: DwellDuration) => void;
  onVirtualHandModeChange: (mode: VirtualHandMode) => void;
  onTurnOn: () => void;
  onTurnOff: () => void;
  viewportBridge: ViewportInteractionBridge;
  onView: (preset: ViewPreset) => void;
  orbitActive: boolean;
  autoRotate: boolean;
  onOrbitChange: (active: boolean) => void;
  onAutoRotateChange: (active: boolean) => void;
}) {
  const status = runtime.enabled ? runtime.status.toUpperCase() : "OFF";
  const tutorialButtonRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <aside
        aria-label="Hand Shaping utilities"
        className="base-utility-rail"
        data-dock-mode={dockMode}
        data-testid="base-utility-rail"
      >
        <div className="base-view-dock" data-dock-slot="view-controls">
          <ViewToolbar
            autoRotate={autoRotate}
            onAutoRotateChange={onAutoRotateChange}
            onOrbitChange={onOrbitChange}
            onView={onView}
            orbitActive={orbitActive}
          />
          <ViewCube bridge={viewportBridge} onView={onView} />
        </div>

        <div className="base-preview-dock" data-dock-slot="previews">
          <div className="base-utility-heading">
            <strong>Live shape</strong>
            <span>Front + Side</span>
          </div>
          <BaseMiniPreviews design={design} meshData={meshData} />
        </div>

        <section
          className="hand-shaping-status"
          data-dock-slot="status"
          data-testid="hand-shaping-status"
        >
          <div>
            <strong>HAND SHAPING · {status}</strong>
            <span>Shape with your hands</span>
            <small aria-live="polite">
              {feedback.phase === "idle"
                ? "Touch, squeeze, pull, or use both hands."
                : feedback.instruction}
            </small>
          </div>
          <div className="hand-shaping-actions">
            <button
              disabled={interactionActive}
              onClick={onTutorialReplay}
              ref={tutorialButtonRef}
              type="button"
            >
              Tutorial
            </button>
            <button
              aria-expanded={panel === "settings"}
              onClick={() =>
                onPanelChange(panel === "settings" ? null : "settings")
              }
              type="button"
            >
              Settings
            </button>
            <button
              onClick={runtime.enabled ? onTurnOff : onTurnOn}
              type="button"
            >
              {runtime.enabled ? "Turn Off" : "Turn On"}
            </button>
          </div>
        </section>

        {panel === "settings" ? (
          <section
            className="hand-shaping-settings"
            data-dock-slot="settings"
            data-testid="hand-shaping-settings"
          >
            <header>
              <strong>Hand Shaping settings</strong>
              <button
                aria-label="Close Hand Shaping settings"
                onClick={() => onPanelChange(null)}
                type="button"
              >
                ×
              </button>
            </header>
            <label>Clay response</label>
            <OptionCards
              columns={3}
              label="Clay response"
              onChange={onClayResponseChange}
              options={[
                { value: "soft", label: "Soft" },
                { value: "balanced", label: "Balanced" },
                { value: "firm", label: "Firm" },
              ]}
              testIdPrefix="clay-response"
              value={clayResponse}
            />
            <label>Virtual hand</label>
            <OptionCards
              columns={3}
              label="Virtual hand"
              onChange={onVirtualHandModeChange}
              options={[
                { value: "full", label: "Full Hand" },
                { value: "fingertips", label: "Fingertips" },
                { value: "hidden", label: "Hidden" },
              ]}
              testIdPrefix="virtual-hand"
              value={virtualHandMode}
            />
            <label>Touch hold time</label>
            <SegmentedControl
              label="Touch hold time"
              onChange={onDwellDurationChange}
              options={[
                { value: "fast", label: "Fast" },
                { value: "normal", label: "Normal" },
                { value: "deliberate", label: "Deliberate" },
              ]}
              testIdPrefix="touch-hold-time"
              value={dwellDuration}
            />
            <p>
              How long your finger rests before touching the clay.
              <small>Fast ≈ 0.55s · Normal ≈ 0.8s · Deliberate ≈ 1.1s</small>
            </p>
          </section>
        ) : null}

        <div
          className="hand-shaping-camera-dock"
          data-dock-slot="camera"
          id="hand-shaping-camera-dock"
        />
        <div
          className="hand-shaping-debug-dock"
          data-dock-slot="debug"
          id="hand-shaping-debug-dock"
        />
      </aside>
      <BaseClayTutorial
        active={
          (runtime.enabled &&
            runtime.status !== "Camera Error" &&
            runtime.status !== "Unsupported") ||
          panel === "tutorial"
        }
        feedback={feedback}
        interactionActive={interactionActive}
        key={tutorialReplayNonce}
        onOpenChange={onTutorialOpenChange}
        open={panel === "tutorial"}
        returnFocusRef={tutorialButtonRef}
      />
    </>
  );
}

function LiveHandShapingUtility({
  feedbackStore,
  ...props
}: Omit<ComponentProps<typeof HandShapingUtility>, "feedback"> & {
  feedbackStore: VirtualHandStore;
}) {
  const feedback = useSyncExternalStore(
    feedbackStore.subscribe,
    feedbackStore.getSnapshot,
    feedbackStore.getServerSnapshot,
  );
  return <HandShapingUtility {...props} feedback={feedback} />;
}

export function VaseViewport({
  design,
  activeStep,
  selectedRing,
  selectedSector,
  shapeTool,
  transformTool,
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
  selectedBasePointId,
  onSelectProfilePoint,
  onSelectBasePoint,
  profileSide,
  onSelectProfileSide,
  onCommit,
  interactionController,
  viewportBridge,
  gestureProjectedHover,
  gestureOrbitRequest,
  baseClayFeedbackStore,
  clayResponse,
  onClayResponseChange,
  dwellDuration,
  onDwellDurationChange,
  virtualHandMode,
  onVirtualHandModeChange,
  handShapingRuntime,
  onHandShapingTurnOn,
  onHandShapingTurnOff,
  baseInteractionActive,
  baseTutorialRequest,
}: {
  design: VaseDesign;
  activeStep: StudioStep;
  selectedRing: number;
  selectedSector: number;
  shapeTool: ShapeTool;
  transformTool: TransformTool;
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
  selectedBasePointId: string | null;
  onSelectProfilePoint: (pointId: string | null) => void;
  onSelectBasePoint: (pointId: string | null) => void;
  profileSide: import("@/domain/vase-design").BodyProfileSide;
  onSelectProfileSide: (
    side: import("@/domain/vase-design").BodyProfileSide,
  ) => void;
  onCommit: (command: DesignCommand) => void;
  interactionController: InteractionController;
  viewportBridge: ViewportInteractionBridge;
  gestureProjectedHover: ProjectedHoverState;
  gestureOrbitRequest: GestureOrbitRequest;
  baseClayFeedbackStore: VirtualHandStore;
  clayResponse: ClayResponse;
  onClayResponseChange: (response: ClayResponse) => void;
  dwellDuration: DwellDuration;
  onDwellDurationChange: (duration: DwellDuration) => void;
  virtualHandMode: VirtualHandMode;
  onVirtualHandModeChange: (mode: VirtualHandMode) => void;
  handShapingRuntime: HandShapingRuntimeState;
  onHandShapingTurnOn: () => void;
  onHandShapingTurnOff: () => void;
  baseInteractionActive: boolean;
  baseTutorialRequest: number;
}) {
  const floor = -design.height * 0.005;
  const [safeLimitVisible, setSafeLimitVisible] = useState(false);
  const [profileProjection, setProfileProjection] =
    useState<ProjectedProfileSnapshot | null>(null);
  const [showProjectedDebug, setShowProjectedDebug] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const orbitCardRef = useRef<HTMLDivElement | null>(null);
  const [orbitCardPlacement, setOrbitCardPlacement] =
    useState<OrbitCardPlacement>({ left: 12, top: 12, mode: "right" });
  const [rimInteractionFeedback, setRimInteractionFeedback] =
    useState<RimInteractionFeedback>({
      phase: "idle",
      handleId: null,
      source: null,
    });
  const [utilityPanel, setUtilityPanel] = useState<
    "tutorial" | "settings" | null
  >(null);
  const [tutorialReplayNonce, setTutorialReplayNonce] = useState(0);
  const handledTutorialRequestRef = useRef(0);
  const [baseFitNonce, setBaseFitNonce] = useState(0);
  const [dockMode, setDockMode] = useState<"rail" | "tray">("rail");
  const handleRimInteractionFeedback = useCallback(
    (feedback: RimInteractionFeedback) => setRimInteractionFeedback(feedback),
    [],
  );
  const handleProfileProjection = useCallback(
    (snapshot: ProjectedProfileSnapshot | null) =>
      setProfileProjection(snapshot),
    [],
  );
  const bodyProfileAvailable =
    Math.abs(cameraView.elevation) < BODY_PROFILE_MAX_CAMERA_ELEVATION;
  const baseWorkspaceActive =
    activeStep === "base" && design.mode === "freeform";

  useEffect(() => {
    if (
      !baseWorkspaceActive ||
      baseInteractionActive ||
      baseTutorialRequest <= handledTutorialRequestRef.current
    ) {
      return;
    }
    handledTutorialRequestRef.current = baseTutorialRequest;
    setTutorialReplayNonce((nonce) => nonce + 1);
    setUtilityPanel("tutorial");
  }, [baseInteractionActive, baseTutorialRequest, baseWorkspaceActive]);
  const meshData = useMemo(
    () =>
      generateVaseMesh(design, {
        quality: "preview",
        ...(baseInteractionActive
          ? { radialSegments: 48, heightSegments: 36 }
          : null),
      }),
    [baseInteractionActive, design],
  );
  useLayoutEffect(() => {
    gestureLatencyMonitor.markGeometryCompleted(performance.now());
  }, [meshData]);
  const continuousRender = autoRotate || reviewMode;

  useEffect(() => {
    const update = () =>
      gestureLatencyMonitor.updateRuntime({
        activeRenderLoops: continuousRender && !document.hidden ? 1 : 0,
      });
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      gestureLatencyMonitor.updateRuntime({ activeRenderLoops: 0 });
    };
  }, [continuousRender]);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || !baseWorkspaceActive) return;
    const update = () => setDockMode(viewportDockMode(shell.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [baseWorkspaceActive]);

  const handleTutorialOpenChange = useCallback((open: boolean) => {
    setUtilityPanel((current) =>
      open ? "tutorial" : current === "tutorial" ? null : current,
    );
  }, []);
  const handleUtilityPanelChange = useCallback(
    (panel: "tutorial" | "settings" | null) => {
      setUtilityPanel(panel);
    },
    [],
  );
  const handleViewportView = useCallback(
    (preset: ViewPreset) => {
      if (baseWorkspaceActive && preset === "reset") {
        onView("top");
        setBaseFitNonce((nonce) => nonce + 1);
        return;
      }
      onView(preset);
    },
    [baseWorkspaceActive, onView],
  );
  const updateOrbitCardPlacement = useCallback(() => {
    const viewport = viewportRef.current;
    const card = orbitCardRef.current;
    if (!viewport || !card || !orbitModeActive) return;
    const viewportRect = viewport.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const vase =
      profileProjection?.interactionRegion ??
      viewportBridge.interactionRegion("vase");
    if (!vase) return;
    const obstacleElements = [
      ...viewport.querySelectorAll<HTMLElement>(
        ".view-cube, .view-toolbar, .viewport-badge, .projected-profile-debug-toggle",
      ),
      ...document.querySelectorAll<HTMLElement>(".gesture-preview"),
    ];
    const obstacles = obstacleElements
      .filter((element) => element !== card && element.offsetParent !== null)
      .map((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
        };
      });
    const next = computeOrbitCardPlacement({
      viewport: {
        left: viewportRect.left,
        top: viewportRect.top,
        width: viewportRect.width,
        height: viewportRect.height,
      },
      vase,
      card: {
        width: Math.max(190, cardRect.width),
        height: Math.max(112, cardRect.height),
      },
      obstacles,
    });
    setOrbitCardPlacement((current) =>
      current.mode === next.mode &&
      Math.abs(current.left - next.left) < 3 &&
      Math.abs(current.top - next.top) < 3
        ? current
        : next,
    );

    const controls = Array.from(
      card.querySelectorAll<HTMLButtonElement>("[data-orbit-action]"),
    ).map((button) => {
      const bounds = button.getBoundingClientRect();
      const action = button.dataset.orbitAction as
        "edit-this-view" | "front-and-edit";
      return {
        target: {
          kind: "orbit-action" as const,
          id: `orbit-action-${action}`,
          action,
        },
        clientX: bounds.left + bounds.width / 2,
        clientY: bounds.top + bounds.height / 2,
        hitRadius: Math.max(30, Math.hypot(bounds.width, bounds.height) / 2),
        pointerHitRadius: Math.max(
          20,
          Math.hypot(bounds.width, bounds.height) / 2,
        ),
        magnetRadius: 14,
        priority: 4,
      };
    });
    viewportBridge.updateProjectedControls("orbit-card", controls);
  }, [orbitModeActive, profileProjection, viewportBridge]);

  useLayoutEffect(() => {
    if (!orbitModeActive) {
      viewportBridge.clearProjectedControls("orbit-card");
      return;
    }
    const frame = window.requestAnimationFrame(updateOrbitCardPlacement);
    const observer = new ResizeObserver(updateOrbitCardPlacement);
    if (viewportRef.current) observer.observe(viewportRef.current);
    if (orbitCardRef.current) observer.observe(orbitCardRef.current);
    window.addEventListener("resize", updateOrbitCardPlacement);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", updateOrbitCardPlacement);
      viewportBridge.clearProjectedControls("orbit-card");
    };
  }, [
    orbitCardPlacement,
    orbitModeActive,
    updateOrbitCardPlacement,
    viewportBridge,
  ]);
  const instruction = reviewMode
    ? "360° preview · drag to inspect"
    : orbitModeActive
      ? "Orbit active · modeling paused"
      : activeStep === "base" && design.crossSection === "custom"
        ? "Top View · drag contour points · + adds a point"
        : activeStep === "transform"
          ? `${transformTool[0].toUpperCase() + transformTool.slice(1)} · drag the visible handle`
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
      className={`viewport-shell tool-${shapeTool} ${orbitActive ? "orbit-active" : ""} ${baseWorkspaceActive ? "base-workspace-active" : ""}`}
      data-camera-azimuth={cameraView.azimuth.toFixed(4)}
      data-camera-elevation={cameraView.elevation.toFixed(4)}
      data-camera-zoom={cameraView.zoom.toFixed(2)}
      data-interaction-mode={
        reviewMode ? "review" : orbitModeActive ? "orbit" : "edit"
      }
      data-orbit-controls-enabled={orbitActive ? "true" : "false"}
      data-profile-azimuth={profileAzimuth.toFixed(4)}
      data-dock-mode={baseWorkspaceActive ? dockMode : undefined}
      data-testid="vase-viewport"
      ref={shellRef}
      role="region"
      tabIndex={0}
    >
      <div
        className="viewport-edit-surface"
        data-testid="viewport-edit-surface"
        ref={viewportRef}
      >
        <Canvas
          data-testid="main-vase-canvas"
          camera={{
            position: [0, 0.35, 5.2],
            zoom: 174,
            near: 0.1,
            far: 100,
          }}
          dpr={baseInteractionActive ? 1 : [1, 1.75]}
          frameloop={continuousRender ? "always" : "demand"}
          gl={{
            antialias: true,
            outputColorSpace: SRGBColorSpace,
            preserveDrawingBuffer: true,
          }}
          shadows={baseInteractionActive ? false : "basic"}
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
            meshData={meshData}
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
            gestureFeedback={gestureProjectedHover}
            interactionController={interactionController}
            linked={linkRimProportions}
            mode={rimMode}
            selectedPointId={selectedRimPointId}
            onSelectPoint={onSelectRimPoint}
            onCommit={onCommit}
            onInteractionFeedback={handleRimInteractionFeedback}
          />
          <GestureViewportResolver
            allowSurface={localEditing}
            bridge={viewportBridge}
            design={design}
          />
          <ProjectedProfileProjector
            active={
              (geometryEditingActive && shapeTool === "profile") ||
              (activeStep === "transform" && transformTool === "lean")
            }
            cameraAzimuth={profileAzimuth}
            design={design}
            onProjection={handleProfileProjection}
            viewportBridge={viewportBridge}
          />
          {!baseInteractionActive ? (
            <ContactShadows
              blur={2.8}
              far={5}
              opacity={0.24}
              position={[0, floor + 0.002, 0]}
              resolution={512}
              scale={7}
            />
          ) : null}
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
          <BaseCameraFit
            active={baseWorkspaceActive}
            design={design}
            fitNonce={baseFitNonce}
            interactionActive={baseInteractionActive || orbitModeActive}
            onCameraViewChange={onCameraViewChange}
          />
          <MainRenderProbe />
        </Canvas>
        <LiveBaseContourOverlay
          active={
            activeStep === "base" &&
            design.mode === "freeform" &&
            !orbitModeActive
          }
          cameraZoom={cameraView.zoom}
          design={design}
          interactionController={interactionController}
          onSelectPoint={onSelectBasePoint}
          selectedPointId={selectedBasePointId}
          viewportBridge={viewportBridge}
          gestureHover={gestureProjectedHover}
          feedbackStore={baseClayFeedbackStore}
        />
        <TransformOverlay
          active={activeStep === "transform" && !orbitModeActive}
          cameraAzimuth={cameraView.azimuth}
          cameraZoom={cameraView.zoom}
          design={design}
          interactionController={interactionController}
          tool={transformTool}
          viewportBridge={viewportBridge}
        />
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
        {geometryEditingActive &&
        shapeTool === "profile" &&
        bodyProfileAvailable ? (
          <ProjectedProfileOverlay
            design={design}
            gestureHover={gestureProjectedHover}
            interactionController={interactionController}
            onSelectPoint={onSelectProfilePoint}
            onSelectSide={onSelectProfileSide}
            selectedPointId={selectedProfilePointId}
            showDebugTargets={showProjectedDebug}
            snapshot={profileProjection}
            viewportBridge={viewportBridge}
          />
        ) : null}
        {process.env.NODE_ENV !== "production" &&
        geometryEditingActive &&
        shapeTool === "profile" ? (
          <button
            className="projected-profile-debug-toggle"
            onClick={() => setShowProjectedDebug((current) => !current)}
            type="button"
          >
            {showProjectedDebug ? "Hide hit targets" : "Show hit targets"}
          </button>
        ) : null}
        {!baseWorkspaceActive ? (
          <>
            <ViewToolbar
              autoRotate={autoRotate}
              onAutoRotateChange={onAutoRotateChange}
              onOrbitChange={onOrbitChange}
              onView={onView}
              orbitActive={orbitButtonActive}
            />
            <ViewCube bridge={viewportBridge} onView={onView} />
          </>
        ) : null}
        {canResumeEditing && orbitModeActive ? (
          <div
            className={`orbit-edit-overlay placement-${orbitCardPlacement.mode}`}
            data-placement={orbitCardPlacement.mode}
            data-testid="orbit-edit-overlay"
            ref={orbitCardRef}
            role="status"
            style={{
              left: orbitCardPlacement.left,
              top: orbitCardPlacement.top,
            }}
          >
            <strong>ORBIT MODE</strong>
            <span>Choose the angle you want to shape.</span>
            <div>
              <button
                data-orbit-action="edit-this-view"
                data-testid="edit-this-view"
                onClick={onEditThisView}
                type="button"
              >
                Edit This View
              </button>
              <button
                data-orbit-action="front-and-edit"
                onClick={onFrontAndEdit}
                type="button"
              >
                Front &amp; Edit
              </button>
            </div>
            <small>Esc also returns to editing.</small>
          </div>
        ) : null}
        {geometryEditingActive &&
        shapeTool === "rim" &&
        rimMode === "sculpt" &&
        rimInteractionFeedback.phase !== "idle" ? (
          <div
            className={`rim-interaction-feedback phase-${rimInteractionFeedback.phase}`}
            data-testid="rim-interaction-feedback"
            role="status"
          >
            <strong>
              {rimInteractionFeedback.phase === "near"
                ? "RIM POINT NEAR"
                : rimInteractionFeedback.phase === "acquired"
                  ? "PINCH TO SCULPT"
                  : rimInteractionFeedback.phase === "selected"
                    ? "SELECTED · MOVE TO SCULPT"
                    : rimInteractionFeedback.phase === "dragging"
                      ? "SCULPTING · RELEASE TO APPLY"
                      : "APPLIED"}
            </strong>
            <span>
              {Math.abs(cameraView.elevation) > Math.PI * 0.38
                ? "Top View · move around the rim in the screen plane"
                : "Follow the tangent guide; the selected point stays locked"}
            </span>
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
              Body Profile is unavailable from Top or Bottom View. Orbit to a
              side angle to edit the silhouette.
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
      {baseWorkspaceActive ? (
        <LiveHandShapingUtility
          autoRotate={autoRotate}
          clayResponse={clayResponse}
          design={design}
          meshData={meshData}
          dockMode={dockMode}
          dwellDuration={dwellDuration}
          feedbackStore={baseClayFeedbackStore}
          interactionActive={baseInteractionActive}
          onAutoRotateChange={onAutoRotateChange}
          onClayResponseChange={onClayResponseChange}
          onDwellDurationChange={onDwellDurationChange}
          onOrbitChange={onOrbitChange}
          onPanelChange={handleUtilityPanelChange}
          onTutorialOpenChange={handleTutorialOpenChange}
          onTutorialReplay={() => {
            if (baseInteractionActive) return;
            setTutorialReplayNonce((nonce) => nonce + 1);
            setUtilityPanel("tutorial");
          }}
          onTurnOff={onHandShapingTurnOff}
          onTurnOn={onHandShapingTurnOn}
          onView={handleViewportView}
          onVirtualHandModeChange={onVirtualHandModeChange}
          orbitActive={orbitButtonActive}
          panel={utilityPanel}
          runtime={handShapingRuntime}
          tutorialReplayNonce={tutorialReplayNonce}
          viewportBridge={viewportBridge}
          virtualHandMode={virtualHandMode}
        />
      ) : null}
    </div>
  );
}

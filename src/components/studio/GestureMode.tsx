"use client";

import { createAvailablePointId } from "@/domain/parametric-curves";
import type { BodyProfileSide, VaseDesign } from "@/domain/vase-design";
import { GESTURE_CONFIG, MEDIAPIPE_ASSETS } from "@/gesture/config";
import {
  defaultGestureCalibration,
  derivePinchThresholds,
  deriveReachBounds,
  loadGestureCalibration,
  saveGestureCalibration,
} from "@/gesture/calibration";
import { CursorFilter } from "@/gesture/filter";
import {
  DwellTouchStateMachine,
  DWELL_TOUCH_CONFIG,
  LOCAL_SQUEEZE_CONFIG,
  classifyIndexPose,
  chooseClayLocalEngagement,
  fingerPairOrientation,
  LocalSqueezeStateMachine,
  PinchPullStateMachine,
  resolveTwoHandBaseEligibility,
  TWO_HAND_BASE_CONFIG,
  TwoHandBaseStateMachine,
  type DwellTarget,
  type IndexPose,
} from "@/gesture/base-clay";
import {
  EMPTY_BASE_CLAY_FEEDBACK,
  type BaseClayFeedback,
  type BaseGestureMethod,
  type ClayResponse,
  type DwellDuration,
  type HandShapingRuntimeState,
  type VirtualHandMode,
} from "@/gesture/base-clay-types";
import {
  clayCShapeConfidence,
  deriveClaySqueezeCalibration,
  loadClaySqueezeCalibration,
  saveClaySqueezeCalibration,
  type ClaySqueezeCalibration,
} from "@/gesture/base-clay-calibration";
import { AddPointHoverArmer } from "@/gesture/add-point-hover";
import { ClayGestureLock } from "@/gesture/clay-gesture-lock";
import { TwoHandTransformStateMachine } from "@/gesture/two-hand-transform";
import { GestureDragMapper } from "@/gesture/drag-mapping";
import {
  MagneticTargetTracker,
  type AcquisitionResult,
} from "@/input/magnetic-acquisition";
import { HandIdentityTracker } from "@/gesture/identity";
import { compactHandLandmarkerResult } from "@/gesture/mediapipe-result";
import type { HandLandmarkerWorkerResponse } from "@/gesture/mediapipe-worker-protocol";
import { stopMediaTracks } from "@/gesture/inference-gate";
import {
  gestureLatencyMonitor,
  LATENCY_PANEL_UPDATE_MS,
  type GestureLatencySnapshot,
} from "@/gesture/latency-monitor";
import {
  MediaPipeRuntimeLifecycle,
  type MediaPipeLifecycleSnapshot,
} from "@/gesture/runtime-lifecycle";
import {
  isOpenPalm,
  gestureOrbitDelta,
  mapCameraPointToViewport,
  mirroredX,
  normalizedPinchRatio,
  palmCenter,
  palmSize,
  pinchPoint,
  viewportClientPoint,
} from "@/gesture/math";
import {
  loadGestureSensitivity,
  loadStudioInputChoice,
  saveGestureSensitivity,
  type GestureSensitivity,
} from "@/gesture/preferences";
import { replayHands, type ReplayGesture } from "@/gesture/replay";
import {
  contextualGestureTutorialId,
  GESTURE_ONBOARDING_VERSION,
  type GestureOnboardingDecision,
  type GestureOnboardingState,
} from "@/gesture/onboarding";
import {
  GestureHandStateMachine,
  type GestureStateResult,
} from "@/gesture/state-machine";
import type {
  DetectedHand,
  GestureCalibration,
  GestureCameraStatus,
  GestureCursor,
  GesturePerformance,
  TrackedHand,
} from "@/gesture/types";
import type { InteractionController } from "@/input/interaction-controller";
import {
  localPullCommand,
  localSqueezeCommand,
  presetProportionCommand,
  twoHandBaseShapeCommand,
} from "@/input/base-clay";
import {
  createProjectedProfileDragContext,
  createRimDragContext,
  createTransformDragContext,
  crossSectionCursorValue,
  localDetailRadialDelta,
  twoHandResizeCommand,
  twoHandTransformCommand,
  updateProjectedProfileDrag,
  updateRimDrag,
  updateTransformDrag,
  type ProjectedProfileDragContext,
  type RimDragContext,
  type TransformDragContext,
} from "@/input/modeling-interactions";
import type {
  ProjectedHoverState,
  SurfaceRegion,
  ViewportGestureTarget,
  ViewportInteractionBridge,
} from "@/input/viewport-bridge";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { VirtualHandStore } from "@/gesture/virtual-hand-store";
import { createPortal } from "react-dom";
import type { RimMode, ShapeTool, TransformTool } from "./StepPanel";
import type { StudioStep } from "./StudioHeader";
import type { ViewPreset } from "./VaseViewport";
import {
  GestureContextCoach,
  type GestureTutorialReplayRequest,
} from "./GestureTutorial";
import { VirtualHandOverlay } from "./VirtualHandOverlay";

const HAND_CONNECTIONS = [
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

function LatencyMetrics() {
  const [metrics, setMetrics] = useState<GestureLatencySnapshot>(() =>
    gestureLatencyMonitor.snapshot(),
  );
  useEffect(() => {
    const timer = window.setInterval(
      () => setMetrics(gestureLatencyMonitor.snapshot()),
      LATENCY_PANEL_UPDATE_MS,
    );
    return () => window.clearInterval(timer);
  }, []);
  const milliseconds = (value: number) =>
    value > 0 ? `${value.toFixed(1)} ms` : "—";
  return (
    <dl className="gesture-latency-metrics" data-testid="latency-metrics">
      <dt>Camera → result</dt>
      <dd>{milliseconds(metrics.cameraToResultMs)}</dd>
      <dt>Inference</dt>
      <dd>{milliseconds(metrics.inferenceMs)}</dd>
      <dt>Worker message</dt>
      <dd>{milliseconds(metrics.workerMessageMs)}</dd>
      <dt>Landmark / filter</dt>
      <dd>{milliseconds(metrics.landmarkFilterMs)}</dd>
      <dt>Gesture state</dt>
      <dd>{milliseconds(metrics.gestureStateMs)}</dd>
      <dt>Controller → geometry</dt>
      <dd>{milliseconds(metrics.controllerToGeometryMs)}</dd>
      <dt>Geometry → render</dt>
      <dd>{milliseconds(metrics.geometryToRenderMs)}</dd>
      <dt>Motion → photon (estimated)</dt>
      <dd>{milliseconds(metrics.totalMs)}</dd>
      <dt>Inference / render / preview</dt>
      <dd>
        {metrics.inferenceFps.toFixed(0)} / {metrics.renderFps.toFixed(0)} /{" "}
        {metrics.previewFps.toFixed(0)} fps
      </dd>
      <dt>In flight / queued / dropped</dt>
      <dd>
        {metrics.inFlightFrames} / {metrics.queuedFrames} /{" "}
        {metrics.droppedFrames}
      </dd>
      <dt>Active render loops</dt>
      <dd>{metrics.activeRenderLoops}</dd>
      <dt>Inference runtime</dt>
      <dd>{metrics.inferenceMode}</dd>
    </dl>
  );
}

function OptionalPortal({
  container,
  children,
}: {
  container: HTMLElement | null;
  children: ReactNode;
}) {
  return container ? createPortal(children, container) : children;
}

type CalibrationStep = 1 | 2 | 3 | 4 | 5;
type ClayCalibrationStep = "open" | "closed" | "reopen" | null;

interface Observation {
  hand: TrackedHand;
  cursor: GestureCursor;
  ratio: number;
  palm: number;
  openPalm: boolean;
  result: GestureStateResult;
  rawDisplayPoint: { x: number; y: number };
  palmCursor: { x: number; y: number };
  rawCursor: { x: number; y: number };
  rawControlCursor: { x: number; y: number };
  indexCursor: { x: number; y: number };
  thumbCursor: { x: number; y: number };
  pairCursor: { x: number; y: number };
  rawIndexCursor: { x: number; y: number };
  rawPairCursor: { x: number; y: number };
  landmarkClients: Array<{ x: number; y: number }>;
  indexPose: IndexPose;
  pairOrientation: number;
}

type HoverTarget = ViewportGestureTarget;
type HoverAcquisition = AcquisitionResult<ViewportGestureTarget>;

type ActiveGesture =
  | {
      kind: "profile";
      trackingId: string;
      interactionId: string;
      context: ProjectedProfileDragContext;
      mapper: GestureDragMapper;
    }
  | {
      kind: "local";
      trackingId: string;
      interactionId: string;
      region: SurfaceRegion;
      startX: number;
      outwardSign: number;
      mapper: GestureDragMapper;
    }
  | {
      kind: "rim";
      trackingId: string;
      interactionId: string;
      context: RimDragContext;
      mapper: GestureDragMapper;
    }
  | {
      kind: "rim-candidate";
      trackingId: string;
      interactionId: string;
    }
  | {
      kind: "two-hand";
      trackingIds: [string, string];
      interactionId: string;
      baselineDistance: number;
      startScale: VaseDesign["rim"]["scale"];
    }
  | {
      kind: "orbit";
      trackingId: string;
      interactionId: string;
      lastPoint: { x: number; y: number };
    }
  | {
      kind: "view";
      trackingId: string;
      interactionId: string;
    }
  | {
      kind: "base";
      trackingId: string;
      interactionId: string;
      pointId: string;
      add: boolean;
      center: { x: number; y: number };
      unitRadiusPx: number;
      mapper: GestureDragMapper;
      snapshot?: VaseDesign;
      engagement: "dwell" | "pinch";
    }
  | {
      kind: "base-proportion";
      trackingId: string;
      interactionId: string;
      axis: "x" | "z";
      sign: -1 | 1;
      startCoordinate: number;
      unitRadiusPx: number;
      snapshot: VaseDesign;
      engagement: "dwell" | "pinch";
    }
  | {
      kind: "base-squeeze";
      trackingId: string;
      interactionId: string;
      snapshot: VaseDesign;
      contactAngle: number;
    }
  | {
      kind: "base-pull";
      trackingId: string;
      interactionId: string;
      snapshot: VaseDesign;
      contactAngle: number;
      center: { x: number; y: number };
      start: { x: number; y: number };
      unitRadiusPx: number;
    }
  | {
      kind: "base-two-hand";
      trackingIds: [string, string];
      interactionId: string;
      snapshot: VaseDesign;
      axisAngle: number;
    }
  | {
      kind: "two-hand-transform";
      trackingIds: [string, string];
      interactionId: string;
      snapshot: VaseDesign;
      tool: "lean" | "twist";
    }
  | {
      kind: "transform";
      trackingId: string;
      interactionId: string;
      context: TransformDragContext;
      mapper: GestureDragMapper;
    }
  | {
      kind: "palm-lean";
      trackingId: string;
      interactionId: string;
      context: TransformDragContext;
      mapper: GestureDragMapper;
    };

interface GestureModeProps {
  design: VaseDesign;
  activeStep: StudioStep;
  shapeTool: ShapeTool;
  transformTool: TransformTool;
  rimMode: RimMode;
  linkRimProportions: boolean;
  profileAzimuth: number;
  orbitModeActive: boolean;
  interactionController: InteractionController;
  viewportBridge: ViewportInteractionBridge;
  createLocalDetailCommand: (
    region: SurfaceRegion,
    radialDelta: number,
  ) => import("@/editor/commands").DesignCommand;
  onSelectRegion: (region: SurfaceRegion) => void;
  onSelectProfilePoint: (pointId: string | null) => void;
  onSelectProfileSide: (side: BodyProfileSide) => void;
  onSelectRimPoint: (pointId: string | null) => void;
  onSelectBasePoint: (pointId: string | null) => void;
  onGestureHover: (hover: ProjectedHoverState) => void;
  onGestureOrbit: (deltaAzimuth: number, deltaElevation: number) => void;
  onGestureOrbitActive: (active: boolean) => void;
  onEditThisView: () => void;
  onFrontAndEdit: () => void;
  onOpenTutorial: () => void;
  tutorialReplayRequest: GestureTutorialReplayRequest;
  startRequestNonce: number;
  viewChangeNonce: number;
  onView: (preset: ViewPreset) => void;
  baseGestureMethod: BaseGestureMethod;
  clayResponse: ClayResponse;
  dwellDuration: DwellDuration;
  virtualHandMode: VirtualHandMode;
  onBaseClayFeedback: (feedback: BaseClayFeedback) => void;
  turnOffRequestNonce: number;
  onHandShapingRuntimeChange: (state: HandShapingRuntimeState) => void;
}

function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") {
      return "Camera permission was declined. Pointer and touch editing are still available.";
    }
    if (error.name === "NotFoundError") {
      return "No camera was found. Connect a camera or continue with pointer controls.";
    }
    if (error.name === "NotReadableError") {
      return "The camera is already in use or could not be started.";
    }
  }
  return error instanceof Error
    ? error.message
    : "The camera could not be started.";
}

function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)];
}

function statusInstruction(
  status: GestureCameraStatus,
  activeStep: StudioStep,
  shapeTool: ShapeTool,
  rimMode: RimMode,
  orbitModeActive: boolean,
  transformTool: TransformTool,
): string {
  if (status === "Hand Lost") return "HAND LOST · Mouse editing is available";
  if (status === "Paused") return "TRACKING PAUSED";
  if (status !== "Ready") return status.toUpperCase();
  if (orbitModeActive) return "OPEN PALM · MOVE TO ORBIT";
  if (activeStep === "transform") {
    return transformTool === "lean"
      ? "OPEN PALM · MOVE SIDEWAYS TO LEAN"
      : `Hover the ${transformTool} handle · Pinch to grab`;
  }
  if (activeStep !== "shape") return "Hand Shaping ready · choose a Shape tool";
  if (shapeTool === "profile") return "Hover a profile point · Pinch to grab";
  if (shapeTool === "point") return "Hover the surface · Pinch and drag";
  return `Rim ${rimMode} · Hover a handle · Pinch to grab`;
}

export function GestureMode({
  design,
  activeStep,
  shapeTool,
  transformTool,
  rimMode,
  linkRimProportions,
  profileAzimuth,
  orbitModeActive,
  interactionController,
  viewportBridge,
  createLocalDetailCommand,
  onSelectRegion,
  onSelectProfilePoint,
  onSelectProfileSide,
  onSelectRimPoint,
  onSelectBasePoint,
  onGestureHover,
  onGestureOrbit,
  onGestureOrbitActive,
  onEditThisView,
  onFrontAndEdit,
  onOpenTutorial,
  tutorialReplayRequest,
  startRequestNonce,
  viewChangeNonce,
  onView,
  baseGestureMethod,
  clayResponse,
  dwellDuration,
  virtualHandMode,
  onBaseClayFeedback,
  turnOffRequestNonce,
  onHandShapingRuntimeChange,
}: GestureModeProps) {
  const [enabled, setEnabled] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [status, setStatus] = useState<GestureCameraStatus>("Off");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hands, setHands] = useState<TrackedHand[]>([]);
  const [cursors, setCursors] = useState<GestureCursor[]>([]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [calibration, setCalibration] = useState<GestureCalibration>(() =>
    loadGestureCalibration(),
  );
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDock, setCameraDock] = useState<HTMLElement | null>(null);
  const [debugDock, setDebugDock] = useState<HTMLElement | null>(null);
  const [showDeviceChooser, setShowDeviceChooser] = useState(false);
  const [calibrationSampleCounts, setCalibrationSampleCounts] = useState({
    palm: 0,
    pinch: 0,
    release: 0,
    reach: 0,
  });
  const [calibrationStep, setCalibrationStep] = useState<CalibrationStep>(1);
  const [claySqueezeCalibration, setClaySqueezeCalibration] =
    useState<ClaySqueezeCalibration>(() => loadClaySqueezeCalibration());
  const [clayCalibrationStep, setClayCalibrationStep] =
    useState<ClayCalibrationStep>(null);
  const [clayCalibrationSampleCount, setClayCalibrationSampleCount] =
    useState(0);
  const [testProgress, setTestProgress] = useState({
    hover: false,
    pinch: false,
    drag: false,
    release: false,
  });
  const [performance, setPerformance] = useState<GesturePerformance>({
    detectionFps: 0,
    inferenceMs: 0,
    droppedFrames: 0,
    workerStatus: "idle",
  });
  const [lastDebug, setLastDebug] = useState<Observation | null>(null);
  const [runtimeDiagnostics, setRuntimeDiagnostics] =
    useState<MediaPipeLifecycleSnapshot>(() =>
      new MediaPipeRuntimeLifecycle().snapshot(),
    );
  const [replayGesture, setReplayGesture] = useState<ReplayGesture | null>(
    null,
  );
  const [sensitivity, setSensitivity] = useState<GestureSensitivity>(() =>
    loadGestureSensitivity(),
  );
  const [leanDiagnostics, setLeanDiagnostics] = useState({
    baselineX: null as number | null,
    displacementX: 0,
    amount: 0,
  });
  const [palmLeanReady, setPalmLeanReady] = useState(false);
  const [twoHandTransformInstruction, setTwoHandTransformInstruction] =
    useState<string | null>(null);
  const [acquisitionDebug, setAcquisitionDebug] =
    useState<HoverAcquisition | null>(null);
  const [onboardingDiagnostics, setOnboardingDiagnostics] = useState<{
    state: GestureOnboardingState;
    decision: GestureOnboardingDecision;
  } | null>(null);
  const [clayFeedback, setClayFeedback] = useState<BaseClayFeedback>(() => ({
    ...EMPTY_BASE_CLAY_FEEDBACK,
    method: baseGestureMethod,
  }));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const animationRef = useRef<number | null>(null);
  const replayRef = useRef<number | null>(null);
  const lifecycleRef = useRef(new MediaPipeRuntimeLifecycle());
  const [virtualHandStore] = useState(() => new VirtualHandStore());
  const activeSessionRef = useRef<number | null>(null);
  const cameraStartPendingRef = useRef<number | null>(null);
  const nextFrameIdRef = useRef(0);
  const lastFrameAtRef = useRef(0);
  const inferenceFpsRef = useRef<number>(GESTURE_CONFIG.mainThreadInferenceFps);
  const identityRef = useRef(new HandIdentityTracker());
  const machinesRef = useRef(new Map<string, GestureHandStateMachine>());
  const filtersRef = useRef(new Map<string, CursorFilter>());
  const palmFiltersRef = useRef(new Map<string, CursorFilter>());
  const indexFiltersRef = useRef(new Map<string, CursorFilter>());
  const thumbFiltersRef = useRef(new Map<string, CursorFilter>());
  const filterMissingSinceRef = useRef(new Map<string, number>());
  const hoverTargetsRef = useRef(new Map<string, HoverAcquisition | null>());
  const acquisitionTrackersRef = useRef(
    new Map<string, MagneticTargetTracker<ViewportGestureTarget>>(),
  );
  const addPointArmerRef = useRef(new AddPointHoverArmer());
  const activeGestureRef = useRef<ActiveGesture | null>(null);
  const dwellTouchRef = useRef(new DwellTouchStateMachine());
  const localSqueezeRef = useRef(new LocalSqueezeStateMachine());
  const pinchPullRef = useRef(new PinchPullStateMachine());
  const twoHandBaseRef = useRef(new TwoHandBaseStateMachine());
  const twoHandTransformRef = useRef(new TwoHandTransformStateMachine());
  const clayGestureLockRef = useRef(new ClayGestureLock());
  const lastVirtualHandsRef = useRef<BaseClayFeedback["hands"]>([]);
  const lastVirtualHandsAtRef = useRef(0);
  const lastHandsAtRef = useRef(0);
  const calibrationRef = useRef(calibration);
  const statusRef = useRef(status);
  const sensitivityRef = useRef(sensitivity);
  const processHandsRef = useRef<
    (
      hands: DetectedHand[],
      timestampMs: number,
      inferenceMs: number,
      frameId: number,
    ) => void
  >(() => undefined);
  const palmSamplesRef = useRef<number[]>([]);
  const pinchSamplesRef = useRef<number[]>([]);
  const releaseSamplesRef = useRef<number[]>([]);
  const reachSamplesRef = useRef<Array<{ x: number; y: number }>>([]);
  const clayOpenSamplesRef = useRef<number[]>([]);
  const clayClosedSamplesRef = useRef<number[]>([]);
  const clayReopenSamplesRef = useRef<number[]>([]);
  const testStartRef = useRef<{ x: number; y: number } | null>(null);
  const fpsWindowRef = useRef({ startedAt: 0, frames: 0 });
  const droppedFramesRef = useRef(0);
  const turnOffHandledRef = useRef(0);
  const lastTrackingUiAtRef = useRef(0);
  const lastClayUiAtRef = useRef(0);
  const lastClayUiPhaseRef = useRef(clayFeedback.phase);

  const reportBaseClayFeedback = useCallback(
    (feedback: BaseClayFeedback) => {
      virtualHandStore.publish(feedback);
      const now = globalThis.performance.now();
      const phaseChanged = feedback.phase !== lastClayUiPhaseRef.current;
      if (phaseChanged || now - lastClayUiAtRef.current >= 100) {
        lastClayUiAtRef.current = now;
        lastClayUiPhaseRef.current = feedback.phase;
        setClayFeedback(feedback);
        onBaseClayFeedback(feedback);
      }
    },
    [onBaseClayFeedback, virtualHandStore],
  );

  useEffect(() => {
    calibrationRef.current = calibration;
  }, [calibration]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    sensitivityRef.current = sensitivity;
    saveGestureSensitivity(sensitivity);
  }, [sensitivity]);

  useEffect(() => {
    const active = activeGestureRef.current;
    if (
      active &&
      [
        "base",
        "base-proportion",
        "base-squeeze",
        "base-pull",
        "base-two-hand",
        "two-hand-transform",
      ].includes(active.kind)
    ) {
      interactionController.cancelInteraction("gesture", active.interactionId);
      activeGestureRef.current = null;
    }
    dwellTouchRef.current.reset();
    localSqueezeRef.current.reset();
    pinchPullRef.current.reset();
    twoHandBaseRef.current.reset();
    twoHandTransformRef.current.reset();
    clayGestureLockRef.current.release();
    lastVirtualHandsRef.current = [];
    lastVirtualHandsAtRef.current = 0;
    const timer = window.setTimeout(
      () =>
        reportBaseClayFeedback({
          ...EMPTY_BASE_CLAY_FEEDBACK,
          method: baseGestureMethod,
        }),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [
    activeStep,
    baseGestureMethod,
    design.crossSection,
    design.mode,
    interactionController,
    reportBaseClayFeedback,
    viewChangeNonce,
  ]);

  useEffect(() => {
    if (startRequestNonce <= 0 || enabled) return;
    const timer = window.setTimeout(() => setShowPrivacy(true), 0);
    return () => window.clearTimeout(timer);
  }, [enabled, startRequestNonce]);

  const resetGestureRuntime = useCallback(() => {
    interactionController.cancelInteraction("gesture");
    activeGestureRef.current = null;
    onGestureHover({
      id: null,
      armed: false,
      progress: 0,
      state: "none",
      clientX: null,
      clientY: null,
      distance: null,
      hitRadius: null,
      magnetRadius: null,
      priority: null,
      targetKind: null,
    });
    onGestureOrbitActive(false);
    identityRef.current.reset();
    machinesRef.current.forEach((machine) => machine.reset());
    machinesRef.current.clear();
    filtersRef.current.forEach((filter) => filter.reset());
    filtersRef.current.clear();
    palmFiltersRef.current.forEach((filter) => filter.reset());
    palmFiltersRef.current.clear();
    indexFiltersRef.current.forEach((filter) => filter.reset());
    indexFiltersRef.current.clear();
    thumbFiltersRef.current.forEach((filter) => filter.reset());
    thumbFiltersRef.current.clear();
    filterMissingSinceRef.current.clear();
    dwellTouchRef.current.reset();
    localSqueezeRef.current.reset();
    pinchPullRef.current.reset();
    twoHandBaseRef.current.reset();
    twoHandTransformRef.current.reset();
    clayGestureLockRef.current.release();
    lastVirtualHandsRef.current = [];
    lastVirtualHandsAtRef.current = 0;
    addPointArmerRef.current.reset();
    hoverTargetsRef.current.clear();
    acquisitionTrackersRef.current.forEach((tracker) => tracker.reset());
    acquisitionTrackersRef.current.clear();
    setAcquisitionDebug(null);
    setHands([]);
    setCursors([]);
    setLeanDiagnostics({ baselineX: null, displacementX: 0, amount: 0 });
    setPalmLeanReady(false);
    setTwoHandTransformInstruction(null);
  }, [interactionController, onGestureHover, onGestureOrbitActive]);

  const stopResources = useCallback(
    (nextStatus: GestureCameraStatus = "Off") => {
      const activeSession = activeSessionRef.current;
      lifecycleRef.current.stop(
        activeSession ?? undefined,
        nextStatus === "Camera Error" ? "error" : "off",
      );
      activeSessionRef.current = null;
      cameraStartPendingRef.current = null;
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      if (replayRef.current !== null) {
        window.clearInterval(replayRef.current);
        replayRef.current = null;
      }
      setReplayGesture(null);
      workerRef.current?.terminate();
      workerRef.current = null;
      const handLandmarker = handLandmarkerRef.current;
      handLandmarkerRef.current = null;
      try {
        handLandmarker?.close();
      } catch {
        // MediaPipe may already have released its graph after a fatal error.
      }
      inferenceFpsRef.current = GESTURE_CONFIG.mainThreadInferenceFps;
      lastFrameAtRef.current = 0;
      fpsWindowRef.current = { startedAt: 0, frames: 0 };
      droppedFramesRef.current = 0;
      stopMediaTracks(streamRef.current);
      streamRef.current = null;
      setCameraActive(false);
      setShowDeviceChooser(false);
      if (videoRef.current) videoRef.current.srcObject = null;
      resetGestureRuntime();
      setEnabled(nextStatus !== "Off");
      setStatus(nextStatus);
      setPerformance((current) => ({
        ...current,
        detectionFps: 0,
        workerStatus: nextStatus === "Camera Error" ? "failed" : "idle",
      }));
      setRuntimeDiagnostics(lifecycleRef.current.snapshot());
      gestureLatencyMonitor.updateRuntime({
        inFlightFrames: 0,
        queuedFrames: 0,
        inferenceMode: nextStatus === "Camera Error" ? "failed" : "idle",
      });
    },
    [resetGestureRuntime],
  );

  useEffect(() => () => stopResources("Off"), [stopResources]);

  useEffect(() => {
    onHandShapingRuntimeChange({ enabled, status, cameraActive });
  }, [cameraActive, enabled, onHandShapingRuntimeChange, status]);

  useEffect(() => {
    if (
      turnOffRequestNonce <= turnOffHandledRef.current ||
      turnOffRequestNonce <= 0
    ) {
      return;
    }
    turnOffHandledRef.current = turnOffRequestNonce;
    if (!enabled) return;
    const frame = window.requestAnimationFrame(() => stopResources("Off"));
    return () => window.cancelAnimationFrame(frame);
  }, [enabled, stopResources, turnOffRequestNonce]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCameraDock(
        activeStep === "base" && design.mode === "freeform"
          ? document.getElementById("hand-shaping-camera-dock")
          : null,
      );
      setDebugDock(
        activeStep === "base" && design.mode === "freeform"
          ? document.getElementById("hand-shaping-debug-dock")
          : null,
      );
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeStep, design.mode]);

  const acceptHoverTarget = useCallback(
    (target: ViewportGestureTarget): boolean => {
      if (target.kind === "view" || target.kind === "orbit-action") return true;
      if (activeStep === "base") {
        if (baseGestureMethod === "precision") {
          return (
            target.kind === "base-point" ||
            target.kind === "base-add" ||
            target.kind === "base-proportion"
          );
        }
        return (
          target.kind === "base-point" ||
          target.kind === "base-add" ||
          target.kind === "base-proportion" ||
          target.kind === "base-outline"
        );
      }
      if (activeStep === "transform") return target.kind === "transform";
      if (activeStep !== "shape" || orbitModeActive) return false;
      if (shapeTool === "profile") {
        return target.kind === "profile" || target.kind === "profile-add";
      }
      if (shapeTool === "point") return target.kind === "surface";
      return target.kind === "rim" || target.kind === "rim-candidate";
    },
    [activeStep, baseGestureMethod, orbitModeActive, shapeTool],
  );

  const resolveHoverTarget = useCallback(
    (
      cursor: { x: number; y: number },
      trackingId: string,
      dragging: boolean,
    ): HoverAcquisition => {
      const tracker =
        acquisitionTrackersRef.current.get(trackingId) ??
        new MagneticTargetTracker<ViewportGestureTarget>();
      acquisitionTrackersRef.current.set(trackingId, tracker);
      return tracker.update(
        cursor.x,
        cursor.y,
        (clientX, clientY, options) =>
          viewportBridge.resolve(clientX, clientY, {
            ...options,
            mode: "gesture",
          }),
        { accept: acceptHoverTarget, dragging },
      );
    },
    [acceptHoverTarget, viewportBridge],
  );

  const beginModelingGesture = useCallback(
    (observation: Observation, target: HoverTarget) => {
      const addTarget =
        target.kind === "base-add" || target.kind === "profile-add";
      if (addTarget && !addPointArmerRef.current.isArmed(target.id)) return;
      const interactionId = `gesture-${observation.hand.trackingId}`;
      if (
        !interactionController.beginInteraction(
          "gesture",
          interactionId,
          target.kind === "view" || target.kind === "orbit-action"
            ? "camera"
            : "design",
        )
      ) {
        return;
      }
      if (target.kind === "view") {
        onView(target.preset);
        activeGestureRef.current = {
          kind: "view",
          trackingId: observation.hand.trackingId,
          interactionId,
        };
        return;
      }
      if (target.kind === "orbit-action") {
        if (target.action === "edit-this-view") onEditThisView();
        else onFrontAndEdit();
        activeGestureRef.current = {
          kind: "view",
          trackingId: observation.hand.trackingId,
          interactionId,
        };
        return;
      }
      if (target.kind === "base-point" || target.kind === "base-add") {
        const add = target.kind === "base-add";
        const rawStart = {
          x: observation.rawCursor.x,
          y: observation.rawCursor.y,
        };
        onSelectBasePoint(target.pointId);
        activeGestureRef.current = {
          kind: "base",
          trackingId: observation.hand.trackingId,
          interactionId,
          pointId: target.pointId,
          add,
          center: {
            x: target.centerClientX,
            y: target.centerClientY,
          },
          unitRadiusPx: target.unitRadiusPx,
          mapper: new GestureDragMapper(
            rawStart,
            { x: target.targetClientX, y: target.targetClientY },
            sensitivityRef.current,
            "base",
          ),
          engagement: "pinch",
        };
        if (add) {
          interactionController.updateInteraction("gesture", interactionId, {
            type: "ADD_CROSS_SECTION_POINT",
            point: {
              id: target.pointId,
              angle: target.angle,
              radiusScale: target.radiusScale,
            },
          });
          addPointArmerRef.current.reset();
        }
        return;
      }
      if (target.kind === "base-proportion") {
        activeGestureRef.current = {
          kind: "base-proportion",
          trackingId: observation.hand.trackingId,
          interactionId,
          axis: target.axis,
          sign: target.sign,
          startCoordinate:
            target.axis === "x"
              ? observation.rawCursor.x
              : observation.rawCursor.y,
          unitRadiusPx: target.unitRadiusPx,
          snapshot: structuredClone(design),
          engagement: "pinch",
        };
        return;
      }
      if (target.kind === "base-outline") return;
      if (target.kind === "transform") {
        activeGestureRef.current = {
          kind: "transform",
          trackingId: observation.hand.trackingId,
          interactionId,
          context: createTransformDragContext(
            design,
            target.target,
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            profileAzimuth,
          ),
          mapper: new GestureDragMapper(
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            sensitivityRef.current,
            "transform",
          ),
        };
        return;
      }
      if (target.kind === "profile-add" || target.kind === "profile") {
        const add = target.kind === "profile-add";
        const pointId = add ? target.pointId : target.handle.pointId;
        const side = add ? target.side : target.handle.side;
        const direction = add ? target.direction : target.handle.direction;
        onSelectProfilePoint(pointId);
        onSelectProfileSide(
          design.profileSymmetry === "independent" ? side : "shared",
        );
        const context = createProjectedProfileDragContext(
          design,
          pointId,
          side,
          direction,
          target.anchor,
          add,
        );
        activeGestureRef.current = {
          kind: "profile",
          trackingId: observation.hand.trackingId,
          interactionId,
          context,
          mapper: new GestureDragMapper(
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            context.start,
            sensitivityRef.current,
            "profile",
          ),
        };
        if (add) {
          interactionController.updateInteraction(
            "gesture",
            interactionId,
            updateProjectedProfileDrag(context, context.start),
          );
          addPointArmerRef.current.reset();
        }
        return;
      }
      if (target.kind === "surface") {
        onSelectRegion(target.region);
        const viewport = document.querySelector<HTMLElement>(
          '[data-testid="viewport-edit-surface"]',
        );
        const bounds = viewport?.getBoundingClientRect();
        activeGestureRef.current = {
          kind: "local",
          trackingId: observation.hand.trackingId,
          interactionId,
          region: target.region,
          startX: observation.rawCursor.x,
          outwardSign:
            bounds && observation.rawCursor.x < bounds.left + bounds.width / 2
              ? -1
              : 1,
          mapper: new GestureDragMapper(
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            sensitivityRef.current,
            "local",
          ),
        };
        return;
      }
      if (target.kind === "rim") {
        if (target.target.mode === "sculpt") {
          onSelectRimPoint(target.target.sculptPointId);
        }
        activeGestureRef.current = {
          kind: "rim",
          trackingId: observation.hand.trackingId,
          interactionId,
          context: createRimDragContext(design, target.target, {
            x: observation.rawCursor.x,
            y: observation.rawCursor.y,
          }),
          mapper: new GestureDragMapper(
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            {
              x: observation.rawCursor.x,
              y: observation.rawCursor.y,
            },
            sensitivityRef.current,
            "rim",
          ),
        };
        return;
      }
      const pointId = createAvailablePointId(
        "rim-sculpt",
        design.rim.sculptPoints.map((point) => point.id),
      );
      interactionController.updateInteraction("gesture", interactionId, {
        type: "ADD_RIM_SCULPT_POINT",
        point: {
          id: pointId,
          angle: target.angle,
          offset: { x: 0, y: 0, z: 0 },
          angularFalloff: Math.PI / 5,
          verticalFalloff: 0.32,
        },
      });
      onSelectRimPoint(pointId);
      activeGestureRef.current = {
        kind: "rim-candidate",
        trackingId: observation.hand.trackingId,
        interactionId,
      };
    },
    [
      design,
      interactionController,
      onSelectProfilePoint,
      onSelectProfileSide,
      onSelectBasePoint,
      onSelectRegion,
      onSelectRimPoint,
      onEditThisView,
      onFrontAndEdit,
      onView,
      profileAzimuth,
    ],
  );

  const updateModelingGesture = useCallback(
    (observation: Observation) => {
      const active = activeGestureRef.current;
      if (
        !active ||
        active.kind === "two-hand" ||
        active.kind === "base-two-hand" ||
        active.kind === "two-hand-transform" ||
        active.kind === "base-squeeze" ||
        active.kind === "base-pull" ||
        active.kind === "orbit" ||
        active.kind === "view" ||
        active.trackingId !== observation.hand.trackingId
      ) {
        return;
      }
      const rawCursor = {
        x: observation.rawCursor.x,
        y: observation.rawCursor.y,
      };
      if (active.kind === "profile") {
        const cursor = active.mapper.update(rawCursor);
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          updateProjectedProfileDrag(active.context, cursor),
        );
      } else if (active.kind === "base") {
        const cursor = active.mapper.update(rawCursor);
        const value = crossSectionCursorValue(
          active.center,
          active.unitRadiusPx,
          cursor,
        );
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          active.add
            ? {
                type: "ADD_CROSS_SECTION_POINT",
                point: { id: active.pointId, ...value },
              }
            : {
                type: "MOVE_CROSS_SECTION_POINT",
                pointId: active.pointId,
                ...value,
              },
        );
      } else if (active.kind === "base-proportion") {
        const coordinate = active.axis === "x" ? rawCursor.x : rawCursor.y;
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          presetProportionCommand(
            active.snapshot,
            active.axis,
            active.sign,
            coordinate - active.startCoordinate,
            active.unitRadiusPx,
          ),
        );
      } else if (active.kind === "transform") {
        const camera = viewportBridge.camera();
        if (!camera) return;
        const cursor = active.mapper.update(rawCursor);
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          updateTransformDrag(active.context, cursor, camera.zoom),
        );
      } else if (active.kind === "local") {
        const cursor = active.mapper.update(rawCursor);
        const radialDelta = localDetailRadialDelta(
          active.startX,
          cursor.x,
          active.outwardSign,
        );
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          Math.abs(radialDelta) >= 0.25
            ? createLocalDetailCommand(active.region, radialDelta)
            : null,
        );
      } else if (active.kind === "rim") {
        const camera = viewportBridge.camera();
        if (!camera) return;
        const cursor = active.mapper.update(rawCursor);
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          updateRimDrag(active.context, cursor, camera, linkRimProportions),
        );
      }
    },
    [
      createLocalDetailCommand,
      interactionController,
      linkRimProportions,
      viewportBridge,
    ],
  );

  const finishActiveGesture = useCallback(
    (commit: boolean) => {
      const active = activeGestureRef.current;
      if (!active) return;
      if (commit) {
        interactionController.commitInteraction(
          "gesture",
          active.interactionId,
        );
      } else {
        interactionController.cancelInteraction(
          "gesture",
          active.interactionId,
        );
      }
      if (active.kind === "orbit") onGestureOrbitActive(false);
      if (active.kind === "palm-lean") {
        setLeanDiagnostics({ baselineX: null, displacementX: 0, amount: 0 });
        setPalmLeanReady(false);
      }
      if (
        [
          "base",
          "base-proportion",
          "base-squeeze",
          "base-pull",
          "base-two-hand",
        ].includes(active.kind)
      ) {
        clayGestureLockRef.current.release();
      }
      activeGestureRef.current = null;
    },
    [interactionController, onGestureOrbitActive],
  );

  const processBaseClay = useCallback(
    (observations: Observation[], timestampMs: number): boolean => {
      const baseLabActive =
        activeStep === "base" && design.mode === "freeform" && !orbitModeActive;
      if (!baseLabActive || baseGestureMethod === "precision") return false;

      let primary: Observation | null =
        observations.find(
          (entry) =>
            entry.hand.handedness === calibrationRef.current.primaryHand,
        ) ??
        observations[0] ??
        null;
      let virtualHands = observations.map((entry) => ({
        trackingId: entry.hand.trackingId,
        handedness: entry.hand.handedness,
        confidence: entry.hand.handednessScore,
        landmarks: entry.landmarkClients,
      }));
      if (virtualHands.length > 0) {
        lastVirtualHandsRef.current = virtualHands;
        lastVirtualHandsAtRef.current = timestampMs;
      } else {
        const missingFor = timestampMs - lastVirtualHandsAtRef.current;
        if (missingFor <= GESTURE_CONFIG.briefLossMs) {
          const fade = 1 - missingFor / GESTURE_CONFIG.briefLossMs;
          virtualHands = lastVirtualHandsRef.current.map((hand) => ({
            ...hand,
            confidence: hand.confidence * fade,
          }));
        }
      }
      const active = activeGestureRef.current;
      if (
        active &&
        active.kind !== "base-two-hand" &&
        "trackingId" in active &&
        ["base", "base-proportion", "base-squeeze", "base-pull"].includes(
          active.kind,
        )
      ) {
        primary =
          observations.find(
            (entry) => entry.hand.trackingId === active.trackingId,
          ) ?? null;
      }

      const unownedCShapeConfidence = primary
        ? clayCShapeConfidence(
            primary.ratio,
            primary.openPalm,
            claySqueezeCalibration,
          )
        : 0;
      const unownedPairHit =
        !active && primary
          ? viewportBridge.resolve(primary.pairCursor.x, primary.pairCursor.y, {
              mode: "gesture",
              accept: (candidate) => candidate.kind === "base-outline",
            })
          : null;
      const localEngagement = !active
        ? chooseClayLocalEngagement({
            handCount: observations.length,
            indexPose: primary?.indexPose ?? "uncertain",
            pinchBegan: primary?.result.event === "begin-drag",
            pendingEngagement:
              pinchPullRef.current.state !== "Idle"
                ? "pinch"
                : localSqueezeRef.current.state !== "Idle"
                  ? "squeeze"
                  : null,
            cShapeConfidence: unownedCShapeConfidence,
            cShapeHasOutlineContact:
              unownedPairHit?.target.kind === "base-outline" &&
              unownedPairHit.distance <=
                LOCAL_SQUEEZE_CONFIG.acquisitionRadiusPx,
          })
        : null;

      if (
        (active?.kind === "base" && active.engagement === "dwell") ||
        (active?.kind === "base-proportion" && active.engagement === "dwell") ||
        (!active && localEngagement === "dwell")
      ) {
        const owns =
          (active?.kind === "base" && active.engagement === "dwell") ||
          (active?.kind === "base-proportion" && active.engagement === "dwell");
        const acquisition = primary
          ? resolveHoverTarget(
              primary.indexCursor,
              `${primary.hand.trackingId}:index`,
              owns,
            )
          : null;
        if (primary && acquisition) {
          primary.cursor.clientX = acquisition.displayClientX;
          primary.cursor.clientY = acquisition.displayClientY;
          primary.indexCursor = {
            x: acquisition.displayClientX,
            y: acquisition.displayClientY,
          };
          primary.cursor.clientX = acquisition.displayClientX;
          primary.cursor.clientY = acquisition.displayClientY;
          primary.landmarkClients[8] = { ...primary.indexCursor };
          const virtual = virtualHands.find(
            (hand) => hand.trackingId === primary.hand.trackingId,
          );
          if (virtual) virtual.landmarks = primary.landmarkClients;
        }
        const target = acquisition?.acquired ? acquisition.target : null;
        const dwellTarget: DwellTarget | null =
          target?.kind === "base-point" ||
          target?.kind === "base-proportion" ||
          target?.kind === "base-add" ||
          (target?.kind === "base-outline" && design.crossSection === "custom")
            ? {
                id: target.id,
                kind:
                  target.kind === "base-point" ||
                  target.kind === "base-proportion"
                    ? "point"
                    : "outline",
                x: target.targetClientX,
                y: target.targetClientY,
                distance: acquisition?.distance ?? Infinity,
              }
            : null;
        const dwellMs =
          dwellTarget?.kind === "point"
            ? DWELL_TOUCH_CONFIG.pointDwellMs[dwellDuration]
            : DWELL_TOUCH_CONFIG.outlineDwellMs[dwellDuration];
        let result = dwellTouchRef.current.update({
          timestampMs,
          detected: Boolean(primary),
          confidence: primary?.hand.handednessScore ?? 0,
          pose: primary?.indexPose ?? "uncertain",
          cursor: primary?.indexCursor ?? { x: 0, y: 0 },
          target: dwellTarget,
          dwellMs,
        });

        if (result.event === "attach" && primary && target) {
          if (target.kind === "view") {
            onView(target.preset);
            dwellTouchRef.current.reset();
          } else if (
            target.kind === "base-point" ||
            target.kind === "base-proportion" ||
            target.kind === "base-add" ||
            target.kind === "base-outline"
          ) {
            const add =
              target.kind === "base-add" || target.kind === "base-outline";
            const interactionId = `gesture-dwell-${primary.hand.trackingId}`;
            if (
              interactionController.beginInteraction(
                "gesture",
                interactionId,
                "design",
              )
            ) {
              clayGestureLockRef.current.arm("touch");
              if (target.kind === "base-proportion") {
                activeGestureRef.current = {
                  kind: "base-proportion",
                  trackingId: primary.hand.trackingId,
                  interactionId,
                  axis: target.axis,
                  sign: target.sign,
                  startCoordinate:
                    target.axis === "x"
                      ? primary.indexCursor.x
                      : primary.indexCursor.y,
                  unitRadiusPx: target.unitRadiusPx,
                  snapshot: structuredClone(design),
                  engagement: "dwell",
                };
              } else {
                onSelectBasePoint(target.pointId);
                activeGestureRef.current = {
                  kind: "base",
                  trackingId: primary.hand.trackingId,
                  interactionId,
                  pointId: target.pointId,
                  add,
                  center: {
                    x: target.centerClientX,
                    y: target.centerClientY,
                  },
                  unitRadiusPx: target.unitRadiusPx,
                  mapper: new GestureDragMapper(
                    primary.indexCursor,
                    {
                      x: target.targetClientX,
                      y: target.targetClientY,
                    },
                    sensitivityRef.current,
                    "base",
                  ),
                  snapshot: structuredClone(design),
                  engagement: "dwell",
                };
              }
              if (add) {
                interactionController.updateInteraction(
                  "gesture",
                  interactionId,
                  {
                    type: "ADD_CROSS_SECTION_POINT",
                    point: {
                      id: target.pointId,
                      angle: target.angle,
                      radiusScale: target.radiusScale,
                    },
                  },
                );
              }
            } else {
              result = dwellTouchRef.current.cancel();
            }
          }
        } else if (result.event === "drag" && primary) {
          updateModelingGesture({ ...primary, rawCursor: primary.indexCursor });
        } else if (result.event === "commit") {
          finishActiveGesture(true);
        } else if (result.event === "cancel") {
          finishActiveGesture(false);
        }

        const currentActive = activeGestureRef.current;
        const source =
          currentActive?.kind === "base" ? currentActive.snapshot : null;
        const baseTarget =
          target?.kind === "base-point" ||
          target?.kind === "base-proportion" ||
          target?.kind === "base-add" ||
          target?.kind === "base-outline"
            ? target
            : null;
        const contactAngle =
          baseTarget?.kind === "base-outline" || baseTarget?.kind === "base-add"
            ? baseTarget.angle
            : baseTarget?.kind === "base-point"
              ? (design.customCrossSection.find(
                  (point) => point.id === baseTarget.pointId,
                )?.angle ?? null)
              : baseTarget?.kind === "base-proportion"
                ? baseTarget.axis === "x"
                  ? baseTarget.sign > 0
                    ? 0
                    : Math.PI
                  : baseTarget.sign > 0
                    ? Math.PI / 2
                    : -Math.PI / 2
                : null;
        const phase: BaseClayFeedback["phase"] =
          result.state === "Dwelling"
            ? "dwelling"
            : result.state === "Attached"
              ? "attached"
              : result.state === "Dragging"
                ? "dragging"
                : result.state === "Tracking Lost"
                  ? "hand-lost"
                  : result.state === "Dwell Cancelled" ||
                      result.state === "Interaction Cancelled"
                    ? "cancelled"
                    : result.state === "Near"
                      ? "near"
                      : result.state === "Released"
                        ? "committed"
                        : "idle";
        onGestureHover({
          id: baseTarget?.id ?? null,
          armed: result.state === "Attached" || result.state === "Dragging",
          progress: result.progress,
          state:
            result.state === "Dragging"
              ? "dragging"
              : result.state === "Attached"
                ? "armed"
                : result.state === "Dwelling"
                  ? "acquired"
                  : baseTarget
                    ? "near"
                    : "none",
          clientX: baseTarget?.targetClientX ?? null,
          clientY: baseTarget?.targetClientY ?? null,
          distance: acquisition?.distance ?? null,
          hitRadius: acquisition?.hitRadius ?? null,
          magnetRadius: acquisition?.magnetRadius ?? null,
          priority: acquisition?.priority ?? null,
          targetKind: baseTarget?.kind ?? null,
        });
        reportBaseClayFeedback({
          ...EMPTY_BASE_CLAY_FEEDBACK,
          method: baseGestureMethod,
          recognizedGesture: "touch",
          phase,
          hands: virtualHands,
          instruction:
            phase === "dwelling"
              ? "HOLD TO TOUCH"
              : phase === "attached"
                ? "TOUCHING · MOVE TO SHAPE"
                : phase === "dragging"
                  ? "CURL FINGER TO RELEASE"
                  : baseTarget
                    ? "HOLD TO TOUCH"
                    : "POINT AT THE CLAY",
          targetClientX: baseTarget?.targetClientX ?? null,
          targetClientY: baseTarget?.targetClientY ?? null,
          contactAngle,
          contactDistance: acquisition?.distance ?? null,
          acquisitionRadius: DWELL_TOUCH_CONFIG.acquisitionRadiusPx,
          dwellProgress: result.progress,
          ghostCrossSection: source?.customCrossSection ?? null,
          releaseWillCommit:
            Boolean(interactionController.getPendingCommand()) &&
            (phase === "attached" || phase === "dragging"),
          rejectionReason:
            interactionController.getSession()?.source !== undefined &&
            interactionController.getSession()?.source !== "gesture"
              ? "another input owns the interaction"
              : !primary
                ? "confidence too low"
                : primary.indexPose !== "extended"
                  ? "index not classified as extended"
                  : !target
                    ? acquisition && acquisition.distance !== null
                      ? "outside acquisition radius"
                      : "no eligible target"
                    : result.state === "Dwell Cancelled"
                      ? "dwell reset by movement"
                      : null,
          rawCoordinate: primary?.rawIndexCursor ?? null,
          filteredCoordinate: primary?.indexCursor ?? null,
          renderedCoordinate: primary?.landmarkClients[8] ?? null,
        });
        return true;
      }

      const pinchOwner =
        (active?.kind === "base" && active.engagement === "pinch") ||
        (active?.kind === "base-proportion" && active.engagement === "pinch");
      if (pinchOwner) {
        const owner = observations.find(
          (entry) => entry.hand.trackingId === active.trackingId,
        );
        if (owner?.result.event === "update-drag") {
          updateModelingGesture(owner);
        } else if (owner?.result.event === "commit-drag") {
          finishActiveGesture(true);
        } else if (!owner || owner.result.event === "cancel-drag") {
          finishActiveGesture(false);
        }
        reportBaseClayFeedback({
          ...EMPTY_BASE_CLAY_FEEDBACK,
          method: baseGestureMethod,
          phase: owner?.result.state === "Dragging" ? "dragging" : "attached",
          hands: virtualHands,
          instruction: "TOUCHING · MOVE TO SHAPE · RELEASE PINCH TO SET",
          recognizedGesture: "precision-touch",
          releaseWillCommit: Boolean(interactionController.getPendingCommand()),
          rawCoordinate: owner?.rawControlCursor ?? null,
          filteredCoordinate: owner?.rawCursor ?? null,
          renderedCoordinate: owner?.rawCursor ?? null,
        });
        return true;
      }

      if (!active && primary?.result.event === "begin-drag") {
        const acquisition = resolveHoverTarget(
          primary.rawCursor,
          `${primary.hand.trackingId}:pinch`,
          false,
        );
        const target = acquisition.acquired ? acquisition.target : null;
        if (
          target?.kind === "base-point" ||
          target?.kind === "base-add" ||
          target?.kind === "base-proportion"
        ) {
          beginModelingGesture(primary, target);
          if (
            activeGestureRef.current?.kind === "base" ||
            activeGestureRef.current?.kind === "base-proportion"
          ) {
            clayGestureLockRef.current.arm("precision-touch");
            reportBaseClayFeedback({
              ...EMPTY_BASE_CLAY_FEEDBACK,
              method: baseGestureMethod,
              phase: "attached",
              hands: virtualHands,
              instruction: "TOUCHING · MOVE TO SHAPE · RELEASE PINCH TO SET",
              recognizedGesture: "precision-touch",
              targetClientX: target.targetClientX,
              targetClientY: target.targetClientY,
              contactDistance: acquisition.distance,
              acquisitionRadius: acquisition.hitRadius ?? 58,
              releaseWillCommit: Boolean(
                interactionController.getPendingCommand(),
              ),
              rawCoordinate: primary.rawControlCursor,
              filteredCoordinate: primary.rawCursor,
              renderedCoordinate: primary.rawCursor,
            });
            return true;
          }
        }
      }

      if (
        active?.kind === "base-squeeze" ||
        active?.kind === "base-pull" ||
        (!active && observations.length < 2)
      ) {
        const ownsSqueeze = active?.kind === "base-squeeze";
        const ownsPull = active?.kind === "base-pull";
        const acquisition = primary
          ? resolveHoverTarget(
              primary.pairCursor,
              `${primary.hand.trackingId}:pair`,
              ownsSqueeze || ownsPull,
            )
          : null;
        const target =
          acquisition?.target?.kind === "base-outline"
            ? acquisition.target
            : null;
        const contact = target
          ? {
              id: target.id,
              angle: target.angle,
              x: target.targetClientX,
              y: target.targetClientY,
              distance: acquisition?.distance ?? Infinity,
            }
          : null;

        let phase: BaseClayFeedback["phase"] = target ? "near" : "idle";
        let instruction = target
          ? "MAKE A C SHAPE"
          : "BRING YOUR HAND NEAR THE EDGE";
        let compression = 0;
        let baselineGap: number | null = null;
        let falloffRadius: number | null = null;
        let previewAmount = 0;
        let recognitionProgress = 0;
        let releaseWillCommit = false;
        let contactAngle = target?.angle ?? null;
        let ghostCrossSection: VaseDesign["customCrossSection"] | null = null;
        const cShapeConfidence = primary
          ? clayCShapeConfidence(
              primary.ratio,
              primary.openPalm,
              claySqueezeCalibration,
            )
          : 0;

        if (
          active?.kind === "base-pull" ||
          (!active &&
            localSqueezeRef.current.state === "Idle" &&
            (primary?.ratio ?? Infinity) <=
              claySqueezeCalibration.pinchEngageRatio)
        ) {
          let pullResult = pinchPullRef.current.update({
            timestampMs,
            detected: Boolean(primary),
            confidence: primary?.hand.handednessScore ?? 0,
            pinching:
              Boolean(primary) &&
              (primary?.ratio ?? Infinity) <=
                calibrationRef.current.pinchEngageRatio,
            released:
              !primary ||
              (primary?.ratio ?? Infinity) >=
                calibrationRef.current.pinchReleaseRatio,
            cursor: primary?.pairCursor ?? { x: 0, y: 0 },
            contact,
          });
          if (pullResult.event === "attach" && primary && target) {
            const interactionId = `gesture-clay-pull-${primary.hand.trackingId}`;
            if (
              interactionController.beginInteraction("gesture", interactionId)
            ) {
              clayGestureLockRef.current.arm("pull");
              activeGestureRef.current = {
                kind: "base-pull",
                trackingId: primary.hand.trackingId,
                interactionId,
                snapshot: structuredClone(design),
                contactAngle: target.angle,
                center: {
                  x: target.centerClientX,
                  y: target.centerClientY,
                },
                start: { ...primary.pairCursor },
                unitRadiusPx: target.unitRadiusPx,
              };
            } else {
              pullResult = pinchPullRef.current.cancel();
            }
          } else if (pullResult.event === "preview" && primary) {
            const current = activeGestureRef.current;
            if (current?.kind === "base-pull") {
              const radialUnit = {
                x: Math.cos(current.contactAngle),
                y: Math.sin(current.contactAngle),
              };
              const tangent = { x: -radialUnit.y, y: radialUnit.x };
              const delta = {
                x: primary.pairCursor.x - current.start.x,
                y: primary.pairCursor.y - current.start.y,
              };
              const mapped = localPullCommand({
                snapshot: current.snapshot,
                contactAngle: current.contactAngle,
                radialPixels: delta.x * radialUnit.x + delta.y * radialUnit.y,
                tangentialPixels: delta.x * tangent.x + delta.y * tangent.y,
                unitRadiusPixels: current.unitRadiusPx,
                response: clayResponse,
              });
              interactionController.updateInteraction(
                "gesture",
                current.interactionId,
                mapped.command,
              );
              previewAmount = mapped.amount;
              contactAngle = mapped.contactAngle;
              falloffRadius = mapped.falloff;
            }
          } else if (pullResult.event === "commit") {
            finishActiveGesture(true);
          } else if (pullResult.event === "cancel") {
            finishActiveGesture(false);
          }
          const current = activeGestureRef.current;
          phase =
            pullResult.state === "Attached"
              ? "attached"
              : pullResult.state === "Pulling"
                ? "pulling"
                : pullResult.state === "Tracking Lost"
                  ? "hand-lost"
                  : pullResult.state === "Cancelled"
                    ? "cancelled"
                    : target
                      ? "near"
                      : "idle";
          instruction =
            phase === "pulling"
              ? "PULL OUTWARD · RELEASE TO SET"
              : phase === "attached"
                ? "CLAY ATTACHED · PULL OUTWARD"
                : "PINCH THE EDGE TO PULL";
          ghostCrossSection =
            current?.kind === "base-pull"
              ? current.snapshot.customCrossSection
              : null;
          releaseWillCommit = Boolean(
            interactionController.getPendingCommand(),
          );
        } else {
          pinchPullRef.current.reset();
          let squeezeResult = localSqueezeRef.current.update({
            timestampMs,
            detected: Boolean(primary),
            confidence: primary?.hand.handednessScore ?? 0,
            cShape: Boolean(primary) && cShapeConfidence >= 0.12,
            gapRatio: primary?.ratio ?? Infinity,
            orientation: primary?.pairOrientation ?? 0,
            contact,
            thresholds: claySqueezeCalibration,
          });
          if (squeezeResult.event === "arm" && primary && target) {
            const interactionId = `gesture-clay-squeeze-${primary.hand.trackingId}`;
            if (
              interactionController.beginInteraction("gesture", interactionId)
            ) {
              clayGestureLockRef.current.arm("squeeze");
              activeGestureRef.current = {
                kind: "base-squeeze",
                trackingId: primary.hand.trackingId,
                interactionId,
                snapshot: structuredClone(design),
                contactAngle: target.angle,
              };
            } else {
              squeezeResult = localSqueezeRef.current.cancel();
            }
          } else if (squeezeResult.event === "preview") {
            const current = activeGestureRef.current;
            if (current?.kind === "base-squeeze") {
              const mapped = localSqueezeCommand(
                current.snapshot,
                current.contactAngle,
                squeezeResult.maximumCompression,
                clayResponse,
              );
              interactionController.updateInteraction(
                "gesture",
                current.interactionId,
                mapped.command,
              );
              previewAmount = mapped.amount;
              falloffRadius = mapped.falloff;
            }
          } else if (squeezeResult.event === "commit") {
            finishActiveGesture(true);
          } else if (squeezeResult.event === "cancel") {
            finishActiveGesture(false);
          }
          const current = activeGestureRef.current;
          compression = squeezeResult.maximumCompression;
          recognitionProgress = squeezeResult.dwellProgress;
          baselineGap = squeezeResult.baselineGap;
          phase =
            squeezeResult.state === "Near Surface"
              ? "near"
              : squeezeResult.state === "Armed"
                ? "armed"
                : squeezeResult.state === "Squeezing"
                  ? "squeezing"
                  : squeezeResult.state === "Releasing"
                    ? "releasing"
                    : squeezeResult.state === "Hand Lost"
                      ? "hand-lost"
                      : squeezeResult.state === "Cancelled"
                        ? "cancelled"
                        : squeezeResult.state === "Committed"
                          ? "committed"
                          : "idle";
          instruction =
            phase === "armed"
              ? "READY · SQUEEZE YOUR FINGERS"
              : phase === "squeezing"
                ? "SQUEEZE · OPEN TO SET"
                : target
                  ? "MAKE A C SHAPE"
                  : "BRING YOUR FINGERS NEAR THE EDGE";
          ghostCrossSection =
            current?.kind === "base-squeeze"
              ? current.snapshot.customCrossSection
              : null;
          contactAngle =
            current?.kind === "base-squeeze"
              ? current.contactAngle
              : contactAngle;
          releaseWillCommit =
            squeezeResult.maximumCompression >=
              claySqueezeCalibration.meaningfulCompression &&
            Boolean(interactionController.getPendingCommand());
        }

        reportBaseClayFeedback({
          ...EMPTY_BASE_CLAY_FEEDBACK,
          method: baseGestureMethod,
          recognizedGesture:
            active?.kind === "base-pull" ||
            phase === "pulling" ||
            instruction.includes("PINCH") ||
            instruction.includes("PULL")
              ? "pull"
              : "squeeze",
          phase,
          hands: virtualHands,
          instruction,
          targetClientX: target?.targetClientX ?? null,
          targetClientY: target?.targetClientY ?? null,
          contactAngle,
          contactDistance: acquisition?.distance ?? null,
          acquisitionRadius: LOCAL_SQUEEZE_CONFIG.acquisitionRadiusPx,
          compression,
          baselineGap,
          normalizedGap: primary?.ratio ?? null,
          cShapeConfidence,
          dwellProgress: recognitionProgress,
          falloffRadius,
          previewAmount,
          ghostCrossSection,
          releaseWillCommit,
          rejectionReason: !primary
            ? "confidence too low"
            : !target
              ? acquisition && acquisition.distance !== null
                ? "outside acquisition radius"
                : "no eligible target"
              : cShapeConfidence < 0.12 &&
                  (primary.ratio ?? Infinity) >
                    claySqueezeCalibration.pinchEngageRatio
                ? "C shape confidence too low"
                : interactionController.getSession() &&
                    !ownsSqueeze &&
                    !ownsPull
                  ? "another input owns the interaction"
                  : null,
          rawCoordinate: primary?.rawPairCursor ?? null,
          filteredCoordinate: primary?.pairCursor ?? null,
          renderedCoordinate: primary?.pairCursor ?? null,
        });
        return true;
      }

      const twoHandSamples = observations.map((observation) => {
        const hit = viewportBridge.resolve(
          observation.palmCursor.x,
          observation.palmCursor.y,
          {
            mode: "gesture",
            radiusPadding: TWO_HAND_BASE_CONFIG.projectedRadiusPaddingPx,
            accept: (candidate) => candidate.kind === "base-outline",
          },
        );
        return {
          observation,
          hit: hit?.target.kind === "base-outline" ? hit : null,
        };
      });
      const eligibility = resolveTwoHandBaseEligibility(
        twoHandSamples.flatMap(({ observation, hit }) =>
          hit?.target.kind === "base-outline"
            ? [
                {
                  trackingId: observation.hand.trackingId,
                  x: observation.palmCursor.x,
                  y: observation.palmCursor.y,
                  angle: hit.target.angle,
                  distanceToOutline: hit.distance,
                  openPalm: observation.openPalm,
                  confidence: observation.hand.handednessScore,
                },
              ]
            : [],
        ),
      );
      const contacts = eligibility.eligibleContacts;
      const pair = eligibility.pair;
      const contactIds = new Set(contacts.map((contact) => contact.trackingId));
      let result = twoHandBaseRef.current.update(
        timestampMs,
        pair,
        observations.length,
      );
      if (result.event === "arm" && pair && result.axisAngle !== null) {
        const interactionId = "gesture-base-two-hand";
        if (interactionController.beginInteraction("gesture", interactionId)) {
          clayGestureLockRef.current.arm("two-hand");
          activeGestureRef.current = {
            kind: "base-two-hand",
            trackingIds: [pair[0].trackingId, pair[1].trackingId],
            interactionId,
            snapshot: structuredClone(design),
            axisAngle: result.axisAngle,
          };
        } else {
          result = twoHandBaseRef.current.cancel();
        }
      } else if (result.event === "preview") {
        const current = activeGestureRef.current;
        if (current?.kind === "base-two-hand") {
          interactionController.updateInteraction(
            "gesture",
            current.interactionId,
            twoHandBaseShapeCommand(
              current.snapshot,
              current.axisAngle,
              result.ratio,
              clayResponse,
              result.angleDelta,
            ).command,
          );
        }
      } else if (result.event === "commit") {
        finishActiveGesture(true);
      } else if (result.event === "cancel") {
        finishActiveGesture(false);
      }
      const current = activeGestureRef.current;
      const first = pair?.[0] ?? null;
      const second = pair?.[1] ?? null;
      const oppositeSideEligible = eligibility.oppositeSideEligible;
      reportBaseClayFeedback({
        ...EMPTY_BASE_CLAY_FEEDBACK,
        method: baseGestureMethod,
        recognizedGesture: "two-hand",
        phase:
          result.state === "Near"
            ? "near"
            : result.state === "Armed"
              ? "armed"
              : result.state === "Shaping"
                ? "shaping"
                : result.state === "Tracking Lost"
                  ? "hand-lost"
                  : result.state === "Cancelled"
                    ? "cancelled"
                    : result.state === "Released"
                      ? "committed"
                      : "idle",
        hands: virtualHands,
        instruction:
          result.state === "Armed"
            ? "BOTH HANDS READY"
            : result.state === "Shaping"
              ? Math.abs(result.angleDelta) >= 0.105
                ? "ROTATING · RELEASE TO SET"
                : result.ratio < 1
                  ? "COMPRESSING · RELEASE TO SET"
                  : "EXPANDING · RELEASE TO SET"
              : result.state === "Tracking Lost"
                ? "HAND LOST · MOVE BACK INTO VIEW"
                : result.state === "Near"
                  ? "HOLD BOTH HANDS STEADY"
                  : "PLACE BOTH HANDS AROUND THE CLAY",
        targetClientX: first?.x ?? null,
        targetClientY: first?.y ?? null,
        contactAngle: first?.angle ?? null,
        contactDistance: first?.distanceToOutline ?? null,
        acquisitionRadius: TWO_HAND_BASE_CONFIG.acquisitionRadiusPx,
        previewAmount: Math.max(
          Math.abs(result.ratio - 1),
          Math.abs(result.angleDelta),
        ),
        axis:
          first && second
            ? { x1: first.x, y1: first.y, x2: second.x, y2: second.y }
            : null,
        ghostCrossSection:
          current?.kind === "base-two-hand"
            ? current.snapshot.customCrossSection
            : null,
        releaseWillCommit:
          (Math.abs(result.ratio - 1) >= 0.012 ||
            Math.abs(result.angleDelta) >= 0.105) &&
          Boolean(interactionController.getPendingCommand()),
        rejectionReason:
          observations.length < 2
            ? "second hand not tracked"
            : twoHandSamples.some(({ observation }) => !observation.openPalm)
              ? "both hands must be open palms"
              : contacts.length < 2
                ? "hands are not both near the Base outline"
                : !oppositeSideEligible
                  ? "hands must contact opposite sides"
                  : result.state === "Near"
                    ? "waiting for stable opposite contacts"
                    : null,
        filteredCoordinate: primary?.palmCursor ?? null,
        renderedCoordinate: primary?.palmCursor ?? null,
        rawCoordinate: primary?.rawControlCursor ?? null,
        twoHand: {
          detectedHandCount: observations.length,
          hands: twoHandSamples.map(({ observation, hit }) => ({
            trackingId: observation.hand.trackingId,
            handedness: observation.hand.handedness,
            openPalm: observation.openPalm,
            x: observation.palmCursor.x,
            y: observation.palmCursor.y,
            distanceToBase: hit?.distance ?? null,
            contactEligible: contactIds.has(observation.hand.trackingId),
          })),
          oppositeSideEligible,
          dwellProgress: result.progress,
          baselineDistance: result.baselineDistance,
          distanceRatio: result.ratio,
          capturedAxis: result.axisAngle,
        },
      });
      return true;
    },
    [
      activeStep,
      baseGestureMethod,
      beginModelingGesture,
      clayResponse,
      claySqueezeCalibration,
      design,
      dwellDuration,
      finishActiveGesture,
      interactionController,
      reportBaseClayFeedback,
      onGestureHover,
      onSelectBasePoint,
      onView,
      orbitModeActive,
      resolveHoverTarget,
      updateModelingGesture,
      viewportBridge,
    ],
  );

  const processHands = useCallback(
    (
      detectedHands: DetectedHand[],
      timestampMs: number,
      inferenceMs: number,
      frameId: number,
    ) => {
      const tracked = identityRef.current.update(detectedHands, timestampMs);
      const trackingUiDue =
        statusRef.current === "Calibrating" ||
        timestampMs - lastTrackingUiAtRef.current >= 100;
      if (trackingUiDue) {
        lastTrackingUiAtRef.current = timestampMs;
        setHands(tracked);
      }
      if (tracked.length > 0) {
        lastHandsAtRef.current = timestampMs;
        if (
          calibrationRef.current.completed &&
          statusRef.current === "Hand Lost"
        ) {
          setStatus("Ready");
        }
      } else if (
        calibrationRef.current.completed &&
        timestampMs - lastHandsAtRef.current >= GESTURE_CONFIG.handLostMs &&
        statusRef.current !== "Paused"
      ) {
        setStatus("Hand Lost");
      }

      const viewport = document.querySelector<HTMLElement>(
        '[data-testid="viewport-edit-surface"]',
      );
      const viewportBounds = viewport?.getBoundingClientRect();
      const seen = new Set(tracked.map((hand) => hand.trackingId));
      const observations: Observation[] = [];

      tracked.forEach((hand) => {
        const missingSince = filterMissingSinceRef.current.get(hand.trackingId);
        if (
          missingSince !== undefined &&
          timestampMs - missingSince > GESTURE_CONFIG.briefLossMs
        ) {
          filtersRef.current.get(hand.trackingId)?.reset();
          palmFiltersRef.current.get(hand.trackingId)?.reset();
          indexFiltersRef.current.get(hand.trackingId)?.reset();
          thumbFiltersRef.current.get(hand.trackingId)?.reset();
        }
        filterMissingSinceRef.current.delete(hand.trackingId);
        const active = activeGestureRef.current;
        const ownsResponsiveGesture = Boolean(
          active &&
          active.kind !== "base-two-hand" &&
          active.kind !== "two-hand" &&
          active.kind !== "two-hand-transform" &&
          "trackingId" in active &&
          active.trackingId === hand.trackingId,
        );
        const machine =
          machinesRef.current.get(hand.trackingId) ??
          new GestureHandStateMachine();
        machinesRef.current.set(hand.trackingId, machine);
        const filter =
          filtersRef.current.get(hand.trackingId) ?? new CursorFilter();
        filtersRef.current.set(hand.trackingId, filter);
        const palmFilter =
          palmFiltersRef.current.get(hand.trackingId) ?? new CursorFilter();
        palmFiltersRef.current.set(hand.trackingId, palmFilter);
        const indexFilter =
          indexFiltersRef.current.get(hand.trackingId) ?? new CursorFilter();
        indexFiltersRef.current.set(hand.trackingId, indexFilter);
        const thumbFilter =
          thumbFiltersRef.current.get(hand.trackingId) ?? new CursorFilter();
        thumbFiltersRef.current.set(hand.trackingId, thumbFilter);
        const point = pinchPoint(hand.landmarks);
        const mapped = mapCameraPointToViewport(
          point,
          calibrationRef.current.reach,
        );
        const filtered = filter.filter(
          mapped,
          timestampMs,
          ownsResponsiveGesture,
        );
        const palmPoint = palmCenter(hand.landmarks);
        const mappedPalm = mapCameraPointToViewport(
          palmPoint,
          calibrationRef.current.reach,
        );
        const filteredPalm = palmFilter.filter(
          mappedPalm,
          timestampMs,
          ownsResponsiveGesture,
        );
        const palmClient = viewportBounds
          ? viewportClientPoint(filteredPalm, viewportBounds)
          : { x: 0, y: 0 };
        const mappedIndex = mapCameraPointToViewport(
          hand.landmarks[8] ?? point,
          calibrationRef.current.reach,
        );
        const filteredIndex = indexFilter.filter(
          mappedIndex,
          timestampMs,
          ownsResponsiveGesture,
        );
        const indexClient = viewportBounds
          ? viewportClientPoint(filteredIndex, viewportBounds)
          : { x: 0, y: 0 };
        const mappedThumb = mapCameraPointToViewport(
          hand.landmarks[4] ?? point,
          calibrationRef.current.reach,
        );
        const filteredThumb = thumbFilter.filter(
          mappedThumb,
          timestampMs,
          ownsResponsiveGesture,
        );
        const thumbClient = viewportBounds
          ? viewportClientPoint(filteredThumb, viewportBounds)
          : { x: 0, y: 0 };
        const pairNormalized = {
          x: (filteredThumb.x + filteredIndex.x) / 2,
          y: (filteredThumb.y + filteredIndex.y) / 2,
        };
        const pairClient = viewportBounds
          ? viewportClientPoint(pairNormalized, viewportBounds)
          : { x: 0, y: 0 };
        const rawIndexClient = viewportBounds
          ? viewportClientPoint(mappedIndex, viewportBounds)
          : { x: 0, y: 0 };
        const rawPairNormalized = {
          x: (mappedThumb.x + mappedIndex.x) / 2,
          y: (mappedThumb.y + mappedIndex.y) / 2,
        };
        const rawPairClient = viewportBounds
          ? viewportClientPoint(rawPairNormalized, viewportBounds)
          : { x: 0, y: 0 };
        const controlNormalized = filtered;
        const controlClient = viewportBounds
          ? viewportClientPoint(controlNormalized, viewportBounds)
          : { x: 0, y: 0 };
        const rawControlPoint = mapped;
        const rawControlClient = viewportBounds
          ? viewportClientPoint(rawControlPoint, viewportBounds)
          : { x: 0, y: 0 };
        const landmarkClients = hand.landmarks.map((landmark) => {
          const normalized = mapCameraPointToViewport(
            landmark,
            calibrationRef.current.reach,
          );
          return viewportBounds
            ? viewportClientPoint(normalized, viewportBounds)
            : { x: 0, y: 0 };
        });
        landmarkClients[4] = thumbClient;
        landmarkClients[8] = indexClient;
        const ratio = normalizedPinchRatio(hand.landmarks);
        const open = isOpenPalm(hand.landmarks);
        const result = machine.update({
          detected: true,
          timestampMs,
          pinchRatio: ratio,
          confidence: hand.handednessScore,
          openPalm: open,
          orbitAllowed: orbitModeActive,
          leanAllowed:
            activeStep === "transform" &&
            transformTool === "lean" &&
            !orbitModeActive &&
            viewportBridge.containsInteractionPoint(
              "vase",
              palmClient.x,
              palmClient.y,
            ),
          engageThreshold: calibrationRef.current.pinchEngageRatio,
          releaseThreshold: calibrationRef.current.pinchReleaseRatio,
        });
        observations.push({
          hand,
          ratio,
          palm: palmSize(hand.landmarks),
          openPalm: open,
          result,
          rawDisplayPoint: { x: mirroredX(point.x), y: point.y },
          palmCursor: palmClient,
          rawCursor: controlClient,
          rawControlCursor: rawControlClient,
          indexCursor: indexClient,
          thumbCursor: thumbClient,
          pairCursor: pairClient,
          rawIndexCursor: rawIndexClient,
          rawPairCursor: rawPairClient,
          landmarkClients,
          indexPose: classifyIndexPose(hand.landmarks, open),
          pairOrientation: fingerPairOrientation(hand.landmarks),
          cursor: {
            trackingId: hand.trackingId,
            handedness: hand.handedness,
            normalizedX: controlNormalized.x,
            normalizedY: controlNormalized.y,
            clientX: controlClient.x,
            clientY: controlClient.y,
            state: result.state,
            visible: Boolean(viewportBounds),
          },
        });
      });

      gestureLatencyMonitor.markLandmarksFiltered(
        frameId,
        globalThis.performance.now(),
      );

      machinesRef.current.forEach((machine, trackingId) => {
        if (seen.has(trackingId)) return;
        if (!filterMissingSinceRef.current.has(trackingId)) {
          filterMissingSinceRef.current.set(trackingId, timestampMs);
        }
        const result = machine.update({
          detected: false,
          timestampMs,
          pinchRatio: Infinity,
          confidence: 0,
          openPalm: false,
          orbitAllowed: orbitModeActive,
          leanAllowed:
            activeStep === "transform" &&
            transformTool === "lean" &&
            !orbitModeActive,
          engageThreshold: calibrationRef.current.pinchEngageRatio,
          releaseThreshold: calibrationRef.current.pinchReleaseRatio,
        });
        const active = activeGestureRef.current;
        const ownsActive =
          active &&
          (active.kind === "two-hand" ||
          active.kind === "base-two-hand" ||
          active.kind === "two-hand-transform"
            ? active.trackingIds.includes(trackingId)
            : active.trackingId === trackingId);
        if (ownsActive && result.event === "cancel-drag") {
          finishActiveGesture(false);
        }
        if (
          ownsActive &&
          active?.kind === "orbit" &&
          result.event === "end-orbit"
        ) {
          finishActiveGesture(true);
        }
        if (
          ownsActive &&
          active?.kind === "palm-lean" &&
          result.event === "end-lean"
        ) {
          finishActiveGesture(false);
        }
      });

      if (trackingUiDue) {
        setCursors(observations.map((entry) => entry.cursor));
        setLastDebug(observations[0] ?? null);
      }

      const fpsWindow = fpsWindowRef.current;
      if (fpsWindow.startedAt === 0) fpsWindow.startedAt = timestampMs;
      fpsWindow.frames += 1;
      if (timestampMs - fpsWindow.startedAt >= 600) {
        const detectionFps =
          (fpsWindow.frames * 1_000) / (timestampMs - fpsWindow.startedAt);
        fpsWindowRef.current = { startedAt: timestampMs, frames: 0 };
        setPerformance((current) => ({
          ...current,
          detectionFps,
          inferenceMs,
          droppedFrames: droppedFramesRef.current,
        }));
      }

      if (calibrationStep === 2) {
        observations
          .filter((entry) => entry.openPalm)
          .forEach((entry) => palmSamplesRef.current.push(entry.palm));
        setCalibrationSampleCounts((current) => ({
          ...current,
          palm: palmSamplesRef.current.length,
        }));
      } else if (calibrationStep === 3) {
        observations.forEach((entry) => {
          if (entry.ratio < 0.38) pinchSamplesRef.current.push(entry.ratio);
          if (entry.ratio > 0.42) releaseSamplesRef.current.push(entry.ratio);
        });
        setCalibrationSampleCounts((current) => ({
          ...current,
          pinch: pinchSamplesRef.current.length,
          release: releaseSamplesRef.current.length,
        }));
      } else if (calibrationStep === 4) {
        observations.forEach((entry) =>
          reachSamplesRef.current.push(entry.rawDisplayPoint),
        );
        setCalibrationSampleCounts((current) => ({
          ...current,
          reach: reachSamplesRef.current.length,
        }));
      } else if (calibrationStep === 5 && observations[0]) {
        const first = observations[0];
        setTestProgress((current) => {
          const start = testStartRef.current;
          if (!start) testStartRef.current = first.rawDisplayPoint;
          const dragged =
            start &&
            Math.hypot(
              first.rawDisplayPoint.x - start.x,
              first.rawDisplayPoint.y - start.y,
            ) > 0.08;
          return {
            hover: true,
            pinch:
              current.pinch ||
              first.result.state === "Armed" ||
              first.result.state === "Dragging",
            drag:
              current.drag ||
              Boolean(dragged && first.result.state === "Dragging"),
            release: current.release || first.result.event === "commit-drag",
          };
        });
      }

      if (clayCalibrationStep && observations[0]) {
        const sample = observations[0];
        if (
          sample.hand.handednessScore >= 0.55 &&
          Number.isFinite(sample.ratio)
        ) {
          const samples =
            clayCalibrationStep === "open"
              ? clayOpenSamplesRef.current
              : clayCalibrationStep === "closed"
                ? clayClosedSamplesRef.current
                : clayReopenSamplesRef.current;
          samples.push(sample.ratio);
          if (samples.length > 45) samples.shift();
          setClayCalibrationSampleCount(samples.length);
        }
      }

      if (!calibrationRef.current.completed) return;

      const primary =
        observations.find(
          (entry) =>
            entry.hand.handedness === calibrationRef.current.primaryHand,
        ) ??
        observations[0] ??
        null;

      if (processBaseClay(observations, timestampMs)) {
        if (trackingUiDue)
          setCursors(observations.map((entry) => entry.cursor));
        return;
      }

      const currentTwoHandTransform = activeGestureRef.current;
      const twoHandTransformTool =
        activeStep === "transform" &&
        design.mode === "freeform" &&
        !orbitModeActive &&
        (transformTool === "lean" || transformTool === "twist")
          ? transformTool
          : null;
      if (
        currentTwoHandTransform?.kind === "two-hand-transform" &&
        currentTwoHandTransform.tool !== twoHandTransformTool
      ) {
        finishActiveGesture(false);
        twoHandTransformRef.current.reset();
        setTwoHandTransformInstruction(null);
      }
      if (twoHandTransformTool) {
        let transformResult = twoHandTransformRef.current.update(
          timestampMs,
          observations.map((entry) => ({
            trackingId: entry.hand.trackingId,
            x: entry.palmCursor.x,
            y: entry.palmCursor.y,
            confidence: entry.hand.handednessScore,
            openPalm: entry.openPalm,
          })),
          twoHandTransformTool,
        );
        if (transformResult.event === "arm" && transformResult.trackingIds) {
          const interactionId = `gesture-two-hand-${twoHandTransformTool}`;
          if (
            interactionController.beginInteraction(
              "gesture",
              interactionId,
              "design",
            )
          ) {
            activeGestureRef.current = {
              kind: "two-hand-transform",
              trackingIds: transformResult.trackingIds,
              interactionId,
              snapshot: structuredClone(design),
              tool: twoHandTransformTool,
            };
          } else {
            transformResult = twoHandTransformRef.current.cancel(timestampMs);
          }
        } else if (transformResult.event === "preview") {
          const current = activeGestureRef.current;
          const camera = viewportBridge.camera();
          if (current?.kind === "two-hand-transform" && camera) {
            interactionController.updateInteraction(
              "gesture",
              current.interactionId,
              twoHandTransformCommand(
                current.snapshot,
                current.tool,
                transformResult.relativeUpperX,
                transformResult.angleDelta,
                profileAzimuth,
                camera.zoom,
              ),
            );
          }
        } else if (transformResult.event === "commit") {
          finishActiveGesture(true);
        } else if (transformResult.event === "cancel") {
          finishActiveGesture(false);
        }
        const interpretation =
          twoHandTransformTool === "lean"
            ? transformResult.state === "Shaping"
              ? "LEANING · RELEASE EITHER PALM TO SET"
              : "TWO HANDS READY · LOWER ANCHORS, UPPER LEANS"
            : transformResult.state === "Shaping"
              ? "TWISTING · RELEASE EITHER PALM TO SET"
              : "TWO HANDS READY · ROTATE THE HAND AXIS";
        setTwoHandTransformInstruction(
          transformResult.state === "Near"
            ? "HOLD TWO OPEN HANDS STEADY"
            : transformResult.state === "Armed" ||
                transformResult.state === "Shaping"
              ? interpretation
              : null,
        );
        if (
          transformResult.state === "Near" ||
          transformResult.state === "Armed" ||
          transformResult.state === "Shaping" ||
          activeGestureRef.current?.kind === "two-hand-transform"
        ) {
          return;
        }
      } else {
        twoHandTransformRef.current.reset();
        setTwoHandTransformInstruction(null);
      }

      if (activeGestureRef.current?.kind === "orbit") {
        const active = activeGestureRef.current;
        const owner = observations.find(
          (entry) => entry.hand.trackingId === active.trackingId,
        );
        if (!owner || owner.result.event === "end-orbit") {
          finishActiveGesture(true);
        } else if (owner.result.event === "update-orbit") {
          const orbitDelta = gestureOrbitDelta(active.lastPoint, {
            x: owner.cursor.normalizedX,
            y: owner.cursor.normalizedY,
          });
          if (orbitDelta) {
            active.lastPoint = {
              x: owner.cursor.normalizedX,
              y: owner.cursor.normalizedY,
            };
            onGestureOrbit(orbitDelta.deltaAzimuth, orbitDelta.deltaElevation);
          }
        }
        return;
      }

      if (activeGestureRef.current?.kind === "palm-lean") {
        const active = activeGestureRef.current;
        const owner = observations.find(
          (entry) => entry.hand.trackingId === active.trackingId,
        );
        if (!owner) {
          finishActiveGesture(false);
        } else if (owner.result.event === "end-lean") {
          finishActiveGesture(
            interactionController.getPendingCommand() !== null,
          );
        } else if (owner.result.event === "update-lean") {
          const camera = viewportBridge.camera();
          if (camera) {
            const cursor = active.mapper.update(owner.palmCursor);
            const displacement = active.mapper.displacement();
            const command = updateTransformDrag(
              active.context,
              cursor,
              camera.zoom,
            );
            const amount =
              command.type === "SET_LEAN" ? (command.amount ?? 0) : 0;
            setLeanDiagnostics({
              baselineX: active.context.start.x,
              displacementX: displacement.x,
              amount,
            });
            interactionController.updateInteraction(
              "gesture",
              active.interactionId,
              Math.abs(displacement.x) > 0.01 ? command : null,
            );
          }
        }
        return;
      }

      if (
        primary?.result.event === "begin-orbit" &&
        orbitModeActive &&
        !activeGestureRef.current
      ) {
        const interactionId = `gesture-orbit-${primary.hand.trackingId}`;
        if (
          interactionController.beginInteraction(
            "gesture",
            interactionId,
            "camera",
          )
        ) {
          activeGestureRef.current = {
            kind: "orbit",
            trackingId: primary.hand.trackingId,
            interactionId,
            lastPoint: {
              x: primary.cursor.normalizedX,
              y: primary.cursor.normalizedY,
            },
          };
          onGestureOrbitActive(true);
        }
        return;
      }

      if (
        primary?.result.event === "begin-lean" &&
        activeStep === "transform" &&
        transformTool === "lean" &&
        !orbitModeActive &&
        !activeGestureRef.current
      ) {
        const interactionId = `gesture-palm-lean-${primary.hand.trackingId}`;
        if (
          interactionController.beginInteraction(
            "gesture",
            interactionId,
            "design",
          )
        ) {
          activeGestureRef.current = {
            kind: "palm-lean",
            trackingId: primary.hand.trackingId,
            interactionId,
            context: createTransformDragContext(
              design,
              { tool: "lean" },
              primary.palmCursor,
              profileAzimuth,
            ),
            mapper: new GestureDragMapper(
              primary.palmCursor,
              primary.palmCursor,
              sensitivityRef.current,
              "palm-lean",
            ),
          };
          setLeanDiagnostics({
            baselineX: primary.palmCursor.x,
            displacementX: 0,
            amount: design.lean.amount,
          });
          setPalmLeanReady(true);
        }
        return;
      }

      const dragging = observations.filter(
        (entry) => entry.result.state === "Dragging",
      );
      const active = activeGestureRef.current;
      if (
        activeStep === "shape" &&
        shapeTool === "rim" &&
        rimMode === "resize" &&
        dragging.length >= 2
      ) {
        const pair = dragging.slice(0, 2) as [Observation, Observation];
        const distance = Math.hypot(
          pair[0].cursor.clientX - pair[1].cursor.clientX,
          pair[0].cursor.clientY - pair[1].cursor.clientY,
        );
        if (active?.kind !== "two-hand") {
          if (active) finishActiveGesture(false);
          const interactionId = "gesture-two-hand-resize";
          if (
            interactionController.beginInteraction("gesture", interactionId)
          ) {
            activeGestureRef.current = {
              kind: "two-hand",
              trackingIds: [pair[0].hand.trackingId, pair[1].hand.trackingId],
              interactionId,
              baselineDistance: Math.max(1, distance),
              startScale: structuredClone(design.rim.scale),
            };
          }
        }
        const resize = activeGestureRef.current;
        if (resize?.kind === "two-hand") {
          interactionController.updateInteraction(
            "gesture",
            resize.interactionId,
            twoHandResizeCommand(
              resize.startScale,
              resize.baselineDistance,
              distance,
            ),
          );
        }
        return;
      }

      if (active?.kind === "two-hand") {
        const activeHandsVisible = observations.filter((entry) =>
          active.trackingIds.includes(entry.hand.trackingId),
        ).length;
        if (activeHandsVisible < 2) return;
        const cancelled = observations.some(
          (entry) =>
            active.trackingIds.includes(entry.hand.trackingId) &&
            entry.result.event === "cancel-drag",
        );
        finishActiveGesture(!cancelled);
        return;
      }

      observations.forEach((observation) => {
        const currentGesture = activeGestureRef.current;
        const ownsDrag = Boolean(
          currentGesture &&
          currentGesture.kind !== "two-hand" &&
          currentGesture.kind !== "base-two-hand" &&
          currentGesture.kind !== "two-hand-transform" &&
          currentGesture.trackingId === observation.hand.trackingId,
        );
        const acquisition = resolveHoverTarget(
          observation.rawCursor,
          observation.hand.trackingId,
          ownsDrag,
        );
        observation.cursor.clientX = acquisition.displayClientX;
        observation.cursor.clientY = acquisition.displayClientY;
        hoverTargetsRef.current.set(observation.hand.trackingId, acquisition);
      });
      if (trackingUiDue) setCursors(observations.map((entry) => entry.cursor));
      const primaryAcquisition = primary
        ? hoverTargetsRef.current.get(primary.hand.trackingId)
        : null;
      const primaryTarget = primaryAcquisition?.acquired
        ? primaryAcquisition.target
        : null;
      const addId =
        primaryTarget?.kind === "base-add" ||
        primaryTarget?.kind === "profile-add"
          ? primaryTarget.id
          : null;
      const addHover = addPointArmerRef.current.update(addId, timestampMs);
      if (trackingUiDue) setAcquisitionDebug(primaryAcquisition ?? null);
      onGestureHover({
        id: primaryAcquisition?.target?.id ?? null,
        armed: addHover.armed,
        progress: addHover.progress,
        state: activeGestureRef.current
          ? "dragging"
          : primary?.result.state === "Armed" && primaryAcquisition?.acquired
            ? "armed"
            : addHover.armed
              ? "armed"
              : (primaryAcquisition?.state ?? "none"),
        clientX: primaryAcquisition?.snapClientX ?? null,
        clientY: primaryAcquisition?.snapClientY ?? null,
        distance: primaryAcquisition?.distance ?? null,
        hitRadius: primaryAcquisition?.hitRadius ?? null,
        magnetRadius: primaryAcquisition?.magnetRadius ?? null,
        priority: primaryAcquisition?.priority ?? null,
        targetKind: primaryAcquisition?.target?.kind ?? null,
      });

      if (!primary) return;
      if (primary.result.event === "begin-drag" && primaryTarget) {
        beginModelingGesture(primary, primaryTarget);
      } else if (primary.result.event === "update-drag") {
        updateModelingGesture(primary);
      } else if (primary.result.event === "commit-drag") {
        finishActiveGesture(true);
      } else if (primary.result.event === "cancel-drag") {
        finishActiveGesture(false);
      }
    },
    [
      activeStep,
      beginModelingGesture,
      calibrationStep,
      clayCalibrationStep,
      design,
      finishActiveGesture,
      interactionController,
      onGestureHover,
      onGestureOrbit,
      onGestureOrbitActive,
      orbitModeActive,
      profileAzimuth,
      processBaseClay,
      resolveHoverTarget,
      rimMode,
      shapeTool,
      transformTool,
      updateModelingGesture,
      viewportBridge,
    ],
  );

  useEffect(() => {
    processHandsRef.current = processHands;
  }, [processHands]);

  const handleWorkerMessage = useCallback(
    (event: MessageEvent<HandLandmarkerWorkerResponse>) => {
      const message = event.data;
      if (
        message.type === "ready" ||
        message.type === "initialization-error" ||
        !lifecycleRef.current.isCurrent(message.sessionId)
      ) {
        return;
      }
      if (message.type === "frame-error") {
        const failure = lifecycleRef.current.recordFailure(
          message.sessionId,
          new Error(message.message),
        );
        lifecycleRef.current.completeFrame(message.sessionId);
        const snapshot = lifecycleRef.current.snapshot();
        droppedFramesRef.current = snapshot.droppedFrames;
        gestureLatencyMonitor.updateRuntime({
          inFlightFrames: 0,
          droppedFrames: snapshot.droppedFrames,
          queuedFrames: 0,
          inferenceMode: "worker",
        });
        if (failure === "fatal") {
          setErrorMessage(
            `Tracking paused after repeated frame errors: ${message.message}`,
          );
          stopResources("Camera Error");
        }
        return;
      }

      const receivedAt = globalThis.performance.now();
      gestureLatencyMonitor.markInferenceStarted(
        message.frameId,
        message.inferenceStartedAt,
      );
      gestureLatencyMonitor.markInferenceCompleted(
        message.frameId,
        message.inferenceCompletedAt,
      );
      gestureLatencyMonitor.markResultReceived(message.frameId, receivedAt);
      if (!lifecycleRef.current.recordSuccess(message.sessionId)) return;
      const inferenceMs =
        message.inferenceCompletedAt - message.inferenceStartedAt;
      processHandsRef.current(
        message.hands,
        receivedAt,
        inferenceMs,
        message.frameId,
      );
      gestureLatencyMonitor.markGestureStateUpdated(
        message.frameId,
        globalThis.performance.now(),
      );
      lifecycleRef.current.completeFrame(message.sessionId);
      const snapshot = lifecycleRef.current.snapshot();
      droppedFramesRef.current = snapshot.droppedFrames;
      gestureLatencyMonitor.updateRuntime({
        inFlightFrames: 0,
        droppedFrames: snapshot.droppedFrames,
        queuedFrames: 0,
        inferenceMode: "worker",
      });
    },
    [stopResources],
  );

  const startFrameLoop = useCallback(
    (sessionId: number) => {
      if (!lifecycleRef.current.startLoop(sessionId)) return;
      setRuntimeDiagnostics(lifecycleRef.current.snapshot());
      const tick = (now: number) => {
        if (!lifecycleRef.current.isCurrent(sessionId)) {
          animationRef.current = null;
          return;
        }
        animationRef.current = requestAnimationFrame(tick);
        if (document.hidden) return;
        const interval = 1_000 / inferenceFpsRef.current;
        if (now - lastFrameAtRef.current < interval) return;
        lastFrameAtRef.current = now;
        const video = videoRef.current;
        const decision = lifecycleRef.current.prepareFrame(sessionId, {
          readyState: video?.readyState ?? 0,
          minimumReadyState: HTMLMediaElement.HAVE_CURRENT_DATA,
          videoWidth: video?.videoWidth ?? 0,
          videoHeight: video?.videoHeight ?? 0,
          mediaTimeMs: (video?.currentTime ?? 0) * 1_000,
          nowMs: globalThis.performance.now(),
        });
        if (!decision.allowed) {
          const snapshot = lifecycleRef.current.snapshot();
          droppedFramesRef.current = snapshot.droppedFrames;
          gestureLatencyMonitor.updateRuntime({
            inFlightFrames: snapshot.inferenceInFlight ? 1 : 0,
            droppedFrames: snapshot.droppedFrames,
            queuedFrames: 0,
          });
          return;
        }

        const handLandmarker = handLandmarkerRef.current;
        const worker = workerRef.current;
        if (!video || (!handLandmarker && !worker)) {
          lifecycleRef.current.completeFrame(sessionId);
          return;
        }
        const frameId = (nextFrameIdRef.current += 1);
        const capturedAt = globalThis.performance.now();
        gestureLatencyMonitor.beginFrame(frameId, capturedAt);
        gestureLatencyMonitor.updateRuntime({
          inFlightFrames: 1,
          queuedFrames: 0,
        });

        if (worker) {
          void createImageBitmap(video)
            .then((bitmap) => {
              if (!lifecycleRef.current.isCurrent(sessionId)) {
                bitmap.close();
                return;
              }
              gestureLatencyMonitor.markInferenceQueued(
                frameId,
                globalThis.performance.now(),
              );
              worker.postMessage(
                {
                  type: "frame",
                  sessionId,
                  frameId,
                  timestampMs: decision.timestampMs,
                  bitmap,
                },
                [bitmap],
              );
            })
            .catch((error) => {
              lifecycleRef.current.completeFrame(sessionId);
              const failure = lifecycleRef.current.recordFailure(
                sessionId,
                error,
              );
              if (failure === "fatal") {
                setErrorMessage(
                  `Tracking paused after repeated frame errors: ${cameraErrorMessage(error)}`,
                );
                stopResources("Camera Error");
              }
            });
          return;
        }

        const startedAt = globalThis.performance.now();
        gestureLatencyMonitor.markInferenceQueued(frameId, startedAt);
        gestureLatencyMonitor.markInferenceStarted(frameId, startedAt);
        try {
          const result = handLandmarker!.detectForVideo(
            video,
            decision.timestampMs,
          );
          const completedAt = globalThis.performance.now();
          const inferenceMs = completedAt - startedAt;
          gestureLatencyMonitor.markInferenceCompleted(frameId, completedAt);
          gestureLatencyMonitor.markResultReceived(frameId, completedAt);
          if (!lifecycleRef.current.recordSuccess(sessionId)) return;
          inferenceFpsRef.current =
            inferenceMs >= GESTURE_CONFIG.slowMainThreadFrameMs
              ? GESTURE_CONFIG.minimumMainThreadInferenceFps
              : GESTURE_CONFIG.mainThreadInferenceFps;
          processHandsRef.current(
            compactHandLandmarkerResult(result),
            completedAt,
            inferenceMs,
            frameId,
          );
          gestureLatencyMonitor.markGestureStateUpdated(
            frameId,
            globalThis.performance.now(),
          );
        } catch (error) {
          const failure = lifecycleRef.current.recordFailure(sessionId, error);
          setRuntimeDiagnostics(lifecycleRef.current.snapshot());
          if (failure === "fatal") {
            setErrorMessage(
              `Tracking paused after repeated frame errors: ${cameraErrorMessage(error)}`,
            );
            stopResources("Camera Error");
          }
        } finally {
          lifecycleRef.current.completeFrame(sessionId);
          const snapshot = lifecycleRef.current.snapshot();
          droppedFramesRef.current = snapshot.droppedFrames;
          gestureLatencyMonitor.updateRuntime({
            inFlightFrames: 0,
            droppedFrames: snapshot.droppedFrames,
            queuedFrames: 0,
            inferenceMode: "main-thread",
          });
        }
      };
      animationRef.current = requestAnimationFrame(tick);
    },
    [stopResources],
  );

  const startCamera = useCallback(
    async (requestedDeviceId?: string | null) => {
      if (cameraStartPendingRef.current !== null) return;
      gestureLatencyMonitor.reset();
      const sessionId = lifecycleRef.current.beginSession();
      cameraStartPendingRef.current = sessionId;
      activeSessionRef.current = sessionId;
      setRuntimeDiagnostics(lifecycleRef.current.snapshot());
      setShowPrivacy(false);
      setEnabled(true);
      setErrorMessage(null);
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof WebAssembly === "undefined" ||
        (!window.isSecureContext &&
          location.hostname !== "localhost" &&
          location.hostname !== "127.0.0.1")
      ) {
        setStatus("Unsupported");
        setErrorMessage(
          "Hand Shaping needs a secure desktop browser with camera and WebAssembly support. Pointer and touch editing remain available.",
        );
        lifecycleRef.current.failInitialization(
          sessionId,
          new Error("Browser camera or WebAssembly support is unavailable"),
        );
        setRuntimeDiagnostics(lifecycleRef.current.snapshot());
        if (cameraStartPendingRef.current === sessionId) {
          cameraStartPendingRef.current = null;
        }
        return;
      }
      try {
        setStatus("Requesting Permission");
        const deviceId =
          requestedDeviceId ?? calibrationRef.current.cameraDeviceId;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: GESTURE_CONFIG.cameraWidth },
            height: { ideal: GESTURE_CONFIG.cameraHeight },
            frameRate: {
              ideal: GESTURE_CONFIG.cameraFrameRate,
              max: 30,
            },
            ...(deviceId
              ? { deviceId: { exact: deviceId } }
              : { facingMode: { ideal: "user" } }),
          },
        });
        if (!lifecycleRef.current.isCurrent(sessionId)) {
          stopMediaTracks(stream);
          return;
        }
        streamRef.current = stream;
        setCameraActive(true);
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener(
            "ended",
            () => {
              if (!lifecycleRef.current.isCurrent(sessionId)) return;
              setErrorMessage(
                "The camera stream ended. Retry the camera or continue with pointer controls.",
              );
              stopResources("Camera Error");
            },
            { once: true },
          );
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const available = await navigator.mediaDevices.enumerateDevices();
        if (!lifecycleRef.current.isCurrent(sessionId)) return;
        setDevices(available.filter((device) => device.kind === "videoinput"));
        setStatus("Loading Model");
        lifecycleRef.current.markLoading(sessionId);
        setRuntimeDiagnostics(lifecycleRef.current.snapshot());
        setPerformance((current) => ({
          ...current,
          workerStatus: "loading",
        }));
        let workerReady = false;
        if (typeof Worker !== "undefined" && "createImageBitmap" in window) {
          const worker = new Worker(
            new URL("../../workers/hand-landmarker.worker.ts", import.meta.url),
            { type: "module" },
          );
          workerRef.current = worker;
          worker.onmessage = handleWorkerMessage;
          try {
            await new Promise<void>((resolve, reject) => {
              const timeout = window.setTimeout(
                () => reject(new Error("Worker initialization timed out")),
                15_000,
              );
              const initialized = (
                event: MessageEvent<HandLandmarkerWorkerResponse>,
              ) => {
                const message = event.data;
                if (message.sessionId !== sessionId) return;
                if (message.type === "ready") {
                  window.clearTimeout(timeout);
                  worker.removeEventListener("message", initialized);
                  resolve();
                } else if (message.type === "initialization-error") {
                  window.clearTimeout(timeout);
                  worker.removeEventListener("message", initialized);
                  reject(new Error(message.message));
                }
              };
              worker.addEventListener("message", initialized);
              worker.addEventListener(
                "error",
                () => reject(new Error("MediaPipe worker failed to start")),
                { once: true },
              );
              worker.postMessage({
                type: "initialize",
                sessionId,
                wasmRoot: `${location.origin}${MEDIAPIPE_ASSETS.wasmRoot}`,
                modelPath: `${location.origin}${MEDIAPIPE_ASSETS.modelPath}`,
                minimumConfidence: GESTURE_CONFIG.minimumConfidence,
              });
            });
            workerReady = true;
          } catch {
            worker.terminate();
            if (workerRef.current === worker) workerRef.current = null;
          }
        }
        if (!workerReady) {
          const { FilesetResolver, HandLandmarker } =
            await import("@mediapipe/tasks-vision");
          const fileset = await FilesetResolver.forVisionTasks(
            `${location.origin}${MEDIAPIPE_ASSETS.wasmRoot}`,
          );
          const handLandmarker = await HandLandmarker.createFromOptions(
            fileset,
            {
              baseOptions: {
                modelAssetPath: `${location.origin}${MEDIAPIPE_ASSETS.modelPath}`,
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numHands: 2,
              minHandDetectionConfidence: GESTURE_CONFIG.minimumConfidence,
              minHandPresenceConfidence: 0.52,
              minTrackingConfidence: 0.5,
            },
          );
          if (!lifecycleRef.current.isCurrent(sessionId)) {
            handLandmarker.close();
            return;
          }
          handLandmarkerRef.current = handLandmarker;
        }
        if (!lifecycleRef.current.isCurrent(sessionId) || !streamRef.current) {
          workerRef.current?.terminate();
          workerRef.current = null;
          handLandmarkerRef.current?.close();
          handLandmarkerRef.current = null;
          return;
        }
        inferenceFpsRef.current = workerReady
          ? GESTURE_CONFIG.workerInferenceFps
          : GESTURE_CONFIG.mainThreadInferenceFps;
        lifecycleRef.current.markReady(sessionId);
        setRuntimeDiagnostics(lifecycleRef.current.snapshot());
        setPerformance((current) => ({
          ...current,
          workerStatus: workerReady ? "worker" : "main-thread",
        }));
        gestureLatencyMonitor.updateRuntime({
          inferenceMode: workerReady ? "worker" : "main-thread",
          inFlightFrames: 0,
          queuedFrames: 0,
          droppedFrames: 0,
        });
        setStatus(calibrationRef.current.completed ? "Ready" : "Calibrating");
        startFrameLoop(sessionId);
      } catch (error) {
        if (!lifecycleRef.current.isCurrent(sessionId)) return;
        lifecycleRef.current.failInitialization(sessionId, error);
        setRuntimeDiagnostics(lifecycleRef.current.snapshot());
        setErrorMessage(cameraErrorMessage(error));
        stopResources("Camera Error");
      } finally {
        if (cameraStartPendingRef.current === sessionId) {
          cameraStartPendingRef.current = null;
        }
      }
    },
    [handleWorkerMessage, startFrameLoop, stopResources],
  );

  const startReplay = useCallback(
    (gesture: ReplayGesture) => {
      stopResources("Ready");
      gestureLatencyMonitor.reset();
      setEnabled(true);
      setShowPrivacy(false);
      setReplayGesture(gesture);
      const replayCalibration = {
        ...defaultGestureCalibration(),
        completed: true,
        primaryHand: "Right" as const,
      };
      calibrationRef.current = replayCalibration;
      setCalibration(replayCalibration);
      setStatus("Ready");
      const startedAt = globalThis.performance.now();
      replayRef.current = window.setInterval(() => {
        const now = globalThis.performance.now();
        const frameId = (nextFrameIdRef.current += 1);
        gestureLatencyMonitor.beginFrame(frameId, now);
        gestureLatencyMonitor.markInferenceQueued(frameId, now);
        gestureLatencyMonitor.markInferenceStarted(frameId, now);
        gestureLatencyMonitor.markInferenceCompleted(frameId, now);
        gestureLatencyMonitor.markResultReceived(frameId, now);
        processHandsRef.current(
          replayHands(gesture, now - startedAt),
          now,
          0,
          frameId,
        );
        gestureLatencyMonitor.markGestureStateUpdated(
          frameId,
          globalThis.performance.now(),
        );
      }, 1_000 / 30);
      gestureLatencyMonitor.updateRuntime({ inferenceMode: "main-thread" });
    },
    [stopResources],
  );

  useEffect(() => {
    const visibilityChange = () => {
      if (!enabled) return;
      if (document.hidden) {
        const sessionId = activeSessionRef.current;
        if (sessionId !== null) lifecycleRef.current.pause(sessionId);
        setRuntimeDiagnostics(lifecycleRef.current.snapshot());
        setStatus("Paused");
      } else if (
        handLandmarkerRef.current ||
        workerRef.current ||
        replayRef.current !== null
      ) {
        const sessionId = activeSessionRef.current;
        if (sessionId !== null) lifecycleRef.current.resume(sessionId);
        setRuntimeDiagnostics(lifecycleRef.current.snapshot());
        setStatus(calibrationRef.current.completed ? "Ready" : "Calibrating");
      }
    };
    document.addEventListener("visibilitychange", visibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", visibilityChange);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    finishActiveGesture(false);
    machinesRef.current.forEach((machine) => machine.cancel());
  }, [
    activeStep,
    enabled,
    finishActiveGesture,
    orbitModeActive,
    rimMode,
    shapeTool,
    transformTool,
    viewChangeNonce,
  ]);

  useEffect(() => {
    const orientationChange = () => {
      filtersRef.current.forEach((filter) => filter.reset());
      palmFiltersRef.current.forEach((filter) => filter.reset());
      finishActiveGesture(false);
      machinesRef.current.forEach((machine) => machine.cancel());
      if (enabled && calibrationRef.current.completed) {
        setStatus("Calibrating");
        setCalibrationStep(4);
      }
    };
    window.addEventListener("orientationchange", orientationChange);
    return () =>
      window.removeEventListener("orientationchange", orientationChange);
  }, [enabled, finishActiveGesture]);

  const updateCalibration = (
    update: Partial<GestureCalibration>,
    persist = false,
  ) => {
    const next = {
      ...calibrationRef.current,
      ...update,
      updatedAt: Date.now(),
    };
    calibrationRef.current = next;
    setCalibration(next);
    if (persist) saveGestureCalibration(next);
  };

  const completeCalibration = () => {
    updateCalibration({ completed: true }, true);
    setStatus("Ready");
    setCalibrationStep(1);
  };

  const restartCalibration = () => {
    finishActiveGesture(false);
    palmSamplesRef.current = [];
    pinchSamplesRef.current = [];
    releaseSamplesRef.current = [];
    reachSamplesRef.current = [];
    setCalibrationSampleCounts({ palm: 0, pinch: 0, release: 0, reach: 0 });
    testStartRef.current = null;
    setTestProgress({
      hover: false,
      pinch: false,
      drag: false,
      release: false,
    });
    updateCalibration({ completed: false });
    setCalibrationStep(1);
    setStatus("Calibrating");
  };

  const startClayCalibration = () => {
    clayOpenSamplesRef.current = [];
    clayClosedSamplesRef.current = [];
    clayReopenSamplesRef.current = [];
    setClayCalibrationSampleCount(0);
    setClayCalibrationStep("open");
  };

  const captureClayCalibrationStage = () => {
    if (clayCalibrationStep === "open") {
      clayClosedSamplesRef.current = [];
      setClayCalibrationSampleCount(0);
      setClayCalibrationStep("closed");
      return;
    }
    if (clayCalibrationStep === "closed") {
      clayReopenSamplesRef.current = [];
      setClayCalibrationSampleCount(0);
      setClayCalibrationStep("reopen");
      return;
    }
    if (clayCalibrationStep === "reopen") {
      const next = deriveClaySqueezeCalibration(
        median(clayOpenSamplesRef.current, claySqueezeCalibration.openGap),
        median(clayClosedSamplesRef.current, claySqueezeCalibration.closedGap),
        median(clayReopenSamplesRef.current, claySqueezeCalibration.reopenGap),
      );
      setClaySqueezeCalibration(next);
      saveClaySqueezeCalibration(next);
      setClayCalibrationStep(null);
      setClayCalibrationSampleCount(0);
    }
  };

  const selectDevice = (deviceId: string) => {
    updateCalibration({ cameraDeviceId: deviceId }, true);
    stopResources("Off");
    void startCamera(deviceId);
  };

  const previewHands = useMemo(
    () =>
      hands.map((hand) => ({
        ...hand,
        pinch: pinchPoint(hand.landmarks),
      })),
    [hands],
  );

  const instruction =
    activeStep === "base" &&
    design.mode === "freeform" &&
    baseGestureMethod === "clay"
      ? clayFeedback.instruction
      : (twoHandTransformInstruction ??
        (palmLeanReady
          ? "PALM LEAN READY"
          : statusInstruction(
              status,
              activeStep,
              shapeTool,
              rimMode,
              orbitModeActive,
              transformTool,
            )));
  const tutorialContextId =
    activeStep === "base" && design.mode === "freeform"
      ? null
      : contextualGestureTutorialId({
          activeStep,
          shapeTool,
          rimMode,
          transformTool,
          orbitModeActive,
        });
  const handleOnboardingDiagnostics = useCallback(
    (state: GestureOnboardingState, decision: GestureOnboardingDecision) =>
      setOnboardingDiagnostics({ state, decision }),
    [],
  );
  const allTested = Object.values(testProgress).every(Boolean);
  const development = process.env.NODE_ENV !== "production";
  const compactStatus =
    status === "Requesting Permission" || status === "Loading Model"
      ? "Starting"
      : status === "Hand Lost"
        ? "Lost"
        : status === "Camera Error" || status === "Unsupported"
          ? "Error"
          : status;

  return (
    <>
      <div className={`gesture-control ${enabled ? "active" : ""}`}>
        <button
          aria-label={`Hand Shaping: ${compactStatus}`}
          aria-pressed={enabled}
          className="gesture-mode-toggle"
          data-testid="gesture-mode-toggle"
          onClick={() => {
            if (enabled) {
              stopResources("Off");
            } else {
              setShowPrivacy(true);
            }
          }}
          type="button"
        >
          <span aria-hidden="true" className="gesture-control-hand">
            ✋
          </span>
          <span className="gesture-control-copy">
            <strong>Hand Shaping</strong>
            <small>{compactStatus}</small>
          </span>
          <span className={cameraActive ? "camera-active-dot" : "status-dot"} />
        </button>
        <button
          aria-label="Open Hand Shaping tutorial"
          className="gesture-control-help"
          onClick={onOpenTutorial}
          type="button"
        >
          ?
        </button>
      </div>

      {showPrivacy ? (
        <div
          aria-labelledby="gesture-privacy-title"
          aria-modal="true"
          className="gesture-modal-backdrop"
          role="dialog"
        >
          <section className="gesture-modal">
            <p className="gesture-eyebrow">Optional camera input</p>
            <h2 id="gesture-privacy-title">Shape with your hands</h2>
            <p>
              Camera frames are processed locally in this browser. They are not
              recorded, uploaded, or saved, and camera access stops when Hand
              Shaping is turned off.
            </p>
            <ul>
              <li>You still choose modeling tools in the Studio.</li>
              <li>Mouse, touch, and keyboard controls remain available.</li>
              <li>
                Production camera access requires HTTPS (localhost works).
              </li>
            </ul>
            <div className="gesture-modal-actions">
              <button
                className="primary"
                onClick={() => void startCamera()}
                type="button"
              >
                Continue to camera
              </button>
              <button onClick={() => setShowPrivacy(false)} type="button">
                Not now
              </button>
            </div>
            {development ? (
              <div className="gesture-replay-actions">
                <span>Development replay</span>
                <button onClick={() => startReplay("pinch-drag")} type="button">
                  Pinch drag
                </button>
                <button onClick={() => startReplay("open-palm")} type="button">
                  Open palm
                </button>
                <button
                  onClick={() => startReplay("two-hand-base")}
                  type="button"
                >
                  Two-hand Base
                </button>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {enabled ? (
        <OptionalPortal container={cameraDock}>
          <aside
            className={`gesture-preview ${
              calibration.previewCollapsed ? "collapsed" : ""
            } ${status === "Camera Error" ? "camera-error" : ""}`}
            data-testid="gesture-preview"
          >
            <header>
              <div>
                <span
                  className={cameraActive ? "camera-active-dot" : "status-dot"}
                />
                <strong>{status}</strong>
                <small>{hands.length} hands</small>
              </div>
              <button
                aria-label={
                  calibration.previewCollapsed
                    ? "Expand camera preview"
                    : "Collapse camera preview"
                }
                onClick={() =>
                  updateCalibration(
                    { previewCollapsed: !calibration.previewCollapsed },
                    true,
                  )
                }
                type="button"
                disabled={status === "Camera Error"}
              >
                {calibration.previewCollapsed ? "▣" : "—"}
              </button>
            </header>
            {status === "Camera Error" ? (
              <div className="gesture-camera-error-card">
                <p className="gesture-error" role="alert">
                  {errorMessage ??
                    "The camera session stopped. Pointer and touch editing remain available."}
                </p>
                <div className="gesture-preview-actions">
                  <button onClick={() => void startCamera()} type="button">
                    Retry Camera
                  </button>
                  <button
                    aria-expanded={showDeviceChooser}
                    onClick={() => setShowDeviceChooser((current) => !current)}
                    type="button"
                  >
                    Choose Camera
                  </button>
                  <button onClick={() => stopResources("Off")} type="button">
                    Continue Without Camera
                  </button>
                </div>
                {showDeviceChooser ? (
                  devices.length > 0 ? (
                    <label className="gesture-device">
                      Camera
                      <select
                        autoFocus
                        onChange={(event) => selectDevice(event.target.value)}
                        value=""
                      >
                        <option value="" disabled>
                          Select a camera
                        </option>
                        {devices.map((device, index) => (
                          <option key={device.deviceId} value={device.deviceId}>
                            {device.label || `Camera ${index + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <small>No alternate camera is currently available.</small>
                  )
                ) : null}
              </div>
            ) : !calibration.previewCollapsed ? (
              <>
                <div className="gesture-video-shell">
                  <video
                    aria-label="Mirrored camera preview"
                    autoPlay
                    muted
                    playsInline
                    ref={videoRef}
                  />
                  {replayGesture ? (
                    <div className="gesture-replay-watermark">
                      LANDMARK REPLAY
                    </div>
                  ) : null}
                  <svg
                    aria-hidden="true"
                    className="gesture-skeleton"
                    viewBox="0 0 640 480"
                  >
                    {previewHands.map((hand) => (
                      <g
                        className={hand.handedness.toLowerCase()}
                        key={hand.trackingId}
                      >
                        {HAND_CONNECTIONS.map(([from, to]) => (
                          <line
                            key={`${from}-${to}`}
                            x1={mirroredX(hand.landmarks[from].x) * 640}
                            x2={mirroredX(hand.landmarks[to].x) * 640}
                            y1={hand.landmarks[from].y * 480}
                            y2={hand.landmarks[to].y * 480}
                          />
                        ))}
                        {hand.landmarks.map((point, index) => (
                          <circle
                            cx={mirroredX(point.x) * 640}
                            cy={point.y * 480}
                            key={index}
                            r={index === 4 || index === 8 ? 5 : 2.5}
                          />
                        ))}
                        <circle
                          className="pinch-point"
                          cx={mirroredX(hand.pinch.x) * 640}
                          cy={hand.pinch.y * 480}
                          r={8}
                        />
                        <text
                          x={mirroredX(hand.landmarks[0].x) * 640}
                          y={hand.landmarks[0].y * 480 + 24}
                        >
                          {hand.handedness} · {hand.trackingId}
                        </text>
                      </g>
                    ))}
                  </svg>
                  {hands.length === 0 ? (
                    <div className="gesture-no-hand">No hand detected</div>
                  ) : null}
                </div>
                <p className="gesture-live-instruction">{instruction}</p>
                <label className="gesture-sensitivity">
                  Gesture Sensitivity
                  <select
                    data-testid="gesture-sensitivity"
                    onChange={(event) =>
                      setSensitivity(event.target.value as GestureSensitivity)
                    }
                    value={sensitivity}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
                {devices.length > 1 ? (
                  <label className="gesture-device">
                    Camera
                    <select
                      onChange={(event) => selectDevice(event.target.value)}
                      value={calibration.cameraDeviceId ?? ""}
                    >
                      <option value="">Default camera</option>
                      {devices.map((device, index) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Camera ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <div className="gesture-preview-actions">
                  <button onClick={restartCalibration} type="button">
                    Recalibrate
                  </button>
                  {activeStep === "base" && baseGestureMethod === "clay" ? (
                    <button onClick={startClayCalibration} type="button">
                      Calibrate squeeze
                    </button>
                  ) : null}
                  {status === "Unsupported" ? (
                    <button onClick={() => void startCamera()} type="button">
                      {errorMessage?.toLowerCase().includes("permission")
                        ? "Retry permission"
                        : "Retry camera"}
                    </button>
                  ) : null}
                  <button onClick={() => stopResources("Off")} type="button">
                    Close camera
                  </button>
                </div>
                {errorMessage ? (
                  <p className="gesture-error" role="alert">
                    {errorMessage}
                  </p>
                ) : null}
              </>
            ) : null}
          </aside>
        </OptionalPortal>
      ) : null}

      {enabled && status === "Calibrating" ? (
        <div
          aria-labelledby="gesture-calibration-title"
          aria-modal="true"
          className="gesture-modal-backdrop calibration"
          role="dialog"
        >
          <section className="gesture-modal gesture-calibration">
            <p className="gesture-eyebrow">
              Calibration · Step {calibrationStep} of 5
            </p>
            <h2 id="gesture-calibration-title">
              {calibrationStep === 1
                ? "Camera and framing"
                : calibrationStep === 2
                  ? "Show one open hand"
                  : calibrationStep === 3
                    ? "Pinch, then release"
                    : calibrationStep === 4
                      ? "Reach your comfortable edges"
                      : "Test hover, drag, and release"}
            </h2>
            <p>
              {calibrationStep === 1
                ? "Keep your hand and wrist visible with even light. The preview and cursor are mirrored together."
                : calibrationStep === 2
                  ? "Hold an open palm steady so we can choose the primary hand and measure palm scale."
                  : calibrationStep === 3
                    ? "Touch thumb to index for a moment, then separate them. Hysteresis keeps noisy frames from chattering."
                    : calibrationStep === 4
                      ? "Move the pinch point toward the comfortable left, right, top, and bottom limits—no need to reach frame edges."
                      : "Move over the target, pinch, drag it, and release. This test does not edit your vase."}
            </p>
            {calibrationStep === 5 ? (
              <div className="gesture-test-target">
                <span
                  className={
                    testProgress.drag
                      ? "gesture-test-dot moved"
                      : "gesture-test-dot"
                  }
                />
                <div>
                  {Object.entries(testProgress).map(([key, complete]) => (
                    <span className={complete ? "complete" : ""} key={key}>
                      {complete ? "✓" : "○"} {key}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="gesture-modal-actions">
              {calibrationStep === 1 ? (
                <button
                  className="primary"
                  disabled={hands.length === 0}
                  onClick={() => setCalibrationStep(2)}
                  type="button"
                >
                  My hand is visible
                </button>
              ) : calibrationStep === 2 ? (
                <button
                  className="primary"
                  disabled={calibrationSampleCounts.palm < 5}
                  onClick={() => {
                    const primary = hands[0]?.handedness ?? "Right";
                    updateCalibration({
                      primaryHand: primary,
                      palmSize: median(
                        palmSamplesRef.current,
                        calibration.palmSize,
                      ),
                    });
                    setCalibrationStep(3);
                  }}
                  type="button"
                >
                  Continue
                </button>
              ) : calibrationStep === 3 ? (
                <button
                  className="primary"
                  disabled={
                    calibrationSampleCounts.pinch < 3 ||
                    calibrationSampleCounts.release < 3
                  }
                  onClick={() => {
                    const thresholds = derivePinchThresholds(
                      pinchSamplesRef.current,
                      releaseSamplesRef.current,
                    );
                    updateCalibration({
                      pinchEngageRatio: thresholds.engage,
                      pinchReleaseRatio: thresholds.release,
                    });
                    setCalibrationStep(4);
                  }}
                  type="button"
                >
                  Pinch captured
                </button>
              ) : calibrationStep === 4 ? (
                <button
                  className="primary"
                  disabled={calibrationSampleCounts.reach < 12}
                  onClick={() => {
                    updateCalibration({
                      reach: deriveReachBounds(reachSamplesRef.current),
                    });
                    setCalibrationStep(5);
                  }}
                  type="button"
                >
                  Use this reach
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={!allTested}
                  onClick={completeCalibration}
                  type="button"
                >
                  Finish calibration
                </button>
              )}
              <button
                onClick={() => {
                  if (calibrationStep === 5) completeCalibration();
                  else if (calibrationStep < 5) {
                    setCalibrationStep(
                      (calibrationStep + 1) as CalibrationStep,
                    );
                  }
                }}
                type="button"
              >
                {calibrationStep === 5 ? "Skip test" : "Use defaults"}
              </button>
              <button onClick={() => stopResources("Off")} type="button">
                Cancel
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {enabled && clayCalibrationStep ? (
        <div
          aria-labelledby="clay-calibration-title"
          aria-modal="true"
          className="gesture-modal-backdrop calibration"
          role="dialog"
        >
          <section className="gesture-modal gesture-calibration">
            <p className="gesture-eyebrow">Clay Squeeze calibration</p>
            <h2 id="clay-calibration-title">
              {clayCalibrationStep === "open"
                ? "Show a relaxed C shape"
                : clayCalibrationStep === "closed"
                  ? "Close thumb and index"
                  : "Reopen the C shape"}
            </h2>
            <p>
              Hold the pose comfortably for a moment. Only normalized gap values
              are stored; camera frames and landmarks are never saved.
            </p>
            <div className="clay-calibration-meter" aria-live="polite">
              <span>Current gap {lastDebug?.ratio.toFixed(3) ?? "—"}</span>
              <span>{clayCalibrationSampleCount} samples</span>
            </div>
            <div className="gesture-modal-actions">
              <button
                className="primary"
                disabled={clayCalibrationSampleCount < 6}
                onClick={captureClayCalibrationStage}
                type="button"
              >
                {clayCalibrationStep === "reopen" ? "Save values" : "Capture"}
              </button>
              <button
                onClick={() => setClayCalibrationStep(null)}
                type="button"
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <VirtualHandOverlay
        mode={virtualHandMode}
        store={virtualHandStore}
        visible={
          enabled &&
          status === "Ready" &&
          activeStep === "base" &&
          design.mode === "freeform" &&
          baseGestureMethod === "clay"
        }
      />

      {enabled && activeStep !== "base"
        ? cursors.map((cursor) => (
            <div
              aria-hidden="true"
              className={`gesture-cursor ${cursor.handedness.toLowerCase()} ${cursor.state.toLowerCase()}`}
              key={cursor.trackingId}
              style={{
                left: cursor.clientX,
                top: cursor.clientY,
                opacity: cursor.visible ? 1 : 0,
              }}
            >
              <span />
              <small>{cursor.state}</small>
            </div>
          ))
        : null}

      <GestureContextCoach
        contextId={tutorialContextId}
        enabled={enabled && status === "Ready"}
        interactionActive={Boolean(
          lastDebug &&
          ["Armed", "Dragging", "Orbiting", "Leaning"].includes(
            lastDebug.result.state,
          ),
        )}
        onDiagnostics={handleOnboardingDiagnostics}
        replayRequest={tutorialReplayRequest}
      />

      {enabled && development ? (
        <OptionalPortal container={debugDock}>
          <details className="gesture-debug">
            <summary>Gesture debug</summary>
            <LatencyMetrics />
            <dl>
              <dt>Detection</dt>
              <dd>{performance.detectionFps.toFixed(1)} fps</dd>
              <dt>Inference</dt>
              <dd>{performance.inferenceMs.toFixed(1)} ms</dd>
              <dt>Confidence</dt>
              <dd>{lastDebug?.hand.handednessScore.toFixed(2) ?? "—"}</dd>
              <dt>Hand</dt>
              <dd>
                {lastDebug
                  ? `${lastDebug.hand.handedness} · ${lastDebug.hand.trackingId}`
                  : "—"}
              </dd>
              <dt>Pinch ratio</dt>
              <dd>{lastDebug?.ratio.toFixed(3) ?? "—"}</dd>
              <dt>Thresholds</dt>
              <dd>
                {calibration.pinchEngageRatio.toFixed(2)} /{" "}
                {calibration.pinchReleaseRatio.toFixed(2)}
              </dd>
              <dt>State</dt>
              <dd>
                {activeStep === "base" && baseGestureMethod === "clay"
                  ? clayFeedback.phase
                  : (lastDebug?.result.state ?? "Idle")}
              </dd>
              <dt>Base prototype</dt>
              <dd>{baseGestureMethod}</dd>
              <dt>Normalized gap</dt>
              <dd>{clayFeedback.normalizedGap?.toFixed(3) ?? "—"}</dd>
              <dt>Calibrated open gap</dt>
              <dd>{claySqueezeCalibration.openGap.toFixed(3)}</dd>
              <dt>Baseline gap</dt>
              <dd>{clayFeedback.baselineGap?.toFixed(3) ?? "—"}</dd>
              <dt>Compression</dt>
              <dd>{clayFeedback.compression.toFixed(3)}</dd>
              <dt>C-shape confidence</dt>
              <dd>{clayFeedback.cShapeConfidence.toFixed(2)}</dd>
              <dt>Clay dwell</dt>
              <dd>{Math.round(clayFeedback.dwellProgress * 100)}%</dd>
              <dt>Detected hand count</dt>
              <dd>{clayFeedback.twoHand.detectedHandCount}</dd>
              <dt>Two-hand IDs</dt>
              <dd>
                {clayFeedback.twoHand.hands
                  .map((hand) => `${hand.handedness}:${hand.trackingId}`)
                  .join(" · ") || "—"}
              </dd>
              <dt>Open palms</dt>
              <dd>
                {clayFeedback.twoHand.hands
                  .map(
                    (hand) =>
                      `${hand.trackingId}:${hand.openPalm ? "yes" : "no"}`,
                  )
                  .join(" · ") || "—"}
              </dd>
              <dt>Palm screen positions</dt>
              <dd>
                {clayFeedback.twoHand.hands
                  .map(
                    (hand) =>
                      `${hand.trackingId}:${hand.x.toFixed(0)},${hand.y.toFixed(0)}`,
                  )
                  .join(" · ") || "—"}
              </dd>
              <dt>Distance to Base</dt>
              <dd>
                {clayFeedback.twoHand.hands
                  .map(
                    (hand) =>
                      `${hand.trackingId}:${hand.distanceToBase?.toFixed(1) ?? "—"}`,
                  )
                  .join(" · ") || "—"}
              </dd>
              <dt>Opposite sides</dt>
              <dd>
                {clayFeedback.twoHand.oppositeSideEligible ? "eligible" : "no"}
              </dd>
              <dt>Two-hand dwell</dt>
              <dd>{Math.round(clayFeedback.twoHand.dwellProgress * 100)}%</dd>
              <dt>Baseline / ratio</dt>
              <dd>
                {clayFeedback.twoHand.baselineDistance?.toFixed(1) ?? "—"} /{" "}
                {clayFeedback.twoHand.distanceRatio.toFixed(3)}
              </dd>
              <dt>Captured axis</dt>
              <dd>{clayFeedback.twoHand.capturedAxis?.toFixed(3) ?? "—"}</dd>
              <dt>Recognized gesture</dt>
              <dd>{clayFeedback.recognizedGesture ?? "none"}</dd>
              <dt>Clay armed</dt>
              <dd>
                {[
                  "armed",
                  "attached",
                  "dragging",
                  "squeezing",
                  "pulling",
                  "shaping",
                ].includes(clayFeedback.phase)
                  ? "yes"
                  : "no"}
              </dd>
              <dt>Recognition rejection</dt>
              <dd>{clayFeedback.rejectionReason ?? "—"}</dd>
              <dt>Contour parameter</dt>
              <dd>{clayFeedback.contactAngle?.toFixed(3) ?? "—"}</dd>
              <dt>Clay contact distance</dt>
              <dd>
                {clayFeedback.contactDistance === null
                  ? "—"
                  : `${clayFeedback.contactDistance.toFixed(1)} px`}
              </dd>
              <dt>Falloff radius</dt>
              <dd>{clayFeedback.falloffRadius?.toFixed(3) ?? "—"}</dd>
              <dt>Preview amount</dt>
              <dd>{clayFeedback.previewAmount.toFixed(3)}</dd>
              <dt>Release result</dt>
              <dd>
                {clayFeedback.releaseWillCommit ? "will commit" : "will cancel"}
              </dd>
              <dt>Raw / filtered / rendered</dt>
              <dd>
                {clayFeedback.rawCoordinate &&
                clayFeedback.filteredCoordinate &&
                clayFeedback.renderedCoordinate
                  ? `${clayFeedback.rawCoordinate.x.toFixed(1)},${clayFeedback.rawCoordinate.y.toFixed(1)} · ${clayFeedback.filteredCoordinate.x.toFixed(1)},${clayFeedback.filteredCoordinate.y.toFixed(1)} · ${clayFeedback.renderedCoordinate.x.toFixed(1)},${clayFeedback.renderedCoordinate.y.toFixed(1)}`
                  : "—"}
              </dd>
              <dt>Acquisition</dt>
              <dd>{acquisitionDebug?.state ?? "none"}</dd>
              <dt>Selected target</dt>
              <dd>
                {acquisitionDebug?.target && "id" in acquisitionDebug.target
                  ? acquisitionDebug.target.id
                  : "—"}
              </dd>
              <dt>Nearest distance</dt>
              <dd>
                {acquisitionDebug?.distance === null ||
                acquisitionDebug?.distance === undefined
                  ? "—"
                  : `${acquisitionDebug.distance.toFixed(1)} px`}
              </dd>
              <dt>Hit / magnet</dt>
              <dd>
                {acquisitionDebug?.hitRadius === null ||
                acquisitionDebug?.hitRadius === undefined
                  ? "—"
                  : `${acquisitionDebug.hitRadius.toFixed(0)} / ${acquisitionDebug.magnetRadius?.toFixed(0) ?? "—"} px`}
              </dd>
              <dt>Priority</dt>
              <dd>{acquisitionDebug?.priority ?? "—"}</dd>
              <dt>Open palm</dt>
              <dd>{lastDebug?.openPalm ? "classified" : "no"}</dd>
              <dt>Index pose</dt>
              <dd>{lastDebug?.indexPose ?? "—"}</dd>
              <dt>Palm dwell</dt>
              <dd>
                {Math.round(
                  (lastDebug?.result.openPalmDwellProgress ?? 0) * 100,
                )}
                %
              </dd>
              <dt>Active tool</dt>
              <dd>
                {activeStep === "transform"
                  ? `transform/${transformTool}`
                  : activeStep === "shape"
                    ? `shape/${shapeTool}`
                    : activeStep}
              </dd>
              <dt>Orbit ownership</dt>
              <dd>{orbitModeActive ? "owned by Orbit" : "inactive"}</dd>
              <dt>Palm armed</dt>
              <dd>{lastDebug?.result.leanArmed ? "yes" : "no"}</dd>
              <dt>Baseline palm</dt>
              <dd>
                {leanDiagnostics.baselineX === null
                  ? "—"
                  : `${leanDiagnostics.baselineX.toFixed(1)} px`}
              </dd>
              <dt>Filtered displacement</dt>
              <dd>{leanDiagnostics.displacementX.toFixed(1)} px</dd>
              <dt>Calculated lean</dt>
              <dd>{leanDiagnostics.amount.toFixed(2)} mm</dd>
              <dt>Cursor</dt>
              <dd>
                {lastDebug
                  ? `${lastDebug.cursor.normalizedX.toFixed(2)}, ${lastDebug.cursor.normalizedY.toFixed(2)}`
                  : "—"}
              </dd>
              <dt>Input owner</dt>
              <dd>
                {interactionController.getSession()
                  ? `${interactionController.getSession()?.source}:${interactionController.getSession()?.id}`
                  : "none"}
              </dd>
              <dt>Tutorial version</dt>
              <dd>{GESTURE_ONBOARDING_VERSION}</dd>
              <dt>First-entry choice</dt>
              <dd>{loadStudioInputChoice() ?? "not chosen"}</dd>
              <dt>Tutorial context</dt>
              <dd>{tutorialContextId ?? "none"}</dd>
              <dt>Completed tips</dt>
              <dd>
                {onboardingDiagnostics?.state.completed.join(", ") || "none"}
              </dd>
              <dt>Tip decision</dt>
              <dd>
                {onboardingDiagnostics?.decision.reason ?? "not evaluated"}
              </dd>
              <dt>Runtime</dt>
              <dd>{performance.workerStatus}</dd>
              <dt>Lifecycle</dt>
              <dd>{runtimeDiagnostics.state}</dd>
              <dt>Session</dt>
              <dd>{runtimeDiagnostics.sessionId}</dd>
              <dt>In flight</dt>
              <dd>{runtimeDiagnostics.inferenceInFlight ? "yes" : "no"}</dd>
              <dt>Last skip</dt>
              <dd>{runtimeDiagnostics.lastSkipReason ?? "—"}</dd>
              <dt>Frame errors</dt>
              <dd>{runtimeDiagnostics.consecutiveFailures}</dd>
              <dt>Dropped</dt>
              <dd>{performance.droppedFrames}</dd>
            </dl>
            <div>
              <button onClick={() => startReplay("pinch-drag")} type="button">
                Replay pinch
              </button>
              <button onClick={() => startReplay("open-palm")} type="button">
                Replay palm
              </button>
              <button
                onClick={() => startReplay("two-hand-base")}
                type="button"
              >
                Replay two-hand Base
              </button>
            </div>
          </details>
        </OptionalPortal>
      ) : null}
    </>
  );
}

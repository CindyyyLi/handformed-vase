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
import { HandIdentityTracker } from "@/gesture/identity";
import { InferenceGate, stopMediaTracks } from "@/gesture/inference-gate";
import {
  correctedHandedness,
  isOpenPalm,
  gestureOrbitDelta,
  mapCameraPointToViewport,
  mirroredX,
  normalizedPinchRatio,
  palmSize,
  pinchPoint,
  viewportClientPoint,
} from "@/gesture/math";
import { replayHands, type ReplayGesture } from "@/gesture/replay";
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
  createProfileDragContext,
  createRimDragContext,
  localDetailRadialDelta,
  nearestProfileHandle,
  twoHandResizeCommand,
  updateProfileDrag,
  updateRimDrag,
  type ClientBounds,
  type ProfileDragContext,
  type ProfileHandle,
  type RimDragContext,
} from "@/input/modeling-interactions";
import type {
  SurfaceRegion,
  ViewportGestureTarget,
  ViewportInteractionBridge,
} from "@/input/viewport-bridge";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  HandLandmarker,
  HandLandmarkerResult,
} from "@mediapipe/tasks-vision";
import type { RimMode, ShapeTool } from "./StepPanel";
import type { StudioStep } from "./StudioHeader";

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

type CalibrationStep = 1 | 2 | 3 | 4 | 5;

interface Observation {
  hand: TrackedHand;
  cursor: GestureCursor;
  ratio: number;
  palm: number;
  openPalm: boolean;
  result: GestureStateResult;
  rawDisplayPoint: { x: number; y: number };
}

type HoverTarget =
  | {
      kind: "profile";
      id: string;
      handle: ProfileHandle;
      bounds: ClientBounds;
    }
  | ViewportGestureTarget;

type ActiveGesture =
  | {
      kind: "profile";
      trackingId: string;
      interactionId: string;
      context: ProfileDragContext;
    }
  | {
      kind: "local";
      trackingId: string;
      interactionId: string;
      region: SurfaceRegion;
      startX: number;
      outwardSign: number;
    }
  | {
      kind: "rim";
      trackingId: string;
      interactionId: string;
      context: RimDragContext;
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
    };

interface GestureModeProps {
  design: VaseDesign;
  activeStep: StudioStep;
  shapeTool: ShapeTool;
  rimMode: RimMode;
  linkRimProportions: boolean;
  profileSide: BodyProfileSide;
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
  onGestureHover: (handleId: string | null) => void;
  onGestureOrbit: (deltaAzimuth: number, deltaElevation: number) => void;
  onGestureOrbitActive: (active: boolean) => void;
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

function compactHandLandmarkerResult(
  result: HandLandmarkerResult,
): DetectedHand[] {
  return result.landmarks.map((landmarks, index) => {
    const handedness = result.handedness[index]?.[0];
    return {
      landmarks: landmarks.map(({ x, y, z, visibility }) => ({
        x,
        y,
        z,
        visibility,
      })),
      worldLandmarks: (result.worldLandmarks[index] ?? []).map(
        ({ x, y, z, visibility }) => ({ x, y, z, visibility }),
      ),
      handedness: correctedHandedness(handedness?.categoryName),
      handednessScore: handedness?.score ?? 0,
    };
  });
}

function statusInstruction(
  status: GestureCameraStatus,
  activeStep: StudioStep,
  shapeTool: ShapeTool,
  rimMode: RimMode,
  orbitModeActive: boolean,
): string {
  if (status === "Hand Lost") return "HAND LOST · Mouse editing is available";
  if (status === "Paused") return "TRACKING PAUSED";
  if (status !== "Ready") return status.toUpperCase();
  if (orbitModeActive) return "OPEN PALM · MOVE TO ORBIT";
  if (activeStep !== "shape") return "Gestures ready · choose a Shape tool";
  if (shapeTool === "profile") return "Hover a profile point · Pinch to grab";
  if (shapeTool === "point") return "Hover the surface · Pinch and drag";
  return `Rim ${rimMode} · Hover a handle · Pinch to grab`;
}

export function GestureMode({
  design,
  activeStep,
  shapeTool,
  rimMode,
  linkRimProportions,
  profileSide,
  profileAzimuth,
  orbitModeActive,
  interactionController,
  viewportBridge,
  createLocalDetailCommand,
  onSelectRegion,
  onSelectProfilePoint,
  onSelectProfileSide,
  onSelectRimPoint,
  onGestureHover,
  onGestureOrbit,
  onGestureOrbitActive,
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
  const [calibrationSampleCounts, setCalibrationSampleCounts] = useState({
    palm: 0,
    pinch: 0,
    release: 0,
    reach: 0,
  });
  const [calibrationStep, setCalibrationStep] = useState<CalibrationStep>(1);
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
  const [replayGesture, setReplayGesture] = useState<ReplayGesture | null>(
    null,
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const animationRef = useRef<number | null>(null);
  const replayRef = useRef<number | null>(null);
  const inferenceGateRef = useRef(new InferenceGate());
  const runtimeGenerationRef = useRef(0);
  const lastFrameAtRef = useRef(0);
  const inferenceFpsRef = useRef<number>(GESTURE_CONFIG.mainThreadInferenceFps);
  const identityRef = useRef(new HandIdentityTracker());
  const machinesRef = useRef(new Map<string, GestureHandStateMachine>());
  const filtersRef = useRef(new Map<string, CursorFilter>());
  const hoverTargetsRef = useRef(new Map<string, HoverTarget | null>());
  const activeGestureRef = useRef<ActiveGesture | null>(null);
  const lastHandsAtRef = useRef(0);
  const calibrationRef = useRef(calibration);
  const statusRef = useRef(status);
  const processHandsRef = useRef<
    (hands: DetectedHand[], timestampMs: number, inferenceMs: number) => void
  >(() => undefined);
  const palmSamplesRef = useRef<number[]>([]);
  const pinchSamplesRef = useRef<number[]>([]);
  const releaseSamplesRef = useRef<number[]>([]);
  const reachSamplesRef = useRef<Array<{ x: number; y: number }>>([]);
  const testStartRef = useRef<{ x: number; y: number } | null>(null);
  const fpsWindowRef = useRef({ startedAt: 0, frames: 0 });
  const droppedFramesRef = useRef(0);

  useEffect(() => {
    calibrationRef.current = calibration;
  }, [calibration]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const resetGestureRuntime = useCallback(() => {
    interactionController.cancelInteraction("gesture");
    activeGestureRef.current = null;
    onGestureHover(null);
    onGestureOrbitActive(false);
    identityRef.current.reset();
    machinesRef.current.forEach((machine) => machine.reset());
    machinesRef.current.clear();
    filtersRef.current.forEach((filter) => filter.reset());
    filtersRef.current.clear();
    hoverTargetsRef.current.clear();
    setHands([]);
    setCursors([]);
  }, [interactionController, onGestureHover, onGestureOrbitActive]);

  const stopResources = useCallback(
    (nextStatus: GestureCameraStatus = "Off") => {
      runtimeGenerationRef.current += 1;
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      if (replayRef.current !== null) {
        window.clearInterval(replayRef.current);
        replayRef.current = null;
      }
      setReplayGesture(null);
      const handLandmarker = handLandmarkerRef.current;
      handLandmarkerRef.current = null;
      try {
        handLandmarker?.close();
      } catch {
        // MediaPipe may already have released its graph after a fatal error.
      }
      inferenceGateRef.current.reset();
      inferenceFpsRef.current = GESTURE_CONFIG.mainThreadInferenceFps;
      lastFrameAtRef.current = 0;
      fpsWindowRef.current = { startedAt: 0, frames: 0 };
      droppedFramesRef.current = 0;
      stopMediaTracks(streamRef.current);
      streamRef.current = null;
      setCameraActive(false);
      if (videoRef.current) videoRef.current.srcObject = null;
      resetGestureRuntime();
      setEnabled(nextStatus !== "Off");
      setStatus(nextStatus);
      setPerformance((current) => ({
        ...current,
        detectionFps: 0,
        workerStatus: nextStatus === "Camera Error" ? "failed" : "idle",
      }));
    },
    [resetGestureRuntime],
  );

  useEffect(() => () => stopResources("Off"), [stopResources]);

  const profileTarget = useCallback(
    (cursor: GestureCursor): HoverTarget | null => {
      const overlay = document.querySelector<SVGSVGElement>(
        ".body-profile-overlay",
      );
      if (!overlay) return null;
      const bounds = overlay.getBoundingClientRect();
      const handle = nearestProfileHandle(
        design,
        profileAzimuth,
        profileSide,
        { x: cursor.clientX, y: cursor.clientY },
        bounds,
      );
      return handle
        ? {
            kind: "profile",
            id: `profile-${handle.side}-${handle.pointId}`,
            handle,
            bounds,
          }
        : null;
    },
    [design, profileAzimuth, profileSide],
  );

  const resolveHoverTarget = useCallback(
    (cursor: GestureCursor): HoverTarget | null => {
      if (activeStep !== "shape" || orbitModeActive) return null;
      if (shapeTool === "profile") return profileTarget(cursor);
      const resolved = viewportBridge.resolve(cursor.clientX, cursor.clientY);
      if (!resolved) return null;
      if (shapeTool === "point" && resolved.target.kind !== "surface") {
        return null;
      }
      if (
        shapeTool === "rim" &&
        resolved.target.kind !== "rim" &&
        resolved.target.kind !== "rim-candidate"
      ) {
        return null;
      }
      return resolved.target;
    },
    [activeStep, orbitModeActive, profileTarget, shapeTool, viewportBridge],
  );

  const beginModelingGesture = useCallback(
    (observation: Observation, target: HoverTarget) => {
      const interactionId = `gesture-${observation.hand.trackingId}`;
      if (
        !interactionController.beginInteraction(
          "gesture",
          interactionId,
          "design",
        )
      ) {
        return;
      }
      if (target.kind === "profile") {
        onSelectProfilePoint(target.handle.pointId);
        onSelectProfileSide(
          design.profileSymmetry === "independent"
            ? target.handle.side
            : "shared",
        );
        const context = createProfileDragContext(
          design,
          target.handle,
          target.bounds,
        );
        activeGestureRef.current = {
          kind: "profile",
          trackingId: observation.hand.trackingId,
          interactionId,
          context,
        };
        interactionController.updateInteraction(
          "gesture",
          interactionId,
          updateProfileDrag(
            context,
            { x: observation.cursor.clientX, y: observation.cursor.clientY },
            profileAzimuth,
          ),
        );
        return;
      }
      if (target.kind === "surface") {
        onSelectRegion(target.region);
        const viewport = document.querySelector<HTMLElement>(
          '[data-testid="vase-viewport"]',
        );
        const bounds = viewport?.getBoundingClientRect();
        activeGestureRef.current = {
          kind: "local",
          trackingId: observation.hand.trackingId,
          interactionId,
          region: target.region,
          startX: observation.cursor.clientX,
          outwardSign:
            bounds &&
            observation.cursor.clientX < bounds.left + bounds.width / 2
              ? -1
              : 1,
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
            x: observation.cursor.clientX,
            y: observation.cursor.clientY,
          }),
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
      onSelectRegion,
      onSelectRimPoint,
      profileAzimuth,
    ],
  );

  const updateModelingGesture = useCallback(
    (observation: Observation) => {
      const active = activeGestureRef.current;
      if (
        !active ||
        active.kind === "two-hand" ||
        active.kind === "orbit" ||
        active.trackingId !== observation.hand.trackingId
      ) {
        return;
      }
      if (active.kind === "profile") {
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          updateProfileDrag(
            active.context,
            { x: observation.cursor.clientX, y: observation.cursor.clientY },
            profileAzimuth,
          ),
        );
      } else if (active.kind === "local") {
        const radialDelta = localDetailRadialDelta(
          active.startX,
          observation.cursor.clientX,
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
        interactionController.updateInteraction(
          "gesture",
          active.interactionId,
          updateRimDrag(
            active.context,
            { x: observation.cursor.clientX, y: observation.cursor.clientY },
            camera,
            linkRimProportions,
          ),
        );
      }
    },
    [
      createLocalDetailCommand,
      interactionController,
      linkRimProportions,
      profileAzimuth,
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
      activeGestureRef.current = null;
    },
    [interactionController, onGestureOrbitActive],
  );

  const processHands = useCallback(
    (
      detectedHands: DetectedHand[],
      timestampMs: number,
      inferenceMs: number,
    ) => {
      const tracked = identityRef.current.update(detectedHands, timestampMs);
      setHands(tracked);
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
        '[data-testid="vase-viewport"]',
      );
      const viewportBounds = viewport?.getBoundingClientRect();
      const seen = new Set(tracked.map((hand) => hand.trackingId));
      const observations: Observation[] = [];

      tracked.forEach((hand) => {
        const machine =
          machinesRef.current.get(hand.trackingId) ??
          new GestureHandStateMachine();
        machinesRef.current.set(hand.trackingId, machine);
        const filter =
          filtersRef.current.get(hand.trackingId) ?? new CursorFilter();
        filtersRef.current.set(hand.trackingId, filter);
        const point = pinchPoint(hand.landmarks);
        const mapped = mapCameraPointToViewport(
          point,
          calibrationRef.current.reach,
        );
        const filtered = filter.filter(mapped, timestampMs);
        const client = viewportBounds
          ? viewportClientPoint(filtered, viewportBounds)
          : { x: 0, y: 0 };
        const ratio = normalizedPinchRatio(hand.landmarks);
        const open = isOpenPalm(hand.landmarks);
        const result = machine.update({
          detected: true,
          timestampMs,
          pinchRatio: ratio,
          confidence: hand.handednessScore,
          openPalm: open,
          orbitAllowed: orbitModeActive,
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
          cursor: {
            trackingId: hand.trackingId,
            handedness: hand.handedness,
            normalizedX: filtered.x,
            normalizedY: filtered.y,
            clientX: client.x,
            clientY: client.y,
            state: result.state,
            visible: Boolean(viewportBounds),
          },
        });
      });

      machinesRef.current.forEach((machine, trackingId) => {
        if (seen.has(trackingId)) return;
        const result = machine.update({
          detected: false,
          timestampMs,
          pinchRatio: Infinity,
          confidence: 0,
          openPalm: false,
          orbitAllowed: orbitModeActive,
          engageThreshold: calibrationRef.current.pinchEngageRatio,
          releaseThreshold: calibrationRef.current.pinchReleaseRatio,
        });
        const active = activeGestureRef.current;
        const ownsActive =
          active &&
          (active.kind === "two-hand"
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
      });

      setCursors(observations.map((entry) => entry.cursor));
      setLastDebug(observations[0] ?? null);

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

      if (!calibrationRef.current.completed) return;

      const primary =
        observations.find(
          (entry) =>
            entry.hand.handedness === calibrationRef.current.primaryHand,
        ) ??
        observations[0] ??
        null;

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
        const target = resolveHoverTarget(observation.cursor);
        hoverTargetsRef.current.set(observation.hand.trackingId, target);
      });
      const primaryTarget = primary
        ? hoverTargetsRef.current.get(primary.hand.trackingId)
        : null;
      onGestureHover(
        primaryTarget &&
          (primaryTarget.kind === "rim" ||
            primaryTarget.kind === "rim-candidate")
          ? primaryTarget.id
          : null,
      );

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
      design.rim.scale,
      finishActiveGesture,
      interactionController,
      onGestureHover,
      onGestureOrbit,
      onGestureOrbitActive,
      orbitModeActive,
      resolveHoverTarget,
      rimMode,
      shapeTool,
      updateModelingGesture,
    ],
  );

  useEffect(() => {
    processHandsRef.current = processHands;
  }, [processHands]);

  const startFrameLoop = useCallback(() => {
    if (animationRef.current !== null) return;
    const tick = (now: number) => {
      animationRef.current = requestAnimationFrame(tick);
      if (
        document.hidden ||
        !handLandmarkerRef.current ||
        !videoRef.current ||
        videoRef.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        return;
      }
      const interval = 1_000 / inferenceFpsRef.current;
      if (now - lastFrameAtRef.current < interval) return;
      if (!inferenceGateRef.current.begin()) {
        droppedFramesRef.current = inferenceGateRef.current.droppedFrames;
        return;
      }
      lastFrameAtRef.current = now;
      const timestampMs = globalThis.performance.now();
      const startedAt = globalThis.performance.now();
      try {
        const result = handLandmarkerRef.current.detectForVideo(
          videoRef.current,
          timestampMs,
        );
        const inferenceMs = globalThis.performance.now() - startedAt;
        inferenceFpsRef.current =
          inferenceMs >= GESTURE_CONFIG.slowMainThreadFrameMs
            ? GESTURE_CONFIG.minimumMainThreadInferenceFps
            : GESTURE_CONFIG.mainThreadInferenceFps;
        processHandsRef.current(
          compactHandLandmarkerResult(result),
          timestampMs,
          inferenceMs,
        );
      } catch (error) {
        setErrorMessage(
          `The hand model could not continue: ${cameraErrorMessage(error)}`,
        );
        stopResources("Camera Error");
      } finally {
        inferenceGateRef.current.complete();
      }
    };
    animationRef.current = requestAnimationFrame(tick);
  }, [stopResources]);

  const startCamera = useCallback(
    async (requestedDeviceId?: string | null) => {
      const generation = runtimeGenerationRef.current + 1;
      runtimeGenerationRef.current = generation;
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
          "Gesture Mode needs a secure desktop browser with camera and WebAssembly support. Pointer and touch editing remain available.",
        );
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
        if (generation !== runtimeGenerationRef.current) {
          stopMediaTracks(stream);
          return;
        }
        streamRef.current = stream;
        setCameraActive(true);
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener(
            "ended",
            () => {
              if (generation !== runtimeGenerationRef.current) return;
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
        if (generation !== runtimeGenerationRef.current) return;
        setDevices(available.filter((device) => device.kind === "videoinput"));
        setStatus("Loading Model");
        setPerformance((current) => ({
          ...current,
          workerStatus: "loading",
        }));
        const { FilesetResolver, HandLandmarker } =
          await import("@mediapipe/tasks-vision");
        const fileset = await FilesetResolver.forVisionTasks(
          `${location.origin}${MEDIAPIPE_ASSETS.wasmRoot}`,
        );
        const handLandmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: `${location.origin}${MEDIAPIPE_ASSETS.modelPath}`,
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: GESTURE_CONFIG.minimumConfidence,
          minHandPresenceConfidence: 0.52,
          minTrackingConfidence: 0.5,
        });
        if (generation !== runtimeGenerationRef.current || !streamRef.current) {
          handLandmarker.close();
          return;
        }
        handLandmarkerRef.current = handLandmarker;
        setPerformance((current) => ({
          ...current,
          workerStatus: "fallback",
        }));
        setStatus(calibrationRef.current.completed ? "Ready" : "Calibrating");
        startFrameLoop();
      } catch (error) {
        if (generation !== runtimeGenerationRef.current) return;
        setErrorMessage(cameraErrorMessage(error));
        stopResources("Camera Error");
      }
    },
    [startFrameLoop, stopResources],
  );

  const startReplay = useCallback(
    (gesture: ReplayGesture) => {
      stopResources("Ready");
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
        processHandsRef.current(replayHands(gesture, now - startedAt), now, 0);
      }, 1_000 / 30);
    },
    [stopResources],
  );

  useEffect(() => {
    const visibilityChange = () => {
      if (!enabled) return;
      if (document.hidden) {
        inferenceGateRef.current.setPaused(true);
        setStatus("Paused");
      } else if (handLandmarkerRef.current || replayRef.current !== null) {
        inferenceGateRef.current.setPaused(false);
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
  ]);

  useEffect(() => {
    const orientationChange = () => {
      filtersRef.current.forEach((filter) => filter.reset());
      if (enabled && calibrationRef.current.completed) {
        setStatus("Calibrating");
        setCalibrationStep(4);
      }
    };
    window.addEventListener("orientationchange", orientationChange);
    return () =>
      window.removeEventListener("orientationchange", orientationChange);
  }, [enabled]);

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

  const instruction = statusInstruction(
    status,
    activeStep,
    shapeTool,
    rimMode,
    orbitModeActive,
  );
  const allTested = Object.values(testProgress).every(Boolean);
  const development = process.env.NODE_ENV !== "production";

  return (
    <>
      <button
        aria-pressed={enabled}
        className={`gesture-mode-toggle ${enabled ? "active" : ""}`}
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
        <span className={cameraActive ? "camera-active-dot" : ""} />
        {enabled ? "Gestures On" : "Use Hand Gestures"}
      </button>

      {showPrivacy ? (
        <div
          aria-labelledby="gesture-privacy-title"
          aria-modal="true"
          className="gesture-modal-backdrop"
          role="dialog"
        >
          <section className="gesture-modal">
            <p className="gesture-eyebrow">Optional camera input</p>
            <h2 id="gesture-privacy-title">Shape with hand gestures</h2>
            <p>
              Camera frames are processed locally in this browser. They are not
              recorded, uploaded, or saved, and camera access stops when Gesture
              Mode is disabled.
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
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {enabled ? (
        <aside
          className={`gesture-preview ${
            calibration.previewCollapsed ? "collapsed" : ""
          }`}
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
            >
              {calibration.previewCollapsed ? "▣" : "—"}
            </button>
          </header>
          {!calibration.previewCollapsed ? (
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
                {status === "Camera Error" || status === "Unsupported" ? (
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

      {enabled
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

      {enabled && development ? (
        <details className="gesture-debug">
          <summary>Gesture debug</summary>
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
            <dd>{lastDebug?.result.state ?? "Idle"}</dd>
            <dt>Cursor</dt>
            <dd>
              {lastDebug
                ? `${lastDebug.cursor.normalizedX.toFixed(2)}, ${lastDebug.cursor.normalizedY.toFixed(2)}`
                : "—"}
            </dd>
            <dt>Input owner</dt>
            <dd>{interactionController.getSession()?.source ?? "none"}</dd>
            <dt>Runtime</dt>
            <dd>{performance.workerStatus}</dd>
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
          </div>
        </details>
      ) : null}
    </>
  );
}

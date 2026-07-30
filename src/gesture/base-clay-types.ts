import type { CustomCrossSectionPoint } from "@/domain/vase-design";
import type { GestureCameraStatus, Handedness } from "./types";

export type BaseGestureMethod = "clay" | "precision";
export type RecognizedClayGesture =
  "touch" | "precision-touch" | "squeeze" | "pull" | "two-hand" | null;

export type ClayResponse = "soft" | "balanced" | "firm";
export type DwellDuration = "fast" | "normal" | "deliberate";
export type VirtualHandMode = "full" | "fingertips" | "hidden";

export interface HandShapingRuntimeState {
  enabled: boolean;
  status: GestureCameraStatus;
  cameraActive: boolean;
}

export function virtualHandDisplayPlan(mode: VirtualHandMode) {
  return {
    showOverlay: mode !== "hidden",
    showBones: mode === "full",
    showFingertips: mode === "full" || mode === "fingertips",
    showCursorOnly: false,
  };
}

export interface VirtualHandPose {
  trackingId: string;
  handedness: Handedness;
  confidence: number;
  landmarks: Array<{ x: number; y: number }>;
}

export function virtualHandOpacity(confidence: number): number {
  return Math.max(0, Math.min(1, (confidence - 0.35) / 0.35));
}

export type BaseClayPhase =
  | "idle"
  | "near"
  | "dwelling"
  | "armed"
  | "attached"
  | "dragging"
  | "squeezing"
  | "pulling"
  | "shaping"
  | "releasing"
  | "committed"
  | "cancelled"
  | "hand-lost";

export interface BaseClayFeedback {
  method: BaseGestureMethod;
  phase: BaseClayPhase;
  hands: VirtualHandPose[];
  instruction: string;
  targetClientX: number | null;
  targetClientY: number | null;
  contactAngle: number | null;
  contactDistance: number | null;
  acquisitionRadius: number;
  dwellProgress: number;
  compression: number;
  baselineGap: number | null;
  normalizedGap: number | null;
  falloffRadius: number | null;
  previewAmount: number;
  axis: { x1: number; y1: number; x2: number; y2: number } | null;
  ghostCrossSection: CustomCrossSectionPoint[] | null;
  releaseWillCommit: boolean;
  recognizedGesture: RecognizedClayGesture;
  rejectionReason: string | null;
  cShapeConfidence: number;
  renderedCoordinate: { x: number; y: number } | null;
  filteredCoordinate: { x: number; y: number } | null;
  rawCoordinate: { x: number; y: number } | null;
  twoHand: {
    detectedHandCount: number;
    hands: Array<{
      trackingId: string;
      handedness: Handedness;
      openPalm: boolean;
      x: number;
      y: number;
      distanceToBase: number | null;
      contactEligible: boolean;
    }>;
    oppositeSideEligible: boolean;
    dwellProgress: number;
    baselineDistance: number | null;
    distanceRatio: number;
    capturedAxis: number | null;
  };
}

export const EMPTY_BASE_CLAY_FEEDBACK: BaseClayFeedback = {
  method: "clay",
  phase: "idle",
  hands: [],
  instruction: "POINT AT THE CLAY",
  targetClientX: null,
  targetClientY: null,
  contactAngle: null,
  contactDistance: null,
  acquisitionRadius: 58,
  dwellProgress: 0,
  compression: 0,
  baselineGap: null,
  normalizedGap: null,
  falloffRadius: null,
  previewAmount: 0,
  axis: null,
  ghostCrossSection: null,
  releaseWillCommit: false,
  recognizedGesture: null,
  rejectionReason: null,
  cShapeConfidence: 0,
  renderedCoordinate: null,
  filteredCoordinate: null,
  rawCoordinate: null,
  twoHand: {
    detectedHandCount: 0,
    hands: [],
    oppositeSideEligible: false,
    dwellProgress: 0,
    baselineDistance: null,
    distanceRatio: 1,
    capturedAxis: null,
  },
};

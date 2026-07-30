export const GESTURE_ONBOARDING_VERSION = 2;
export const GESTURE_ONBOARDING_KEY =
  "handformed:gesture-context-onboarding:v2";
export const LEGACY_GESTURE_TUTORIAL_KEY = "handformed:gesture-tutorial:v1";

export const GESTURE_TUTORIAL_IDS = [
  "base",
  "shape-profile",
  "shape-local-detail",
  "rim-move",
  "rim-tilt",
  "rim-resize",
  "rim-sculpt",
  "transform-twist",
  "transform-lean",
  "transform-taper",
  "orbit",
] as const;

export type GestureTutorialId = (typeof GESTURE_TUTORIAL_IDS)[number];

export interface GestureOnboardingState {
  version: typeof GESTURE_ONBOARDING_VERSION;
  completed: GestureTutorialId[];
  suppressed: GestureTutorialId[];
}

export interface GestureOnboardingDecision {
  show: boolean;
  reason:
    | "eligible"
    | "gestures-off"
    | "interaction-active"
    | "completed"
    | "suppressed";
}

const isTutorialId = (value: unknown): value is GestureTutorialId =>
  typeof value === "string" &&
  (GESTURE_TUTORIAL_IDS as readonly string[]).includes(value);

export function defaultGestureOnboardingState(): GestureOnboardingState {
  return { version: GESTURE_ONBOARDING_VERSION, completed: [], suppressed: [] };
}

export function loadGestureOnboarding(
  storage: Pick<Storage, "getItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): GestureOnboardingState {
  try {
    const parsed = JSON.parse(
      storage?.getItem(GESTURE_ONBOARDING_KEY) ?? "null",
    );
    if (
      !parsed ||
      parsed.version !== GESTURE_ONBOARDING_VERSION ||
      !Array.isArray(parsed.completed) ||
      !Array.isArray(parsed.suppressed)
    ) {
      return defaultGestureOnboardingState();
    }
    return {
      version: GESTURE_ONBOARDING_VERSION,
      completed: [
        ...new Set(
          parsed.completed.filter(isTutorialId) as GestureTutorialId[],
        ),
      ],
      suppressed: [
        ...new Set(
          parsed.suppressed.filter(isTutorialId) as GestureTutorialId[],
        ),
      ],
    };
  } catch {
    return defaultGestureOnboardingState();
  }
}

export function saveGestureOnboarding(
  state: GestureOnboardingState,
  storage: Pick<Storage, "setItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): void {
  storage?.setItem(GESTURE_ONBOARDING_KEY, JSON.stringify(state));
}

export function completeGestureTutorial(
  state: GestureOnboardingState,
  id: GestureTutorialId,
  suppress = false,
): GestureOnboardingState {
  return {
    ...state,
    completed: [...new Set([...state.completed, id])],
    suppressed: suppress
      ? [...new Set([...state.suppressed, id])]
      : state.suppressed.filter((entry) => entry !== id),
  };
}

export function gestureOnboardingDecision(
  state: GestureOnboardingState,
  id: GestureTutorialId,
  gesturesEnabled: boolean,
  interactionActive: boolean,
): GestureOnboardingDecision {
  if (!gesturesEnabled) return { show: false, reason: "gestures-off" };
  if (interactionActive) return { show: false, reason: "interaction-active" };
  if (state.suppressed.includes(id))
    return { show: false, reason: "suppressed" };
  if (state.completed.includes(id)) return { show: false, reason: "completed" };
  return { show: true, reason: "eligible" };
}

export function resetGestureOnboarding(
  storage: Pick<Storage, "removeItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): void {
  storage?.removeItem(GESTURE_ONBOARDING_KEY);
  storage?.removeItem(LEGACY_GESTURE_TUTORIAL_KEY);
}

export function contextualGestureTutorialId(input: {
  activeStep: "base" | "shape" | "surface" | "transform" | "finish" | "review";
  shapeTool: "profile" | "point" | "rim";
  rimMode: "move" | "tilt" | "resize" | "sculpt";
  transformTool: "twist" | "lean" | "taper";
  orbitModeActive: boolean;
}): GestureTutorialId | null {
  if (input.orbitModeActive) return "orbit";
  if (input.activeStep === "base") return "base";
  if (input.activeStep === "transform")
    return `transform-${input.transformTool}`;
  if (input.activeStep !== "shape") return null;
  if (input.shapeTool === "profile") return "shape-profile";
  if (input.shapeTool === "point") return "shape-local-detail";
  return `rim-${input.rimMode}`;
}

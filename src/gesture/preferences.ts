import type {
  ClayResponse,
  DwellDuration,
  VirtualHandMode,
} from "./base-clay-types";

export const STUDIO_INPUT_CHOICE_KEY = "handformed:studio-input-choice:v1";
export const GESTURE_SENSITIVITY_KEY = "handformed:gesture-sensitivity:v1";
export const HAND_SHAPING_PREFERENCES_KEY =
  "handformed:hand-shaping-preferences:v1";

export type StudioInputChoice = "gesture" | "pointer";
export type GestureSensitivity = "low" | "medium" | "high";

export interface HandShapingPreferences {
  clayResponse: ClayResponse;
  touchHoldTime: DwellDuration;
  virtualHandMode: VirtualHandMode;
}

export const DEFAULT_HAND_SHAPING_PREFERENCES: HandShapingPreferences = {
  clayResponse: "balanced",
  touchHoldTime: "normal",
  virtualHandMode: "full",
};

export function loadStudioInputChoice(
  storage: Pick<Storage, "getItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): StudioInputChoice | null {
  const value = storage?.getItem(STUDIO_INPUT_CHOICE_KEY);
  return value === "gesture" || value === "pointer" ? value : null;
}

export function saveStudioInputChoice(
  choice: StudioInputChoice,
  storage: Pick<Storage, "setItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): void {
  storage?.setItem(STUDIO_INPUT_CHOICE_KEY, choice);
}

export function loadGestureSensitivity(
  storage: Pick<Storage, "getItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): GestureSensitivity {
  const value = storage?.getItem(GESTURE_SENSITIVITY_KEY);
  return value === "low" || value === "high" || value === "medium"
    ? value
    : "medium";
}

export function saveGestureSensitivity(
  sensitivity: GestureSensitivity,
  storage: Pick<Storage, "setItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): void {
  storage?.setItem(GESTURE_SENSITIVITY_KEY, sensitivity);
}

export function loadHandShapingPreferences(
  storage: Pick<Storage, "getItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): HandShapingPreferences {
  try {
    const raw = storage?.getItem(HAND_SHAPING_PREFERENCES_KEY);
    if (!raw) return DEFAULT_HAND_SHAPING_PREFERENCES;
    const value = JSON.parse(raw) as Record<string, unknown>;
    const clayResponse = ["soft", "balanced", "firm"].includes(
      typeof value.clayResponse === "string" ? value.clayResponse : "",
    )
      ? (value.clayResponse as ClayResponse)
      : "balanced";
    const storedHoldTime =
      typeof value.touchHoldTime === "string" ? value.touchHoldTime : "";
    const migratedHoldTime =
      storedHoldTime === "short"
        ? "fast"
        : storedHoldTime === "standard"
          ? "normal"
          : storedHoldTime === "long"
            ? "deliberate"
            : storedHoldTime;
    const touchHoldTime = ["fast", "normal", "deliberate"].includes(
      migratedHoldTime ?? "",
    )
      ? (migratedHoldTime as DwellDuration)
      : "normal";
    const virtualHandMode = ["full", "fingertips", "hidden"].includes(
      typeof value.virtualHandMode === "string" ? value.virtualHandMode : "",
    )
      ? (value.virtualHandMode as VirtualHandMode)
      : value.virtualHandMode === "cursor"
        ? "hidden"
        : "full";
    return { clayResponse, touchHoldTime, virtualHandMode };
  } catch {
    return DEFAULT_HAND_SHAPING_PREFERENCES;
  }
}

export function saveHandShapingPreferences(
  preferences: HandShapingPreferences,
  storage: Pick<Storage, "setItem"> | null = typeof window === "undefined"
    ? null
    : window.localStorage,
): void {
  storage?.setItem(HAND_SHAPING_PREFERENCES_KEY, JSON.stringify(preferences));
}

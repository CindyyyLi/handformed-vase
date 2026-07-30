import { describe, expect, it } from "vitest";
import {
  GESTURE_SENSITIVITY_KEY,
  HAND_SHAPING_PREFERENCES_KEY,
  loadGestureSensitivity,
  loadHandShapingPreferences,
  loadStudioInputChoice,
  saveGestureSensitivity,
  saveHandShapingPreferences,
  saveStudioInputChoice,
  STUDIO_INPUT_CHOICE_KEY,
} from "../src/gesture/preferences";

describe("Studio input preference", () => {
  it("accepts only the two supported local choices", () => {
    expect(loadStudioInputChoice({ getItem: () => "gesture" })).toBe("gesture");
    expect(loadStudioInputChoice({ getItem: () => "pointer" })).toBe("pointer");
    expect(loadStudioInputChoice({ getItem: () => "camera" })).toBeNull();
  });

  it("persists the choice under the versioned local key", () => {
    const writes: Array<[string, string]> = [];
    saveStudioInputChoice("pointer", {
      setItem: (key, value) => writes.push([key, value]),
    });
    expect(writes).toEqual([[STUDIO_INPUT_CHOICE_KEY, "pointer"]]);
  });

  it("defaults gesture sensitivity to Medium and stores only the preference", () => {
    expect(loadGestureSensitivity({ getItem: () => null })).toBe("medium");
    expect(loadGestureSensitivity({ getItem: () => "low" })).toBe("low");
    expect(loadGestureSensitivity({ getItem: () => "invalid" })).toBe("medium");
    const writes: Array<[string, string]> = [];
    saveGestureSensitivity("high", {
      setItem: (key, value) => writes.push([key, value]),
    });
    expect(writes).toEqual([[GESTURE_SENSITIVITY_KEY, "high"]]);
  });

  it("defaults, stores, and safely migrates Hand Shaping settings", () => {
    expect(loadHandShapingPreferences({ getItem: () => null })).toEqual({
      clayResponse: "balanced",
      touchHoldTime: "normal",
      virtualHandMode: "full",
    });
    expect(
      loadHandShapingPreferences({
        getItem: () =>
          JSON.stringify({
            clayResponse: "firm",
            touchHoldTime: "standard",
            virtualHandMode: "cursor",
          }),
      }),
    ).toEqual({
      clayResponse: "firm",
      touchHoldTime: "normal",
      virtualHandMode: "hidden",
    });
    const writes: Array<[string, string]> = [];
    saveHandShapingPreferences(
      {
        clayResponse: "soft",
        touchHoldTime: "deliberate",
        virtualHandMode: "fingertips",
      },
      { setItem: (key, value) => writes.push([key, value]) },
    );
    expect(writes).toEqual([
      [
        HAND_SHAPING_PREFERENCES_KEY,
        JSON.stringify({
          clayResponse: "soft",
          touchHoldTime: "deliberate",
          virtualHandMode: "fingertips",
        }),
      ],
    ]);
  });
});

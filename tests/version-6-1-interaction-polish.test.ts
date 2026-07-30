import { createDefaultVaseDesign } from "../src/domain/default-vase";
import { applyDesignCommand } from "../src/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "../src/editor/history";
import { GestureDragMapper } from "../src/gesture/drag-mapping";
import {
  GESTURE_ONBOARDING_KEY,
  GESTURE_ONBOARDING_VERSION,
  completeGestureTutorial,
  contextualGestureTutorialId,
  defaultGestureOnboardingState,
  gestureOnboardingDecision,
  loadGestureOnboarding,
  resetGestureOnboarding,
  saveGestureOnboarding,
} from "../src/gesture/onboarding";
import {
  loadStudioInputChoice,
  saveStudioInputChoice,
  STUDIO_INPUT_CHOICE_KEY,
} from "../src/gesture/preferences";
import { createInteractionController } from "../src/input/interaction-controller";
import { MagneticTargetTracker } from "../src/input/magnetic-acquisition";
import { computeOrbitCardPlacement } from "../src/input/orbit-card-placement";
import {
  hitTestProjectedControls,
  type ProjectedControl,
} from "../src/input/projected-controls";
import { profileInsertionCandidate } from "../src/input/profile-insertion";
import { deriveRimFeedbackPhase } from "../src/input/rim-feedback";
import { describe, expect, it } from "vitest";

interface Target {
  id: string;
  kind: "point" | "add" | "segment";
}

const resolver =
  (controls: readonly ProjectedControl<Target>[]) =>
  (clientX: number, clientY: number, options = {}) =>
    hitTestProjectedControls(controls, clientX, clientY, options);

function profile() {
  return createDefaultVaseDesign().bodyProfile;
}

function memoryStorage(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    values,
  };
}

function intersects(
  first: { left: number; top: number; width: number; height: number },
  second: { left: number; top: number; width: number; height: number },
) {
  return !(
    first.left + first.width <= second.left ||
    second.left + second.width <= first.left ||
    first.top + first.height <= second.top ||
    second.top + second.height <= first.top
  );
}

describe("Version 6.1 magnetic acquisition", () => {
  const segment: ProjectedControl<Target> = {
    target: { id: "profile-gap-right", kind: "segment" },
    clientX: 150,
    clientY: 100,
    hitRadius: 24,
    pointerHitRadius: 18,
    magnetRadius: 12,
    geometry: {
      kind: "segment",
      startClientX: 100,
      startClientY: 100,
      endClientX: 200,
      endClientY: 100,
    },
  };

  it("acquires a curve from a near CSS-pixel point, not only on its stroke", () => {
    const hit = hitTestProjectedControls([segment], 138, 121);
    expect(hit).toMatchObject({
      target: segment.target,
      snapClientX: 138,
      snapClientY: 100,
      distance: 21,
    });
  });

  it("releases once the cursor clearly leaves hit radius plus hysteresis", () => {
    const tracker = new MagneticTargetTracker<Target>();
    const resolve = resolver([segment]);
    expect(tracker.update(150, 106, resolve).acquired).toBe(true);
    const outside = tracker.update(150, 136, resolve, { releasePadding: 10 });
    expect(outside).toMatchObject({ state: "none", acquired: false });
  });

  it("gives existing points priority over an overlapping add segment", () => {
    const point: ProjectedControl<Target> = {
      target: { id: "profile-point-right", kind: "point" },
      clientX: 145,
      clientY: 100,
      hitRadius: 30,
      priority: 3,
    };
    expect(hitTestProjectedControls([segment, point], 150, 100)?.target).toBe(
      point.target,
    );
  });

  it("does not let an opposite-side point steal a same-side segment hit", () => {
    const leftSegment: ProjectedControl<Target> = {
      ...segment,
      target: { id: "left-segment", kind: "segment" },
      acceptPoint: (clientX) => clientX <= 100,
    };
    const rightPoint: ProjectedControl<Target> = {
      target: { id: "right-point", kind: "point" },
      clientX: 105,
      clientY: 100,
      hitRadius: 30,
      priority: 3,
      acceptPoint: (clientX) => clientX >= 100,
    };
    expect(
      hitTestProjectedControls([leftSegment, rightPoint], 98, 100)?.target.id,
    ).toBe("left-segment");
  });

  it("magnetic cursor bias does not mutate design geometry before Pinch", () => {
    const design = createDefaultVaseDesign();
    const before = structuredClone(design);
    const tracker = new MagneticTargetTracker<Target>();
    const acquisition = tracker.update(150, 106, resolver([segment]));
    expect(acquisition.magnetic).toBe(true);
    expect(acquisition.displayClientY).toBeLessThan(106);
    expect(design).toEqual(before);
  });

  it("retains the acquired target instead of flickering to its neighbor", () => {
    const controls: ProjectedControl<Target>[] = [
      {
        target: { id: "left", kind: "point" },
        clientX: 0,
        clientY: 0,
        hitRadius: 30,
        magnetRadius: 14,
        priority: 3,
      },
      {
        target: { id: "right", kind: "point" },
        clientX: 35,
        clientY: 0,
        hitRadius: 30,
        magnetRadius: 14,
        priority: 3,
      },
    ];
    const tracker = new MagneticTargetTracker<Target>();
    const resolve = resolver(controls);
    expect(tracker.update(8, 0, resolve).target?.id).toBe("left");
    expect(tracker.update(20, 0, resolve).target?.id).toBe("left");
    expect(tracker.update(43, 0, resolve).target?.id).toBe("right");
  });

  it("locks the selected target throughout dragging", () => {
    const tracker = new MagneticTargetTracker<Target>();
    const resolve = resolver([segment]);
    tracker.update(150, 105, resolve);
    const dragging = tracker.update(400, 300, resolve, { dragging: true });
    expect(dragging).toMatchObject({ state: "dragging", acquired: true });
    expect(dragging.target?.id).toBe("profile-gap-right");
  });
});

describe("continuous Shape insertion", () => {
  it.each([0.12, 0.38, 0.52, 0.67, 0.88])(
    "accepts representative normalized height %s",
    (height) => {
      const candidate = profileInsertionCandidate(profile(), height);
      expect(candidate).toMatchObject({
        eligible: true,
        reason: "eligible",
        normalizedHeight: height,
      });
      expect(candidate.scale).not.toBeNull();
    },
  );

  it("rejects restricted endpoints with a concise reason", () => {
    expect(profileInsertionCandidate(profile(), 0.005).reason).toBe(
      "endpoint-buffer",
    );
  });

  it("rejects insertion too close to an existing point", () => {
    expect(profileInsertionCandidate(profile(), 0.505).reason).toBe(
      "point-spacing",
    );
  });

  it("preserves profile ordering and command-layer spacing", () => {
    const design = createDefaultVaseDesign();
    const candidate = profileInsertionCandidate(design.bodyProfile, 0.38);
    const next = applyDesignCommand(design, {
      type: "ADD_BODY_PROFILE_POINT",
      point: {
        id: "profile-camera-38",
        normalizedHeight: 0.38,
        scale: candidate.scale!,
      },
      side: "shared",
    });
    expect(next.bodyProfile.map((point) => point.normalizedHeight)).toEqual(
      [...next.bodyProfile]
        .sort(
          (first, second) => first.normalizedHeight - second.normalizedHeight,
        )
        .map((point) => point.normalizedHeight),
    );
    expect(
      next.bodyProfile.filter((point) => point.id === "profile-camera-38"),
    ).toHaveLength(1);
  });

  it("creation plus initial movement commits as one Undo command", () => {
    let history: EditorHistory = {
      present: createDefaultVaseDesign(),
      past: [],
      future: [],
    };
    const controller = createInteractionController({
      preview() {},
      commit(command) {
        history = reduceEditorHistory(history, command);
      },
    });
    controller.beginInteraction("gesture", "shape-create");
    for (const scale of [54, 57, 59]) {
      controller.updateInteraction("gesture", "shape-create", {
        type: "ADD_BODY_PROFILE_POINT",
        point: { id: "profile-one-pinch", normalizedHeight: 0.67, scale },
        side: "shared",
      });
    }
    controller.commitInteraction("gesture", "shape-create");
    expect(history.past).toHaveLength(1);
    expect(
      history.present.bodyProfile.filter(
        (point) => point.id === "profile-one-pinch",
      ),
    ).toHaveLength(1);
  });
});

describe("versioned contextual onboarding", () => {
  it("shows the initial choice only when no valid choice is stored", () => {
    const storage = memoryStorage();
    expect(loadStudioInputChoice(storage)).toBeNull();
    saveStudioInputChoice("gesture", storage);
    expect(loadStudioInputChoice(storage)).toBe("gesture");
    expect(storage.values.get(STUDIO_INPUT_CHOICE_KEY)).toBe("gesture");
  });

  it("loads a fresh state for the redesigned onboarding version", () => {
    const storage = memoryStorage({
      [GESTURE_ONBOARDING_KEY]: JSON.stringify({
        version: GESTURE_ONBOARDING_VERSION - 1,
        completed: ["base"],
        suppressed: [],
      }),
    });
    expect(loadGestureOnboarding(storage)).toEqual(
      defaultGestureOnboardingState(),
    );
  });

  it("resets only tutorial keys and preserves vase, calibration, and choice", () => {
    const storage = memoryStorage({
      [GESTURE_ONBOARDING_KEY]: JSON.stringify(
        completeGestureTutorial(defaultGestureOnboardingState(), "base"),
      ),
      "handformed:vase-design:v6": "saved-vase",
      "handformed:gesture-calibration:v1": "calibration",
      [STUDIO_INPUT_CHOICE_KEY]: "pointer",
    });
    resetGestureOnboarding(storage);
    expect(storage.values.get(GESTURE_ONBOARDING_KEY)).toBeUndefined();
    expect(storage.values.get("handformed:vase-design:v6")).toBe("saved-vase");
    expect(storage.values.get("handformed:gesture-calibration:v1")).toBe(
      "calibration",
    );
    expect(storage.values.get(STUDIO_INPUT_CHOICE_KEY)).toBe("pointer");
  });

  it("maps each relevant section and subtool to its own tutorial", () => {
    expect(
      contextualGestureTutorialId({
        activeStep: "base",
        shapeTool: "profile",
        rimMode: "move",
        transformTool: "twist",
        orbitModeActive: false,
      }),
    ).toBe("base");
    expect(
      contextualGestureTutorialId({
        activeStep: "shape",
        shapeTool: "rim",
        rimMode: "sculpt",
        transformTool: "twist",
        orbitModeActive: false,
      }),
    ).toBe("rim-sculpt");
    expect(
      contextualGestureTutorialId({
        activeStep: "transform",
        shapeTool: "profile",
        rimMode: "move",
        transformTool: "lean",
        orbitModeActive: false,
      }),
    ).toBe("transform-lean");
    expect(
      contextualGestureTutorialId({
        activeStep: "shape",
        shapeTool: "profile",
        rimMode: "move",
        transformTool: "twist",
        orbitModeActive: true,
      }),
    ).toBe("orbit");
  });

  it("shows a context once and never during an active drag", () => {
    const initial = defaultGestureOnboardingState();
    expect(gestureOnboardingDecision(initial, "base", true, false).show).toBe(
      true,
    );
    expect(gestureOnboardingDecision(initial, "base", true, true).reason).toBe(
      "interaction-active",
    );
    const completed = completeGestureTutorial(initial, "base");
    expect(
      gestureOnboardingDecision(completed, "base", true, false).reason,
    ).toBe("completed");
    const storage = memoryStorage();
    saveGestureOnboarding(completed, storage);
    expect(loadGestureOnboarding(storage).completed).toEqual(["base"]);
  });
});

describe("Orbit card layout", () => {
  const viewport = { left: 0, top: 0, width: 1200, height: 760 };
  const card = { width: 260, height: 124 };
  it.each([
    ["centered", { left: 480, top: 150, width: 240, height: 470 }],
    ["shifted left", { left: 80, top: 150, width: 230, height: 470 }],
    ["shifted right", { left: 890, top: 150, width: 230, height: 470 }],
  ] as const)("does not intersect a %s vase", (_name, vase) => {
    const placement = computeOrbitCardPlacement({ viewport, vase, card });
    expect(intersects({ ...placement, ...card }, vase)).toBe(false);
  });

  it("avoids an expanded camera preview and uses the opposite side", () => {
    const vase = { left: 420, top: 150, width: 240, height: 470 };
    const cameraPreview = { left: 680, top: 120, width: 300, height: 420 };
    const placement = computeOrbitCardPlacement({
      viewport,
      vase,
      card,
      obstacles: [cameraPreview],
    });
    expect(placement.mode).toBe("left");
    expect(intersects({ ...placement, ...card }, cameraPreview)).toBe(false);
  });

  it("uses a safe compact top or bottom fallback on a narrow viewport", () => {
    const narrow = { left: 0, top: 0, width: 720, height: 620 };
    const vase = { left: 220, top: 190, width: 280, height: 330 };
    const placement = computeOrbitCardPlacement({
      viewport: narrow,
      vase,
      card,
    });
    expect(["top", "bottom"]).toContain(placement.mode);
    expect(placement.left).toBeGreaterThanOrEqual(12);
    expect(placement.top).toBeGreaterThanOrEqual(12);
  });
});

describe("Rim Sculpt feedback and preserved motion", () => {
  it("exposes distinct near, acquired, selected, dragging, and applied states", () => {
    const phase = (
      overrides: Partial<Parameters<typeof deriveRimFeedbackPhase>[0]>,
    ) =>
      deriveRimFeedbackPhase({
        releasedHandle: null,
        draggedHandle: null,
        gestureState: "none",
        gestureHandle: "sculpt-a",
        hoveredHandle: null,
        hoveredIsSelected: false,
        selected: false,
        ...overrides,
      });
    expect(phase({ gestureState: "near" })).toBe("near");
    expect(phase({ gestureState: "acquired" })).toBe("acquired");
    expect(phase({ gestureState: "armed" })).toBe("selected");
    expect(phase({ gestureState: "dragging" })).toBe("dragging");
    expect(phase({ releasedHandle: "sculpt-a" })).toBe("applied");
  });

  it("one Rim Sculpt drag still creates one Undo command", () => {
    const freeform = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    const withPoint = applyDesignCommand(freeform, {
      type: "ADD_RIM_SCULPT_POINT",
      point: {
        id: "rim-camera",
        angle: 0,
        offset: { x: 0, y: 0, z: 0 },
        angularFalloff: Math.PI / 5,
        verticalFalloff: 0.32,
      },
    });
    let history: EditorHistory = { present: withPoint, past: [], future: [] };
    const controller = createInteractionController({
      preview() {},
      commit(command) {
        history = reduceEditorHistory(history, command);
      },
    });
    controller.beginInteraction("gesture", "rim-sculpt");
    for (const x of [1, 2, 3]) {
      controller.updateInteraction("gesture", "rim-sculpt", {
        type: "MOVE_RIM_SCULPT_POINT",
        pointId: "rim-camera",
        offset: { x, y: 0, z: 0 },
      });
    }
    controller.commitInteraction("gesture", "rim-sculpt");
    expect(history.past).toHaveLength(1);
  });

  it("keeps current Medium sensitivity start-relative and below pointer delta", () => {
    const mapper = new GestureDragMapper(
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      "medium",
      "rim",
    );
    let mapped = { x: 0, y: 0 };
    for (let index = 0; index < 20; index += 1) {
      mapped = mapper.update({ x: 100, y: 0 });
    }
    expect(mapped.x).toBeGreaterThan(0);
    expect(mapped.x).toBeLessThan(100);
    expect(mapper.update({ x: 100, y: 0 })).toEqual(mapped);
  });
});

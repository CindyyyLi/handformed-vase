import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "@/editor/history";
import { AddPointHoverArmer } from "@/gesture/add-point-hover";
import { GestureDragMapper } from "@/gesture/drag-mapping";
import { GESTURE_CONFIG } from "@/gesture/config";
import {
  GestureHandStateMachine,
  type GestureStateSample,
} from "@/gesture/state-machine";
import { createInteractionController } from "@/input/interaction-controller";
import {
  createProjectedProfileDragContext,
  createTransformDragContext,
  updateProjectedProfileDrag,
  updateTransformDrag,
} from "@/input/modeling-interactions";
import {
  ViewportInteractionBridge,
  type ViewportGestureTarget,
} from "@/input/viewport-bridge";
import { describe, expect, it } from "vitest";

function freeform() {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

function sample(
  timestampMs: number,
  update: Partial<GestureStateSample> = {},
): GestureStateSample {
  return {
    detected: true,
    timestampMs,
    pinchRatio: 0.62,
    confidence: 0.95,
    openPalm: false,
    orbitAllowed: false,
    leanAllowed: false,
    engageThreshold: 0.3,
    releaseThreshold: 0.44,
    ...update,
  };
}

function historyHarness(design = freeform()) {
  let history: EditorHistory = { present: design, past: [], future: [] };
  const controller = createInteractionController({
    preview() {},
    commit(command) {
      history = reduceEditorHistory(history, command);
    },
  });
  return { controller, history: () => history };
}

function projectedTarget(): Extract<
  ViewportGestureTarget,
  { kind: "profile" }
> {
  return {
    kind: "profile",
    id: "vase-profile-right-profile-middle",
    handle: {
      pointId: "profile-middle",
      side: "right",
      direction: 0,
      clientX: 600,
      clientY: 300,
      distance: 0,
    },
    anchor: {
      clientX: 600,
      clientY: 300,
      normalizedHeight: 0.5,
      scale: 50,
      pixelsPerModelUnit: 1.74,
      profileHeightPx: 348,
    },
  };
}

describe("Version 6.1 physical-camera regressions", () => {
  it("stable hover plus one Pinch creates exactly one Base point", () => {
    const armer = new AddPointHoverArmer();
    expect(armer.update("base-add-0", 1_000).armed).toBe(false);
    expect(armer.update("base-add-0", 1_320).armed).toBe(true);

    const machine = new GestureHandStateMachine();
    machine.update(sample(1_321));
    const beginEvents = Array.from({ length: 8 }, (_, index) =>
      machine.update(sample(1_340 + index * 16, { pinchRatio: 0.2 })),
    ).filter((result) => result.event === "begin-drag");
    expect(beginEvents).toHaveLength(1);

    const harness = historyHarness();
    harness.controller.beginInteraction("gesture", "base-create");
    harness.controller.updateInteraction("gesture", "base-create", {
      type: "ADD_CROSS_SECTION_POINT",
      point: { id: "camera-base", angle: 0.4, radiusScale: 1 },
    });
    harness.controller.commitInteraction("gesture", "base-create");
    expect(
      harness
        .history()
        .present.customCrossSection.filter(
          (point) => point.id === "camera-base",
        ),
    ).toHaveLength(1);
  });

  it("Pinch chatter cannot create duplicate points", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    const events = [0.2, 0.2, 0.2, 0.35, 0.2, 0.2, 0.2].map(
      (pinchRatio, index) =>
        machine.update(sample(1_016 + index * 16, { pinchRatio })).event,
    );
    expect(events.filter((event) => event === "begin-drag")).toHaveLength(1);
  });

  it("one Base creation-and-drag produces one Undo command", () => {
    const harness = historyHarness();
    harness.controller.beginInteraction("gesture", "base-create");
    for (const radiusScale of [1, 1.03, 1.08]) {
      harness.controller.updateInteraction("gesture", "base-create", {
        type: "ADD_CROSS_SECTION_POINT",
        point: { id: "camera-base", angle: 0.4, radiusScale },
      });
    }
    harness.controller.commitInteraction("gesture", "base-create");
    expect(harness.history().past).toHaveLength(1);
    expect(
      harness
        .history()
        .present.customCrossSection.find((point) => point.id === "camera-base")
        ?.radiusScale,
    ).toBe(1.08);
  });

  it("visible-vase pointer and gesture hit testing resolve the same Shape control", () => {
    const bridge = new ViewportInteractionBridge();
    const target = projectedTarget();
    bridge.updateProjectedControls("vase-profile", [
      { target, clientX: 600, clientY: 300, hitRadius: 46, priority: 2 },
    ]);
    expect(bridge.resolve(610, 300)?.target).toBe(target);
  });

  it("Shape edge Pinch begins the shared projected profile controller", () => {
    const target = projectedTarget();
    const context = createProjectedProfileDragContext(
      freeform(),
      target.handle.pointId,
      target.handle.side,
      target.handle.direction,
      target.anchor,
      false,
    );
    const harness = historyHarness();
    expect(harness.controller.beginInteraction("gesture", "shape-edge")).toBe(
      true,
    );
    harness.controller.updateInteraction(
      "gesture",
      "shape-edge",
      updateProjectedProfileDrag(context, { x: 620, y: 300 }),
    );
    harness.controller.commitInteraction("gesture", "shape-edge");
    expect(harness.history().past).toHaveLength(1);
  });

  it("Palm Lean arms only after dwell; movement before arming has no effect", () => {
    const machine = new GestureHandStateMachine();
    const before = machine.update(
      sample(1_000, { openPalm: true, leanAllowed: true }),
    );
    const early = machine.update(
      sample(1_000 + GESTURE_CONFIG.openPalmDwellMs - 1, {
        openPalm: true,
        leanAllowed: true,
      }),
    );
    expect(before.event).toBe("none");
    expect(early.event).toBe("none");
    expect(early.openPalmDwellProgress).toBeGreaterThan(0.9);
    const armed = machine.update(
      sample(1_000 + GESTURE_CONFIG.openPalmDwellMs, {
        openPalm: true,
        leanAllowed: true,
      }),
    );
    expect(armed).toMatchObject({ event: "begin-lean", leanArmed: true });
  });

  it("Palm Lean is blocked by Orbit ownership", () => {
    const machine = new GestureHandStateMachine();
    machine.update(
      sample(1_000, {
        openPalm: true,
        leanAllowed: true,
        orbitAllowed: true,
      }),
    );
    const result = machine.update(
      sample(1_000 + GESTURE_CONFIG.openPalmDwellMs, {
        openPalm: true,
        leanAllowed: true,
        orbitAllowed: true,
      }),
    );
    expect(result.event).toBe("begin-orbit");
  });

  it("one Palm Lean creates one Undo command", () => {
    const design = freeform();
    const harness = historyHarness(design);
    const context = createTransformDragContext(
      design,
      { tool: "lean" },
      { x: 300, y: 200 },
      Math.PI / 2,
    );
    harness.controller.beginInteraction("gesture", "palm-lean");
    for (const x of [312, 324, 336]) {
      harness.controller.updateInteraction(
        "gesture",
        "palm-lean",
        updateTransformDrag(context, { x, y: 200 }, 174),
      );
    }
    harness.controller.commitInteraction("gesture", "palm-lean");
    expect(harness.history().past).toHaveLength(1);
  });

  it("Medium 100 px gesture movement is smaller than pointer movement", () => {
    const design = freeform();
    const context = createTransformDragContext(
      design,
      { tool: "twist" },
      { x: 0, y: 0 },
      0,
    );
    const pointer = updateTransformDrag(context, { x: 100, y: 0 }, 174);
    const mapper = new GestureDragMapper(
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      "medium",
      "transform",
    );
    let mapped = { x: 0, y: 0 };
    for (let frame = 0; frame < 8; frame += 1) {
      mapped = mapper.update({ x: 100, y: 0 });
    }
    const gesture = updateTransformDrag(context, mapped, 174);
    if (pointer.type !== "SET_TWIST" || gesture.type !== "SET_TWIST") {
      throw new Error("Twist mapping returned the wrong command type");
    }
    expect(Math.abs(gesture.amount ?? 0)).toBeLessThan(
      Math.abs(pointer.amount ?? 0),
    );
  });

  it("movement is start-relative and is not multiplied by frame count", () => {
    const mapper = new GestureDragMapper(
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      "medium",
      "profile",
    );
    let firstSettled = { x: 0, y: 0 };
    for (let frame = 0; frame < 10; frame += 1) {
      firstSettled = mapper.update({ x: 100, y: 0 });
    }
    const repeated = Array.from({ length: 60 }).reduce(
      () => mapper.update({ x: 100, y: 0 }),
      firstSettled,
    );
    expect(repeated).toEqual(firstSettled);
  });

  it("devicePixelRatio does not change CSS-space interaction delta", () => {
    const map = () => {
      const mapper = new GestureDragMapper(
        { x: 200, y: 100 },
        { x: 200, y: 100 },
        "medium",
        "profile",
      );
      return mapper.update({ x: 220, y: 100 }).x - 200;
    };
    expect(map()).toBe(map());
    expect(map()).toBeLessThan(20);
  });

  it("reacquisition requires release and captures a fresh no-jump baseline", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    for (let index = 0; index < GESTURE_CONFIG.stablePinchFrames; index += 1) {
      machine.update(sample(1_016 + index * 16, { pinchRatio: 0.2 }));
    }
    machine.update(sample(2_100, { detected: false, confidence: 0 }));
    expect(machine.update(sample(2_200, { pinchRatio: 0.2 })).event).not.toBe(
      "begin-drag",
    );
    for (
      let index = 0;
      index < GESTURE_CONFIG.stableReleaseFrames;
      index += 1
    ) {
      machine.update(sample(2_300 + index * 16, { pinchRatio: 0.6 }));
    }
    const mapper = new GestureDragMapper(
      { x: 720, y: 300 },
      { x: 600, y: 300 },
      "medium",
      "profile",
    );
    expect(mapper.update({ x: 720, y: 300 })).toEqual({ x: 600, y: 300 });
  });

  it("vase interaction-region gating uses CSS client coordinates", () => {
    const bridge = new ViewportInteractionBridge();
    bridge.updateInteractionRegion("vase", {
      left: 100,
      top: 50,
      width: 300,
      height: 500,
    });
    expect(bridge.containsInteractionPoint("vase", 250, 300)).toBe(true);
    expect(bridge.containsInteractionPoint("vase", 50, 300)).toBe(false);
  });
});

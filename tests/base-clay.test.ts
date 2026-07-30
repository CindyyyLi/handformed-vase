import { readFileSync } from "node:fs";
import { createDefaultVaseDesign } from "../src/domain/default-vase";
import { parseVaseDesign, type VaseDesign } from "../src/domain/vase-design";
import { applyDesignCommand } from "../src/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "../src/editor/history";
import {
  DwellTouchStateMachine,
  LOCAL_SQUEEZE_CONFIG,
  LocalSqueezeStateMachine,
  PinchPullStateMachine,
  TwoHandBaseStateMachine,
  chooseClayLocalEngagement,
  resolveTwoHandBaseEligibility,
  type DwellTarget,
  type LocalSqueezeSample,
  type TwoHandContactSample,
} from "../src/gesture/base-clay";
import {
  virtualHandDisplayPlan,
  virtualHandOpacity,
} from "../src/gesture/base-clay-types";
import {
  clayCShapeConfidence,
  deriveClaySqueezeCalibration,
  parseClaySqueezeCalibration,
} from "../src/gesture/base-clay-calibration";
import { ClayGestureLock } from "../src/gesture/clay-gesture-lock";
import {
  TWO_HAND_TRANSFORM_CONFIG,
  TwoHandTransformStateMachine,
  type TwoHandTransformSample,
} from "../src/gesture/two-hand-transform";
import {
  mapCameraPointToViewport,
  viewportClientPoint,
} from "../src/gesture/math";
import { meshToAsciiStl } from "../src/export/stl";
import { generateVaseMesh } from "../src/geometry/vase-mesh";
import {
  localPullCommand,
  localSqueezeCommand,
  normalizedCompression,
  presetProportionCommand,
  twoHandBaseShapeCommand,
} from "../src/input/base-clay";
import {
  BASE_PREVIEW_CAMERAS,
  basePreviewDesignToken,
} from "../src/render/base-previews";
import { validatePrint } from "../src/validation/print-validation";
import { createInteractionController } from "../src/input/interaction-controller";
import {
  hitTestProjectedControls,
  type ProjectedControl,
} from "../src/input/projected-controls";
import { twoHandTransformCommand } from "../src/input/modeling-interactions";
import { describe, expect, it } from "vitest";

function freeform(): VaseDesign {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

function customBase(): VaseDesign {
  return applyDesignCommand(freeform(), {
    type: "SET_CROSS_SECTION_PRESET",
    crossSection: "custom",
  });
}

const outlineContact = {
  id: "outline-12",
  angle: Math.PI / 3,
  x: 140,
  y: 100,
  distance: 10,
};

function squeezeSample(
  timestampMs: number,
  gapRatio: number,
  overrides: Partial<LocalSqueezeSample> = {},
): LocalSqueezeSample {
  return {
    timestampMs,
    detected: true,
    confidence: 0.95,
    cShape: true,
    gapRatio,
    orientation: 0.2,
    contact: outlineContact,
    ...overrides,
  };
}

const pointTarget: DwellTarget = {
  id: "base-cross-0",
  kind: "point",
  x: 100,
  y: 100,
  distance: 7,
};

const outlineTarget: DwellTarget = {
  id: "base-outline-12",
  kind: "outline",
  x: 120,
  y: 100,
  distance: 8,
};

const dwellSample = (
  timestampMs: number,
  target: DwellTarget | null,
  overrides: Record<string, unknown> = {},
) => ({
  timestampMs,
  detected: true,
  confidence: 0.95,
  pose: "extended" as const,
  cursor: { x: 100, y: 100 },
  target,
  dwellMs: target?.kind === "outline" ? 1_000 : 650,
  ...overrides,
});

describe("Base Clay local squeeze", () => {
  it("does nothing when a C shape is far from the outline", () => {
    const machine = new LocalSqueezeStateMachine();
    const result = machine.update(
      squeezeSample(0, 0.8, {
        contact: { ...outlineContact, distance: 120 },
      }),
    );
    expect(result).toMatchObject({ state: "Idle", event: "none" });
  });

  it("enters Near Surface, dwells into Armed, and previews closure", () => {
    const machine = new LocalSqueezeStateMachine();
    expect(machine.update(squeezeSample(0, 0.8)).state).toBe("Near Surface");
    expect(machine.update(squeezeSample(180, 0.8)).dwellProgress).toBeCloseTo(
      0.75,
    );
    expect(machine.update(squeezeSample(250, 0.8))).toMatchObject({
      state: "Armed",
      event: "arm",
      baselineGap: 0.8,
    });
    const preview = machine.update(squeezeSample(360, 0.6));
    expect(preview).toMatchObject({
      state: "Squeezing",
      event: "preview",
    });
    expect(preview.maximumCompression).toBeCloseTo(0.25);
  });

  it("maps larger normalized closure to more inward deformation", () => {
    const design = customBase();
    const subtle = localSqueezeCommand(design, 0, 0.2, "balanced");
    const strong = localSqueezeCommand(design, 0, 0.7, "balanced");
    expect(strong.amount).toBeGreaterThan(subtle.amount);
    const subtleDesign = applyDesignCommand(design, subtle.command!);
    const strongDesign = applyDesignCommand(design, strong.command!);
    expect(strongDesign.customCrossSection[0].radiusScale).toBeLessThan(
      subtleDesign.customCrossSection[0].radiusScale,
    );
  });

  it("normalizes palm scale and evaluates previews from the original snapshot", () => {
    expect(normalizedCompression(0.8, 0.56)).toBeCloseTo(0.3);
    expect(normalizedCompression(1.6, 1.12)).toBeCloseTo(0.3);
    const design = customBase();
    const first = localSqueezeCommand(design, 0, 0.55, "balanced").command!;
    const second = localSqueezeCommand(design, 0, 0.55, "balanced").command!;
    expect(second).toEqual(first);
    const once = applyDesignCommand(design, first);
    const repeated = applyDesignCommand(once, second);
    expect(repeated).toEqual(once);
  });

  it("is timestamp-gated rather than frame-count dependent", () => {
    const replay = (times: number[]) => {
      const machine = new LocalSqueezeStateMachine();
      for (const time of times) machine.update(squeezeSample(time, 0.8));
      return machine.update(squeezeSample(360, 0.56));
    };
    const highFps = replay([0, 40, 80, 120, 160, 200, 240, 280, 320]);
    const lowFps = replay([0, 160, 320]);
    expect(highFps.maximumCompression).toBeCloseTo(lowFps.maximumCompression);
    expect(highFps.state).toBe("Squeezing");
    expect(lowFps.state).toBe("Squeezing");
  });

  it("reopening after a meaningful squeeze commits once", () => {
    const machine = new LocalSqueezeStateMachine();
    machine.update(squeezeSample(0, 0.8));
    machine.update(squeezeSample(330, 0.8));
    machine.update(squeezeSample(360, 0.55));
    expect(machine.update(squeezeSample(430, 0.78)).event).toBe("commit");
    expect(machine.update(squeezeSample(470, 0.78)).event).toBe("none");
  });

  it("cancels an opened gesture with no meaningful deformation", () => {
    const machine = new LocalSqueezeStateMachine();
    machine.update(squeezeSample(0, 0.8));
    machine.update(squeezeSample(330, 0.8));
    expect(machine.update(squeezeSample(400, 0.88))).toMatchObject({
      state: "Cancelled",
      event: "cancel",
      maximumCompression: 0,
    });
  });

  it("cancels on tracking loss and keeps the pending design untouched", () => {
    const design = customBase();
    let preview: unknown = null;
    let committed = 0;
    const controller = createInteractionController({
      preview: (command) => (preview = command),
      commit: () => (committed += 1),
    });
    controller.beginInteraction("gesture", "squeeze");
    controller.updateInteraction(
      "gesture",
      "squeeze",
      localSqueezeCommand(design, 0, 0.5, "balanced").command,
    );
    expect(preview).not.toBeNull();
    controller.cancelInteraction("gesture", "squeeze");
    expect(preview).toBeNull();
    expect(committed).toBe(0);

    const machine = new LocalSqueezeStateMachine();
    machine.update(squeezeSample(0, 0.8));
    machine.update(squeezeSample(330, 0.8));
    machine.update(squeezeSample(360, 0.55));
    expect(
      machine.update(
        squeezeSample(1_300, Infinity, {
          detected: false,
          confidence: 0,
          cShape: false,
          contact: null,
        }),
      ).event,
    ).toBe("cancel");
  });

  it("keeps the polar contour valid after a strong squeeze", () => {
    const design = customBase();
    const command = localSqueezeCommand(design, Math.PI / 2, 1, "soft");
    const next = applyDesignCommand(design, command.command!);
    expect(() => parseVaseDesign(next)).not.toThrow();
    expect(
      next.customCrossSection.every((point) => point.radiusScale >= 0.35),
    ).toBe(true);
  });

  it("arms across realistic gap, orientation, and contact variations", () => {
    const variants = [
      { gapRatio: 0.5, orientation: -0.7, distance: 48 },
      { gapRatio: 0.82, orientation: 0.45, distance: 72 },
      { gapRatio: 1.28, orientation: 1.1, distance: 82 },
    ];
    variants.forEach((variant) => {
      const machine = new LocalSqueezeStateMachine();
      const sample = (timestampMs: number, gapRatio = variant.gapRatio) =>
        squeezeSample(timestampMs, gapRatio, {
          orientation: variant.orientation,
          contact: { ...outlineContact, distance: variant.distance },
        });
      expect(machine.update(sample(0)).state).toBe("Near Surface");
      expect(machine.update(sample(250)).event).toBe("arm");
      expect(machine.update(sample(290, variant.gapRatio * 0.78)).event).toBe(
        "preview",
      );
    });
    expect(LOCAL_SQUEEZE_CONFIG.orientationToleranceRadians).toBeGreaterThan(1);
  });

  it("derives palm-normalized recognition thresholds from three short poses", () => {
    const small = deriveClaySqueezeCalibration(0.72, 0.2, 0.7);
    const large = deriveClaySqueezeCalibration(1.44, 0.4, 1.4);
    expect(small.meaningfulCompression).toBeCloseTo(
      large.meaningfulCompression,
    );
    expect(small.releaseFraction).toBeCloseTo(large.releaseFraction);
    expect(clayCShapeConfidence(0.7, false, small)).toBeGreaterThan(0.75);
    expect(clayCShapeConfidence(0.7, true, small)).toBe(0);
    expect(parseClaySqueezeCalibration(small)).toEqual(small);
  });
});

describe("Pinch and Pull", () => {
  it("deforms a smooth local arc and leaves the opposite side unchanged", () => {
    const design = customBase();
    const mapped = localPullCommand({
      snapshot: design,
      contactAngle: 0,
      radialPixels: 72,
      tangentialPixels: 18,
      unitRadiusPixels: 90,
      response: "balanced",
    });
    const next = applyDesignCommand(design, mapped.command!);
    const changed = next.customCrossSection.filter(
      (point, index) =>
        point.radiusScale !== design.customCrossSection[index].radiusScale,
    );
    expect(changed.length).toBeGreaterThan(1);
    expect(next.customCrossSection[4].radiusScale).toBe(
      design.customCrossSection[4].radiusScale,
    );
  });

  it("locks Pull once a closed pinch attaches", () => {
    const machine = new PinchPullStateMachine();
    const sample = (time: number, x: number, released = false) => ({
      timestampMs: time,
      detected: true,
      confidence: 0.95,
      pinching: !released,
      released,
      cursor: { x, y: 100 },
      contact: outlineContact,
    });
    expect(machine.update(sample(0, 100)).state).toBe("Near");
    expect(machine.update(sample(130, 100)).event).toBe("attach");
    expect(machine.update(sample(170, 125))).toMatchObject({
      state: "Pulling",
      event: "preview",
    });
    expect(machine.state).toBe("Pulling");
    expect(machine.update(sample(190, 125, true)).event).toBe("none");
    expect(machine.update(sample(310, 125, true)).event).toBe("commit");
    expect(machine.update(sample(340, 125, true)).event).toBe("none");
  });
});

describe("Dwell Touch", () => {
  it("requires a target and tolerates natural jitter while dwelling", () => {
    const machine = new DwellTouchStateMachine();
    expect(machine.update(dwellSample(0, null)).state).toBe("Idle");
    expect(machine.update(dwellSample(10, pointTarget)).state).toBe("Near");
    const jitter = machine.update(
      dwellSample(400, pointTarget, { cursor: { x: 109, y: 104 } }),
    );
    expect(jitter.state).toBe("Dwelling");
    expect(jitter.progress).toBeGreaterThan(0.5);
  });

  it("cancels or decays dwell when leaving the tolerance region", () => {
    const machine = new DwellTouchStateMachine();
    machine.update(dwellSample(0, pointTarget));
    expect(
      machine.update(
        dwellSample(300, pointTarget, { cursor: { x: 130, y: 100 } }),
      ).state,
    ).toBe("Dwell Cancelled");
  });

  it("attaches once, blocks pre-dwell deformation, then drags", () => {
    const machine = new DwellTouchStateMachine();
    expect(machine.update(dwellSample(0, pointTarget)).event).toBe("none");
    expect(machine.update(dwellSample(500, pointTarget)).event).toBe("none");
    expect(machine.update(dwellSample(660, pointTarget)).event).toBe("attach");
    expect(machine.update(dwellSample(680, pointTarget)).event).toBe("drag");
    expect(
      machine.update(
        dwellSample(700, pointTarget, { cursor: { x: 120, y: 100 } }),
      ),
    ).toMatchObject({ state: "Dragging", event: "drag" });
  });

  it("uses a stable curl release and ignores one uncertain pose frame", () => {
    const machine = new DwellTouchStateMachine();
    machine.update(dwellSample(0, pointTarget));
    machine.update(dwellSample(660, pointTarget));
    expect(
      machine.update(dwellSample(700, pointTarget, { pose: "uncertain" }))
        .event,
    ).toBe("none");
    expect(
      machine.update(dwellSample(750, pointTarget, { pose: "curled" })).event,
    ).toBe("none");
    expect(
      machine.update(dwellSample(960, pointTarget, { pose: "curled" })).event,
    ).toBe("commit");
    expect(
      machine.update(dwellSample(980, pointTarget, { pose: "curled" })).event,
    ).toBe("none");
  });

  it("cancels on tracking loss and requires a new dwell after reacquisition", () => {
    const machine = new DwellTouchStateMachine();
    machine.update(dwellSample(0, pointTarget));
    machine.update(dwellSample(660, pointTarget));
    expect(
      machine.update(
        dwellSample(1_600, null, {
          detected: false,
          confidence: 0,
          pose: "uncertain",
        }),
      ).event,
    ).toBe("cancel");
    expect(machine.update(dwellSample(1_650, pointTarget))).toMatchObject({
      state: "Near",
      event: "none",
      progress: 0,
    });
  });

  it("cancels an attachment when the view or tool changes", () => {
    const machine = new DwellTouchStateMachine();
    machine.update(dwellSample(0, pointTarget));
    machine.update(dwellSample(660, pointTarget));
    expect(machine.cancel()).toMatchObject({
      state: "Interaction Cancelled",
      event: "cancel",
    });
  });

  it("creates and moves one point as one Undo command", () => {
    let history: EditorHistory = {
      present: customBase(),
      past: [],
      future: [],
    };
    const controller = createInteractionController({
      preview() {},
      commit(command) {
        history = reduceEditorHistory(history, command);
      },
    });
    expect(controller.beginInteraction("gesture", "dwell-add")).toBe(true);
    controller.updateInteraction("gesture", "dwell-add", {
      type: "ADD_CROSS_SECTION_POINT",
      point: { id: "dwell-created", angle: 0.39, radiusScale: 1.05 },
    });
    controller.updateInteraction("gesture", "dwell-add", {
      type: "ADD_CROSS_SECTION_POINT",
      point: { id: "dwell-created", angle: 0.42, radiusScale: 1.18 },
    });
    controller.commitInteraction("gesture", "dwell-add");
    expect(history.past).toHaveLength(1);
    const created = history.present.customCrossSection.find(
      (point) => point.id === "dwell-created",
    );
    expect(created?.angle).toBeCloseTo(0.42);
    expect(created?.radiusScale).toBe(1.18);
  });

  it("gives existing points priority over empty-outline add targets", () => {
    type Target = { id: string; kind: "point" | "outline" };
    const controls: ProjectedControl<Target>[] = [
      {
        target: { id: "outline", kind: "outline" },
        clientX: 100,
        clientY: 100,
        hitRadius: 58,
        priority: 1,
      },
      {
        target: { id: "point", kind: "point" },
        clientX: 106,
        clientY: 100,
        hitRadius: 32,
        priority: 3,
      },
    ];
    expect(hitTestProjectedControls(controls, 100, 100)?.target.kind).toBe(
      "point",
    );
  });
});

function twoHandPair(
  distance = 200,
): [TwoHandContactSample, TwoHandContactSample] {
  return [
    {
      trackingId: "left",
      x: 100 - (distance - 200) / 2,
      y: 100,
      angle: Math.PI,
      distanceToOutline: 8,
    },
    {
      trackingId: "right",
      x: 300 + (distance - 200) / 2,
      y: 100,
      angle: 0,
      distanceToOutline: 8,
    },
  ];
}

describe("Two-Hand Base Shape", () => {
  it("preserves the successful physical-camera compression fixture as one undoable edit", () => {
    const physicalCameraHands = [
      {
        trackingId: "physical-left",
        x: 278,
        y: 356,
        angle: Math.PI - 0.08,
        distanceToOutline: 38,
        openPalm: true,
        confidence: 0.94,
      },
      {
        trackingId: "physical-right",
        x: 742,
        y: 349,
        angle: 0.07,
        distanceToOutline: 41,
        openPalm: true,
        confidence: 0.92,
      },
    ];
    const acquisition = resolveTwoHandBaseEligibility(physicalCameraHands);
    expect(acquisition).toMatchObject({
      oppositeSideEligible: true,
      pair: [{ trackingId: "physical-left" }, { trackingId: "physical-right" }],
    });

    const machine = new TwoHandBaseStateMachine();
    expect(machine.update(0, acquisition.pair, 2).state).toBe("Near");
    const armed = machine.update(330, acquisition.pair, 2);
    expect(armed).toMatchObject({ state: "Armed", event: "arm" });
    const compressedPair = acquisition.pair?.map((hand, index) => ({
      ...hand,
      x: index === 0 ? hand.x + 48 : hand.x - 48,
    })) as [TwoHandContactSample, TwoHandContactSample];
    const preview = machine.update(380, compressedPair, 2);
    expect(preview).toMatchObject({ state: "Shaping", event: "preview" });
    expect(preview.ratio).toBeLessThan(1);

    let history: EditorHistory = {
      present: customBase(),
      past: [],
      future: [],
    };
    const controller = createInteractionController({
      preview() {},
      commit(command) {
        history = reduceEditorHistory(history, command);
      },
    });
    expect(
      controller.beginInteraction("gesture", "gesture-base-two-hand", "design"),
    ).toBe(true);
    controller.updateInteraction(
      "gesture",
      "gesture-base-two-hand",
      twoHandBaseShapeCommand(
        history.present,
        preview.axisAngle ?? 0,
        preview.ratio,
        "balanced",
        preview.angleDelta,
      ).command,
    );
    expect(machine.update(430, null, 2).event).toBe("commit");
    expect(
      controller.commitInteraction("gesture", "gesture-base-two-hand"),
    ).toBe(true);
    expect(history.past).toHaveLength(1);
    expect(history.present.customCrossSection[0].radiusScale).toBeLessThan(1);
  });

  it("captures an axis and maps closer/apart distances deterministically", () => {
    const machine = new TwoHandBaseStateMachine();
    expect(machine.update(0, twoHandPair(), 2).state).toBe("Near");
    expect(machine.update(330, twoHandPair(), 2)).toMatchObject({
      state: "Armed",
      event: "arm",
      baselineDistance: 200,
    });
    expect(machine.update(400, twoHandPair(160), 2)).toMatchObject({
      state: "Shaping",
      event: "preview",
      ratio: 0.8,
    });

    const design = customBase();
    const compressed = applyDesignCommand(
      design,
      twoHandBaseShapeCommand(design, 0, 0.8, "balanced").command!,
    );
    const expanded = applyDesignCommand(
      design,
      twoHandBaseShapeCommand(design, 0, 1.2, "balanced").command!,
    );
    expect(compressed.customCrossSection[0].radiusScale).toBeLessThan(1);
    expect(expanded.customCrossSection[0].radiusScale).toBeGreaterThan(1);
    expect(compressed.customCrossSection[2].radiusScale).toBeGreaterThan(1);
  });

  it("commits exactly once when a tracked hand deliberately releases", () => {
    const machine = new TwoHandBaseStateMachine();
    machine.update(0, twoHandPair(), 2);
    machine.update(330, twoHandPair(), 2);
    machine.update(400, twoHandPair(160), 2);
    expect(machine.update(450, null, 2).event).toBe("commit");
    expect(machine.update(480, null, 2).event).toBe("none");
  });

  it("cancels rather than commits on tracking loss", () => {
    const machine = new TwoHandBaseStateMachine();
    machine.update(0, twoHandPair(), 2);
    machine.update(330, twoHandPair(), 2);
    machine.update(400, twoHandPair(160), 2);
    expect(machine.update(1_350, null, 1).event).toBe("cancel");
  });

  it("ignores angular jitter, then rotates after the angle dead zone", () => {
    const rotatePair = (radians: number) => {
      const radius = 100;
      return [
        {
          trackingId: "left",
          x: 200 - Math.cos(radians) * radius,
          y: 160 - Math.sin(radians) * radius,
          angle: Math.PI + radians,
          distanceToOutline: 8,
        },
        {
          trackingId: "right",
          x: 200 + Math.cos(radians) * radius,
          y: 160 + Math.sin(radians) * radius,
          angle: radians,
          distanceToOutline: 8,
        },
      ] as [TwoHandContactSample, TwoHandContactSample];
    };
    const machine = new TwoHandBaseStateMachine();
    machine.update(0, rotatePair(0), 2);
    machine.update(330, rotatePair(0), 2);
    expect(machine.update(360, rotatePair(0.05), 2)).toMatchObject({
      state: "Armed",
      event: "none",
      angleDelta: 0,
    });
    const rotated = machine.update(400, rotatePair(0.24), 2);
    expect(rotated.event).toBe("preview");
    expect(rotated.angleDelta).toBeCloseTo(0.24);

    const rectangle = applyDesignCommand(freeform(), {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "square",
    });
    const command = twoHandBaseShapeCommand(
      rectangle,
      0,
      1,
      "balanced",
      rotated.angleDelta,
    ).command!;
    expect(
      applyDesignCommand(rectangle, command).baseTransform.rotation,
    ).toBeCloseTo((0.24 * 180) / Math.PI);
  });

  it("records one history entry for one two-hand preview sequence", () => {
    let history: EditorHistory = {
      present: customBase(),
      past: [],
      future: [],
    };
    const controller = createInteractionController({
      preview() {},
      commit(command) {
        history = reduceEditorHistory(history, command);
      },
    });
    controller.beginInteraction("gesture", "two-hand");
    controller.updateInteraction(
      "gesture",
      "two-hand",
      twoHandBaseShapeCommand(history.present, 0, 0.9, "balanced").command,
    );
    controller.updateInteraction(
      "gesture",
      "two-hand",
      twoHandBaseShapeCommand(history.present, 0, 0.8, "balanced").command,
    );
    controller.commitInteraction("gesture", "two-hand");
    controller.commitInteraction("gesture", "two-hand");
    expect(history.past).toHaveLength(1);
  });
});

function transformHands(
  upperX = 200,
  lowerX = 200,
  overrides: Partial<TwoHandTransformSample> = {},
): [TwoHandTransformSample, TwoHandTransformSample] {
  return [
    {
      trackingId: "upper",
      x: upperX,
      y: 100,
      confidence: 0.95,
      openPalm: true,
      ...overrides,
    },
    {
      trackingId: "lower",
      x: lowerX,
      y: 300,
      confidence: 0.95,
      openPalm: true,
      ...overrides,
    },
  ];
}

describe("Tool-scoped two-hand transforms", () => {
  it("arms two stable open palms and treats the lower hand as Lean's anchor", () => {
    const machine = new TwoHandTransformStateMachine();
    expect(machine.update(0, transformHands(), "lean").state).toBe("Near");
    expect(
      machine.update(
        TWO_HAND_TRANSFORM_CONFIG.stableDwellMs,
        transformHands(),
        "lean",
      ),
    ).toMatchObject({ state: "Armed", event: "arm" });

    expect(machine.update(330, transformHands(224, 224), "lean")).toMatchObject(
      {
        state: "Armed",
        event: "none",
        relativeUpperX: 0,
      },
    );
    const leaning = machine.update(380, transformHands(238, 224), "lean");
    expect(leaning).toMatchObject({ state: "Shaping", event: "preview" });
    expect(leaning.relativeUpperX).toBe(14);

    const command = twoHandTransformCommand(
      freeform(),
      "lean",
      leaning.relativeUpperX,
      leaning.angleDelta,
      0,
      100,
    );
    expect(command?.type).toBe("SET_LEAN");
  });

  it("Twist ignores angular jitter and maps rotation from the captured axis", () => {
    const machine = new TwoHandTransformStateMachine();
    machine.update(0, transformHands(), "twist");
    machine.update(
      TWO_HAND_TRANSFORM_CONFIG.stableDwellMs,
      transformHands(),
      "twist",
    );
    expect(
      machine.update(330, transformHands(205, 200), "twist"),
    ).toMatchObject({ state: "Armed", event: "none", angleDelta: 0 });
    const twisting = machine.update(380, transformHands(230, 200), "twist");
    expect(twisting).toMatchObject({ state: "Shaping", event: "preview" });
    expect(Math.abs(twisting.angleDelta)).toBeGreaterThan(
      TWO_HAND_TRANSFORM_CONFIG.angleDeadZoneRadians,
    );

    const design = freeform();
    const command = twoHandTransformCommand(
      design,
      "twist",
      twisting.relativeUpperX,
      twisting.angleDelta,
      0,
      100,
    );
    expect(command?.type).toBe("SET_TWIST");
    expect(applyDesignCommand(design, command!).twist.amount).not.toBe(
      design.twist.amount,
    );
  });

  it("commits once after a meaningful release and cancels prolonged tracking loss", () => {
    const committed = new TwoHandTransformStateMachine();
    committed.update(0, transformHands(), "lean");
    committed.update(
      TWO_HAND_TRANSFORM_CONFIG.stableDwellMs,
      transformHands(),
      "lean",
    );
    committed.update(350, transformHands(220, 200), "lean");
    const released = transformHands(220, 200);
    released[0].openPalm = false;
    expect(committed.update(400, released, "lean").event).toBe("commit");
    expect(committed.update(430, released, "lean").event).toBe("none");

    const lost = new TwoHandTransformStateMachine();
    lost.update(0, transformHands(), "lean");
    lost.update(
      TWO_HAND_TRANSFORM_CONFIG.stableDwellMs,
      transformHands(),
      "lean",
    );
    lost.update(350, transformHands(220, 200), "lean");
    expect(lost.update(500, [], "lean").event).toBe("none");
    expect(
      lost.update(350 + TWO_HAND_TRANSFORM_CONFIG.cancelAfterLossMs, [], "lean")
        .event,
    ).toBe("cancel");
  });
});

describe("Clay ownership, coordinates, and compatibility", () => {
  it("arbitrates immediate Pinch, nearby C-shape, then Dwell", () => {
    const sample = {
      handCount: 1,
      indexPose: "extended" as const,
      cShapeConfidence: 0.8,
      cShapeHasOutlineContact: true,
    };
    expect(chooseClayLocalEngagement({ ...sample, pinchBegan: true })).toBe(
      "pinch",
    );
    expect(chooseClayLocalEngagement({ ...sample, pinchBegan: false })).toBe(
      "squeeze",
    );
    expect(
      chooseClayLocalEngagement({
        ...sample,
        pinchBegan: false,
        cShapeHasOutlineContact: false,
      }),
    ).toBe("dwell");
    expect(
      chooseClayLocalEngagement({
        ...sample,
        pinchBegan: false,
        pendingEngagement: "pinch",
        cShapeConfidence: 0,
        cShapeHasOutlineContact: false,
      }),
    ).toBe("pinch");
    expect(
      chooseClayLocalEngagement({
        ...sample,
        handCount: 2,
        pinchBegan: false,
      }),
    ).toBeNull();
  });

  it("locks an Armed semantic gesture until release or cancellation", () => {
    const lock = new ClayGestureLock();
    expect(lock.arm("squeeze")).toBe("squeeze");
    expect(lock.allows("touch")).toBe(false);
    expect(lock.arm("pull")).toBe("squeeze");
    lock.release();
    expect(lock.arm("two-hand")).toBe("two-hand");
  });

  it("uses the same proportion command for immediate Pinch and projected dragging", () => {
    const round = applyDesignCommand(freeform(), {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "round",
    });
    const pinch = presetProportionCommand(round, "x", 1, 24, 100)!;
    const pointer = presetProportionCommand(round, "x", 1, 24, 100)!;
    expect(pinch).toEqual(pointer);
    expect(applyDesignCommand(round, pinch).baseTransform.scale.x).toBeCloseTo(
      1.24,
    );
  });

  it("supports unequal Round and Rectangle proportions", () => {
    const round = applyDesignCommand(freeform(), {
      type: "SET_BASE_PROPORTIONS",
      scaleX: 1.3,
      scaleZ: 0.8,
    });
    expect(round.baseTransform.scale).toEqual({ x: 1.3, z: 0.8 });
    const rectangle = applyDesignCommand(
      applyDesignCommand(freeform(), {
        type: "SET_CROSS_SECTION_PRESET",
        crossSection: "square",
      }),
      { type: "SET_BASE_PROPORTIONS", scaleX: 0.75, scaleZ: 1.25 },
    );
    expect(rectangle.baseTransform.scale).toEqual({ x: 0.75, z: 1.25 });
  });

  it("generates a finite printable Triangle Base", () => {
    const triangle = applyDesignCommand(
      applyDesignCommand(freeform(), {
        type: "SET_CROSS_SECTION_PRESET",
        crossSection: "triangle",
      }),
      { type: "SET_BASE_PROPORTIONS", scaleX: 1.15, scaleZ: 0.9, rotation: 24 },
    );
    const mesh = generateVaseMesh(triangle, {
      radialSegments: 48,
      heightSegments: 24,
    });
    expect([...mesh.positions, ...mesh.normals].every(Number.isFinite)).toBe(
      true,
    );
    const validation = validatePrint(triangle, mesh);
    expect(validation.status, JSON.stringify(validation.messages)).not.toBe(
      "Cannot Apply",
    );
  });

  it("removes Cursor Only while keeping Hidden contact feedback", () => {
    expect(virtualHandDisplayPlan("hidden")).toMatchObject({
      showOverlay: false,
      showCursorOnly: false,
    });
  });

  it("uses responsive non-overlapping display grids", () => {
    const css = readFileSync(
      new URL("../src/app/globals.css", import.meta.url),
      "utf8",
    );
    expect(css).toMatch(/\.option-card-grid-2[\s\S]*?repeat\(2,/);
    expect(css).toMatch(
      /@media \(max-width: 860px\)[\s\S]*?\.option-card-grid-3[\s\S]*?repeat\(2,/,
    );
  });

  it("feeds Front and Side previews from live design state without history", () => {
    const committed = freeform();
    const preview = applyDesignCommand(committed, {
      type: "SET_BASE_PROPORTIONS",
      scaleX: 1.22,
    });
    expect(basePreviewDesignToken(preview)).not.toBe(
      basePreviewDesignToken(committed),
    );
    expect(BASE_PREVIEW_CAMERAS.side.position[2]).toBe(0);
    expect(BASE_PREVIEW_CAMERAS.side.position[1]).toBe(0);
    expect(BASE_PREVIEW_CAMERAS.front.position[0]).toBe(0);
    expect(BASE_PREVIEW_CAMERAS.front.position[2]).not.toBe(0);
    expect(committed.baseTransform.scale.x).toBe(1);
  });
  it("prevents pointer and gesture ownership from conflicting", () => {
    const controller = createInteractionController({
      preview() {},
      commit() {},
    });
    expect(controller.beginInteraction("gesture", "clay")).toBe(true);
    expect(controller.beginInteraction("pointer", "mouse")).toBe(false);
    controller.cancelInteraction("gesture", "clay");
    expect(controller.beginInteraction("pointer", "mouse")).toBe(true);
  });

  it("does not create history when release has no pending geometry change", () => {
    let commits = 0;
    const controller = createInteractionController({
      preview() {},
      commit() {
        commits += 1;
      },
    });
    controller.beginInteraction("gesture", "no-change");
    controller.commitInteraction("gesture", "no-change");
    expect(commits).toBe(0);
  });

  it("shares one mirrored viewport coordinate for rendering and hit testing", () => {
    const mapped = mapCameraPointToViewport(
      { x: 0.2, y: 0.3 },
      { minX: 0, maxX: 1, minY: 0, maxY: 1 },
    );
    const filteredCoordinate = viewportClientPoint(mapped, {
      left: 10,
      top: 20,
      width: 500,
      height: 400,
    });
    const renderedCoordinate = { ...filteredCoordinate };
    expect(mapped.x).toBeCloseTo(0.8);
    expect(renderedCoordinate).toEqual(filteredCoordinate);
  });

  it("fades the virtual hand at low confidence and never blocks pointer input", () => {
    expect(virtualHandOpacity(0.3)).toBe(0);
    expect(virtualHandOpacity(0.525)).toBeCloseTo(0.5);
    expect(virtualHandOpacity(0.8)).toBe(1);
    const css = readFileSync(
      new URL("../src/app/globals.css", import.meta.url),
      "utf8",
    );
    expect(css).toMatch(
      /\.virtual-hand-overlay\s*\{[\s\S]*?pointer-events:\s*none;/,
    );
  });

  it("does not alter saved designs or exported STL without a committed edit", () => {
    const design = customBase();
    const saved = JSON.stringify(design);
    const beforeStl = meshToAsciiStl(generateVaseMesh(design), "compatibility");
    const machine = new DwellTouchStateMachine();
    machine.update(dwellSample(0, outlineTarget));
    machine.update(dwellSample(400, outlineTarget));
    expect(JSON.stringify(design)).toBe(saved);
    expect(meshToAsciiStl(generateVaseMesh(design), "compatibility")).toBe(
      beforeStl,
    );
  });
});

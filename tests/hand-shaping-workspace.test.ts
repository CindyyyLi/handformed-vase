import { readFileSync } from "node:fs";
import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import {
  TwoHandBaseStateMachine,
  resolveTwoHandBaseEligibility,
} from "@/gesture/base-clay";
import { compactHandLandmarkerResult } from "@/gesture/mediapipe-result";
import { syntheticHand } from "@/gesture/replay";
import {
  BASE_UTILITY_ORDER,
  computeViewportDockRects,
  rectanglesIntersect,
  viewportDockMode,
} from "@/layout/viewport-docking";
import {
  BASE_MAXIMUM_FILL_RATIO,
  BASE_MINIMUM_FILL_RATIO,
  BASE_PROJECTED_OUTLINE_SCALE,
  BASE_TARGET_FILL_RATIO,
  baseNeedsSafetyRefit,
  baseOutlineDiameterMm,
  computeBaseFitZoom,
} from "@/render/base-fit";
import { describe, expect, it } from "vitest";

function freeform() {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

describe("Hand Shaping two-hand pipeline", () => {
  it("preserves both MediaPipe hands through the compact result payload", () => {
    const left = syntheticHand({ centerX: 0.28, handedness: "Left" });
    const right = syntheticHand({ centerX: 0.72, handedness: "Right" });
    const compact = compactHandLandmarkerResult({
      landmarks: [left.landmarks, right.landmarks],
      worldLandmarks: [left.worldLandmarks, right.worldLandmarks],
      handedness: [
        [{ categoryName: "Left", score: 0.94 }],
        [{ categoryName: "Right", score: 0.96 }],
      ],
    });
    expect(compact).toHaveLength(2);
    expect(compact.map((hand) => hand.landmarks)).toHaveLength(2);
    expect(compact.map((hand) => hand.handednessScore)).toEqual([0.94, 0.96]);
  });

  it("requires two confident open palms on opposite Base sides before arming", () => {
    const samples = [
      {
        trackingId: "stable-left",
        x: 100,
        y: 160,
        angle: Math.PI,
        distanceToOutline: 74,
        openPalm: true,
        confidence: 0.91,
      },
      {
        trackingId: "stable-right",
        x: 300,
        y: 160,
        angle: 0,
        distanceToOutline: 70,
        openPalm: true,
        confidence: 0.93,
      },
    ];
    const eligible = resolveTwoHandBaseEligibility(samples);
    expect(eligible.oppositeSideEligible).toBe(true);
    expect(eligible.pair?.map((hand) => hand.trackingId)).toEqual([
      "stable-left",
      "stable-right",
    ]);

    const machine = new TwoHandBaseStateMachine();
    expect(machine.update(0, eligible.pair, 2).state).toBe("Near");
    expect(machine.update(330, eligible.pair, 2)).toMatchObject({
      state: "Armed",
      event: "arm",
    });
    expect(
      resolveTwoHandBaseEligibility([
        samples[0],
        { ...samples[1], openPalm: false },
      ]).pair,
    ).toBeNull();
  });
});

describe("Base safe Top View fit", () => {
  it("fills about 70% of the actual shorter safe stage dimension", () => {
    const design = freeform();
    const diameter = baseOutlineDiameterMm(design);
    const zoom = computeBaseFitZoom({
      safeWidth: 900,
      safeHeight: 620,
      outlineDiameterMm: diameter,
    });
    const fill = (diameter * 0.01 * BASE_PROJECTED_OUTLINE_SCALE * zoom) / 620;
    expect(fill).toBeCloseTo(BASE_TARGET_FILL_RATIO, 5);
    expect(fill).toBeGreaterThanOrEqual(BASE_MINIMUM_FILL_RATIO);
    expect(fill).toBeLessThanOrEqual(BASE_MAXIMUM_FILL_RATIO);
  });

  it("refits from the viewport to the smaller rail-safe stage", () => {
    const diameter = baseOutlineDiameterMm(freeform());
    const fullZoom = computeBaseFitZoom({
      safeWidth: 1_200,
      safeHeight: 760,
      outlineDiameterMm: diameter,
    });
    const stage = computeViewportDockRects({
      width: 1_200,
      height: 760,
      tutorialExpanded: true,
      cameraVisible: true,
    }).stage;
    const dockedZoom = computeBaseFitZoom({
      safeWidth: stage.width,
      safeHeight: stage.height,
      outlineDiameterMm: diameter,
    });
    expect(dockedZoom).toBeLessThanOrEqual(fullZoom);
    expect(
      diameter * 0.01 * BASE_PROJECTED_OUTLINE_SCALE * dockedZoom,
    ).toBeLessThanOrEqual(Math.min(stage.width, stage.height) * 0.85);
    expect(
      baseNeedsSafetyRefit({
        currentZoom: dockedZoom * 0.55,
        safeWidth: stage.width,
        safeHeight: stage.height,
        outlineDiameterMm: diameter,
      }),
    ).toBe(true);
    expect(
      baseNeedsSafetyRefit({
        currentZoom: dockedZoom,
        safeWidth: stage.width,
        safeHeight: stage.height,
        outlineDiameterMm: diameter,
      }),
    ).toBe(false);
  });
});

describe("shared utility docking", () => {
  const scenarios = [
    { width: 1_440, height: 820 },
    { width: 1_024, height: 680 },
    { width: 720, height: 700 },
  ];

  for (const scenario of scenarios) {
    it(`keeps supported dock rectangles separate at ${scenario.width}×${scenario.height}`, () => {
      for (const tutorialExpanded of [false, true]) {
        for (const cameraVisible of [false, true]) {
          const rects = computeViewportDockRects({
            ...scenario,
            tutorialExpanded,
            cameraVisible,
          });
          const activeRects = Object.entries(rects).filter(
            ([, rect]) => rect.width > 0 && rect.height > 0,
          );
          for (let first = 0; first < activeRects.length; first += 1) {
            for (
              let second = first + 1;
              second < activeRects.length;
              second += 1
            ) {
              expect(
                rectanglesIntersect(
                  activeRects[first][1],
                  activeRects[second][1],
                ),
                `${activeRects[first][0]} overlaps ${activeRects[second][0]}`,
              ).toBe(false);
            }
          }
          expect(rects.stage.width).toBeGreaterThanOrEqual(390);
          expect(rects.stage.height).toBeGreaterThanOrEqual(320);
        }
      }
    });
  }

  it("keeps previews docked while Tutorial remains outside the rail", () => {
    const rects = computeViewportDockRects({
      width: 1_024,
      height: 680,
      tutorialExpanded: true,
      cameraVisible: true,
    });
    expect(rects.tutorial.width).toBe(0);
    expect(rects.previews.width).toBeGreaterThan(0);
    expect(rectanglesIntersect(rects.previews, rects.camera)).toBe(false);
  });

  it("uses View, previews, status, camera, then debug as the stable order", () => {
    expect(BASE_UTILITY_ORDER).toEqual([
      "view-controls",
      "previews",
      "status",
      "camera",
      "debug",
    ]);
    const viewport = readFileSync(
      new URL("../src/components/studio/VaseViewport.tsx", import.meta.url),
      "utf8",
    );
    const offsets = BASE_UTILITY_ORDER.map((slot) =>
      viewport.indexOf(`data-dock-slot="${slot}"`),
    );
    expect(offsets.every((offset) => offset >= 0)).toBe(true);
    expect(offsets).toEqual(
      [...offsets].sort((first, second) => first - second),
    );
  });

  it("renders the Base tutorial as a focus-trapped modal, never a rail card", () => {
    const tutorial = readFileSync(
      new URL("../src/components/studio/BaseClayTutorial.tsx", import.meta.url),
      "utf8",
    );
    expect(tutorial).toContain('role="dialog"');
    expect(tutorial).toContain('aria-modal="true"');
    expect(tutorial).toContain("base-clay-tutorial-backdrop");
    expect(tutorial).not.toContain('data-dock-slot="tutorial"');
    for (const action of [
      "Next",
      "Back",
      "Try It",
      "Replay",
      "Skip",
      "Close",
    ]) {
      expect(tutorial).toContain(action);
    }
    expect(tutorial).toContain('event.key !== "Tab"');
    expect(tutorial).toContain("returnFocusRef.current?.focus()");
  });

  it("keeps Front and Side live previews mounted independently of tutorial state", () => {
    const viewport = readFileSync(
      new URL("../src/components/studio/VaseViewport.tsx", import.meta.url),
      "utf8",
    );
    expect(viewport).not.toContain('panel !== "tutorial"');
    expect(viewport).toContain("<BaseMiniPreviews");
    expect(viewport).toContain("Front + Side");
  });

  it("uses the rail on desktop and the nonoverlapping tray below 760px", () => {
    expect(viewportDockMode(1_024)).toBe("rail");
    expect(viewportDockMode(759)).toBe("tray");
  });
});

describe("Hand Shaping product copy", () => {
  it("uses the exact landing headline and removes the previous wording", () => {
    const page = readFileSync(
      new URL("../src/app/page.tsx", import.meta.url),
      "utf8",
    );
    expect(page).toMatch(/Shape objects\s*<br \/>\s*with your touch/);
    expect(page).not.toContain("Shape objects with feeling");
  });

  it("removes Cursor Only and exposes the explained Touch hold time", () => {
    const viewport = readFileSync(
      new URL("../src/components/studio/VaseViewport.tsx", import.meta.url),
      "utf8",
    );
    const types = readFileSync(
      new URL("../src/gesture/base-clay-types.ts", import.meta.url),
      "utf8",
    );
    expect(`${viewport}\n${types}`).not.toContain("Cursor Only");
    expect(viewport).toContain('label="Touch hold time"');
    expect(viewport).toContain(
      "How long your finger rests before touching the clay.",
    );
  });
});

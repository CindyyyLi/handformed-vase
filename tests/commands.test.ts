import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  sampleAngularBodyProfileScale,
  viewSideDirection,
} from "@/domain/angular-profile";
import {
  BODY_PROFILE_MAX_POINTS,
  CUSTOM_CROSS_SECTION_MAX_POINTS,
} from "@/domain/vase-design";
import { applyDesignCommand } from "@/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "@/editor/history";
import { describe, expect, it } from "vitest";

function freeform() {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

describe("Phase 3 editing commands", () => {
  it("starts with a neutral equal-width Body Profile", () => {
    const design = createDefaultVaseDesign();
    expect(new Set(design.bodyProfile.map((point) => point.scale)).size).toBe(
      1,
    );
    expect(design.bodyProfile[0].normalizedHeight).toBe(0);
    expect(design.bodyProfile.at(-1)?.normalizedHeight).toBe(1);
    expect(design.rings.every((ring) => ring.radiusX === ring.radiusY)).toBe(
      true,
    );
  });

  it("keeps Wheel circular and hides incompatible parametric edits", () => {
    const wheel = createDefaultVaseDesign();
    expect(
      applyDesignCommand(wheel, {
        type: "SET_CROSS_SECTION_PRESET",
        crossSection: "custom",
      }),
    ).toEqual(wheel);
    expect(
      applyDesignCommand(wheel, { type: "SET_TWIST", amount: 90 }),
    ).toEqual(wheel);
    expect(
      applyDesignCommand(wheel, {
        type: "APPLY_LOCAL_OFFSET",
        ringIndex: 4,
        sectorIndex: 0,
        radialDelta: 4,
      }),
    ).toEqual(wheel);
  });

  it("switches every stored Base preset without losing custom points", () => {
    let design = freeform();
    for (const crossSection of [
      "round",
      "oval",
      "square",
      "triangle",
      "custom",
    ] as const) {
      design = applyDesignCommand(design, {
        type: "SET_CROSS_SECTION_PRESET",
        crossSection,
      });
      expect(design.crossSection).toBe(crossSection);
    }
    const moved = applyDesignCommand(design, {
      type: "MOVE_CROSS_SECTION_POINT",
      pointId: "cross-1",
      radiusScale: 1.25,
    });
    const round = applyDesignCommand(moved, {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "round",
    });
    const restored = applyDesignCommand(round, {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "custom",
    });
    expect(restored.customCrossSection[0].radiusScale).toBe(1.25);
  });

  it("adds, moves horizontally and vertically, and deletes arbitrary profile points", () => {
    let design = createDefaultVaseDesign();
    design = applyDesignCommand(design, {
      type: "ADD_BODY_PROFILE_POINT",
      point: { id: "profile-new", normalizedHeight: 0.27, scale: 58 },
    });
    expect(
      design.bodyProfile.find((point) => point.id === "profile-new"),
    ).toMatchObject({ normalizedHeight: 0.27, scale: 58 });
    design = applyDesignCommand(design, {
      type: "MOVE_BODY_PROFILE_POINT",
      pointId: "profile-new",
      normalizedHeight: 0.34,
      scale: 64,
    });
    expect(
      design.bodyProfile.find((point) => point.id === "profile-new"),
    ).toMatchObject({ normalizedHeight: 0.34, scale: 64 });
    design = applyDesignCommand(design, {
      type: "DELETE_BODY_PROFILE_POINT",
      pointId: "profile-new",
    });
    expect(design.bodyProfile.some((point) => point.id === "profile-new")).toBe(
      false,
    );
  });

  it("locks profile endpoint heights and enforces minimum/maximum points", () => {
    let design = createDefaultVaseDesign();
    design = applyDesignCommand(design, {
      type: "MOVE_BODY_PROFILE_POINT",
      pointId: "profile-bottom",
      normalizedHeight: 0.25,
      scale: 54,
    });
    expect(design.bodyProfile[0]).toMatchObject({
      normalizedHeight: 0,
      scale: 54,
    });
    design = applyDesignCommand(design, {
      type: "DELETE_BODY_PROFILE_POINT",
      pointId: "profile-middle",
    });
    expect(design.bodyProfile).toHaveLength(2);
    expect(
      applyDesignCommand(design, {
        type: "DELETE_BODY_PROFILE_POINT",
        pointId: "profile-bottom",
      }).bodyProfile,
    ).toHaveLength(2);

    const candidates = Array.from(
      { length: 19 },
      (_, index) => 0.05 * (index + 1),
    ).filter((height) => Math.abs(height - 0.5) > 0.02);
    candidates.forEach((normalizedHeight, index) => {
      design = applyDesignCommand(design, {
        type: "ADD_BODY_PROFILE_POINT",
        point: {
          id: `many-${index}`,
          normalizedHeight,
          scale: 50,
        },
      });
    });
    expect(design.bodyProfile).toHaveLength(BODY_PROFILE_MAX_POINTS);
  });

  it("adds, safely reorders, moves, deletes, and resets custom section points", () => {
    let design = freeform();
    design = applyDesignCommand(design, {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "custom",
    });
    design = applyDesignCommand(design, {
      type: "ADD_CROSS_SECTION_POINT",
      point: { id: "cross-new", angle: 0.4, radiusScale: 0.72 },
    });
    expect(design.customCrossSection).toHaveLength(9);
    design = applyDesignCommand(design, {
      type: "MOVE_CROSS_SECTION_POINT",
      pointId: "cross-new",
      angle: 2.8,
      radiusScale: 1.3,
    });
    const moved = design.customCrossSection.find(
      (point) => point.id === "cross-new",
    )!;
    expect(moved.radiusScale).toBe(1.3);
    expect(moved.angle).toBeLessThan(design.customCrossSection[2].angle);
    design = applyDesignCommand(design, {
      type: "DELETE_CROSS_SECTION_POINT",
      pointId: "cross-new",
    });
    expect(design.customCrossSection).toHaveLength(8);
    design = applyDesignCommand(design, { type: "RESET_CROSS_SECTION" });
    expect(
      design.customCrossSection.every((point) => point.radiusScale === 1),
    ).toBe(true);
  });

  it("enforces the custom point maximum", () => {
    let design = freeform();
    const originals = [...design.customCrossSection];
    originals.forEach((point, index) => {
      const next = originals[(index + 1) % originals.length];
      const nextAngle =
        index === originals.length - 1 ? next.angle + Math.PI * 2 : next.angle;
      design = applyDesignCommand(design, {
        type: "ADD_CROSS_SECTION_POINT",
        point: {
          id: `extra-${index}`,
          angle: (point.angle + nextAngle) / 2,
          radiusScale: 1,
        },
      });
    });
    expect(design.customCrossSection).toHaveLength(
      CUSTOM_CROSS_SECTION_MAX_POINTS,
    );
    expect(
      applyDesignCommand(design, {
        type: "ADD_CROSS_SECTION_POINT",
        point: { id: "too-many", angle: 0.1, radiusScale: 1 },
      }).customCrossSection,
    ).toHaveLength(CUSTOM_CROSS_SECTION_MAX_POINTS);
  });

  it("retains the Phase 2 ring-local deformation system for Freeform detail", () => {
    const sculpted = applyDesignCommand(freeform(), {
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: 4,
      sectorIndex: 0,
      radialDelta: 5,
      verticalFalloff: 0.6,
      angularFalloff: 0.5,
    });
    expect(sculpted.rings[4].localOffsets[0].radialOffset).toBe(5);
    expect(sculpted.rings[4].localOffsets[1].radialOffset).toBeGreaterThan(0);
    expect(sculpted.rings[3].localOffsets[0].radialOffset).toBeGreaterThan(0);
  });

  it("copies the shared profile when enabling Independent Sides", () => {
    const original = applyDesignCommand(freeform(), {
      type: "MOVE_BODY_PROFILE_POINT",
      pointId: "profile-middle",
      scale: 63,
    });
    const independent = applyDesignCommand(original, {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "independent",
    });
    expect(independent.profileSymmetry).toBe("independent");
    expect(
      independent.angularBodyProfiles.every((angularProfile) =>
        angularProfile.profile.every(
          (point, index) => point.scale === original.bodyProfile[index].scale,
        ),
      ),
    ).toBe(true);
    expect(independent.angularBodyProfiles).toHaveLength(32);
  });

  it.each([0, 45, 90, 180, 359])(
    "edits the current-view left direction at %d° without overwriting the opposite region",
    (degrees) => {
      const independent = applyDesignCommand(freeform(), {
        type: "SET_PROFILE_SYMMETRY",
        symmetry: "independent",
      });
      const azimuth = (degrees * Math.PI) / 180;
      const leftDirection = viewSideDirection(azimuth, "left");
      const rightDirection = viewSideDirection(azimuth, "right");
      const edited = applyDesignCommand(independent, {
        type: "MOVE_BODY_PROFILE_POINT",
        side: "left",
        directionAngle: leftDirection,
        pointId: "profile-middle",
        scale: 72,
      });
      expect(
        sampleAngularBodyProfileScale(
          edited.angularBodyProfiles,
          0.5,
          leftDirection,
        ),
      ).toBeCloseTo(72, 5);
      expect(
        sampleAngularBodyProfileScale(
          edited.angularBodyProfiles,
          0.5,
          rightDirection,
        ),
      ).toBeCloseTo(50, 5);
    },
  );

  it("keeps edits from separate viewing directions coexisting", () => {
    let design = applyDesignCommand(freeform(), {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "independent",
    });
    design = applyDesignCommand(design, {
      type: "MOVE_BODY_PROFILE_POINT",
      side: "right",
      directionAngle: 0,
      pointId: "profile-middle",
      scale: 70,
    });
    design = applyDesignCommand(design, {
      type: "MOVE_BODY_PROFILE_POINT",
      side: "right",
      directionAngle: Math.PI / 2,
      pointId: "profile-middle",
      scale: 40,
    });
    expect(
      sampleAngularBodyProfileScale(design.angularBodyProfiles, 0.5, 0),
    ).toBeCloseTo(70, 5);
    expect(
      sampleAngularBodyProfileScale(
        design.angularBodyProfiles,
        0.5,
        Math.PI / 2,
      ),
    ).toBeCloseTo(40, 5);
    expect(
      sampleAngularBodyProfileScale(design.angularBodyProfiles, 0.5, Math.PI),
    ).toBeCloseTo(50, 5);
  });

  it("edits one independent direction without changing the opposite side", () => {
    const independent = applyDesignCommand(freeform(), {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "independent",
    });
    const oppositeBefore = sampleAngularBodyProfileScale(
      independent.angularBodyProfiles,
      0.5,
      0,
    );
    const edited = applyDesignCommand(independent, {
      type: "MOVE_BODY_PROFILE_POINT",
      side: "left",
      directionAngle: Math.PI,
      pointId: "profile-middle",
      scale: 72,
    });
    expect(
      sampleAngularBodyProfileScale(edited.angularBodyProfiles, 0.5, Math.PI),
    ).toBeCloseTo(72);
    expect(
      sampleAngularBodyProfileScale(edited.angularBodyProfiles, 0.5, 0),
    ).toBe(oppositeBefore);
  });

  it("merges Independent Sides with Average, Left, or Right", () => {
    let independent = applyDesignCommand(freeform(), {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "independent",
    });
    independent = applyDesignCommand(independent, {
      type: "MOVE_BODY_PROFILE_POINT",
      side: "left",
      pointId: "profile-middle",
      scale: 70,
    });
    independent = applyDesignCommand(independent, {
      type: "MOVE_BODY_PROFILE_POINT",
      side: "right",
      pointId: "profile-middle",
      scale: 40,
    });
    const average = applyDesignCommand(independent, {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "symmetric",
      mergeStrategy: "average",
    });
    expect(average.bodyProfile[1].scale).toBe(55);
    const left = applyDesignCommand(independent, {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "symmetric",
      mergeStrategy: "left",
    });
    expect(left.bodyProfile[1].scale).toBe(70);
    const right = applyDesignCommand(independent, {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "symmetric",
      mergeStrategy: "right",
    });
    expect(right.bodyProfile[1].scale).toBe(40);
    expect(
      applyDesignCommand(independent, { type: "SET_MODE", mode: "wheel" }),
    ).toEqual(independent);
    const wheel = applyDesignCommand(independent, {
      type: "SET_MODE",
      mode: "wheel",
      mergeStrategy: "average",
    });
    expect(wheel.mode).toBe("wheel");
    expect(wheel.profileSymmetry).toBe("symmetric");
  });

  it("applies noticeable response presets and radius-based safe clamps", () => {
    const normal = applyDesignCommand(freeform(), {
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: 4,
      sectorIndex: 0,
      radialDelta: 2,
      response: "normal",
    });
    const strong = applyDesignCommand(freeform(), {
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: 4,
      sectorIndex: 0,
      radialDelta: 2,
      response: "strong",
    });
    expect(normal.rings[4].localOffsets[0].radialOffset).toBeCloseTo(4.7);
    expect(strong.rings[4].localOffsets[0].radialOffset).toBeCloseTo(6.2);
    const extreme = applyDesignCommand(freeform(), {
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: 4,
      sectorIndex: 0,
      radialDelta: -100,
      response: "strong",
    });
    expect(
      extreme.rings[4].localOffsets[0].radialOffset,
    ).toBeGreaterThanOrEqual(-12);
    expect(extreme.rings[0].localOffsets[0].radialOffset).toBe(0);
  });
});

describe("undo and redo", () => {
  it("undoes and redoes all new profile and custom section actions", () => {
    const original = createDefaultVaseDesign();
    let history: EditorHistory = { present: original, past: [], future: [] };
    const commands = [
      { type: "SET_MODE", mode: "freeform" },
      { type: "SET_CROSS_SECTION_PRESET", crossSection: "custom" },
      {
        type: "ADD_BODY_PROFILE_POINT",
        point: { id: "profile-new", normalizedHeight: 0.3, scale: 56 },
      },
      {
        type: "MOVE_BODY_PROFILE_POINT",
        pointId: "profile-new",
        normalizedHeight: 0.36,
        scale: 62,
      },
      {
        type: "ADD_CROSS_SECTION_POINT",
        point: { id: "cross-new", angle: 0.4, radiusScale: 0.8 },
      },
      {
        type: "MOVE_CROSS_SECTION_POINT",
        pointId: "cross-new",
        radiusScale: 1.2,
      },
      { type: "DELETE_CROSS_SECTION_POINT", pointId: "cross-new" },
      { type: "DELETE_BODY_PROFILE_POINT", pointId: "profile-new" },
      {
        type: "MOVE_BODY_PROFILE_POINT",
        pointId: "profile-middle",
        scale: 67,
      },
      { type: "RESET_BODY_PROFILE" },
      {
        type: "MOVE_CROSS_SECTION_POINT",
        pointId: "cross-1",
        radiusScale: 0.7,
      },
      { type: "RESET_CROSS_SECTION" },
    ] as const;
    for (const command of commands)
      history = reduceEditorHistory(history, command);
    const finished = history.present;
    expect(history.past).toHaveLength(commands.length);
    commands.forEach(() => {
      history = reduceEditorHistory(history, { type: "UNDO" });
    });
    expect(history.present).toEqual(original);
    commands.forEach(() => {
      history = reduceEditorHistory(history, { type: "REDO" });
    });
    expect(history.present).toEqual(finished);
  });
});

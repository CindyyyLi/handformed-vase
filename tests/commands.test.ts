import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand, ringWeight } from "@/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "@/editor/history";
import { describe, expect, it } from "vitest";

describe("editing commands", () => {
  it("keeps every Wheel band rotationally symmetrical", () => {
    const base = createDefaultVaseDesign();
    const wheel = applyDesignCommand(base, {
      type: "SET_RING_RADII",
      ringIndex: 4,
      radiusX: 62,
      radiusY: 31,
      falloff: 0.5,
    });
    expect(wheel.rings.every((ring) => ring.radiusX === ring.radiusY)).toBe(
      true,
    );
    expect(wheel.crossSection).toBe("round");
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

  it("supports Round, Oval, and Square Freeform starts", () => {
    const freeform = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    const oval = applyDesignCommand(freeform, {
      type: "SET_CROSS_SECTION",
      crossSection: "oval",
    });
    const square = applyDesignCommand(oval, {
      type: "SET_CROSS_SECTION",
      crossSection: "square",
    });
    const rounded = applyDesignCommand(square, {
      type: "SET_CORNER_RADIUS",
      cornerRadius: 14,
    });
    expect(freeform.crossSection).toBe("round");
    expect(oval.crossSection).toBe("oval");
    expect(oval.rings[4].radiusX).not.toBe(oval.rings[4].radiusY);
    expect(rounded.crossSection).toBe("square");
    expect(rounded.cornerRadius).toBe(14);
  });

  it("applies smooth Band falloff and independent Freeform axes", () => {
    let design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    const original = design;
    design = applyDesignCommand(design, {
      type: "SET_RING_RADII",
      ringIndex: 4,
      radiusX: 66,
      radiusY: 44,
      falloff: 0.75,
    });
    expect(design.rings[4].radiusX).toBe(66);
    expect(design.rings[4].radiusY).toBe(44);
    expect(design.rings[3].radiusX).not.toBe(original.rings[3].radiusX);
    expect(design.rings[0].radiusX).toBe(original.rings[0].radiusX);
    expect(ringWeight(3, 4, 0.75)).toBeGreaterThan(0);
    expect(ringWeight(0, 4, 0.75)).toBe(0);
  });

  it("stores local point deformation with vertical and angular falloff", () => {
    const freeform = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    const sculpted = applyDesignCommand(freeform, {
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
    expect(sculpted.rings[4].localOffsets[8].radialOffset).toBe(0);
  });

  it("applies transforms, surface, finish, and color parametrically", () => {
    let design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    design = applyDesignCommand(design, {
      type: "SET_TWIST",
      amount: 72,
      influence: "top",
    });
    design = applyDesignCommand(design, {
      type: "SET_LEAN",
      amount: 18,
      direction: 45,
    });
    design = applyDesignCommand(design, { type: "SET_TAPER", amount: -0.2 });
    design = applyDesignCommand(design, {
      type: "SET_GEOMETRY_STYLE",
      style: "faceted",
    });
    design = applyDesignCommand(design, {
      type: "SET_SURFACE",
      surface: {
        pattern: "wideRibs",
        frequency: 9,
        depth: 5,
        direction: "spiral",
      },
    });
    design = applyDesignCommand(design, {
      type: "SET_RIM_STYLE",
      rimStyle: "flared",
    });
    design = applyDesignCommand(design, {
      type: "SET_BASE_STYLE",
      baseStyle: "footed",
    });
    design = applyDesignCommand(design, {
      type: "SET_COLOR",
      color: "iceBlue",
    });
    expect(design.twist).toEqual({ amount: 72, influence: "top" });
    expect(design.lean).toEqual({ amount: 18, direction: 45 });
    expect(design.taper.amount).toBe(-0.2);
    expect(design.geometryStyle).toBe("faceted");
    expect(design.surface).toEqual({
      pattern: "wideRibs",
      frequency: 9,
      depth: 2.4,
      direction: "spiral",
    });
    expect(design.rimStyle).toBe("flared");
    expect(design.baseStyle).toBe("footed");
    expect(design.color).toBe("iceBlue");
  });

  it("gives newly selected printable patterns a visible safe depth", () => {
    const patterned = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_SURFACE",
      surface: { pattern: "fineRibs" },
    });
    expect(patterned.surface.frequency).toBe(22);
    expect(patterned.surface.depth).toBe(1.2);
  });
});

describe("undo and redo", () => {
  it("undoes and redoes every new serializable edit type", () => {
    const original = createDefaultVaseDesign();
    let history: EditorHistory = { present: original, past: [], future: [] };
    const commands = [
      { type: "SET_MODE", mode: "freeform" },
      { type: "SET_CROSS_SECTION", crossSection: "square" },
      { type: "SET_CORNER_RADIUS", cornerRadius: 16 },
      { type: "SET_RING_RADII", ringIndex: 4, radiusX: 61, falloff: 0.4 },
      {
        type: "APPLY_LOCAL_OFFSET",
        ringIndex: 4,
        sectorIndex: 2,
        radialDelta: 3,
      },
      { type: "SET_TWIST", amount: 55, influence: "middle" },
      { type: "SET_LEAN", amount: 12, direction: -30 },
      { type: "SET_TAPER", amount: 0.16 },
      { type: "SET_GEOMETRY_STYLE", style: "lowPoly" },
      { type: "SET_SURFACE", surface: { pattern: "waves", depth: 1.4 } },
      { type: "SET_RIM_STYLE", rimStyle: "wavy" },
      { type: "SET_BASE_STYLE", baseStyle: "rounded" },
      { type: "SET_COLOR", color: "softLavender" },
    ] as const;
    for (const command of commands)
      history = reduceEditorHistory(history, command);
    const finished = history.present;
    expect(history.past).toHaveLength(commands.length);
    for (let index = 0; index < commands.length; index += 1) {
      history = reduceEditorHistory(history, { type: "UNDO" });
    }
    expect(history.present).toEqual(original);
    for (let index = 0; index < commands.length; index += 1) {
      history = reduceEditorHistory(history, { type: "REDO" });
    }
    expect(history.present).toEqual(finished);
  });
});

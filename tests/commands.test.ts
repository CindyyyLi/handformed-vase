import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "@/editor/history";
import { describe, expect, it } from "vitest";

describe("editing commands", () => {
  it("updates dimensions, cross-section, ring radii, and twist", () => {
    let design = createDefaultVaseDesign();
    design = applyDesignCommand(design, {
      type: "SET_DIMENSIONS",
      dimensions: { height: 250, wallThickness: 3.2 },
    });
    design = applyDesignCommand(design, {
      type: "SET_CROSS_SECTION",
      crossSection: "roundedSquare",
    });
    design = applyDesignCommand(design, {
      type: "SET_RING_RADII",
      ringIndex: 4,
      radiusX: 60,
      falloff: 0.5,
    });
    design = applyDesignCommand(design, { type: "SET_TWIST", twist: 48 });

    expect(design.height).toBe(250);
    expect(design.wallThickness).toBe(3.2);
    expect(design.crossSection).toBe("roundedSquare");
    expect(design.rings[4].radiusX).toBe(60);
    expect(design.rings[4].radiusY).toBe(60);
    expect(design.rings[3].radiusX).not.toBe(
      createDefaultVaseDesign().rings[3].radiusX,
    );
    expect(design.twist).toBe(48);
  });

  it("keeps wheel mode symmetric and permits freeform axes", () => {
    const base = createDefaultVaseDesign();
    const wheel = applyDesignCommand(base, {
      type: "SET_RING_RADII",
      ringIndex: 4,
      radiusX: 62,
      falloff: 0,
    });
    expect(wheel.rings[4].radiusX).toBe(wheel.rings[4].radiusY);

    const freeform = applyDesignCommand(
      applyDesignCommand(base, { type: "SET_MODE", mode: "freeform" }),
      {
        type: "SET_RING_RADII",
        ringIndex: 4,
        radiusX: 62,
        radiusY: 47,
        falloff: 0,
      },
    );
    expect(freeform.rings[4].radiusX).toBe(62);
    expect(freeform.rings[4].radiusY).toBe(47);
  });

  it("supports center, roundness, mode, and reset commands", () => {
    const original = createDefaultVaseDesign();
    let design = applyDesignCommand(original, {
      type: "SET_MODE",
      mode: "freeform",
    });
    design = applyDesignCommand(design, {
      type: "SET_RING_CENTER",
      ringIndex: 4,
      centerX: 8,
      centerY: -3,
      falloff: 0,
    });
    design = applyDesignCommand(design, {
      type: "SET_ROUNDNESS",
      roundness: 0.25,
    });
    expect(design.rings[4].centerX).toBe(8);
    expect(design.rings[4].centerY).toBe(-3);
    expect(design.crossSectionRoundness).toBe(0.25);
    expect(applyDesignCommand(design, { type: "RESET_DESIGN" })).toEqual(
      original,
    );
  });
});

describe("undo and redo", () => {
  it("restores shape, dimension, ring, and twist edits", () => {
    const original = createDefaultVaseDesign();
    let history: EditorHistory = { present: original, past: [], future: [] };
    history = reduceEditorHistory(history, {
      type: "SET_DIMENSIONS",
      dimensions: { height: 250 },
    });
    history = reduceEditorHistory(history, { type: "SET_TWIST", twist: 90 });
    expect(history.present.twist).toBe(90);

    history = reduceEditorHistory(history, { type: "UNDO" });
    expect(history.present.twist).toBe(0);
    expect(history.present.height).toBe(250);
    history = reduceEditorHistory(history, { type: "UNDO" });
    expect(history.present).toEqual(original);
    history = reduceEditorHistory(history, { type: "REDO" });
    expect(history.present.height).toBe(250);
  });
});

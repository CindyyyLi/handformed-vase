import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { validatePrint } from "@/validation/print-validation";
import { describe, expect, it } from "vitest";

describe("print validation", () => {
  it("marks the default vase Print Ready", () => {
    const design = createDefaultVaseDesign();
    expect(validatePrint(design, generateVaseMesh(design)).status).toBe(
      "Print Ready",
    );
  });

  it("checks wall, base, opening, dimensions, and invalid radii", () => {
    const design = createDefaultVaseDesign();
    design.wallThickness = 2;
    design.baseThickness = 2;
    design.height = 280;
    design.rings = design.rings.map((ring, index) =>
      index === design.rings.length - 1
        ? { ...ring, radiusX: -2, radiusY: -2 }
        : ring,
    );
    const result = validatePrint(design);
    expect(result.status).toBe("Cannot Apply");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining([
        "wall-thin",
        "base-thin",
        "too-large",
        "opening-narrow",
        "invalid-radius",
      ]),
    );
  });

  it("warns about abrupt profiles and unstable bases", () => {
    const design = createDefaultVaseDesign();
    design.rings[0] = { ...design.rings[0], radiusX: 25, radiusY: 25 };
    design.rings[1] = { ...design.rings[1], radiusX: 54, radiusY: 54 };
    const result = validatePrint(design);
    expect(result.status).toBe("Warning — Adjusted for Printing");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(["abrupt-profile", "unstable-base"]),
    );
  });

  it("checks excessive local indentation and sharp Square corners", () => {
    let design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    design = applyDesignCommand(design, {
      type: "SET_CROSS_SECTION",
      crossSection: "square",
    });
    design.cornerRadius = 3;
    design.rings[4].localOffsets[0].radialOffset = -10;
    const result = validatePrint(design);
    expect(result.status).toBe("Warning — Adjusted for Printing");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(["local-indentation", "corner-sharp"]),
    );
  });

  it("limits pattern depth and excessive lean", () => {
    const design = createDefaultVaseDesign();
    design.surface = {
      pattern: "waves",
      frequency: 8,
      depth: 3.5,
      direction: "horizontal",
    };
    design.lean = { amount: 35, direction: 0 };
    const result = validatePrint(design);
    expect(result.status).toBe("Cannot Apply");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(["pattern-deep", "excessive-lean"]),
    );
  });

  it("rejects invalid mesh values and mesh dimensions", () => {
    const design = createDefaultVaseDesign();
    const mesh = generateVaseMesh(design, {
      radialSegments: 16,
      heightSegments: 8,
    });
    mesh.positions[0] = Number.NaN;
    mesh.bounds.max[0] = 400;
    const result = validatePrint(design, mesh);
    expect(result.status).toBe("Cannot Apply");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(["invalid-mesh", "mesh-too-large"]),
    );
  });
});

import { createDefaultVaseDesign } from "@/domain/default-vase";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { validatePrint } from "@/validation/print-validation";
import { describe, expect, it } from "vitest";

describe("print validation", () => {
  it("marks the default vase print ready", () => {
    const design = createDefaultVaseDesign();
    expect(validatePrint(design, generateVaseMesh(design)).status).toBe(
      "Print Ready",
    );
  });

  it("checks wall, base, opening, size, and narrow rings", () => {
    const design = createDefaultVaseDesign();
    design.wallThickness = 2;
    design.baseThickness = 2;
    design.height = 280;
    design.rings = design.rings.map((ring, index) =>
      index === design.rings.length - 1
        ? { ...ring, radiusX: 5, radiusY: 5 }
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
        "ring-narrow",
      ]),
    );
  });

  it("warns about abrupt profiles and unstable bases", () => {
    const design = createDefaultVaseDesign();
    design.rings[0] = { ...design.rings[0], radiusX: 25, radiusY: 25 };
    design.rings[1] = { ...design.rings[1], radiusX: 54, radiusY: 54 };
    const result = validatePrint(design);
    expect(result.status).toBe("Adjusted or Warning");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(["abrupt-profile", "unstable-base"]),
    );
  });
});

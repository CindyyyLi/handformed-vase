import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { validatePrint } from "@/validation/print-validation";
import { describe, expect, it } from "vitest";

describe("Phase 3 print validation", () => {
  it("marks the uniform default vase Print Ready", () => {
    const design = createDefaultVaseDesign();
    expect(validatePrint(design, generateVaseMesh(design)).status).toBe(
      "Print Ready",
    );
  });

  it("checks wall, base, opening, dimensions, and invalid saved lattice data", () => {
    const design = createDefaultVaseDesign();
    design.wallThickness = 2;
    design.baseThickness = 2;
    design.height = 280;
    design.bodyProfile[2] = { ...design.bodyProfile[2], scale: 10 };
    design.rings[8] = { ...design.rings[8], radiusX: -2, radiusY: -2 };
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

  it("detects invalid ordering, duplicate heights, nearby jumps, and narrow scales", () => {
    const design = createDefaultVaseDesign();
    design.bodyProfile = [
      { id: "a", normalizedHeight: 0, scale: 25 },
      { id: "b", normalizedHeight: 0.1, scale: 55 },
      { id: "c", normalizedHeight: 0.1, scale: 8 },
      { id: "d", normalizedHeight: 1, scale: 50 },
    ];
    const result = validatePrint(design);
    expect(result.status).toBe("Cannot Apply");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining([
        "duplicate-profile-height",
        "abrupt-profile",
        "body-scale-narrow",
        "unstable-base",
      ]),
    );
  });

  it("checks custom ordering, center crossing, concavity, and inner-wall offset", () => {
    let design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    design = applyDesignCommand(design, {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "custom",
    });
    design.customCrossSection[0] = {
      ...design.customCrossSection[0],
      radiusScale: 0.05,
    };
    design.customCrossSection[2] = {
      ...design.customCrossSection[2],
      angle: design.customCrossSection[1].angle,
      radiusScale: 1.6,
    };
    const result = validatePrint(design);
    expect(result.status).toBe("Cannot Apply");
    expect(result.messages.map((entry) => entry.code)).toEqual(
      expect.arrayContaining([
        "cross-section-order",
        "cross-section-concavity",
        "invalid-inner-wall-offset",
      ]),
    );
  });

  it("checks excessive local indentation and sharp Square corners", () => {
    let design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    design = applyDesignCommand(design, {
      type: "SET_CROSS_SECTION_PRESET",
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

  it("rejects non-finite mesh values and excessive mesh dimensions", () => {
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

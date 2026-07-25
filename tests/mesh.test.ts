import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import {
  generateVaseMesh,
  getCrossSectionPoints,
  sampleLocalOffset,
  sampleProfile,
  sampleSurfaceOffset,
  transformInfluence,
} from "@/geometry/vase-mesh";
import { describe, expect, it } from "vitest";

function freeform() {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

describe("parametric mesh generation", () => {
  it.each(["round", "oval", "square"] as const)(
    "generates a finite %s vase",
    (crossSection) => {
      const design = applyDesignCommand(freeform(), {
        type: "SET_CROSS_SECTION",
        crossSection,
      });
      const mesh = generateVaseMesh(design, {
        radialSegments: 32,
        heightSegments: 20,
      });
      expect(mesh.positions.length).toBeGreaterThan(0);
      expect(mesh.indices.length).toBeGreaterThan(0);
      expect([...mesh.positions, ...mesh.normals]).toSatisfy(
        (values: number[]) => values.every(Number.isFinite),
      );
    },
  );

  it("uses distinct Round, Oval, and Square profiles", () => {
    const round = freeform();
    const oval = applyDesignCommand(round, {
      type: "SET_CROSS_SECTION",
      crossSection: "oval",
    });
    const square = applyDesignCommand(round, {
      type: "SET_CROSS_SECTION",
      crossSection: "square",
    });
    expect(getCrossSectionPoints(round, 0.5, 16)).not.toEqual(
      getCrossSectionPoints(oval, 0.5, 16),
    );
    expect(getCrossSectionPoints(round, 0.5, 16)).not.toEqual(
      getCrossSectionPoints(square, 0.5, 16),
    );
  });

  it("changes Square geometry when Corner Radius changes", () => {
    const square = applyDesignCommand(freeform(), {
      type: "SET_CROSS_SECTION",
      crossSection: "square",
    });
    const sharp = applyDesignCommand(square, {
      type: "SET_CORNER_RADIUS",
      cornerRadius: 4,
    });
    const round = applyDesignCommand(square, {
      type: "SET_CORNER_RADIUS",
      cornerRadius: 20,
    });
    expect(getCrossSectionPoints(sharp, 0.5, 32)).not.toEqual(
      getCrossSectionPoints(round, 0.5, 32),
    );
  });

  it("interpolates ring-local angular offsets smoothly", () => {
    const sculpted = applyDesignCommand(freeform(), {
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: 4,
      sectorIndex: 0,
      radialDelta: 6,
      verticalFalloff: 0,
      angularFalloff: 0.5,
    });
    expect(sampleLocalOffset(sculpted, 0.5, 0)).toBeCloseTo(6);
    expect(sampleLocalOffset(sculpted, 0.5, Math.PI / 16)).toBeGreaterThan(0);
    expect(sampleLocalOffset(sculpted, 0.5, Math.PI)).toBe(0);
    expect(getCrossSectionPoints(sculpted, 0.5, 32)).not.toEqual(
      getCrossSectionPoints(freeform(), 0.5, 32),
    );
  });

  it("applies Whole, Top, and Middle twist influences", () => {
    expect(transformInfluence(0.25, "whole")).toBeCloseTo(0.25);
    expect(transformInfluence(0.25, "top")).toBe(0);
    expect(transformInfluence(0.5, "middle")).toBeCloseTo(1);
    const base = applyDesignCommand(
      applyDesignCommand(freeform(), {
        type: "SET_CROSS_SECTION",
        crossSection: "oval",
      }),
      { type: "SET_TWIST", amount: 90, influence: "top" },
    );
    expect(sampleProfile(base, 0.25).rotation).toBeCloseTo(0);
    expect(sampleProfile(base, 1).rotation).toBeCloseTo(90);
  });

  it("leans from a centered base and tapers only toward the top", () => {
    let design = freeform();
    design = applyDesignCommand(design, {
      type: "SET_LEAN",
      amount: 20,
      direction: 0,
    });
    design = applyDesignCommand(design, { type: "SET_TAPER", amount: -0.25 });
    const bottom = sampleProfile(design, 0);
    const top = sampleProfile(design, 1);
    expect(bottom.centerX).toBe(0);
    expect(top.centerX).toBeCloseTo(20);
    expect(top.radiusX).toBeCloseTo(design.rings.at(-1)!.radiusX * 0.75);
    expect(bottom.radiusX).toBeCloseTo(design.rings[0].radiusX);
  });

  it("uses actual Smooth, Faceted, and Low-poly geometry resolutions", () => {
    const smooth = generateVaseMesh(createDefaultVaseDesign());
    const facetedDesign = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_GEOMETRY_STYLE",
      style: "faceted",
    });
    const lowDesign = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_GEOMETRY_STYLE",
      style: "lowPoly",
    });
    const faceted = generateVaseMesh(facetedDesign);
    const low = generateVaseMesh(lowDesign);
    expect(smooth.radialSegments).toBe(96);
    expect(faceted.radialSegments).toBe(40);
    expect(low.radialSegments).toBe(16);
    expect(smooth.positions.length).toBeGreaterThan(faceted.positions.length);
    expect(faceted.positions.length).toBeGreaterThan(low.positions.length);
  });

  it.each(["wideRibs", "fineRibs", "waves"] as const)(
    "builds %s into printable geometry",
    (pattern) => {
      const patterned = applyDesignCommand(createDefaultVaseDesign(), {
        type: "SET_SURFACE",
        surface: { pattern, frequency: 8, depth: 1.8, direction: "spiral" },
      });
      expect(sampleSurfaceOffset(patterned, 0.4, 0.3)).toBeGreaterThanOrEqual(
        0,
      );
      expect(generateVaseMesh(patterned).positions).not.toEqual(
        generateVaseMesh(createDefaultVaseDesign()).positions,
      );
    },
  );

  it.each(["straight", "flared", "wavy", "folded"] as const)(
    "keeps the %s rim connected to inner and outer walls",
    (rimStyle) => {
      const design = applyDesignCommand(createDefaultVaseDesign(), {
        type: "SET_RIM_STYLE",
        rimStyle,
      });
      const mesh = generateVaseMesh(design, {
        radialSegments: 24,
        heightSegments: 12,
      });
      expect(mesh.sections.rimTriangles).toBe(48);
      expect(
        mesh.indices.every((index) => index < mesh.positions.length / 3),
      ).toBe(true);
    },
  );

  it.each(["flat", "rounded", "footed"] as const)(
    "keeps the %s base closed with a flat contact plane",
    (baseStyle) => {
      const design = applyDesignCommand(createDefaultVaseDesign(), {
        type: "SET_BASE_STYLE",
        baseStyle,
      });
      const mesh = generateVaseMesh(design, {
        radialSegments: 24,
        heightSegments: 12,
      });
      expect(mesh.sections.baseTriangles).toBe(48);
      expect(mesh.bounds.min[1]).toBe(0);
    },
  );

  it("includes outer and inner walls, a closed rim, and a closed base", () => {
    const mesh = generateVaseMesh(createDefaultVaseDesign(), {
      radialSegments: 24,
      heightSegments: 12,
    });
    expect(mesh.sections.outerWallTriangles).toBe(24 * 12 * 2);
    expect(mesh.sections.innerWallTriangles).toBe(24 * 12 * 2);
    expect(mesh.sections.rimTriangles).toBe(48);
    expect(mesh.sections.baseTriangles).toBe(48);
  });

  it("is deterministic for the same design and resolution", () => {
    const design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_SURFACE",
      surface: { pattern: "waves", frequency: 7, depth: 1.2 },
    });
    const options = { radialSegments: 24, heightSegments: 16 };
    expect(generateVaseMesh(design, options)).toEqual(
      generateVaseMesh(design, options),
    );
  });
});

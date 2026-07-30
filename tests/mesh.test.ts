import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  sampleBodyProfileScale,
  sampleCustomCrossSectionRadius,
} from "@/domain/parametric-curves";
import { applyDesignCommand } from "@/editor/commands";
import {
  generateVaseMesh,
  getCrossSectionPoints,
  getViewSilhouetteSample,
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

function preset(
  crossSection: "round" | "oval" | "square" | "triangle" | "custom",
) {
  return applyDesignCommand(freeform(), {
    type: "SET_CROSS_SECTION_PRESET",
    crossSection,
  });
}

describe("continuous parametric mesh generation", () => {
  it.each(["round", "oval", "square", "triangle", "custom"] as const)(
    "generates a finite closed %s vase",
    (crossSection) => {
      const mesh = generateVaseMesh(preset(crossSection), {
        radialSegments: 32,
        heightSegments: 20,
      });
      expect(mesh.positions.length).toBeGreaterThan(0);
      expect(mesh.indices.length).toBeGreaterThan(0);
      expect([...mesh.positions, ...mesh.normals]).toSatisfy(
        (values: number[]) => values.every(Number.isFinite),
      );
      expect(mesh.sections.rimTriangles).toBe(64);
      expect(mesh.sections.baseTriangles).toBe(64);
    },
  );

  it.each([0, 45, 90, 180, 359])(
    "maps the current visible silhouette to a persistent object-space direction at %d°",
    (degrees) => {
      let design = applyDesignCommand(freeform(), {
        type: "SET_PROFILE_SYMMETRY",
        symmetry: "independent",
      });
      const azimuth = (degrees * Math.PI) / 180;
      const leftBefore = getViewSilhouetteSample(design, 0.5, azimuth, "left");
      const rightBefore = getViewSilhouetteSample(
        design,
        0.5,
        azimuth,
        "right",
      );
      design = applyDesignCommand(design, {
        type: "MOVE_BODY_PROFILE_POINT",
        side: "left",
        directionAngle: leftBefore.angle,
        pointId: "profile-middle",
        scale: 70,
      });
      const leftAfter = getViewSilhouetteSample(design, 0.5, azimuth, "left");
      const rightAfter = getViewSilhouetteSample(design, 0.5, azimuth, "right");
      expect(leftAfter.screenDistance).toBeLessThan(
        leftBefore.screenDistance - 10,
      );
      expect(rightAfter.screenDistance).toBeCloseTo(
        rightBefore.screenDistance,
        4,
      );
      expect(
        getViewSilhouetteSample(design, 0.5, azimuth + Math.PI, "right")
          .screenDistance,
      ).toBeGreaterThan(60);
    },
  );

  it("starts every new design with equal top, middle, and bottom scales", () => {
    const design = createDefaultVaseDesign();
    const bottom = sampleProfile(design, 0);
    const middle = sampleProfile(design, 0.5);
    const top = sampleProfile(design, 1);
    expect(bottom.radiusX).toBe(middle.radiusX);
    expect(middle.radiusX).toBe(top.radiusX);
    expect(bottom.radiusY).toBe(middle.radiusY);
    expect(middle.radiusY).toBe(top.radiusY);
  });

  it("keeps Freeform Round, Oval, and Square as uniform extrusions", () => {
    for (const crossSection of [
      "round",
      "oval",
      "square",
      "triangle",
    ] as const) {
      const design = preset(crossSection);
      const bottom = getCrossSectionPoints(design, 0.15, 64);
      const top = getCrossSectionPoints(design, 0.75, 64);
      expect(bottom.map((point) => [point.x, point.z])).toEqual(
        top.map((point) => [point.x, point.z]),
      );
    }
  });

  it("uses distinct Round, Oval, Square, Triangle, and custom profiles", () => {
    const sections = (
      ["round", "oval", "square", "triangle", "custom"] as const
    ).map((crossSection) => {
      let design = preset(crossSection);
      if (crossSection === "custom") {
        design = applyDesignCommand(design, {
          type: "MOVE_CROSS_SECTION_POINT",
          pointId: "cross-1",
          radiusScale: 1.3,
        });
      }
      return getCrossSectionPoints(design, 0.5, 32);
    });
    expect(sections[0]).not.toEqual(sections[1]);
    expect(sections[0]).not.toEqual(sections[2]);
    expect(sections[0]).not.toEqual(sections[3]);
    expect(sections[0]).not.toEqual(sections[4]);
  });

  it("changes Square geometry when Corner Radius changes", () => {
    const square = preset("square");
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

  it("samples the custom polar curve smoothly, closed, and without overshoot", () => {
    let design = preset("custom");
    design = applyDesignCommand(design, {
      type: "MOVE_CROSS_SECTION_POINT",
      pointId: "cross-1",
      radiusScale: 0.58,
    });
    const points = getCrossSectionPoints(design, 0.5, 128);
    expect(points[0].x).toBeCloseTo(points.at(-1)!.x);
    expect(points[0].y).toBeCloseTo(points.at(-1)!.y);
    expect(points[0].z).toBeCloseTo(points.at(-1)!.z);
    const controls = design.customCrossSection.map(
      (point) => point.radiusScale,
    );
    for (let index = 0; index < 256; index += 1) {
      const radius = sampleCustomCrossSectionRadius(
        design.customCrossSection,
        (index / 256) * Math.PI * 2,
      );
      expect(radius).toBeGreaterThanOrEqual(Math.min(...controls));
      expect(radius).toBeLessThanOrEqual(Math.max(...controls));
    }
  });

  it("applies the same custom section throughout height and twists it parametrically", () => {
    let design = preset("custom");
    design = applyDesignCommand(design, {
      type: "MOVE_CROSS_SECTION_POINT",
      pointId: "cross-1",
      radiusScale: 1.35,
    });
    expect(getCrossSectionPoints(design, 0.2, 64)).toEqual(
      getCrossSectionPoints(design, 0.8, 64).map((point) => ({
        ...point,
        y: design.height * 0.2,
      })),
    );
    const twisted = applyDesignCommand(design, {
      type: "SET_TWIST",
      amount: 90,
      influence: "whole",
    });
    const bottom = getCrossSectionPoints(twisted, 0, 64)[0];
    const top = getCrossSectionPoints(twisted, 1, 64)[0];
    expect(bottom.x).toBeGreaterThan(0);
    expect(Math.abs(top.x)).toBeLessThan(0.001);
    expect(top.z).toBeGreaterThan(0);
  });

  it("uses shape-preserving smooth Body Profile interpolation", () => {
    let design = createDefaultVaseDesign();
    design = applyDesignCommand(design, {
      type: "MOVE_BODY_PROFILE_POINT",
      pointId: "profile-middle",
      scale: 72,
    });
    const samples = Array.from({ length: 101 }, (_, index) =>
      sampleBodyProfileScale(design.bodyProfile, index / 100),
    );
    expect(samples.every((scale) => Number.isFinite(scale) && scale > 0)).toBe(
      true,
    );
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...samples)).toBeLessThanOrEqual(72);
    expect(samples[25]).toBeGreaterThan(50);
    expect(samples[75]).toBeGreaterThan(50);
  });

  it("adds an arbitrary profile point that changes continuous render samples", () => {
    let design = createDefaultVaseDesign();
    design = applyDesignCommand(design, {
      type: "ADD_BODY_PROFILE_POINT",
      point: { id: "profile-new", normalizedHeight: 0.31, scale: 65 },
    });
    expect(sampleProfile(design, 0.31).radiusX).toBeCloseTo(65);
    expect(sampleProfile(design, 0.25).radiusX).toBeGreaterThan(50);
    expect(sampleProfile(design, 0.4).radiusX).toBeGreaterThan(50);
  });

  it("interpolates retained ring-local offsets smoothly", () => {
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
  });

  it("uses substantially more render rings than editable profile points", () => {
    const design = createDefaultVaseDesign();
    const preview = generateVaseMesh(design, { quality: "preview" });
    const exported = generateVaseMesh(design, { quality: "export" });
    expect(design.bodyProfile).toHaveLength(3);
    expect(preview.radialSegments).toBe(96);
    expect(preview.heightSegments).toBe(72);
    expect(exported.radialSegments).toBe(144);
    expect(exported.heightSegments).toBe(120);
    expect(exported.heightSegments).toBeGreaterThan(
      design.bodyProfile.length * 30,
    );
    expect(exported.positions.length).toBeGreaterThan(preview.positions.length);
  });

  it("keeps intentional Faceted and Low-poly resolutions lower than Smooth", () => {
    const smooth = generateVaseMesh(createDefaultVaseDesign());
    const faceted = generateVaseMesh(
      applyDesignCommand(createDefaultVaseDesign(), {
        type: "SET_GEOMETRY_STYLE",
        style: "faceted",
      }),
    );
    const low = generateVaseMesh(
      applyDesignCommand(createDefaultVaseDesign(), {
        type: "SET_GEOMETRY_STYLE",
        style: "lowPoly",
      }),
    );
    expect(smooth.radialSegments).toBeGreaterThan(faceted.radialSegments);
    expect(faceted.radialSegments).toBeGreaterThan(low.radialSegments);
  });

  it("builds transforms and surface patterns into deterministic printable geometry", () => {
    expect(transformInfluence(0.25, "whole")).toBeCloseTo(0.25);
    expect(transformInfluence(0.25, "top")).toBe(0);
    expect(transformInfluence(0.5, "middle")).toBeCloseTo(1);
    let design = preset("custom");
    design = applyDesignCommand(design, {
      type: "SET_SURFACE",
      surface: {
        pattern: "waves",
        frequency: 7,
        depth: 1.2,
        direction: "spiral",
      },
    });
    design = applyDesignCommand(design, {
      type: "SET_LEAN",
      amount: 12,
      direction: 20,
    });
    expect(sampleSurfaceOffset(design, 0.4, 0.3)).toBeGreaterThanOrEqual(0);
    const options = { radialSegments: 24, heightSegments: 16 };
    expect(generateVaseMesh(design, options)).toEqual(
      generateVaseMesh(design, options),
    );
  });

  it.each(["round", "oval", "square", "triangle", "custom"] as const)(
    "applies independent side profiles smoothly to %s sections before transforms",
    (crossSection) => {
      let design = preset(crossSection);
      design = applyDesignCommand(design, {
        type: "SET_PROFILE_SYMMETRY",
        symmetry: "independent",
      });
      design = applyDesignCommand(design, {
        type: "MOVE_BODY_PROFILE_POINT",
        side: "left",
        pointId: "profile-middle",
        scale: 70,
      });
      const points = getCrossSectionPoints(design, 0.5, 64);
      const right = points[0];
      const left = points[32];
      const frontSeam = points[16];
      const backSeam = points[48];
      expect(Math.abs(left.x)).toBeGreaterThan(Math.abs(right.x));
      expect(Math.abs(frontSeam.x)).toBeLessThan(0.01);
      expect(Math.abs(backSeam.x)).toBeLessThan(0.01);
      expect(points[0].x).toBeCloseTo(points.at(-1)!.x);
      expect(points[0].z).toBeCloseTo(points.at(-1)!.z);
    },
  );

  it("produces measurably distinct Subtle, Defined, and Bold relief", () => {
    const offsets = (["subtle", "defined", "bold"] as const).map(
      (intensity) => {
        const design = applyDesignCommand(freeform(), {
          type: "SET_SURFACE",
          surface: {
            pattern: "wideRibs",
            depth: 1.8,
            frequency: 8,
            direction: "vertical",
            intensity,
          },
        });
        return sampleSurfaceOffset(design, 0.5, 0);
      },
    );
    expect(offsets[0]).toBeGreaterThan(0.5);
    expect(offsets[1]).toBeGreaterThan(offsets[0] * 1.5);
    expect(offsets[2]).toBeGreaterThan(offsets[1] * 1.5);
  });
});

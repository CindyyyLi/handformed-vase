import { createDefaultVaseDesign } from "@/domain/default-vase";
import { generateVaseMesh, getCrossSectionPoints } from "@/geometry/vase-mesh";
import { describe, expect, it } from "vitest";

describe("parametric mesh generation", () => {
  it.each(["round", "oval", "roundedSquare"] as const)(
    "generates a finite %s vase",
    (crossSection) => {
      const design = createDefaultVaseDesign();
      design.crossSection = crossSection;
      if (crossSection === "oval") {
        design.mode = "freeform";
        design.rings = design.rings.map((ring) => ({
          ...ring,
          radiusY: ring.radiusX * 0.72,
        }));
      }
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

  it("uses distinct round, oval, and rounded-square profiles", () => {
    const round = createDefaultVaseDesign();
    const oval = createDefaultVaseDesign();
    oval.mode = "freeform";
    oval.crossSection = "oval";
    oval.rings = oval.rings.map((ring) => ({
      ...ring,
      radiusY: ring.radiusX * 0.65,
    }));
    const square = createDefaultVaseDesign();
    square.crossSection = "roundedSquare";

    expect(getCrossSectionPoints(round, 0.5, 16)).not.toEqual(
      getCrossSectionPoints(oval, 0.5, 16),
    );
    expect(getCrossSectionPoints(round, 0.5, 16)).not.toEqual(
      getCrossSectionPoints(square, 0.5, 16),
    );
  });

  it("includes outer and inner walls, a closed rim, and a closed base", () => {
    const design = createDefaultVaseDesign();
    const mesh = generateVaseMesh(design, {
      radialSegments: 24,
      heightSegments: 12,
    });
    expect(mesh.sections.outerWallTriangles).toBe(24 * 12 * 2);
    expect(mesh.sections.innerWallTriangles).toBe(24 * 12 * 2);
    expect(mesh.sections.rimTriangles).toBe(48);
    expect(mesh.sections.baseTriangles).toBe(48);
    expect(mesh.bounds.min[1]).toBe(0);
    expect(mesh.bounds.max[1]).toBe(design.height);
    expect(mesh.positions).toContain(design.baseThickness);
  });

  it("responds to wall and base thickness changes", () => {
    const thin = createDefaultVaseDesign();
    const thick = createDefaultVaseDesign();
    thick.wallThickness = 5;
    thick.baseThickness = 8;
    const options = { radialSegments: 24, heightSegments: 12 };
    const thinMesh = generateVaseMesh(thin, options);
    const thickMesh = generateVaseMesh(thick, options);

    expect(thickMesh.positions).not.toEqual(thinMesh.positions);
    expect(thickMesh.positions).toContain(8);
    expect(thinMesh.positions).toContain(4);
  });

  it("is deterministic for the same design and resolution", () => {
    const design = createDefaultVaseDesign();
    const options = { radialSegments: 24, heightSegments: 16 };
    expect(generateVaseMesh(design, options)).toEqual(
      generateVaseMesh(design, options),
    );
  });
});

import { createDefaultVaseDesign } from "@/domain/default-vase";
import type { RimSculptPoint, VaseDesign } from "@/domain/vase-design";
import { applyDesignCommand, type DesignCommand } from "@/editor/commands";
import { reduceEditorHistory } from "@/editor/history";
import { meshToAsciiStl } from "@/export/stl";
import { generateVaseMesh, getCrossSectionPoints } from "@/geometry/vase-mesh";
import { sampleRimSculptOffset } from "@/geometry/rim-spine";
import { generateStlFromDesign } from "@/server/stl-generation";
import { validatePrint } from "@/validation/print-validation";
import { describe, expect, it } from "vitest";

function freeform(): VaseDesign {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

function point(
  id: string,
  angle: number,
  offset: RimSculptPoint["offset"],
): RimSculptPoint {
  return {
    id,
    angle,
    offset,
    angularFalloff: Math.PI / 4,
    verticalFalloff: 0.36,
  };
}

function addPoint(design: VaseDesign, sculptPoint: RimSculptPoint): VaseDesign {
  return applyDesignCommand(design, {
    type: "ADD_RIM_SCULPT_POINT",
    point: sculptPoint,
  });
}

function applyCommands(
  design: VaseDesign,
  commands: DesignCommand[],
): VaseDesign {
  return commands.reduce(applyDesignCommand, design);
}

describe("Version 5 local Rim Sculpt", () => {
  it("moves one rim region without moving the opposite side", () => {
    const design = addPoint(
      freeform(),
      point("rim-east", 0, { x: 10, y: 0, z: 0 }),
    );
    expect(sampleRimSculptOffset(design, 1, 0).x).toBeCloseTo(10);
    expect(sampleRimSculptOffset(design, 1, Math.PI).x).toBe(0);
  });

  it("creates a continuous non-planar rim with corresponding inner and outer lips", () => {
    const design = addPoint(
      freeform(),
      point("rim-high", Math.PI / 2, { x: 0, y: 12, z: 0 }),
    );
    const outer = getCrossSectionPoints(design, 1, 128);
    const inner = getCrossSectionPoints(design, 1, 128, design.wallThickness);
    expect(Math.max(...outer.map((entry) => entry.y))).toBeGreaterThan(
      Math.min(...outer.map((entry) => entry.y)) + 10,
    );
    outer.forEach((entry, index) => {
      expect(
        Math.hypot(
          entry.x - inner[index].x,
          entry.y - inner[index].y,
          entry.z - inner[index].z,
        ),
      ).toBeCloseTo(design.wallThickness, 4);
    });
    expect(
      Math.hypot(
        outer[0].x - outer.at(-1)!.x,
        outer[0].y - outer.at(-1)!.y,
        outer[0].z - outer.at(-1)!.z,
      ),
    ).toBeLessThan(0.000000001);
    expect(
      Math.hypot(
        inner[0].x - inner.at(-1)!.x,
        inner[0].y - inner.at(-1)!.y,
        inner[0].z - inner.at(-1)!.z,
      ),
    ).toBeLessThan(0.000000001);
  });

  it("supports multiple periodic controls across the 0°/360° seam", () => {
    let design = addPoint(
      freeform(),
      point("rim-seam", 0.02, { x: 7, y: 3, z: 0 }),
    );
    design = addPoint(
      design,
      point("rim-west", Math.PI, { x: -5, y: -4, z: 2 }),
    );
    expect(design.rim.sculptPoints).toHaveLength(2);
    const beforeSeam = sampleRimSculptOffset(design, 1, Math.PI * 2 - 0.01);
    const afterSeam = sampleRimSculptOffset(design, 1, 0.01);
    expect(beforeSeam.x).toBeCloseTo(afterSeam.x, 1);
    expect(beforeSeam.y).toBeCloseTo(afterSeam.y, 1);
  });

  it("deleting and resetting controls restores the expected contour", () => {
    const base = freeform();
    const edited = addPoint(base, point("rim-delete", 0, { x: 9, y: 5, z: 0 }));
    const deleted = applyDesignCommand(edited, {
      type: "DELETE_RIM_SCULPT_POINT",
      pointId: "rim-delete",
    });
    expect(deleted.rim.sculptPoints).toHaveLength(0);
    expect(getCrossSectionPoints(deleted, 1, 64)).toEqual(
      getCrossSectionPoints(base, 1, 64),
    );

    const reset = applyDesignCommand(edited, {
      type: "RESET_RIM_MODE",
      mode: "sculpt",
    });
    expect(reset.rim.sculptPoints).toHaveLength(0);

    const resetAll = applyDesignCommand(
      applyDesignCommand(edited, {
        type: "SET_RIM_INFLUENCE",
        influence: "wholeBody",
      }),
      { type: "RESET_ALL_RIM_CHANGES" },
    );
    expect(resetAll.rim).toEqual(createDefaultVaseDesign().rim);
  });

  it("combines Tilt, unlinked Resize, and Sculpt deterministically", () => {
    let design = applyDesignCommand(freeform(), {
      type: "SET_RIM_TILT",
      tilt: { x: 21, z: -13 },
    });
    design = applyDesignCommand(design, {
      type: "SET_RIM_RESIZE",
      scaleX: 1.3,
      scaleZ: 0.78,
      linked: false,
    });
    design = addPoint(
      design,
      point("rim-combined", Math.PI * 1.5, { x: -3, y: 9, z: 5 }),
    );
    const first = generateVaseMesh(design, {
      radialSegments: 48,
      heightSegments: 36,
    });
    const second = generateVaseMesh(design, {
      radialSegments: 48,
      heightSegments: 36,
    });
    expect(first.positions).toEqual(second.positions);
    expect(first.indices).toEqual(second.indices);
  });

  it("keeps Sculpt commands undoable and redoable", () => {
    const initial = freeform();
    const added = reduceEditorHistory(
      { present: initial, past: [], future: [] },
      {
        type: "ADD_RIM_SCULPT_POINT",
        point: point("rim-history", 0, { x: 0, y: 0, z: 0 }),
      },
    );
    const moved = reduceEditorHistory(added, {
      type: "MOVE_RIM_SCULPT_POINT",
      pointId: "rim-history",
      offset: { x: 8, y: 4, z: 2 },
    });
    expect(moved.past).toHaveLength(2);
    const undone = reduceEditorHistory(moved, { type: "UNDO" });
    expect(undone.present.rim.sculptPoints[0].offset).toEqual({
      x: 0,
      y: 0,
      z: 0,
    });
    const redone = reduceEditorHistory(undone, { type: "REDO" });
    expect(redone.present.rim.sculptPoints[0].offset).toEqual({
      x: 8,
      y: 4,
      z: 2,
    });
  });

  it("requires explicit Wheel conversion for asymmetric edits", () => {
    const wheel = createDefaultVaseDesign();
    const rejectedSculpt = addPoint(
      wheel,
      point("rim-wheel", 0, { x: 8, y: 0, z: 0 }),
    );
    const rejectedResize = applyDesignCommand(wheel, {
      type: "SET_RIM_RESIZE",
      scaleX: 1.2,
      scaleZ: 0.8,
      linked: false,
    });
    expect(rejectedSculpt).toBe(wheel);
    expect(rejectedResize).toBe(wheel);

    const converted = applyDesignCommand(wheel, {
      type: "SET_MODE",
      mode: "freeform",
    });
    expect(
      addPoint(converted, point("rim-free", 0, { x: 8, y: 0, z: 0 })).rim
        .sculptPoints,
    ).toHaveLength(1);
  });

  it("exports a watertight, non-degenerate STL shared by client and server", () => {
    let design = addPoint(
      freeform(),
      point("rim-print-a", 0, { x: 7, y: 5, z: 0 }),
    );
    design = addPoint(
      design,
      point("rim-print-b", (Math.PI * 2) / 3, { x: -3, y: -4, z: 5 }),
    );
    design = addPoint(
      design,
      point("rim-print-c", (Math.PI * 4) / 3, { x: 2, y: 6, z: -4 }),
    );
    const mesh = generateVaseMesh(design, {
      radialSegments: 48,
      heightSegments: 40,
    });
    const validation = validatePrint(design, mesh);
    expect(validation.messages.map((entry) => entry.code)).not.toContain(
      "mesh-not-manifold",
    );
    expect(validation.messages.map((entry) => entry.code)).not.toContain(
      "degenerate-triangle",
    );
    const clientStl = meshToAsciiStl(generateVaseMesh(design));
    const serverStl = generateStlFromDesign(design);
    expect(
      serverStl.replaceAll("handformed-paid-vase", "handformed-vase"),
    ).toBe(clientStl);
  });

  const representativeDesigns: Array<{
    name: string;
    design: () => VaseDesign;
    extreme?: boolean;
  }> = [
    {
      name: "straight round vase with larger opening",
      design: () =>
        applyDesignCommand(createDefaultVaseDesign(), {
          type: "SET_RIM_RESIZE",
          scaleX: 1.28,
          linked: true,
        }),
    },
    {
      name: "oval opening from unlinked resize",
      design: () =>
        applyCommands(freeform(), [
          {
            type: "SET_RIM_RESIZE",
            scaleX: 1.32,
            scaleZ: 0.82,
            linked: false,
          },
        ]),
    },
    {
      name: "sideways rim with Upper Body influence",
      design: () =>
        applyCommands(createDefaultVaseDesign(), [
          { type: "SET_RIM_INFLUENCE", influence: "upperBody" },
          { type: "SET_RIM_MOVE", offset: { x: 18, z: 4 } },
        ]),
    },
    {
      name: "sideways rim with Whole Body influence",
      design: () =>
        applyCommands(createDefaultVaseDesign(), [
          { type: "SET_RIM_INFLUENCE", influence: "wholeBody" },
          { type: "SET_RIM_MOVE", offset: { x: 18, z: 4 } },
        ]),
    },
    {
      name: "strongly tilted rim",
      design: () =>
        applyDesignCommand(createDefaultVaseDesign(), {
          type: "SET_RIM_TILT",
          tilt: { x: 32, z: -8 },
        }),
    },
    {
      name: "tilted and resized square Freeform vase",
      design: () =>
        applyCommands(freeform(), [
          { type: "SET_CROSS_SECTION_PRESET", crossSection: "square" },
          { type: "SET_RIM_TILT", tilt: { x: 18, z: 12 } },
          {
            type: "SET_RIM_RESIZE",
            scaleX: 1.25,
            scaleZ: 0.86,
            linked: false,
          },
        ]),
    },
    {
      name: "one-sided flared rim",
      design: () =>
        addPoint(freeform(), point("flare", 0, { x: 11, y: 2, z: 0 })),
    },
    {
      name: "pinched rim",
      design: () =>
        addPoint(freeform(), point("pinch", 0, { x: -8, y: 0, z: 0 })),
    },
    {
      name: "three-point wavy rim",
      design: () => {
        let design = addPoint(
          freeform(),
          point("wave-a", 0, { x: 2, y: 9, z: 0 }),
        );
        design = addPoint(
          design,
          point("wave-b", (Math.PI * 2) / 3, { x: 0, y: -7, z: 2 }),
        );
        return addPoint(
          design,
          point("wave-c", (Math.PI * 4) / 3, { x: -2, y: 6, z: 0 }),
        );
      },
    },
    {
      name: "tilted asymmetric wavy rim",
      design: () => {
        let design = applyCommands(freeform(), [
          { type: "SET_RIM_TILT", tilt: { x: 19, z: -14 } },
          {
            type: "SET_RIM_RESIZE",
            scaleX: 1.18,
            scaleZ: 0.9,
            linked: false,
          },
        ]);
        design = addPoint(
          design,
          point("combined-a", Math.PI / 4, { x: 5, y: 7, z: 1 }),
        );
        return addPoint(
          design,
          point("combined-b", Math.PI * 1.25, { x: -4, y: -6, z: 3 }),
        );
      },
    },
    {
      name: "Wheel vase converted to Freeform for local Sculpt",
      design: () => {
        const converted = applyDesignCommand(createDefaultVaseDesign(), {
          type: "SET_MODE",
          mode: "freeform",
        });
        return addPoint(
          converted,
          point("converted", Math.PI / 2, { x: 0, y: 5, z: 8 }),
        );
      },
    },
    {
      name: "deliberately extreme warning design",
      extreme: true,
      design: () => {
        const design = applyCommands(freeform(), [
          { type: "SET_RIM_MOVE", offset: { x: 65, y: 35, z: 30 } },
          { type: "SET_RIM_TILT", tilt: { x: 42, z: 20 } },
        ]);
        return addPoint(design, point("extreme", 0, { x: 24, y: 24, z: 24 }));
      },
    },
  ];

  it.each(representativeDesigns)(
    "generates and validates representative design: $name",
    ({ design: createDesign, extreme }) => {
      const design = createDesign();
      const mesh = generateVaseMesh(design, {
        radialSegments: 40,
        heightSegments: 30,
      });
      const validation = validatePrint(design, mesh);
      const codes = validation.messages.map((entry) => entry.code);
      const stl = meshToAsciiStl(mesh);

      expect(mesh.positions.every(Number.isFinite)).toBe(true);
      expect(mesh.normals.every(Number.isFinite)).toBe(true);
      expect(stl.startsWith("solid handformed-vase")).toBe(true);
      expect(stl.endsWith("endsolid handformed-vase")).toBe(true);

      if (extreme) {
        expect(validation.messages.length).toBeGreaterThan(0);
        expect(
          validation.messages.some(
            (entry) => entry.level === "warning" || entry.level === "error",
          ),
        ).toBe(true);
      } else {
        expect(codes).not.toContain("mesh-not-manifold");
        expect(codes).not.toContain("degenerate-triangle");
        expect(codes).not.toContain("rim-band-folded");
      }
    },
  );
});

import { createDefaultVaseDesign } from "@/domain/default-vase";
import { applyDesignCommand } from "@/editor/commands";
import { meshToAsciiStl } from "@/export/stl";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { describe, expect, it } from "vitest";

describe("STL export", () => {
  it("includes parametric transforms and printable surface patterns", () => {
    const base = createDefaultVaseDesign();
    let detailed = applyDesignCommand(base, {
      type: "SET_MODE",
      mode: "freeform",
    });
    detailed = applyDesignCommand(detailed, {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "custom",
    });
    detailed = applyDesignCommand(detailed, {
      type: "MOVE_CROSS_SECTION_POINT",
      pointId: "cross-1",
      radiusScale: 1.25,
    });
    detailed = applyDesignCommand(detailed, {
      type: "MOVE_BODY_PROFILE_POINT",
      pointId: "profile-middle",
      scale: 63,
    });
    detailed = applyDesignCommand(detailed, {
      type: "SET_TWIST",
      amount: 60,
      influence: "whole",
    });
    detailed = applyDesignCommand(detailed, {
      type: "SET_LEAN",
      amount: 12,
      direction: 30,
    });
    detailed = applyDesignCommand(detailed, {
      type: "SET_SURFACE",
      surface: {
        pattern: "wideRibs",
        frequency: 9,
        depth: 1.6,
        direction: "spiral",
      },
    });

    const options = { radialSegments: 24, heightSegments: 16 };
    const baseStl = meshToAsciiStl(generateVaseMesh(base, options));
    const detailedStl = meshToAsciiStl(generateVaseMesh(detailed, options));
    expect(detailedStl).not.toEqual(baseStl);
    expect(detailedStl).toContain("solid handformed-vase");
    expect(detailedStl).toContain("facet normal");
    expect(detailedStl).toContain("vertex");
    expect(detailedStl).toEqual(
      meshToAsciiStl(generateVaseMesh(detailed, options)),
    );
  });

  it("exports distinct printable geometry for every pattern intensity", () => {
    const design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_MODE",
      mode: "freeform",
    });
    const stls = (["subtle", "defined", "bold"] as const).map((intensity) => {
      const patterned = applyDesignCommand(design, {
        type: "SET_SURFACE",
        surface: {
          pattern: "wideRibs",
          depth: 1.8,
          frequency: 8,
          direction: "vertical",
          intensity,
        },
      });
      return meshToAsciiStl(
        generateVaseMesh(patterned, {
          radialSegments: 24,
          heightSegments: 16,
        }),
      );
    });
    expect(new Set(stls).size).toBe(3);
  });
});

import { createDefaultVaseDesign } from "@/domain/default-vase";
import { parseVaseDesign } from "@/domain/vase-design";
import { applyDesignCommand } from "@/editor/commands";
import { reduceEditorHistory } from "@/editor/history";
import { generateVaseMesh, getCrossSectionPoints } from "@/geometry/vase-mesh";
import {
  createSpineFrames,
  rimNormal,
  sampleBodySpine,
} from "@/geometry/rim-spine";
import { describe, expect, it } from "vitest";

const dot = (
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
) => a.x * b.x + a.y * b.y + a.z * b.z;

function asVersionFiveDesign(
  design: ReturnType<typeof createDefaultVaseDesign>,
) {
  const legacy: Record<string, unknown> = structuredClone(design);
  delete legacy.rim;
  legacy.schemaVersion = 5;
  return legacy;
}

describe("Version 5 rim spine, Move, Tilt, and Resize", () => {
  it("migrates neutral Version 4 geometry without a visible jump", () => {
    const current = createDefaultVaseDesign();
    const migrated = parseVaseDesign(asVersionFiveDesign(current));
    const currentMesh = generateVaseMesh(current, {
      radialSegments: 24,
      heightSegments: 20,
    });
    const migratedMesh = generateVaseMesh(migrated, {
      radialSegments: 24,
      heightSegments: 20,
    });
    expect(migrated.rim.offset).toEqual({ x: 0, y: 0, z: 0 });
    expect(migrated.rim.influence).toBe("upperBody");
    expect(
      Math.max(
        ...migratedMesh.positions.map((value, index) =>
          Math.abs(value - currentMesh.positions[index]),
        ),
      ),
    ).toBeLessThan(0.000000001);
  });

  it("migrates existing Lean once and retains the legacy horizontal-ring shape", () => {
    const current = createDefaultVaseDesign();
    const migrated = parseVaseDesign({
      ...asVersionFiveDesign(current),
      lean: { amount: 18, direction: 0 },
    });
    expect(migrated.rim.offset.x).toBeCloseTo(18);
    expect(migrated.rim.compatibility).toBe("legacyLean");
    const top = getCrossSectionPoints(migrated, 1, 64);
    const centerX =
      top.slice(0, -1).reduce((sum, point) => sum + point.x, 0) / 64;
    expect(centerX).toBeCloseTo(18, 4);
    expect(Math.max(...top.map((point) => point.y))).toBeCloseTo(
      Math.min(...top.map((point) => point.y)),
      6,
    );
    for (const normalizedHeight of [0.25, 0.5, 0.75]) {
      const section = getCrossSectionPoints(migrated, normalizedHeight, 64);
      expect(
        Math.max(...section.map((point) => point.y)) -
          Math.min(...section.map((point) => point.y)),
      ).toBeLessThan(0.000001);
    }
  });

  it("keeps the base fixed and reaches the requested 3D rim position", () => {
    const design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_RIM_MOVE",
      offset: { x: 26, y: 9, z: -14 },
    });
    expect(sampleBodySpine(design, 0).point).toEqual({ x: 0, y: 0, z: 0 });
    expect(sampleBodySpine(design, 1).point).toEqual({
      x: 26,
      y: design.height + 9,
      z: -14,
    });
  });

  it("creates distinct Neck, Upper Body, and Whole Body falloffs", () => {
    const values = (["neck", "upperBody", "wholeBody"] as const).map(
      (influence) => {
        let design = applyDesignCommand(createDefaultVaseDesign(), {
          type: "SET_RIM_INFLUENCE",
          influence,
        });
        design = applyDesignCommand(design, {
          type: "SET_RIM_MOVE",
          offset: { x: 30 },
        });
        return sampleBodySpine(design, 0.55).point.x;
      },
    );
    expect(values[0]).toBe(0);
    expect(values[1]).toBeGreaterThan(0);
    expect(values[2]).toBeGreaterThan(values[1]);
  });

  it("keeps the centerline derivative continuous at the influence onset", () => {
    let design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_RIM_INFLUENCE",
      influence: "upperBody",
    });
    design = applyDesignCommand(design, {
      type: "SET_RIM_MOVE",
      offset: { x: 28, z: 6 },
    });
    const before = sampleBodySpine(design, 0.38 - 0.00001).tangent;
    const after = sampleBodySpine(design, 0.38 + 0.00001).tangent;
    expect(dot(before, after)).toBeGreaterThan(0.999999);
  });

  it("matches the requested rim orientation and transports frames without flips", () => {
    const design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_RIM_TILT",
      tilt: { x: 24, z: -17 },
    });
    expect(
      dot(sampleBodySpine(design, 1).tangent, rimNormal(design)),
    ).toBeCloseTo(1, 6);
    const frames = createSpineFrames(
      design,
      Array.from({ length: 101 }, (_, index) => index / 100),
    );
    frames.slice(1).forEach((frame, index) => {
      expect(dot(frame.xAxis, frames[index].xAxis)).toBeGreaterThan(0.8);
      expect(dot(frame.tangent, frames[index].tangent)).toBeGreaterThan(0.8);
    });
  });

  it("keeps the neutral straight spine and intended Twist behavior", () => {
    const neutral = createDefaultVaseDesign();
    const neutralSample = sampleBodySpine(neutral, 0.6);
    expect(neutralSample.point.x).toBe(0);
    expect(neutralSample.point.y).toBeCloseTo(120, 10);
    expect(neutralSample.point.z).toBe(0);
    expect(neutralSample.tangent).toEqual({ x: 0, y: 1, z: 0 });
    let twisted = applyDesignCommand(neutral, {
      type: "SET_MODE",
      mode: "freeform",
    });
    twisted = applyDesignCommand(twisted, {
      type: "SET_CROSS_SECTION_PRESET",
      crossSection: "square",
    });
    twisted = applyDesignCommand(twisted, {
      type: "SET_TWIST",
      amount: 45,
      influence: "whole",
    });
    const untwistedPoint = getCrossSectionPoints(
      { ...twisted, twist: { ...twisted.twist, amount: 0 } },
      1,
      4,
    )[0];
    const twistedPoint = getCrossSectionPoints(twisted, 1, 4)[0];
    expect(twistedPoint).not.toEqual(untwistedPoint);
  });

  it("supports linked and unlinked resize while preserving the rim plane", () => {
    const base = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_RIM_TILT",
      tilt: { x: 18, z: 8 },
    });
    const linked = applyDesignCommand(base, {
      type: "SET_RIM_RESIZE",
      scaleX: 1.3,
      linked: true,
    });
    expect(linked.rim.scale).toEqual({ x: 1.3, z: 1.3 });
    expect(linked.mode).toBe("wheel");

    const freeform = applyDesignCommand(linked, {
      type: "SET_MODE",
      mode: "freeform",
    });
    const unlinked = applyDesignCommand(freeform, {
      type: "SET_RIM_RESIZE",
      scaleX: 1.5,
      scaleZ: 0.72,
      linked: false,
    });
    expect(unlinked.rim.scale).toEqual({ x: 1.5, z: 0.72 });
    expect(sampleBodySpine(unlinked, 1).tangent).toEqual(
      sampleBodySpine(linked, 1).tangent,
    );
  });

  it("clamps a collapsing opening and keeps the top inner and outer lips connected", () => {
    const design = applyDesignCommand(createDefaultVaseDesign(), {
      type: "SET_RIM_RESIZE",
      scaleX: 0.01,
      linked: true,
    });
    expect(design.rim.scale.x).toBeGreaterThanOrEqual(0.4);
    const outer = getCrossSectionPoints(design, 1, 64, 0);
    const inner = getCrossSectionPoints(design, 1, 64, design.wallThickness);
    outer.forEach((point, index) => {
      const separation = Math.hypot(
        point.x - inner[index].x,
        point.y - inner[index].y,
        point.z - inner[index].z,
      );
      expect(separation).toBeGreaterThan(design.wallThickness * 0.95);
    });
  });

  it("commits Move as one undoable design state", () => {
    const initial = createDefaultVaseDesign();
    const moved = reduceEditorHistory(
      { present: initial, past: [], future: [] },
      { type: "SET_RIM_MOVE", offset: { x: 22, z: 7 } },
    );
    expect(moved.past).toHaveLength(1);
    const undone = reduceEditorHistory(moved, { type: "UNDO" });
    expect(undone.present.rim.offset).toEqual(initial.rim.offset);
    const redone = reduceEditorHistory(undone, { type: "REDO" });
    expect(redone.present.rim.offset.x).toBeCloseTo(22);
  });
});

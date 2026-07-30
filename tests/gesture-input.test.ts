import { createDefaultVaseDesign } from "@/domain/default-vase";
import type { VaseDesign } from "@/domain/vase-design";
import { applyDesignCommand, type DesignCommand } from "@/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "@/editor/history";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { InferenceGate, stopMediaTracks } from "@/gesture/inference-gate";
import { createInteractionController } from "@/input/interaction-controller";
import {
  createProfileDragContext,
  createRimDragContext,
  createTransformDragContext,
  crossSectionCursorValue,
  localDetailRadialDelta,
  nearestProfileHandle,
  profileCursorValue,
  twoHandResizeCommand,
  updateProfileDrag,
  updateRimDrag,
  updateTransformDrag,
} from "@/input/modeling-interactions";
import { validatePrint } from "@/validation/print-validation";
import { describe, expect, it, vi } from "vitest";

const bounds = { left: 0, top: 0, width: 1_000, height: 600 };
const camera = {
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
  forward: { x: 0, y: 0, z: -1 },
  zoom: 174,
};

function freeform(): VaseDesign {
  return applyDesignCommand(createDefaultVaseDesign(), {
    type: "SET_MODE",
    mode: "freeform",
  });
}

function historyHarness(design = freeform()) {
  let history: EditorHistory = { present: design, past: [], future: [] };
  let preview: DesignCommand | null = null;
  const controller = createInteractionController({
    preview(command) {
      preview = command;
    },
    commit(command) {
      history = reduceEditorHistory(history, command);
    },
  });
  return {
    controller,
    history: () => history,
    preview: () => preview,
  };
}

describe("Version 6 shared gesture input adapter", () => {
  it("commits one completed Pinch drag as one undoable history command", () => {
    const harness = historyHarness();
    expect(harness.controller.beginInteraction("gesture", "drag")).toBe(true);
    for (const radialDelta of [1, 2, 3, 4]) {
      harness.controller.updateInteraction("gesture", "drag", {
        type: "APPLY_LOCAL_OFFSET",
        ringIndex: 4,
        sectorIndex: 0,
        radialDelta,
      });
    }
    expect(harness.history().past).toHaveLength(0);
    harness.controller.commitInteraction("gesture", "drag");
    expect(harness.history().past).toHaveLength(1);
    expect(
      harness.history().present.rings[4].localOffsets[0].radialOffset,
    ).toBe(4);
  });

  it("cancellation restores the pre-drag design", () => {
    const harness = historyHarness();
    const before = harness.history().present;
    harness.controller.beginInteraction("gesture", "drag");
    harness.controller.updateInteraction("gesture", "drag", {
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: 4,
      sectorIndex: 0,
      radialDelta: 5,
    });
    expect(harness.preview()).not.toBeNull();
    harness.controller.cancelInteraction("gesture", "drag");
    expect(harness.preview()).toBeNull();
    expect(harness.history().present).toBe(before);
    expect(harness.history().past).toHaveLength(0);
  });

  it("prevents pointer/gesture ownership conflicts while allowing hover", () => {
    const harness = historyHarness();
    expect(harness.controller.getSession()).toBeNull();
    expect(harness.controller.beginInteraction("pointer", "pointer-drag")).toBe(
      true,
    );
    expect(harness.controller.beginInteraction("gesture", "pinch")).toBe(false);
    harness.controller.cancelInteraction("pointer", "pointer-drag");
    expect(harness.controller.beginInteraction("gesture", "pinch")).toBe(true);
    expect(harness.controller.beginInteraction("pointer", "pointer-drag")).toBe(
      false,
    );
  });

  it("allows an owner to repeat begin but rejects a different interaction ID", () => {
    const harness = historyHarness();
    expect(harness.controller.beginInteraction("touch", "touch-drag")).toBe(
      true,
    );
    expect(harness.controller.beginInteraction("touch", "touch-drag")).toBe(
      true,
    );
    expect(harness.controller.beginInteraction("touch", "other-drag")).toBe(
      false,
    );
  });

  it("Body Profile gesture uses current-view mapping and intended Independent Side", () => {
    let design = applyDesignCommand(freeform(), {
      type: "SET_PROFILE_SYMMETRY",
      symmetry: "independent",
    });
    const handle = nearestProfileHandle(
      design,
      Math.PI / 2,
      "left",
      { x: 377.5, y: 300 },
      bounds,
      200,
    );
    expect(handle).not.toBeNull();
    const context = createProfileDragContext(design, handle!, bounds);
    const command = updateProfileDrag(
      context,
      { x: handle!.clientX - 60, y: handle!.clientY },
      Math.PI / 2,
    );
    expect(command).toMatchObject({
      type: "MOVE_BODY_PROFILE_POINT",
      side: handle!.side,
      pointId: handle!.pointId,
    });
    design = applyDesignCommand(design, command);
    const opposite = updateProfileDrag(
      createProfileDragContext(
        freeform(),
        { ...handle!, side: "right" },
        bounds,
      ),
      { x: handle!.clientX + 60, y: handle!.clientY },
      Math.PI / 2,
    );
    expect(command).not.toEqual(opposite);
    expect(design.profileSymmetry).toBe("independent");
  });

  it("Body Profile shared mapping clamps cursor movement to design limits", () => {
    const value = profileCursorValue(
      freeform(),
      Math.PI / 2,
      "right",
      { x: 10_000, y: -10_000 },
      bounds,
    );
    expect(value.normalizedHeight).toBe(1);
    expect(value.scale).toBe(125);
  });

  it("Local Detail shares the signed drag mapping and printable clamp", () => {
    expect(localDetailRadialDelta(100, 120, 1)).toBeCloseTo(2.4);
    expect(localDetailRadialDelta(100, 120, -1)).toBeCloseTo(-2.4);
    expect(localDetailRadialDelta(100, 1_000, 1)).toBe(6);
    expect(localDetailRadialDelta(100, -1_000, 1)).toBe(-6);
  });

  it("Base point and add drags share polar cursor mapping", () => {
    expect(
      crossSectionCursorValue({ x: 100, y: 100 }, 50, { x: 100, y: 50 }),
    ).toEqual({ angle: -Math.PI / 2, radiusScale: 1 });
  });

  it("Transform handle and Palm Lean share deterministic command math", () => {
    const design = freeform();
    for (const target of [
      { tool: "twist" } as const,
      { tool: "lean" } as const,
      { tool: "taper", side: "right" } as const,
    ]) {
      const pointer = createTransformDragContext(
        design,
        target,
        { x: 100, y: 100 },
        Math.PI / 2,
      );
      const gesture = createTransformDragContext(
        design,
        target,
        { x: 100, y: 100 },
        Math.PI / 2,
      );
      expect(updateTransformDrag(pointer, { x: 145, y: 100 }, 174)).toEqual(
        updateTransformDrag(gesture, { x: 145, y: 100 }, 174),
      );
    }
  });

  it("Rim Move and Tilt share the same command math for pointer and gesture", () => {
    const design = freeform();
    for (const target of [
      { mode: "move", id: "move" } as const,
      { mode: "tilt", id: "tilt" } as const,
    ]) {
      const pointerContext = createRimDragContext(design, target, {
        x: 100,
        y: 100,
      });
      const gestureContext = createRimDragContext(design, target, {
        x: 100,
        y: 100,
      });
      expect(
        updateRimDrag(gestureContext, { x: 145, y: 75 }, camera, true),
      ).toEqual(updateRimDrag(pointerContext, { x: 145, y: 75 }, camera, true));
    }
  });

  it("one-hand Resize honors linked and independent axis handles", () => {
    const design = freeform();
    const context = createRimDragContext(
      design,
      {
        mode: "resize",
        id: "resize-x-1",
        resizeAxis: "x",
        resizeSign: 1,
      },
      { x: 100, y: 100 },
    );
    expect(
      updateRimDrag(context, { x: 150, y: 100 }, camera, true),
    ).toMatchObject({ type: "SET_RIM_RESIZE", linked: true });
    expect(
      updateRimDrag(context, { x: 150, y: 100 }, camera, false),
    ).not.toHaveProperty("scaleZ");
  });

  it("two-hand uniform Resize uses the captured baseline distance ratio", () => {
    expect(twoHandResizeCommand({ x: 1, z: 0.8 }, 100, 150)).toEqual({
      type: "SET_RIM_RESIZE",
      linked: true,
      scaleX: 1.5,
      scaleZ: 1.2000000000000002,
    });
  });

  it("two-hand Resize keeps the captured scale when baseline is invalid", () => {
    expect(twoHandResizeCommand({ x: 1.1, z: 0.9 }, 0, 140)).toEqual({
      type: "SET_RIM_RESIZE",
      linked: true,
      scaleX: 1.1,
      scaleZ: 0.9,
    });
  });

  it("Rim Sculpt preserves Top View vertical height and side-view movement", () => {
    const design = applyDesignCommand(freeform(), {
      type: "ADD_RIM_SCULPT_POINT",
      point: {
        id: "rim-test",
        angle: 0,
        offset: { x: 0, y: 2, z: 0 },
        angularFalloff: Math.PI / 5,
        verticalFalloff: 0.32,
      },
    });
    const context = createRimDragContext(
      design,
      {
        mode: "sculpt",
        id: "sculpt-rim-test",
        sculptPointId: "rim-test",
      },
      { x: 100, y: 100 },
    );
    const top = updateRimDrag(
      context,
      { x: 130, y: 70 },
      { ...camera, forward: { x: 0, y: -1, z: 0 } },
      true,
    );
    expect(top).toMatchObject({
      type: "MOVE_RIM_SCULPT_POINT",
      offset: { y: 2 },
    });
    const side = updateRimDrag(context, { x: 130, y: 70 }, camera, true);
    expect(
      (
        side as Extract<DesignCommand, { type: "MOVE_RIM_SCULPT_POINT" }> & {
          offset: { y: number };
        }
      ).offset.y,
    ).not.toBe(2);
  });

  it("gesture commands still pass deterministic print validation", () => {
    const command = twoHandResizeCommand({ x: 1, z: 1 }, 100, 125);
    const design = applyDesignCommand(freeform(), command);
    expect(validatePrint(design, generateVaseMesh(design)).status).not.toBe(
      "Cannot Apply",
    );
  });

  it("camera-only Orbit creates no design history entries", () => {
    const harness = historyHarness();
    harness.controller.beginInteraction("gesture", "orbit", "camera");
    harness.controller.updateInteraction("gesture", "orbit");
    harness.controller.commitInteraction("gesture", "orbit");
    expect(harness.history().past).toHaveLength(0);
  });

  it("camera sessions ignore accidental design preview commands", () => {
    const harness = historyHarness();
    harness.controller.beginInteraction("gesture", "orbit", "camera");
    harness.controller.updateInteraction("gesture", "orbit", {
      type: "SET_RIM_RESIZE",
      linked: true,
      scaleX: 1.4,
      scaleZ: 1.4,
    });
    harness.controller.commitInteraction("gesture", "orbit");
    expect(harness.preview()).toBeNull();
    expect(harness.history().past).toHaveLength(0);
  });

  it("pauses inference and never accumulates more than one in-flight frame", () => {
    const gate = new InferenceGate();
    expect(gate.begin()).toBe(true);
    expect(gate.begin()).toBe(false);
    expect(gate.droppedFrames).toBe(1);
    gate.complete();
    expect(gate.begin()).toBe(true);
    gate.complete();
    gate.setPaused(true);
    expect(gate.begin()).toBe(false);
    gate.setPaused(false);
    expect(gate.begin()).toBe(true);
  });

  it("turning Gesture Mode off stops every camera track", () => {
    const stop = vi.fn();
    const stream = {
      getTracks: () => [{ stop }, { stop }, { stop }],
    } as unknown as MediaStream;
    expect(stopMediaTracks(stream)).toBe(3);
    expect(stop).toHaveBeenCalledTimes(3);
  });
});

import { GESTURE_CONFIG } from "@/gesture/config";
import {
  GestureHandStateMachine,
  type GestureStateSample,
} from "@/gesture/state-machine";
import { describe, expect, it } from "vitest";

function sample(
  timestampMs: number,
  update: Partial<GestureStateSample> = {},
): GestureStateSample {
  return {
    detected: true,
    timestampMs,
    pinchRatio: 0.62,
    confidence: 0.95,
    openPalm: false,
    orbitAllowed: false,
    leanAllowed: false,
    engageThreshold: 0.3,
    releaseThreshold: 0.44,
    ...update,
  };
}

function engage(machine: GestureHandStateMachine, start = 1_000) {
  return Array.from({ length: GESTURE_CONFIG.stablePinchFrames }, (_, index) =>
    machine.update(sample(start + index * 16, { pinchRatio: 0.2 })),
  );
}

function holdOpenPalm(
  machine: GestureHandStateMachine,
  start: number,
  update: Partial<GestureStateSample>,
) {
  machine.update(sample(start, { openPalm: true, ...update }));
  return machine.update(
    sample(start + GESTURE_CONFIG.openPalmDwellMs, {
      openPalm: true,
      ...update,
    }),
  );
}

describe("Version 6 gesture state machine", () => {
  it("transitions Idle → Hover → Armed → Dragging", () => {
    const machine = new GestureHandStateMachine();
    expect(machine.update(sample(1_000)).state).toBe("Hover");
    const states = engage(machine, 1_016).map((entry) => entry.state);
    expect(states[0]).toBe("Armed");
    expect(states.at(-1)).toBe("Dragging");
  });

  it("uses hysteresis and stable frames to prevent Pinch chatter", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    expect(machine.update(sample(1_016, { pinchRatio: 0.29 })).state).toBe(
      "Armed",
    );
    expect(machine.update(sample(1_032, { pinchRatio: 0.36 })).state).toBe(
      "Hover",
    );
    expect(machine.update(sample(1_048, { pinchRatio: 0.28 })).state).toBe(
      "Armed",
    );
    expect(machine.update(sample(1_064, { pinchRatio: 0.35 })).state).toBe(
      "Hover",
    );
  });

  it("transitions Dragging → Released only after a stable release", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    engage(machine, 1_016);
    expect(machine.update(sample(1_100, { pinchRatio: 0.46 })).state).toBe(
      "Dragging",
    );
    const released = machine.update(sample(1_116, { pinchRatio: 0.47 }));
    expect(released.state).toBe("Released");
    expect(released.event).toBe("commit-drag");
  });

  it("freezes a brief loss, then cancels a prolonged-loss drag", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    engage(machine, 1_016);
    expect(
      machine.update(
        sample(1_080 + GESTURE_CONFIG.briefLossMs - 1, {
          detected: false,
          confidence: 0,
        }),
      ).state,
    ).toBe("Dragging");
    const cancelled = machine.update(
      sample(1_080 + GESTURE_CONFIG.cancelDragAfterLossMs + 1, {
        detected: false,
        confidence: 0,
      }),
    );
    expect(cancelled.state).toBe("Cancelled");
    expect(cancelled.event).toBe("cancel-drag");
  });

  it("requires a fresh release after tracking reacquisition", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    engage(machine, 1_016);
    machine.update(sample(2_100, { detected: false, confidence: 0 }));
    for (let index = 0; index < 6; index += 1) {
      expect(
        machine.update(sample(2_200 + index * 16, { pinchRatio: 0.18 })).event,
      ).not.toBe("begin-drag");
    }
    machine.update(sample(2_320, { pinchRatio: 0.6 }));
    machine.update(sample(2_336, { pinchRatio: 0.6 }));
    expect(engage(machine, 2_400).at(-1)?.event).toBe("begin-drag");
  });

  it("Gesture Mode off cancels an active drag safely", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    engage(machine, 1_016);
    expect(machine.cancel()).toMatchObject({
      state: "Cancelled",
      event: "cancel-drag",
    });
  });

  it("treats sustained low-confidence tracking as Hand Lost", () => {
    const machine = new GestureHandStateMachine();
    machine.update(sample(1_000));
    const lost = machine.update(
      sample(1_000 + GESTURE_CONFIG.handLostMs + 1, {
        confidence: GESTURE_CONFIG.minimumConfidence - 0.01,
      }),
    );
    expect(lost).toMatchObject({ state: "Lost", handLost: true });
  });

  it("Open Palm does nothing outside Orbit and starts/stops inside Orbit", () => {
    const outside = new GestureHandStateMachine();
    for (let index = 0; index < 6; index += 1) {
      expect(
        outside.update(
          sample(1_000 + index * 16, {
            openPalm: true,
            orbitAllowed: false,
          }),
        ).event,
      ).not.toBe("begin-orbit");
    }
    const inside = new GestureHandStateMachine();
    const result = holdOpenPalm(inside, 2_000, { orbitAllowed: true });
    expect(result).toMatchObject({ state: "Orbiting", event: "begin-orbit" });
    expect(
      inside.update(sample(2_200, { openPalm: false, orbitAllowed: true })),
    ).toMatchObject({ state: "Hover", event: "end-orbit" });
  });

  it("cancels an active Open Palm Orbit without emitting a drag event", () => {
    const machine = new GestureHandStateMachine();
    holdOpenPalm(machine, 1_000, { orbitAllowed: true });
    expect(machine.cancel()).toMatchObject({
      state: "Cancelled",
      event: "end-orbit",
    });
  });

  it("allows Palm Lean only in Lean and gives Orbit priority", () => {
    const lean = new GestureHandStateMachine();
    let result = holdOpenPalm(lean, 1_000, { leanAllowed: true });
    expect(result).toMatchObject({ state: "Leaning", event: "begin-lean" });
    expect(
      lean.update(sample(1_200, { openPalm: false, leanAllowed: true })),
    ).toMatchObject({ state: "Hover", event: "end-lean" });

    const orbit = new GestureHandStateMachine();
    result = holdOpenPalm(orbit, 2_000, {
      leanAllowed: true,
      orbitAllowed: true,
    });
    expect(result.event).toBe("begin-orbit");
  });
});

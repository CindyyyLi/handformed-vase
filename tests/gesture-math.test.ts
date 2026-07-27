import {
  derivePinchThresholds,
  deriveReachBounds,
  sanitizeGestureCalibration,
} from "@/gesture/calibration";
import { GESTURE_CONFIG } from "@/gesture/config";
import { OneEuroFilter } from "@/gesture/filter";
import { HandIdentityTracker } from "@/gesture/identity";
import {
  gestureOrbitDelta,
  isOpenPalm,
  mapCameraPointToViewport,
  normalizedPinchRatio,
  palmSize,
  pinchEngaged,
  pinchReleased,
} from "@/gesture/math";
import { syntheticHand } from "@/gesture/replay";
import { describe, expect, it } from "vitest";

describe("Version 6 gesture math", () => {
  it("normalizes palm and Pinch measurements across hand scale", () => {
    const smallOpen = syntheticHand({ scale: 0.22 });
    const largeOpen = syntheticHand({ scale: 0.44 });
    const smallPinch = syntheticHand({ scale: 0.22, pinch: true });
    const largePinch = syntheticHand({ scale: 0.44, pinch: true });
    expect(palmSize(largeOpen.landmarks)).toBeCloseTo(
      palmSize(smallOpen.landmarks) * 2,
      5,
    );
    expect(normalizedPinchRatio(smallPinch.landmarks)).toBeCloseTo(
      normalizedPinchRatio(largePinch.landmarks),
      5,
    );
  });

  it("uses separate calibrated Pinch engage and release thresholds", () => {
    expect(pinchEngaged(0.28, 0.3)).toBe(true);
    expect(pinchEngaged(0.34, 0.3)).toBe(false);
    expect(pinchReleased(0.46, 0.44)).toBe(true);
    expect(pinchReleased(0.39, 0.44)).toBe(false);
    const thresholds = derivePinchThresholds(
      [0.2, 0.22, 0.24],
      [0.58, 0.6, 0.62],
    );
    expect(thresholds.release - thresholds.engage).toBeGreaterThanOrEqual(0.08);
  });

  it("classifies a stable open palm but not a pinched hand", () => {
    expect(isOpenPalm(syntheticHand().landmarks)).toBe(true);
    expect(isOpenPalm(syntheticHand({ pinch: true }).landmarks)).toBe(false);
  });

  it("mirrors camera X exactly once into calibrated viewport coordinates", () => {
    const reach = { minX: 0.1, maxX: 0.9, minY: 0.1, maxY: 0.9 };
    const mapped = mapCameraPointToViewport({ x: 0.8, y: 0.5 }, reach);
    expect(mapped.x).toBeCloseTo(0.125);
    expect(mapped.y).toBe(0.5);
    expect(mapCameraPointToViewport({ x: 0.2, y: 0.5 }, reach).x).toBeCloseTo(
      0.875,
    );
  });

  it("keeps stable hand identities when MediaPipe result order changes", () => {
    const tracker = new HandIdentityTracker();
    const left = syntheticHand({
      centerX: 0.3,
      handedness: "Left",
    });
    const right = syntheticHand({
      centerX: 0.7,
      handedness: "Right",
    });
    const first = tracker.update([right, left], 1_000);
    const ids = new Map(
      first.map((hand) => [hand.handedness, hand.trackingId]),
    );
    const second = tracker.update(
      [
        syntheticHand({ centerX: 0.69, handedness: "Right" }),
        syntheticHand({ centerX: 0.31, handedness: "Left" }),
      ],
      1_033,
    );
    expect(second.find((hand) => hand.handedness === "Left")?.trackingId).toBe(
      ids.get("Left"),
    );
    expect(second.find((hand) => hand.handedness === "Right")?.trackingId).toBe(
      ids.get("Right"),
    );
  });

  it("retains identity across a brief absence and handedness flicker", () => {
    const tracker = new HandIdentityTracker();
    const first = tracker.update(
      [syntheticHand({ centerX: 0.42, handedness: "Right" })],
      1_000,
    )[0];
    tracker.update([], 1_100);
    const returned = tracker.update(
      [syntheticHand({ centerX: 0.43, handedness: "Left" })],
      1_180,
    )[0];
    expect(returned.trackingId).toBe(first.trackingId);
  });

  it("creates a fresh identity after the retention timeout", () => {
    const tracker = new HandIdentityTracker();
    const first = tracker.update([syntheticHand()], 1_000)[0];
    tracker.update([], 1_000 + GESTURE_CONFIG.identityRetentionMs + 1);
    const returned = tracker.update(
      [syntheticHand()],
      1_000 + GESTURE_CONFIG.identityRetentionMs + 2,
    )[0];
    expect(returned.trackingId).not.toBe(first.trackingId);
  });

  it("smooths cursor noise without freezing a deliberate movement", () => {
    const filter = new OneEuroFilter(1.35, 0.035);
    expect(filter.filter(0, 0)).toBe(0);
    const firstMove = filter.filter(1, 16);
    expect(firstMove).toBeGreaterThan(0);
    expect(firstMove).toBeLessThan(1);
    let value = firstMove;
    for (let index = 1; index <= 30; index += 1) {
      value = filter.filter(1, 16 + index * 16);
    }
    expect(value).toBeGreaterThan(0.9);
  });

  it("derives a comfortable reach box and rejects invalid stored calibration", () => {
    expect(
      deriveReachBounds([
        { x: 0.2, y: 0.2 },
        { x: 0.8, y: 0.2 },
        { x: 0.2, y: 0.8 },
        { x: 0.8, y: 0.8 },
      ]),
    ).toEqual({ minX: 0.2, maxX: 0.8, minY: 0.2, maxY: 0.8 });
    const sanitized = sanitizeGestureCalibration({
      version: 99,
      completed: true,
      pinchEngageRatio: -4,
    });
    expect(sanitized).toMatchObject({
      version: 1,
      completed: false,
      pinchEngageRatio: GESTURE_CONFIG.pinchEngageRatio,
    });
  });

  it("clamps the gesture cursor to the calibrated interaction area", () => {
    const reach = { minX: 0.2, maxX: 0.8, minY: 0.2, maxY: 0.8 };
    expect(mapCameraPointToViewport({ x: 1, y: -1 }, reach)).toEqual({
      x: 0,
      y: 0,
    });
    expect(mapCameraPointToViewport({ x: 0, y: 2 }, reach)).toEqual({
      x: 1,
      y: 1,
    });
  });

  it("keeps small Open Palm jitter inside the orbit dead zone", () => {
    expect(gestureOrbitDelta({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.504 })).toBe(
      null,
    );
    expect(
      gestureOrbitDelta({ x: 0.5, y: 0.5 }, { x: 0.55, y: 0.5 })?.deltaAzimuth,
    ).toBeCloseTo(-0.05 * GESTURE_CONFIG.orbitRadiansPerNormalizedUnit);
  });
});

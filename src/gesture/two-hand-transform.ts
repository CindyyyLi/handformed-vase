export const TWO_HAND_TRANSFORM_CONFIG = {
  stableDwellMs: 280,
  stableMovementPx: 22,
  leanDeadZonePx: 8,
  angleDeadZoneRadians: 0.105,
  cancelAfterLossMs: 900,
} as const;

export interface TwoHandTransformSample {
  trackingId: string;
  x: number;
  y: number;
  confidence: number;
  openPalm: boolean;
}

export interface TwoHandTransformResult {
  state:
    | "Idle"
    | "Near"
    | "Armed"
    | "Shaping"
    | "Released"
    | "Cancelled"
    | "Tracking Lost";
  event: "none" | "arm" | "preview" | "commit" | "cancel";
  trackingIds: [string, string] | null;
  relativeUpperX: number;
  angleDelta: number;
  progress: number;
}

export type TwoHandTransformTool = "lean" | "twist";

const distance = (
  first: { x: number; y: number },
  second: { x: number; y: number },
) => Math.hypot(second.x - first.x, second.y - first.y);

function undirectedAngleDelta(current: number, baseline: number): number {
  const delta = Math.atan2(
    Math.sin(current - baseline),
    Math.cos(current - baseline),
  );
  return delta > Math.PI / 2
    ? delta - Math.PI
    : delta < -Math.PI / 2
      ? delta + Math.PI
      : delta;
}

export class TwoHandTransformStateMachine {
  private state: TwoHandTransformResult["state"] = "Idle";
  private nearStartedAt: number | null = null;
  private nearPositions:
    [TwoHandTransformSample, TwoHandTransformSample] | null = null;
  private trackingIds: [string, string] | null = null;
  private upperId: string | null = null;
  private lowerId: string | null = null;
  private upperStart: { x: number; y: number } | null = null;
  private lowerStart: { x: number; y: number } | null = null;
  private baselineAngle = 0;
  private lastSeenAt = 0;
  private maximumAmount = 0;

  reset(state: TwoHandTransformResult["state"] = "Idle") {
    this.state = state;
    this.nearStartedAt = null;
    this.nearPositions = null;
    this.trackingIds = null;
    this.upperId = null;
    this.lowerId = null;
    this.upperStart = null;
    this.lowerStart = null;
    this.maximumAmount = 0;
  }

  private result(
    event: TwoHandTransformResult["event"],
    timestampMs: number,
    relativeUpperX = 0,
    angleDelta = 0,
  ): TwoHandTransformResult {
    return {
      state: this.state,
      event,
      trackingIds: this.trackingIds,
      relativeUpperX,
      angleDelta,
      progress:
        this.nearStartedAt === null
          ? this.state === "Armed" || this.state === "Shaping"
            ? 1
            : 0
          : Math.min(
              1,
              Math.max(
                0,
                (timestampMs - this.nearStartedAt) /
                  TWO_HAND_TRANSFORM_CONFIG.stableDwellMs,
              ),
            ),
    };
  }

  update(
    timestampMs: number,
    hands: TwoHandTransformSample[],
    tool: TwoHandTransformTool = "lean",
  ): TwoHandTransformResult {
    if (["Released", "Cancelled", "Tracking Lost"].includes(this.state)) {
      this.reset();
    }
    if (this.state === "Armed" || this.state === "Shaping") {
      const upper = hands.find((hand) => hand.trackingId === this.upperId);
      const lower = hands.find((hand) => hand.trackingId === this.lowerId);
      if (!upper || !lower) {
        if (
          timestampMs - this.lastSeenAt >=
          TWO_HAND_TRANSFORM_CONFIG.cancelAfterLossMs
        ) {
          this.reset("Tracking Lost");
          return this.result("cancel", timestampMs);
        }
        return this.result("none", timestampMs);
      }
      this.lastSeenAt = timestampMs;
      if (
        !upper.openPalm ||
        !lower.openPalm ||
        upper.confidence < 0.55 ||
        lower.confidence < 0.55
      ) {
        this.state = "Released";
        return this.result(
          this.maximumAmount > 0 ? "commit" : "cancel",
          timestampMs,
        );
      }
      const upperDx = upper.x - (this.upperStart?.x ?? upper.x);
      const lowerDx = lower.x - (this.lowerStart?.x ?? lower.x);
      const relativeUpperX = upperDx - lowerDx;
      const currentAngle = Math.atan2(upper.y - lower.y, upper.x - lower.x);
      const angleDelta = undirectedAngleDelta(currentAngle, this.baselineAngle);
      const effectiveX =
        Math.abs(relativeUpperX) >= TWO_HAND_TRANSFORM_CONFIG.leanDeadZonePx
          ? relativeUpperX
          : 0;
      const effectiveAngle =
        Math.abs(angleDelta) >= TWO_HAND_TRANSFORM_CONFIG.angleDeadZoneRadians
          ? angleDelta
          : 0;
      const interpretedAmount =
        tool === "lean"
          ? Math.abs(effectiveX) / TWO_HAND_TRANSFORM_CONFIG.leanDeadZonePx
          : Math.abs(effectiveAngle) /
            TWO_HAND_TRANSFORM_CONFIG.angleDeadZoneRadians;
      this.maximumAmount = Math.max(this.maximumAmount, interpretedAmount);
      this.state = this.maximumAmount > 0 ? "Shaping" : "Armed";
      return this.result(
        this.state === "Shaping" ? "preview" : "none",
        timestampMs,
        effectiveX,
        effectiveAngle,
      );
    }

    const candidates = hands
      .filter((hand) => hand.openPalm && hand.confidence >= 0.55)
      .slice(0, 2)
      .sort((first, second) =>
        first.trackingId.localeCompare(second.trackingId),
      );
    if (candidates.length < 2) {
      this.reset();
      return this.result("none", timestampMs);
    }
    const pair = candidates as [TwoHandTransformSample, TwoHandTransformSample];
    const ids = pair.map((hand) => hand.trackingId) as [string, string];
    if (
      !this.trackingIds ||
      ids[0] !== this.trackingIds[0] ||
      ids[1] !== this.trackingIds[1]
    ) {
      this.trackingIds = ids;
      this.nearStartedAt = timestampMs;
      this.nearPositions = pair.map((hand) => ({ ...hand })) as [
        TwoHandTransformSample,
        TwoHandTransformSample,
      ];
      this.state = "Near";
      return this.result("none", timestampMs);
    }
    const moved = this.nearPositions
      ? Math.max(
          distance(pair[0], this.nearPositions[0]),
          distance(pair[1], this.nearPositions[1]),
        )
      : 0;
    if (moved > TWO_HAND_TRANSFORM_CONFIG.stableMovementPx) {
      this.nearStartedAt = timestampMs;
      this.nearPositions = pair.map((hand) => ({ ...hand })) as [
        TwoHandTransformSample,
        TwoHandTransformSample,
      ];
      return this.result("none", timestampMs);
    }
    this.state = "Near";
    if (
      timestampMs - (this.nearStartedAt ?? timestampMs) >=
      TWO_HAND_TRANSFORM_CONFIG.stableDwellMs
    ) {
      const [upper, lower] = [...pair].sort(
        (first, second) => first.y - second.y,
      );
      this.upperId = upper.trackingId;
      this.lowerId = lower.trackingId;
      this.upperStart = { x: upper.x, y: upper.y };
      this.lowerStart = { x: lower.x, y: lower.y };
      this.baselineAngle = Math.atan2(upper.y - lower.y, upper.x - lower.x);
      this.lastSeenAt = timestampMs;
      this.nearStartedAt = null;
      this.state = "Armed";
      return this.result("arm", timestampMs);
    }
    return this.result("none", timestampMs);
  }

  cancel(timestampMs: number): TwoHandTransformResult {
    const active = this.state === "Armed" || this.state === "Shaping";
    this.reset("Cancelled");
    return this.result(active ? "cancel" : "none", timestampMs);
  }
}

import type { ClientPoint } from "@/input/modeling-interactions";
import type { GestureSensitivity } from "./preferences";

export const GESTURE_DEAD_ZONE_PX = 6;
export const GESTURE_MAX_EFFECTIVE_DELTA_PER_FRAME_PX = 12;

export const GESTURE_SENSITIVITY_GAINS: Record<GestureSensitivity, number> = {
  low: 0.25,
  medium: 0.45,
  high: 0.7,
};

export type GestureModelingTool =
  "base" | "profile" | "local" | "rim" | "transform" | "palm-lean";

export const GESTURE_TOOL_GAINS: Record<GestureModelingTool, number> = {
  base: 0.9,
  profile: 1,
  local: 0.8,
  rim: 0.85,
  transform: 0.85,
  "palm-lean": 0.85,
};

/**
 * Converts start-relative CSS cursor movement into a lower-gain modeling
 * cursor. The desired position always comes from the captured start, while the
 * per-frame clamp only limits sudden tracking jumps on the way there.
 */
export class GestureDragMapper {
  private applied = { x: 0, y: 0 };

  constructor(
    private readonly rawStart: ClientPoint,
    private readonly effectiveStart: ClientPoint,
    private readonly sensitivity: GestureSensitivity,
    private readonly tool: GestureModelingTool,
  ) {}

  update(rawCursor: ClientPoint): ClientPoint {
    const rawX = rawCursor.x - this.rawStart.x;
    const rawY = rawCursor.y - this.rawStart.y;
    const distance = Math.hypot(rawX, rawY);
    const adjustedDistance = Math.max(0, distance - GESTURE_DEAD_ZONE_PX);
    const gain =
      GESTURE_SENSITIVITY_GAINS[this.sensitivity] *
      GESTURE_TOOL_GAINS[this.tool];
    const desiredScale =
      distance > 0 ? (adjustedDistance / distance) * gain : 0;
    const desired = { x: rawX * desiredScale, y: rawY * desiredScale };
    const stepX = desired.x - this.applied.x;
    const stepY = desired.y - this.applied.y;
    const stepDistance = Math.hypot(stepX, stepY);
    const stepScale =
      stepDistance > GESTURE_MAX_EFFECTIVE_DELTA_PER_FRAME_PX
        ? GESTURE_MAX_EFFECTIVE_DELTA_PER_FRAME_PX / stepDistance
        : 1;
    this.applied = {
      x: this.applied.x + stepX * stepScale,
      y: this.applied.y + stepY * stepScale,
    };
    return {
      x: this.effectiveStart.x + this.applied.x,
      y: this.effectiveStart.y + this.applied.y,
    };
  }

  displacement(): ClientPoint {
    return { ...this.applied };
  }
}

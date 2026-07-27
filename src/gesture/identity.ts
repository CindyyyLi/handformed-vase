import { GESTURE_CONFIG } from "./config";
import type { DetectedHand, TrackedHand } from "./types";

function centroid(hand: Pick<DetectedHand, "landmarks">): {
  x: number;
  y: number;
} {
  const indices = [0, 5, 9, 13, 17];
  const points = indices.map((index) => hand.landmarks[index]).filter(Boolean);
  return {
    x:
      points.reduce((sum, point) => sum + point.x, 0) /
      Math.max(1, points.length),
    y:
      points.reduce((sum, point) => sum + point.y, 0) /
      Math.max(1, points.length),
  };
}

function matchCost(previous: TrackedHand, next: DetectedHand): number {
  const from = centroid(previous);
  const to = centroid(next);
  const handednessPenalty = previous.handedness === next.handedness ? 0 : 0.18;
  return Math.hypot(from.x - to.x, from.y - to.y) + handednessPenalty;
}

export class HandIdentityTracker {
  private tracked = new Map<string, TrackedHand>();
  private sequence = 0;

  update(hands: DetectedHand[], timestampMs: number): TrackedHand[] {
    for (const [id, hand] of this.tracked) {
      if (timestampMs - hand.lastSeenAt > GESTURE_CONFIG.identityRetentionMs) {
        this.tracked.delete(id);
      }
    }

    const available = [...this.tracked.values()];
    const used = new Set<string>();
    const ordered = [...hands].sort(
      (first, second) => centroid(first).x - centroid(second).x,
    );
    const result = ordered.map((hand) => {
      const candidate = available
        .filter((entry) => !used.has(entry.trackingId))
        .map((entry) => ({ entry, cost: matchCost(entry, hand) }))
        .sort((first, second) => first.cost - second.cost)[0];
      const trackingId =
        candidate && candidate.cost <= GESTURE_CONFIG.identityMaximumDistance
          ? candidate.entry.trackingId
          : `${hand.handedness.toLowerCase()}-${++this.sequence}`;
      used.add(trackingId);
      const tracked: TrackedHand = {
        ...hand,
        trackingId,
        lastSeenAt: timestampMs,
      };
      this.tracked.set(trackingId, tracked);
      return tracked;
    });
    return result;
  }

  reset(): void {
    this.tracked.clear();
    this.sequence = 0;
  }
}

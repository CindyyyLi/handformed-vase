import type { DetectedHand, GestureLandmark } from "./types";
import { correctedHandedness } from "./math";

interface CategoryLike {
  categoryName?: string;
  score?: number;
}

export interface CompactHandResultLike {
  landmarks: GestureLandmark[][];
  worldLandmarks: GestureLandmark[][];
  handedness: CategoryLike[][];
}

/** Preserves every detected hand while stripping MediaPipe class instances. */
export function compactHandLandmarkerResult(
  result: CompactHandResultLike,
): DetectedHand[] {
  return result.landmarks.map((landmarks, index) => {
    const handedness = result.handedness[index]?.[0];
    return {
      landmarks: landmarks.map(({ x, y, z, visibility }) => ({
        x,
        y,
        z,
        visibility,
      })),
      worldLandmarks: (result.worldLandmarks[index] ?? []).map(
        ({ x, y, z, visibility }) => ({ x, y, z, visibility }),
      ),
      handedness: correctedHandedness(handedness?.categoryName),
      handednessScore: handedness?.score ?? 0,
    };
  });
}

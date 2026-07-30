import type { ClientBounds } from "./modeling-interactions";

export type OrbitCardPlacementMode = "right" | "left" | "top" | "bottom";

export interface OrbitCardPlacement {
  left: number;
  top: number;
  mode: OrbitCardPlacementMode;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

function intersects(first: ClientBounds, second: ClientBounds, padding = 0) {
  return !(
    first.left + first.width + padding <= second.left ||
    second.left + second.width + padding <= first.left ||
    first.top + first.height + padding <= second.top ||
    second.top + second.height + padding <= first.top
  );
}

/** Places the Orbit action card outside the visible vase before using compact fallbacks. */
export function computeOrbitCardPlacement({
  viewport,
  vase,
  card,
  obstacles = [],
  gap = 16,
  safe = 12,
}: {
  viewport: ClientBounds;
  vase: ClientBounds;
  card: { width: number; height: number };
  obstacles?: readonly ClientBounds[];
  gap?: number;
  safe?: number;
}): OrbitCardPlacement {
  const maximumLeft = viewport.left + viewport.width - card.width - safe;
  const maximumTop = viewport.top + viewport.height - card.height - safe;
  const centerTop = clamp(
    vase.top + vase.height / 2 - card.height / 2,
    viewport.top + safe,
    maximumTop,
  );
  const centerLeft = clamp(
    vase.left + vase.width / 2 - card.width / 2,
    viewport.left + safe,
    maximumLeft,
  );
  const candidates: Array<OrbitCardPlacement> = [
    {
      mode: "right",
      left: vase.left + vase.width + gap,
      top: centerTop,
    },
    {
      mode: "left",
      left: vase.left - card.width - gap,
      top: centerTop,
    },
    {
      mode: "top",
      left: centerLeft,
      top: vase.top - card.height - gap,
    },
    {
      mode: "bottom",
      left: centerLeft,
      top: vase.top + vase.height + gap,
    },
  ];
  const valid = candidates.find((candidate) => {
    const bounds = { ...candidate, width: card.width, height: card.height };
    const inside =
      bounds.left >= viewport.left + safe &&
      bounds.top >= viewport.top + safe &&
      bounds.left + bounds.width <= viewport.left + viewport.width - safe &&
      bounds.top + bounds.height <= viewport.top + viewport.height - safe;
    return (
      inside && obstacles.every((obstacle) => !intersects(bounds, obstacle, 8))
    );
  });
  if (valid) {
    return {
      ...valid,
      left: valid.left - viewport.left,
      top: valid.top - viewport.top,
    };
  }

  const fallback = candidates
    .map((candidate) => ({
      ...candidate,
      left: clamp(candidate.left, viewport.left + safe, maximumLeft),
      top: clamp(candidate.top, viewport.top + safe, maximumTop),
    }))
    .sort((first, second) => {
      const collisions = (candidate: OrbitCardPlacement) => {
        const bounds = { ...candidate, width: card.width, height: card.height };
        return (
          (intersects(bounds, vase, 8) ? 100 : 0) +
          obstacles.filter((obstacle) => intersects(bounds, obstacle, 8)).length
        );
      };
      return collisions(first) - collisions(second);
    })[0];
  return {
    ...fallback,
    left: fallback.left - viewport.left,
    top: fallback.top - viewport.top,
  };
}

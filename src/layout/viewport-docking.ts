export type ViewportDockMode = "rail" | "tray";

export interface DockRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function viewportDockMode(width: number): ViewportDockMode {
  return width >= 760 ? "rail" : "tray";
}

export function rectanglesIntersect(
  first: DockRect,
  second: DockRect,
): boolean {
  return !(
    first.left + first.width <= second.left ||
    second.left + second.width <= first.left ||
    first.top + first.height <= second.top ||
    second.top + second.height <= first.top
  );
}

export const BASE_UTILITY_ORDER = [
  "view-controls",
  "previews",
  "status",
  "camera",
  "debug",
] as const;

/** Deterministic model of the CSS grid/flex dock used by collision tests. */
export function computeViewportDockRects({
  width,
  height,
  cameraVisible,
  development = false,
}: {
  width: number;
  height: number;
  tutorialExpanded: boolean;
  cameraVisible: boolean;
  development?: boolean;
}): Record<string, DockRect> {
  const gap = 10;
  const empty = (left: number, top: number): DockRect => ({
    left,
    top,
    width: 0,
    height: 0,
  });
  if (viewportDockMode(width) === "rail") {
    const railWidth = Math.min(260, Math.max(224, width * 0.27));
    const stage = { left: 0, top: 0, width: width - railWidth - gap, height };
    const railLeft = stage.width + gap;
    let top = 0;
    const view = { left: railLeft, top, width: railWidth, height: 112 };
    top += view.height + gap;
    const previews = { left: railLeft, top, width: railWidth, height: 116 };
    top += previews.height + gap;
    const status = { left: railLeft, top, width: railWidth, height: 72 };
    top += status.height + gap;
    const camera = cameraVisible
      ? { left: railLeft, top, width: railWidth, height: 190 }
      : empty(railLeft, top);
    if (cameraVisible) top += camera.height + gap;
    const debug = development
      ? { left: railLeft, top, width: railWidth, height: 160 }
      : empty(railLeft, top);
    return {
      stage,
      view,
      previews,
      status,
      camera,
      debug,
      tutorial: empty(railLeft, 0),
    };
  }

  const trayHeight = Math.min(168, Math.max(132, height * 0.28));
  const stage = { left: 0, top: 0, width, height: height - trayHeight - gap };
  const top = stage.height + gap;
  const cardWidth = Math.min(230, Math.max(196, width * 0.32));
  let left = 0;
  const view = { left, top, width: cardWidth, height: trayHeight };
  left += view.width + gap;
  const previews = { left, top, width: cardWidth, height: trayHeight };
  left += previews.width + gap;
  const status = { left, top, width: cardWidth, height: trayHeight };
  left += status.width + gap;
  const camera = cameraVisible
    ? { left, top, width: cardWidth, height: trayHeight }
    : empty(left, top);
  if (cameraVisible) left += camera.width + gap;
  const debug = development
    ? { left, top, width: cardWidth, height: trayHeight }
    : empty(left, top);
  return {
    stage,
    view,
    previews,
    status,
    camera,
    debug,
    tutorial: empty(0, top),
  };
}

export type RimFeedbackPhase =
  "idle" | "near" | "acquired" | "selected" | "dragging" | "applied";

export function deriveRimFeedbackPhase(input: {
  releasedHandle: string | null;
  draggedHandle: string | null;
  gestureState: "none" | "near" | "acquired" | "armed" | "dragging" | "applied";
  gestureHandle: string | null;
  hoveredHandle: string | null;
  hoveredIsSelected?: boolean;
  selected: boolean;
}): RimFeedbackPhase {
  if (input.releasedHandle) return "applied";
  if (input.draggedHandle) return "dragging";
  if (input.gestureState === "dragging" && input.gestureHandle) {
    return "dragging";
  }
  if (input.gestureState === "armed" && input.gestureHandle) return "selected";
  if (input.gestureState === "acquired" && input.gestureHandle) {
    return "acquired";
  }
  if (input.gestureState === "near" && input.gestureHandle) return "near";
  if (input.hoveredHandle) {
    return input.hoveredIsSelected ? "selected" : "acquired";
  }
  return input.selected ? "selected" : "idle";
}

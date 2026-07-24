import type { VaseDesign } from "@/domain/vase-design";
import type { VaseMeshData } from "@/geometry/mesh-types";

export type PrintStatus =
  "Print Ready" | "Adjusted or Warning" | "Cannot Apply";
export type ValidationLevel = "warning" | "error";

export interface ValidationMessage {
  code: string;
  level: ValidationLevel;
  message: string;
}

export interface PrintValidationResult {
  status: PrintStatus;
  messages: ValidationMessage[];
}

const MINIMUM_WALL_THICKNESS = 2.4;
const MINIMUM_BASE_THICKNESS = 3;
const MINIMUM_OPENING_WIDTH = 20;
const MAXIMUM_PRINT_DIMENSION = 250;

function message(
  messages: ValidationMessage[],
  code: string,
  level: ValidationLevel,
  customerMessage: string,
): void {
  messages.push({ code, level, message: customerMessage });
}

export function validatePrint(
  design: VaseDesign,
  mesh?: VaseMeshData,
): PrintValidationResult {
  const messages: ValidationMessage[] = [];

  if (design.wallThickness < MINIMUM_WALL_THICKNESS) {
    message(
      messages,
      "wall-thin",
      "error",
      "Increase the wall thickness to at least 2.4 mm.",
    );
  }
  if (design.baseThickness < MINIMUM_BASE_THICKNESS) {
    message(
      messages,
      "base-thin",
      "error",
      "Increase the base thickness to at least 3 mm.",
    );
  }
  if (
    design.height > MAXIMUM_PRINT_DIMENSION ||
    design.maxWidth > MAXIMUM_PRINT_DIMENSION
  ) {
    message(
      messages,
      "too-large",
      "error",
      "This design is larger than the available print size.",
    );
  }

  const rim = design.rings.at(-1);
  if (rim) {
    const openingWidth =
      Math.min(rim.radiusX, rim.radiusY) * 2 - design.wallThickness * 2;
    if (openingWidth < MINIMUM_OPENING_WIDTH) {
      message(
        messages,
        "opening-narrow",
        "error",
        "Widen the opening so the vase can be printed reliably.",
      );
    }
  }

  for (let index = 0; index < design.rings.length; index += 1) {
    const ring = design.rings[index];
    if (
      !Number.isFinite(ring.radiusX) ||
      !Number.isFinite(ring.radiusY) ||
      ring.radiusX <= 0 ||
      ring.radiusY <= 0
    ) {
      message(
        messages,
        "invalid-radius",
        "error",
        "One height band has an invalid width.",
      );
      break;
    }
    if (Math.min(ring.radiusX, ring.radiusY) <= design.wallThickness + 4) {
      message(
        messages,
        "ring-narrow",
        "error",
        "One height band is too narrow to print.",
      );
      break;
    }

    const previous = design.rings[index - 1];
    if (
      previous &&
      (Math.abs(previous.radiusX - ring.radiusX) > 24 ||
        Math.abs(previous.radiusY - ring.radiusY) > 24)
    ) {
      message(
        messages,
        "abrupt-profile",
        "warning",
        "Soften the transition between nearby height bands.",
      );
      break;
    }
  }

  const leanDistance = Math.hypot(design.lean.x, design.lean.y);
  const baseRadius = design.rings[0]
    ? Math.min(design.rings[0].radiusX, design.rings[0].radiusY)
    : 0;
  if (leanDistance > baseRadius * 0.45) {
    message(
      messages,
      "excessive-lean",
      "warning",
      "Reduce the lean or widen the base for better balance.",
    );
  }

  const widestRadius = Math.max(
    ...design.rings.flatMap((ring) => [ring.radiusX, ring.radiusY]),
  );
  if (baseRadius < widestRadius * 0.55) {
    message(
      messages,
      "unstable-base",
      "warning",
      "Widen the base to make the vase more stable.",
    );
  }

  if (
    mesh &&
    (![...mesh.positions, ...mesh.normals].every(Number.isFinite) ||
      mesh.indices.some((index) => !Number.isInteger(index) || index < 0))
  ) {
    message(
      messages,
      "invalid-mesh",
      "error",
      "This shape could not be prepared. Try resetting the latest change.",
    );
  }

  if (mesh) {
    const meshWidth = mesh.bounds.max[0] - mesh.bounds.min[0];
    const meshHeight = mesh.bounds.max[1] - mesh.bounds.min[1];
    const meshDepth = mesh.bounds.max[2] - mesh.bounds.min[2];
    if (Math.max(meshWidth, meshHeight, meshDepth) > MAXIMUM_PRINT_DIMENSION) {
      message(
        messages,
        "mesh-too-large",
        "error",
        "This design extends beyond the available print size.",
      );
    }
  }

  const status: PrintStatus = messages.some((entry) => entry.level === "error")
    ? "Cannot Apply"
    : messages.length > 0
      ? "Adjusted or Warning"
      : "Print Ready";

  return { status, messages };
}

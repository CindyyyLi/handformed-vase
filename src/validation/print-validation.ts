import type { VaseDesign } from "@/domain/vase-design";
import type { VaseMeshData } from "@/geometry/mesh-types";

export type PrintStatus =
  "Print Ready" | "Warning — Adjusted for Printing" | "Cannot Apply";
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

export const PRINT_LIMITS = {
  minimumWallThickness: 2.4,
  minimumBaseThickness: 3,
  minimumOpeningWidth: 20,
  maximumPrintDimension: 250,
  maximumPatternDepth: 2.4,
  minimumCornerRadius: 4,
  maximumLocalIndentation: 9,
} as const;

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

  if (design.wallThickness < PRINT_LIMITS.minimumWallThickness) {
    message(
      messages,
      "wall-thin",
      "error",
      "Increase the wall thickness to at least 2.4 mm.",
    );
  }
  if (design.baseThickness < PRINT_LIMITS.minimumBaseThickness) {
    message(
      messages,
      "base-thin",
      "error",
      "Increase the base thickness to at least 3 mm.",
    );
  }
  if (
    design.height > PRINT_LIMITS.maximumPrintDimension ||
    design.maxWidth > PRINT_LIMITS.maximumPrintDimension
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
    const taperScale = 1 + design.taper.amount;
    const openingWidth =
      Math.min(rim.radiusX, rim.radiusY) * taperScale * 2 -
      design.wallThickness * 2;
    if (openingWidth < PRINT_LIMITS.minimumOpeningWidth) {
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

    const deepestIndent = Math.min(
      0,
      ...ring.localOffsets.map((offset) => offset.radialOffset),
    );
    if (deepestIndent < -PRINT_LIMITS.maximumLocalIndentation) {
      message(
        messages,
        "local-indentation",
        "warning",
        "A local indentation was softened to protect the inner wall.",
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

  if (
    design.crossSection === "square" &&
    design.cornerRadius < PRINT_LIMITS.minimumCornerRadius
  ) {
    message(
      messages,
      "corner-sharp",
      "warning",
      "The square corners were kept rounded enough for a reliable print.",
    );
  }

  if (design.surface.depth > PRINT_LIMITS.maximumPatternDepth) {
    message(
      messages,
      "pattern-deep",
      "error",
      "Reduce the surface depth to 2.4 mm or less.",
    );
  }

  const baseRing = design.rings[0];
  const baseRadius = baseRing
    ? Math.min(baseRing.radiusX, baseRing.radiusY) *
      (design.baseStyle === "footed" ? 1.12 : 1)
    : 0;
  if (design.lean.amount > baseRadius * 0.72) {
    message(
      messages,
      "excessive-lean",
      "error",
      "Reduce the lean so the center of mass stays over the base.",
    );
  } else if (design.lean.amount > baseRadius * 0.42) {
    message(
      messages,
      "excessive-lean",
      "warning",
      "The lean is close to the stable printing limit.",
    );
  }

  const widestRadius = Math.max(
    ...design.rings.flatMap((ring) => [ring.radiusX, ring.radiusY]),
  );
  if (
    baseRadius < widestRadius * 0.55 ||
    (baseRing && Math.hypot(baseRing.centerX, baseRing.centerY) > 2)
  ) {
    message(
      messages,
      "unstable-base",
      "warning",
      "Widen or recenter the base to make the vase more stable.",
    );
  }

  if (
    mesh &&
    (![...mesh.positions, ...mesh.normals].every(Number.isFinite) ||
      mesh.indices.some(
        (index) =>
          !Number.isInteger(index) ||
          index < 0 ||
          index >= mesh.positions.length / 3,
      ))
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
    if (
      Math.max(meshWidth, meshHeight, meshDepth) >
      PRINT_LIMITS.maximumPrintDimension
    ) {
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
      ? "Warning — Adjusted for Printing"
      : "Print Ready";

  return { status, messages };
}

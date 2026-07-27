import {
  sampleBodyProfileScale,
  sampleCustomCrossSectionRadius,
} from "@/domain/parametric-curves";
import type { VaseDesign } from "@/domain/vase-design";
import { getMinimumCrossSectionRadius } from "@/geometry/vase-mesh";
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
  minimumBodyScale: 10,
  maximumPrintDimension: 250,
  maximumPatternDepth: 2.4,
  minimumCornerRadius: 4,
  maximumLocalIndentation: 9,
  maximumNearbyProfileChange: 24,
  maximumConcavityRatio: 2.6,
} as const;

function message(
  messages: ValidationMessage[],
  code: string,
  level: ValidationLevel,
  customerMessage: string,
): void {
  if (messages.some((entry) => entry.code === code)) return;
  messages.push({ code, level, message: customerMessage });
}

interface Point2 {
  x: number;
  y: number;
}

function orientation(a: Point2, b: Point2, c: Point2): number {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
}

function segmentsIntersect(
  firstA: Point2,
  firstB: Point2,
  secondA: Point2,
  secondB: Point2,
): boolean {
  const first = orientation(firstA, firstB, secondA);
  const second = orientation(firstA, firstB, secondB);
  const third = orientation(secondA, secondB, firstA);
  const fourth = orientation(secondA, secondB, firstB);
  return first * second < 0 && third * fourth < 0;
}

function customSectionSelfIntersects(design: VaseDesign): boolean {
  const samples = Array.from({ length: 64 }, (_, index) => {
    const angle = (index / 64) * Math.PI * 2;
    const radius = sampleCustomCrossSectionRadius(
      design.customCrossSection,
      angle,
    );
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  for (let first = 0; first < samples.length; first += 1) {
    const firstNext = (first + 1) % samples.length;
    for (let second = first + 2; second < samples.length; second += 1) {
      const secondNext = (second + 1) % samples.length;
      if (first === secondNext || firstNext === second) continue;
      if (
        segmentsIntersect(
          samples[first],
          samples[firstNext],
          samples[second],
          samples[secondNext],
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

function validateBodyProfile(
  design: VaseDesign,
  messages: ValidationMessage[],
): void {
  const profiles =
    design.profileSymmetry === "independent"
      ? design.angularBodyProfiles.map(
          (angularProfile, index) =>
            [`angle-${index}`, angularProfile.profile] as const,
        )
      : [["shared", design.bodyProfile] as const];
  for (const [, profile] of profiles) {
    for (let index = 0; index < profile.length; index += 1) {
      const point = profile[index];
      if (!Number.isFinite(point.scale) || point.scale <= 0) {
        message(
          messages,
          "invalid-body-scale",
          "error",
          "One Body Profile point has an invalid width.",
        );
        continue;
      }
      if (point.scale < PRINT_LIMITS.minimumBodyScale) {
        message(
          messages,
          "body-scale-narrow",
          "error",
          "Widen the narrowest Body Profile point for a printable inner wall.",
        );
      }
      const previous = profile[index - 1];
      if (previous) {
        const heightGap = point.normalizedHeight - previous.normalizedHeight;
        if (heightGap <= 0) {
          message(
            messages,
            heightGap === 0 ? "duplicate-profile-height" : "profile-order",
            "error",
            heightGap === 0
              ? "Two Body Profile points occupy the same height."
              : "Body Profile points must stay ordered from bottom to top.",
          );
        } else if (
          heightGap < 0.3 &&
          Math.abs(point.scale - previous.scale) >
            PRINT_LIMITS.maximumNearbyProfileChange
        ) {
          message(
            messages,
            "abrupt-profile",
            "warning",
            "Soften the transition between nearby Body Profile points.",
          );
        }
      }
    }

    for (let sample = 0; sample <= 128; sample += 1) {
      const scale = sampleBodyProfileScale(profile, sample / 128);
      if (!Number.isFinite(scale) || scale <= 0) {
        message(
          messages,
          "profile-spline-invalid",
          "error",
          "The Body Profile curve produced an invalid intermediate width.",
        );
        break;
      }
    }
  }
  if (
    design.profileSymmetry === "independent" &&
    design.angularBodyProfiles[0].profile.some((point, pointIndex) => {
      if (
        pointIndex === 0 ||
        pointIndex === design.angularBodyProfiles[0].profile.length - 1
      ) {
        return false;
      }
      const scales = design.angularBodyProfiles.map(
        (angularProfile) => angularProfile.profile[pointIndex].scale,
      );
      return Math.max(...scales) - Math.min(...scales) > 42;
    })
  ) {
    message(
      messages,
      "extreme-asymmetry",
      "warning",
      "Soften abrupt differences around the angular body profile to reduce fragile overhangs.",
    );
  }
}

function validateCustomCrossSection(
  design: VaseDesign,
  messages: ValidationMessage[],
): void {
  if (design.crossSection !== "custom") return;
  const ordered = design.customCrossSection;
  for (let index = 0; index < ordered.length; index += 1) {
    const point = ordered[index];
    if (!Number.isFinite(point.radiusScale) || point.radiusScale <= 0) {
      message(
        messages,
        "cross-section-center",
        "error",
        "The custom Cross Section cannot cross its center.",
      );
    }
    if (index > 0 && point.angle <= ordered[index - 1].angle) {
      message(
        messages,
        "cross-section-order",
        "error",
        "Custom Cross Section points must stay in angular order.",
      );
    }
  }

  if (customSectionSelfIntersects(design)) {
    message(
      messages,
      "cross-section-self-intersection",
      "error",
      "The custom Cross Section cannot overlap itself.",
    );
  }

  const controlMinimum = Math.min(...ordered.map((point) => point.radiusScale));
  const controlMaximum = Math.max(...ordered.map((point) => point.radiusScale));
  let sampledMinimum = Infinity;
  let sampledMaximum = -Infinity;
  for (let index = 0; index < 128; index += 1) {
    const sampled = sampleCustomCrossSectionRadius(
      ordered,
      (index / 128) * Math.PI * 2,
    );
    sampledMinimum = Math.min(sampledMinimum, sampled);
    sampledMaximum = Math.max(sampledMaximum, sampled);
    if (!Number.isFinite(sampled) || sampled <= 0) {
      message(
        messages,
        "cross-section-spline-invalid",
        "error",
        "The custom Cross Section curve produced an invalid radius.",
      );
      break;
    }
  }
  if (
    sampledMinimum < controlMinimum - 0.0001 ||
    sampledMaximum > controlMaximum + 0.0001
  ) {
    message(
      messages,
      "cross-section-spline-overshoot",
      "error",
      "The custom Cross Section curve overshot its control points.",
    );
  }
  if (
    sampledMinimum > 0 &&
    sampledMaximum / sampledMinimum > PRINT_LIMITS.maximumConcavityRatio
  ) {
    message(
      messages,
      "cross-section-concavity",
      "warning",
      "Soften the deepest custom Cross Section indentation.",
    );
  }

  let minimumPhysicalRadius = Infinity;
  for (let height = 0; height <= 32; height += 1) {
    minimumPhysicalRadius = Math.min(
      minimumPhysicalRadius,
      getMinimumCrossSectionRadius(design, height / 32),
    );
  }
  if (minimumPhysicalRadius <= design.wallThickness + 2) {
    message(
      messages,
      "invalid-inner-wall-offset",
      "error",
      "Widen the custom Cross Section so its inner wall remains continuous.",
    );
  } else if (minimumPhysicalRadius <= design.wallThickness + 5) {
    message(
      messages,
      "cross-section-narrow",
      "warning",
      "One part of the custom Cross Section is close to the inner-wall limit.",
    );
  }
}

function validateMeshTopology(
  mesh: VaseMeshData,
  messages: ValidationMessage[],
): void {
  const vertexKey = (index: number) => {
    const offset = index * 3;
    return `${mesh.positions[offset].toFixed(4)},${mesh.positions[
      offset + 1
    ].toFixed(4)},${mesh.positions[offset + 2].toFixed(4)}`;
  };
  const edges = new Map<string, number>();
  let degenerate = false;
  for (let index = 0; index < mesh.indices.length; index += 3) {
    const vertices = [
      vertexKey(mesh.indices[index]),
      vertexKey(mesh.indices[index + 1]),
      vertexKey(mesh.indices[index + 2]),
    ];
    if (new Set(vertices).size < 3) degenerate = true;
    for (const [first, second] of [
      [vertices[0], vertices[1]],
      [vertices[1], vertices[2]],
      [vertices[2], vertices[0]],
    ]) {
      const edge = first < second ? `${first}|${second}` : `${second}|${first}`;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  if (degenerate) {
    message(
      messages,
      "degenerate-triangle",
      "error",
      "The mesh contains a collapsed surface area; soften the latest detail.",
    );
  }
  if ([...edges.values()].some((count) => count !== 2)) {
    message(
      messages,
      "mesh-not-manifold",
      "error",
      "The printable shell is not closed and manifold; soften the latest extreme edit.",
    );
  }
  const baseY = mesh.bounds.min[1];
  const baseVertices = mesh.positions.filter(
    (_value, index) =>
      index % 3 === 1 && Math.abs(mesh.positions[index] - baseY) < 0.001,
  );
  if (baseVertices.length < 3) {
    message(
      messages,
      "base-not-flat",
      "error",
      "Choose a flatter base so the vase can sit securely on the print bed.",
    );
  }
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

  validateBodyProfile(design, messages);
  validateCustomCrossSection(design, messages);

  const openingWidth =
    getMinimumCrossSectionRadius(design, 1) * 2 - design.wallThickness * 2;
  if (openingWidth < PRINT_LIMITS.minimumOpeningWidth) {
    message(
      messages,
      "opening-narrow",
      "error",
      "Widen the opening so the vase can be printed reliably.",
    );
  }

  for (const ring of design.rings) {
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
        "One saved local-detail band has an invalid width.",
      );
      break;
    }
    if (
      !Number.isFinite(ring.centerX) ||
      !Number.isFinite(ring.centerY) ||
      !Number.isFinite(ring.rotation)
    ) {
      message(
        messages,
        "invalid-local-detail",
        "error",
        "One saved local-detail band is invalid.",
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

  if (
    design.surface.pattern !== "none" &&
    design.surface.intensity === "bold" &&
    design.surface.depth * 1.9 > PRINT_LIMITS.maximumPatternDepth
  ) {
    message(
      messages,
      "pattern-bold-clamped",
      "warning",
      "Bold relief is limited on narrow areas to protect the printable wall.",
    );
  }

  const baseRadius = getMinimumCrossSectionRadius(design, 0);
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
    ...design.bodyProfile.map((point) => point.scale),
    ...design.angularBodyProfiles.flatMap((angularProfile) =>
      angularProfile.profile.map((point) => point.scale),
    ),
  );
  const baseRing = design.rings[0];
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
    validateMeshTopology(mesh, messages);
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

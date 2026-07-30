import type { CustomCrossSectionPoint, VaseDesign } from "@/domain/vase-design";
import type { DesignCommand } from "@/editor/commands";
import type { ClayResponse } from "@/gesture/base-clay-types";

const TAU = Math.PI * 2;
const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

export interface ClayResponseSettings {
  maximumInward: number;
  maximumOutward: number;
  responsePower: number;
  localFalloffRadians: number;
  axisMinimumScale: number;
  axisMaximumScale: number;
  perpendicularCompensation: number;
}

export const CLAY_RESPONSE_SETTINGS: Record<
  ClayResponse,
  ClayResponseSettings
> = {
  soft: {
    maximumInward: 0.34,
    maximumOutward: 0.42,
    responsePower: 1.55,
    localFalloffRadians: 1.05,
    axisMinimumScale: 0.7,
    axisMaximumScale: 1.34,
    perpendicularCompensation: 0.42,
  },
  balanced: {
    maximumInward: 0.25,
    maximumOutward: 0.32,
    responsePower: 1.7,
    localFalloffRadians: 0.82,
    axisMinimumScale: 0.76,
    axisMaximumScale: 1.27,
    perpendicularCompensation: 0.34,
  },
  firm: {
    maximumInward: 0.17,
    maximumOutward: 0.22,
    responsePower: 1.9,
    localFalloffRadians: 0.64,
    axisMinimumScale: 0.82,
    axisMaximumScale: 1.2,
    perpendicularCompensation: 0.24,
  },
};

export function wrappedAngularDistance(first: number, second: number): number {
  return Math.abs(
    Math.atan2(Math.sin(first - second), Math.cos(first - second)),
  );
}

export function clayFalloffWeight(
  angle: number,
  contactAngle: number,
  radius: number,
): number {
  const normalized = wrappedAngularDistance(angle, contactAngle) / radius;
  if (normalized >= 1) return 0;
  return (Math.cos(normalized * Math.PI) + 1) / 2;
}

function contourCommand(points: CustomCrossSectionPoint[]): DesignCommand {
  return { type: "SET_CROSS_SECTION_POINTS", points };
}

/**
 * Local squeeze always evaluates from the captured design. The returned
 * command is therefore stable when replayed at different camera frame rates.
 */
export function localSqueezeCommand(
  snapshot: VaseDesign,
  contactAngle: number,
  compression: number,
  response: ClayResponse,
): { command: DesignCommand | null; amount: number; falloff: number } {
  const settings = CLAY_RESPONSE_SETTINGS[response];
  const normalized = clamp(compression, 0, 1);
  const amount = settings.maximumInward * normalized ** settings.responsePower;
  if (amount < 0.0025) {
    return { command: null, amount: 0, falloff: settings.localFalloffRadians };
  }
  if (snapshot.crossSection !== "custom") {
    const xWeight = Math.cos(contactAngle) ** 2;
    const zWeight = Math.sin(contactAngle) ** 2;
    return {
      command: {
        type: "SET_BASE_PROPORTIONS",
        scaleX: snapshot.baseTransform.scale.x * (1 - amount * xWeight),
        scaleZ: snapshot.baseTransform.scale.z * (1 - amount * zWeight),
      },
      amount,
      falloff: settings.localFalloffRadians,
    };
  }
  const points = snapshot.customCrossSection.map((point) => ({
    ...point,
    radiusScale: clamp(
      point.radiusScale -
        amount *
          clayFalloffWeight(
            point.angle,
            contactAngle,
            settings.localFalloffRadians,
          ),
      0.35,
      1.6,
    ),
  }));
  return {
    command: contourCommand(points),
    amount,
    falloff: settings.localFalloffRadians,
  };
}

export interface PullMappingInput {
  snapshot: VaseDesign;
  contactAngle: number;
  radialPixels: number;
  tangentialPixels: number;
  unitRadiusPixels: number;
  response: ClayResponse;
}

/** Pinch-and-Pull stretches a smooth local arc instead of one numbered point. */
export function localPullCommand({
  snapshot,
  contactAngle,
  radialPixels,
  tangentialPixels,
  unitRadiusPixels,
  response,
}: PullMappingInput): {
  command: DesignCommand | null;
  amount: number;
  contactAngle: number;
  falloff: number;
} {
  const settings = CLAY_RESPONSE_SETTINGS[response];
  const outward = clamp(radialPixels / 110, 0, 1);
  const amount = settings.maximumOutward * outward ** 1.35;
  const movedContactAngle =
    contactAngle +
    clamp(
      tangentialPixels / Math.max(40, unitRadiusPixels),
      -settings.localFalloffRadians * 0.45,
      settings.localFalloffRadians * 0.45,
    );
  if (amount < 0.0025) {
    return {
      command: null,
      amount: 0,
      contactAngle: movedContactAngle,
      falloff: settings.localFalloffRadians,
    };
  }
  if (snapshot.crossSection !== "custom") {
    const xWeight = Math.cos(movedContactAngle) ** 2;
    const zWeight = Math.sin(movedContactAngle) ** 2;
    return {
      command: {
        type: "SET_BASE_PROPORTIONS",
        scaleX: snapshot.baseTransform.scale.x * (1 + amount * xWeight),
        scaleZ: snapshot.baseTransform.scale.z * (1 + amount * zWeight),
      },
      amount,
      contactAngle: movedContactAngle,
      falloff: settings.localFalloffRadians,
    };
  }
  return {
    command: contourCommand(
      snapshot.customCrossSection.map((point) => ({
        ...point,
        radiusScale: clamp(
          point.radiusScale +
            amount *
              clayFalloffWeight(
                point.angle,
                movedContactAngle,
                settings.localFalloffRadians,
              ),
          0.35,
          1.6,
        ),
      })),
    ),
    amount,
    contactAngle: movedContactAngle,
    falloff: settings.localFalloffRadians,
  };
}

/**
 * Applies a captured-axis anisotropic scale in polar form. The restrained
 * perpendicular response gives a clay-like area-conservation cue without
 * allowing noisy hands to rotate the axis after acquisition.
 */
export function twoHandBaseShapeCommand(
  snapshot: VaseDesign,
  capturedAxisAngle: number,
  distanceRatio: number,
  response: ClayResponse,
  rotationDelta = 0,
): {
  command: DesignCommand | null;
  axisScale: number;
  perpendicularScale: number;
} {
  const settings = CLAY_RESPONSE_SETTINGS[response];
  const axisScale = clamp(
    distanceRatio,
    settings.axisMinimumScale,
    settings.axisMaximumScale,
  );
  const areaCompensation = 1 / Math.sqrt(Math.max(0.2, axisScale));
  const perpendicularScale =
    1 + (areaCompensation - 1) * settings.perpendicularCompensation;
  if (snapshot.crossSection !== "custom") {
    const horizontalAxis =
      Math.abs(Math.cos(capturedAxisAngle)) >= Math.SQRT1_2;
    return {
      command:
        Math.abs(axisScale - 1) < 0.008 && Math.abs(rotationDelta) < 0.01
          ? null
          : {
              type: "SET_BASE_PROPORTIONS",
              scaleX: horizontalAxis
                ? snapshot.baseTransform.scale.x * axisScale
                : snapshot.baseTransform.scale.x * perpendicularScale,
              scaleZ: horizontalAxis
                ? snapshot.baseTransform.scale.z * perpendicularScale
                : snapshot.baseTransform.scale.z * axisScale,
              rotation:
                snapshot.baseTransform.rotation +
                (rotationDelta * 180) / Math.PI,
            },
      axisScale,
      perpendicularScale,
    };
  }
  if (Math.abs(axisScale - 1) < 0.008 && Math.abs(rotationDelta) < 0.01) {
    return { command: null, axisScale: 1, perpendicularScale: 1 };
  }
  const points = snapshot.customCrossSection.map((point) => {
    const relative = point.angle - capturedAxisAngle;
    const scale = Math.hypot(
      Math.cos(relative) * axisScale,
      Math.sin(relative) * perpendicularScale,
    );
    return {
      ...point,
      angle: normalizeAngle(point.angle + rotationDelta),
      radiusScale: clamp(point.radiusScale * scale, 0.35, 1.6),
    };
  });
  return { command: contourCommand(points), axisScale, perpendicularScale };
}

/** Shared projected-handle mapping used by pointer, Precision Pinch, and Dwell. */
export function presetProportionCommand(
  snapshot: VaseDesign,
  axis: "x" | "z",
  sign: -1 | 1,
  deltaPixels: number,
  unitRadiusPixels: number,
): DesignCommand | null {
  if (snapshot.crossSection === "custom" || snapshot.mode === "wheel") {
    return null;
  }
  const current = snapshot.baseTransform.scale[axis];
  const next = clamp(
    current + (deltaPixels * sign) / Math.max(36, unitRadiusPixels),
    0.55,
    1.6,
  );
  if (Math.abs(next - current) < 0.001) return null;
  return {
    type: "SET_BASE_PROPORTIONS",
    ...(axis === "x" ? { scaleX: next } : { scaleZ: next }),
  };
}

export interface ProjectedOutlineSample {
  angle: number;
  x: number;
  y: number;
  radiusScale: number;
  unitRadiusPx: number;
}

export function nearestProjectedOutlineSample(
  samples: readonly ProjectedOutlineSample[],
  cursor: { x: number; y: number },
): (ProjectedOutlineSample & { distance: number }) | null {
  let nearest: (ProjectedOutlineSample & { distance: number }) | null = null;
  for (const sample of samples) {
    const distance = Math.hypot(sample.x - cursor.x, sample.y - cursor.y);
    if (!nearest || distance < nearest.distance)
      nearest = { ...sample, distance };
  }
  return nearest;
}

export function normalizedCompression(
  baselineGap: number,
  currentGap: number,
): number {
  if (baselineGap <= 0.0001) return 0;
  return clamp((baselineGap - currentGap) / baselineGap, 0, 1);
}

export function normalizeAngle(angle: number): number {
  return ((angle % TAU) + TAU) % TAU;
}

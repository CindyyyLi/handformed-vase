import { normalizeAngle, sampleBodyProfileScale } from "./parametric-curves";
import type { AngularBodyProfile, BodyProfilePoint } from "./vase-design";

export const ANGULAR_BODY_PROFILE_COUNT = 32;
export const ANGULAR_BODY_EDIT_FALLOFF_RADIANS = Math.PI / 3;

const TAU = Math.PI * 2;

function smoothstep(value: number): number {
  const amount = Math.min(1, Math.max(0, value));
  return amount * amount * (3 - 2 * amount);
}

export function angularDistance(first: number, second: number): number {
  return Math.abs(
    Math.atan2(Math.sin(first - second), Math.cos(first - second)),
  );
}

export function createAngularBodyProfiles(
  profile: BodyProfilePoint[],
): AngularBodyProfile[] {
  return Array.from({ length: ANGULAR_BODY_PROFILE_COUNT }, (_, index) => ({
    angle: (index / ANGULAR_BODY_PROFILE_COUNT) * TAU,
    profile: structuredClone(profile),
  }));
}

function migrationHeights(
  shared: BodyProfilePoint[],
  left: BodyProfilePoint[],
  right: BodyProfilePoint[],
): number[] {
  const heights = Array.from(
    new Set(
      [...shared, ...left, ...right].map((point) => point.normalizedHeight),
    ),
  ).sort((a, b) => a - b);
  if (heights.length <= 16) return heights;
  return Array.from({ length: 16 }, (_, index) => index / 15);
}

/** Maps the Version 4 ±X side model into the periodic field it represented. */
export function migrateSideProfilesToAngularField(
  shared: BodyProfilePoint[],
  left: BodyProfilePoint[],
  right: BodyProfilePoint[],
): AngularBodyProfile[] {
  const heights = migrationHeights(shared, left, right);
  return Array.from({ length: ANGULAR_BODY_PROFILE_COUNT }, (_, angleIndex) => {
    const angle = (angleIndex / ANGULAR_BODY_PROFILE_COUNT) * TAU;
    const cosine = Math.cos(angle);
    const side = cosine < 0 ? left : right;
    const sideWeight = cosine * cosine;
    return {
      angle,
      profile: heights.map((normalizedHeight, heightIndex) => {
        const sharedScale = sampleBodyProfileScale(shared, normalizedHeight);
        const sideScale = sampleBodyProfileScale(side, normalizedHeight);
        return {
          id:
            heightIndex === 0
              ? "profile-bottom"
              : heightIndex === heights.length - 1
                ? "profile-top"
                : `profile-angular-${heightIndex}`,
          normalizedHeight,
          scale: sharedScale + (sideScale - sharedScale) * sideWeight,
        };
      }),
    };
  });
}

function angularSamples(
  profiles: AngularBodyProfile[],
  requestedAngle: number,
): { lower: AngularBodyProfile; upper: AngularBodyProfile; amount: number } {
  const angle = normalizeAngle(requestedAngle);
  const scaled = (angle / TAU) * profiles.length;
  const lowerIndex = Math.floor(scaled) % profiles.length;
  const upperIndex = (lowerIndex + 1) % profiles.length;
  return {
    lower: profiles[lowerIndex],
    upper: profiles[upperIndex],
    amount: smoothstep(scaled - Math.floor(scaled)),
  };
}

export function sampleAngularBodyProfileScale(
  profiles: AngularBodyProfile[],
  normalizedHeight: number,
  angle: number,
): number {
  const { lower, upper, amount } = angularSamples(profiles, angle);
  const lowerScale = sampleBodyProfileScale(lower.profile, normalizedHeight);
  const upperScale = sampleBodyProfileScale(upper.profile, normalizedHeight);
  return lowerScale + (upperScale - lowerScale) * amount;
}

export function sampleAngularBodyProfile(
  profiles: AngularBodyProfile[],
  angle: number,
): BodyProfilePoint[] {
  const reference = profiles[0]?.profile ?? [];
  return reference.map((point) => ({
    ...point,
    scale: sampleAngularBodyProfileScale(
      profiles,
      point.normalizedHeight,
      angle,
    ),
  }));
}

export function angularEditWeights(
  profiles: AngularBodyProfile[],
  targetAngle: number,
): number[] {
  const raw = profiles.map((profile) => {
    const distance = angularDistance(profile.angle, targetAngle);
    if (distance >= ANGULAR_BODY_EDIT_FALLOFF_RADIANS) return 0;
    return (
      0.5 +
      0.5 * Math.cos((distance / ANGULAR_BODY_EDIT_FALLOFF_RADIANS) * Math.PI)
    );
  });
  const { lower, upper, amount } = angularSamples(
    profiles.map((profile, index) => ({
      angle: profile.angle,
      profile: [
        { id: "weight", normalizedHeight: 0, scale: raw[index] },
        { id: "weight-end", normalizedHeight: 1, scale: raw[index] },
      ],
    })),
    targetAngle,
  );
  const lowerIndex = profiles.findIndex(
    (profile) => profile.angle === lower.angle,
  );
  const upperIndex = profiles.findIndex(
    (profile) => profile.angle === upper.angle,
  );
  const targetWeight =
    raw[lowerIndex] + (raw[upperIndex] - raw[lowerIndex]) * amount;
  return raw.map((weight) =>
    targetWeight <= Number.EPSILON ? 0 : weight / targetWeight,
  );
}

export function viewSideDirection(
  cameraAzimuth: number,
  side: "left" | "right",
): number {
  return normalizeAngle(
    cameraAzimuth + (side === "left" ? Math.PI / 2 : -Math.PI / 2),
  );
}

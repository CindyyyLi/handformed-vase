import {
  LOCAL_SECTOR_COUNT,
  type VaseDesign,
  type VaseRing,
} from "@/domain/vase-design";
import {
  sampleBodyProfileScale,
  sampleCustomCrossSectionRadius,
} from "@/domain/parametric-curves";
import { sampleAngularBodyProfileScale } from "@/domain/angular-profile";
import type {
  CrossSectionPoint,
  MeshGenerationOptions,
  VaseMeshData,
} from "./mesh-types";
import {
  createSpineFrames,
  framePoint,
  rimInfluenceStrength,
  rotateFrame,
  sampleRimSculptOffset,
  type SpineFrame,
} from "./rim-spine";

const EPSILON = 0.001;

interface ProfileSample {
  radiusX: number;
  radiusY: number;
  centerX: number;
  centerY: number;
  rotation: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function interpolate(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

function smoothstep(amount: number): number {
  const value = clamp(amount, 0, 1);
  return value * value * (3 - 2 * value);
}

function interpolateRings(
  lower: VaseRing,
  upper: VaseRing,
  normalizedHeight: number,
): ProfileSample {
  const span = upper.normalizedHeight - lower.normalizedHeight;
  const rawAmount =
    span <= EPSILON ? 0 : (normalizedHeight - lower.normalizedHeight) / span;
  const amount = smoothstep(rawAmount);

  return {
    radiusX: interpolate(lower.radiusX, upper.radiusX, amount),
    radiusY: interpolate(lower.radiusY, upper.radiusY, amount),
    centerX: interpolate(lower.centerX, upper.centerX, amount),
    centerY: interpolate(lower.centerY, upper.centerY, amount),
    rotation: interpolate(lower.rotation, upper.rotation, amount),
  };
}

function surroundingRings(
  design: VaseDesign,
  normalizedHeight: number,
): { lower: VaseRing; upper: VaseRing; amount: number } {
  const t = clamp(normalizedHeight, 0, 1);
  for (let index = 0; index < design.rings.length - 1; index += 1) {
    const lower = design.rings[index];
    const upper = design.rings[index + 1];
    if (t >= lower.normalizedHeight && t <= upper.normalizedHeight) {
      const span = upper.normalizedHeight - lower.normalizedHeight;
      return {
        lower,
        upper,
        amount: smoothstep(
          span <= EPSILON ? 0 : (t - lower.normalizedHeight) / span,
        ),
      };
    }
  }
  const last = design.rings.at(-1);
  if (!last) throw new Error("A vase requires at least one ring.");
  return { lower: last, upper: last, amount: 0 };
}

export function transformInfluence(
  normalizedHeight: number,
  influence: VaseDesign["twist"]["influence"],
): number {
  const t = clamp(normalizedHeight, 0, 1);
  if (influence === "top") return smoothstep((t - 0.48) / 0.52);
  if (influence === "middle") return Math.sin(Math.PI * t);
  return t;
}

export function sampleProfile(
  design: VaseDesign,
  normalizedHeight: number,
): ProfileSample {
  const t = clamp(normalizedHeight, 0, 1);
  const lastRing = design.rings.at(-1);
  if (!lastRing) throw new Error("A vase requires at least one ring.");

  let sample: ProfileSample = {
    radiusX: lastRing.radiusX,
    radiusY: lastRing.radiusY,
    centerX: lastRing.centerX,
    centerY: lastRing.centerY,
    rotation: lastRing.rotation,
  };

  for (let index = 0; index < design.rings.length - 1; index += 1) {
    const lower = design.rings[index];
    const upper = design.rings[index + 1];
    if (t >= lower.normalizedHeight && t <= upper.normalizedHeight) {
      sample = interpolateRings(lower, upper, t);
      break;
    }
  }

  const taperScale = Math.max(0.55, 1 + design.taper.amount * t);
  const bodyScale = sampleBodyProfileScale(design.bodyProfile, t);
  return {
    radiusX: bodyScale * taperScale,
    radiusY:
      bodyScale * (design.crossSection === "oval" ? 0.76 : 1) * taperScale,
    centerX: sample.centerX,
    centerY: sample.centerY,
    rotation:
      sample.rotation +
      design.twist.amount * transformInfluence(t, design.twist.influence),
  };
}

export function sampleProfileScaleAtAngle(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
): number {
  const shared = sampleBodyProfileScale(design.bodyProfile, normalizedHeight);
  if (design.mode !== "freeform" || design.profileSymmetry !== "independent") {
    return shared;
  }
  return sampleAngularBodyProfileScale(
    design.angularBodyProfiles,
    normalizedHeight,
    angle,
  );
}

function sampleRingAngularOffset(ring: VaseRing, angle: number): number {
  const normalized =
    (((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
  const sector = normalized * LOCAL_SECTOR_COUNT;
  const lowerIndex = Math.floor(sector) % LOCAL_SECTOR_COUNT;
  const upperIndex = (lowerIndex + 1) % LOCAL_SECTOR_COUNT;
  const amount = smoothstep(sector - Math.floor(sector));
  return interpolate(
    ring.localOffsets[lowerIndex]?.radialOffset ?? 0,
    ring.localOffsets[upperIndex]?.radialOffset ?? 0,
    amount,
  );
}

export function sampleLocalOffset(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
): number {
  const { lower, upper, amount } = surroundingRings(design, normalizedHeight);
  return interpolate(
    sampleRingAngularOffset(lower, angle),
    sampleRingAngularOffset(upper, angle),
    amount,
  );
}

function signedPower(value: number, power: number): number {
  return Math.sign(value) * Math.pow(Math.abs(value), power);
}

function crossSectionCoordinate(
  design: VaseDesign,
  angle: number,
  radiusX: number,
  radiusY: number,
  inset: number,
  radialOffset: number,
  customRadiusScale?: number,
): { x: number; z: number } {
  if (design.crossSection === "custom") {
    const radius = Math.max(
      EPSILON,
      radiusX *
        (customRadiusScale ??
          sampleCustomCrossSectionRadius(design.customCrossSection, angle)) -
        inset +
        radialOffset,
    );
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  }

  const rotation = (design.baseTransform.rotation * Math.PI) / 180;
  const localAngle = angle - rotation;
  const adjustedRadiusX = Math.max(
    EPSILON,
    radiusX * design.baseTransform.scale.x - inset + radialOffset,
  );
  const adjustedRadiusY = Math.max(
    EPSILON,
    radiusY * design.baseTransform.scale.z - inset + radialOffset,
  );
  const rotateToWorld = (point: { x: number; z: number }) => ({
    x: point.x * Math.cos(rotation) - point.z * Math.sin(rotation),
    z: point.x * Math.sin(rotation) + point.z * Math.cos(rotation),
  });
  if (design.crossSection === "triangle") {
    const sectorSize = (Math.PI * 2) / 3;
    const oriented = localAngle + Math.PI / 2;
    const sector =
      ((((oriented + Math.PI / 3) % sectorSize) + sectorSize) % sectorSize) -
      Math.PI / 3;
    const polygonRadius = Math.cos(Math.PI / 3) / Math.cos(sector);
    const softness = clamp((design.cornerRadius - 3) / 42, 0, 0.5);
    const sectionRadius = interpolate(polygonRadius, 1, softness);
    return rotateToWorld({
      x:
        Math.cos(localAngle) *
        Math.max(
          EPSILON,
          radiusX * design.baseTransform.scale.x * sectionRadius -
            inset +
            radialOffset,
        ),
      z:
        Math.sin(localAngle) *
        Math.max(
          EPSILON,
          radiusY * design.baseTransform.scale.z * sectionRadius -
            inset +
            radialOffset,
        ),
    });
  }
  if (design.crossSection !== "square") {
    return rotateToWorld({
      x: Math.cos(localAngle) * adjustedRadiusX,
      z: Math.sin(localAngle) * adjustedRadiusY,
    });
  }

  const normalizedCorner = clamp(
    design.cornerRadius / (Math.min(adjustedRadiusX, adjustedRadiusY) * 0.55),
    0.08,
    0.95,
  );
  const exponent = interpolate(10, 2.35, normalizedCorner);
  const power = 2 / exponent;
  return rotateToWorld({
    x: signedPower(Math.cos(localAngle), power) * adjustedRadiusX,
    z: signedPower(Math.sin(localAngle), power) * adjustedRadiusY,
  });
}

export function getMinimumCrossSectionRadius(
  design: VaseDesign,
  normalizedHeight: number,
  inset = 0,
): number {
  const profile = sampleProfile(design, normalizedHeight);
  const scale = baseScale(design, normalizedHeight);
  const rimStrength = rimInfluenceStrength(
    normalizedHeight,
    design.rim.influence,
  );
  const rimScaleMinimum = Math.min(
    interpolate(1, design.rim.scale.x, rimStrength),
    interpolate(1, design.rim.scale.z, rimStrength),
  );
  const independentMinimum =
    design.mode === "freeform" && design.profileSymmetry === "independent"
      ? Math.min(
          ...design.angularBodyProfiles.map((angularProfile) =>
            sampleBodyProfileScale(angularProfile.profile, normalizedHeight),
          ),
        ) /
        Math.max(
          EPSILON,
          sampleBodyProfileScale(design.bodyProfile, normalizedHeight),
        )
      : 1;
  if (design.crossSection === "custom") {
    let minimum = Infinity;
    for (let index = 0; index < 128; index += 1) {
      minimum = Math.min(
        minimum,
        profile.radiusX *
          rimScaleMinimum *
          independentMinimum *
          scale *
          sampleCustomCrossSectionRadius(
            design.customCrossSection,
            (index / 128) * Math.PI * 2,
          ),
      );
    }
    return Math.max(EPSILON, minimum - inset);
  }
  const presetMinimum =
    design.crossSection === "triangle"
      ? interpolate(0.5, 1, clamp((design.cornerRadius - 3) / 42, 0, 0.5))
      : 1;
  return Math.max(
    EPSILON,
    Math.min(profile.radiusX, profile.radiusY) *
      Math.min(design.baseTransform.scale.x, design.baseTransform.scale.z) *
      presetMinimum *
      rimScaleMinimum *
      scale *
      independentMinimum -
      inset,
  );
}

function rimStrength(normalizedHeight: number): number {
  return smoothstep((normalizedHeight - 0.84) / 0.16);
}

function rimRadialOffset(
  design: VaseDesign,
  normalizedHeight: number,
  baseRadius: number,
): number {
  const strength = rimStrength(normalizedHeight);
  if (design.rimStyle === "flared") return baseRadius * 0.12 * strength;
  if (design.rimStyle === "folded") {
    return 3.5 * strength + Math.sin(strength * Math.PI) * 3;
  }
  return 0;
}

function baseScale(design: VaseDesign, normalizedHeight: number): number {
  const t = clamp(normalizedHeight / 0.12, 0, 1);
  if (design.baseStyle === "rounded") return 0.94 + 0.06 * smoothstep(t);
  if (design.baseStyle === "footed") return 1 + 0.12 * (1 - smoothstep(t));
  return 1;
}

export function sampleSurfaceOffset(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
): number {
  if (design.surface.pattern === "none" || design.surface.depth <= 0) return 0;
  const localRadius = Math.max(
    EPSILON,
    sampleProfileScaleAtAngle(design, normalizedHeight, angle),
  );
  const intensityScale = {
    subtle: 0.55,
    defined: 1,
    bold: 1.9,
  }[design.surface.intensity];
  const patternScale =
    design.surface.pattern === "wideRibs"
      ? 1.35
      : design.surface.pattern === "fineRibs"
        ? 0.9
        : 1.15;
  const depth = Math.min(
    4,
    localRadius * 0.1,
    design.surface.depth * intensityScale * patternScale,
  );
  const frequency = design.surface.frequency;
  let phase: number;
  if (design.surface.direction === "horizontal") {
    phase = normalizedHeight * Math.PI * 2 * frequency;
  } else if (design.surface.direction === "spiral") {
    phase = angle * frequency + normalizedHeight * Math.PI * 6;
  } else {
    phase = angle * frequency;
  }

  if (design.surface.pattern === "wideRibs") {
    return Math.pow(0.5 + 0.5 * Math.cos(phase), 2) * depth;
  }
  if (design.surface.pattern === "fineRibs") {
    return Math.pow(0.5 + 0.5 * Math.cos(phase), 4) * depth;
  }
  return (0.5 + 0.5 * Math.sin(phase)) * depth;
}

/**
 * Deterministic printable-geometry order:
 * 1. starting cross-section and Body Profile / angular Independent Sides;
 * 2. taper and base shaping;
 * 3. rim Resize through the selected vertical influence;
 * 4. ring-local detail, printable rim style, and printable surface pattern;
 * 5. periodic rim-local Sculpt offsets (shared by the outer and inner lip);
 * 6. transported spine frame placement plus intentional Twist;
 * 7. local-frame wall inset for the inner shell.
 */
function sectionPoint(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
  inset: number,
  sampledProfile?: ProfileSample,
  customRadiusScale?: number,
  sampledFrame?: SpineFrame,
): CrossSectionPoint {
  const profile = sampledProfile ?? sampleProfile(design, normalizedHeight);
  const scale = baseScale(design, normalizedHeight);
  const rimTransformStrength = rimInfluenceStrength(
    normalizedHeight,
    design.rim.influence,
  );
  const rimScaleX = interpolate(1, design.rim.scale.x, rimTransformStrength);
  const rimScaleZ = interpolate(1, design.rim.scale.z, rimTransformStrength);
  const sharedScale = Math.max(
    EPSILON,
    sampleBodyProfileScale(design.bodyProfile, normalizedHeight),
  );
  const asymmetricScale =
    sampleProfileScaleAtAngle(design, normalizedHeight, angle) / sharedScale;
  const baseRadiusX = Math.max(
    EPSILON,
    profile.radiusX * scale * asymmetricScale * rimScaleX,
  );
  const baseRadiusY = Math.max(
    EPSILON,
    profile.radiusY * scale * asymmetricScale * rimScaleZ,
  );
  const localOffset = sampleLocalOffset(design, normalizedHeight, angle);
  const patternOffset =
    inset > 0 ? 0 : sampleSurfaceOffset(design, normalizedHeight, angle);
  const rimOffset = rimRadialOffset(
    design,
    normalizedHeight,
    Math.max(
      EPSILON,
      design.crossSection === "custom"
        ? baseRadiusX *
            Math.min(
              ...design.customCrossSection.map((point) => point.radiusScale),
            ) -
            inset
        : Math.min(baseRadiusX, baseRadiusY) - inset,
    ),
  );
  const radialOffset = localOffset + patternOffset + rimOffset;
  const local = crossSectionCoordinate(
    design,
    angle,
    baseRadiusX,
    baseRadiusY,
    inset,
    radialOffset,
    customRadiusScale,
  );
  const wavyHeight =
    design.rimStyle === "wavy"
      ? Math.sin(angle * 3) * 3 * rimStrength(normalizedHeight)
      : 0;
  const rimSculpt = sampleRimSculptOffset(design, normalizedHeight, angle);

  const frame = rotateFrame(
    sampledFrame ?? createSpineFrames(design, [normalizedHeight])[0],
    profile.rotation,
  );
  if (design.rim.compatibility === "legacyLean") {
    return framePoint(
      frame,
      {
        x: local.x + rimSculpt.x,
        y: wavyHeight + rimSculpt.y,
        z: local.z + rimSculpt.z,
      },
      { x: profile.centerX, z: profile.centerY },
    );
  }
  return framePoint(frame, {
    x: local.x + profile.centerX + rimSculpt.x,
    y: wavyHeight + rimSculpt.y,
    z: local.z + profile.centerY + rimSculpt.z,
  });
}

export function getCrossSectionPoint(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
  inset = 0,
): CrossSectionPoint {
  return sectionPoint(design, normalizedHeight, angle, inset);
}

export function getCrossSectionPoints(
  design: VaseDesign,
  normalizedHeight: number,
  radialSegments = 96,
  inset = 0,
): CrossSectionPoint[] {
  const points: CrossSectionPoint[] = [];
  const frame = createSpineFrames(design, [normalizedHeight])[0];
  for (let segment = 0; segment <= radialSegments; segment += 1) {
    const angle = (segment / radialSegments) * Math.PI * 2;
    points.push(
      sectionPoint(
        design,
        normalizedHeight,
        angle,
        inset,
        undefined,
        undefined,
        frame,
      ),
    );
  }
  return points;
}

export interface SilhouetteSample {
  angle: number;
  screenDistance: number;
}

/**
 * Finds the object-space pre-transform direction currently forming a visible
 * silhouette edge. Projection includes cross-section style, twist, lean, local
 * detail, and the angular body field, while the returned angle stays in the
 * local shape frame used by body-profile commands.
 */
export function getViewSilhouetteSample(
  design: VaseDesign,
  normalizedHeight: number,
  cameraAzimuth: number,
  side: "left" | "right",
): SilhouetteSample {
  const screenRightX = Math.sin(cameraAzimuth);
  const screenRightZ = -Math.cos(cameraAzimuth);
  let selected: SilhouetteSample = {
    angle: side === "left" ? Math.PI : 0,
    screenDistance: side === "left" ? Infinity : -Infinity,
  };
  for (let index = 0; index < 96; index += 1) {
    const angle = (index / 96) * Math.PI * 2;
    const point = sectionPoint(design, normalizedHeight, angle, 0);
    const screenDistance = point.x * screenRightX + point.z * screenRightZ;
    const better =
      side === "left"
        ? screenDistance < selected.screenDistance
        : screenDistance > selected.screenDistance;
    if (better) selected = { angle, screenDistance };
  }
  return selected;
}

function appendPoint(positions: number[], point: CrossSectionPoint): number {
  positions.push(point.x, point.y, point.z);
  return positions.length / 3 - 1;
}

function computeNormals(positions: number[], indices: number[]): number[] {
  const normals = new Array<number>(positions.length).fill(0);
  for (let index = 0; index < indices.length; index += 3) {
    const a = indices[index] * 3;
    const b = indices[index + 1] * 3;
    const c = indices[index + 2] * 3;
    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    for (const vertex of [a, b, c]) {
      normals[vertex] += nx;
      normals[vertex + 1] += ny;
      normals[vertex + 2] += nz;
    }
  }

  for (let index = 0; index < normals.length; index += 3) {
    const length = Math.hypot(
      normals[index],
      normals[index + 1],
      normals[index + 2],
    );
    if (length > EPSILON) {
      normals[index] /= length;
      normals[index + 1] /= length;
      normals[index + 2] /= length;
    }
  }
  return normals;
}

function computeBounds(positions: number[]): VaseMeshData["bounds"] {
  const minimum: [number, number, number] = [Infinity, Infinity, Infinity];
  const maximum: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < positions.length; index += 3) {
    minimum[0] = Math.min(minimum[0], positions[index]);
    minimum[1] = Math.min(minimum[1], positions[index + 1]);
    minimum[2] = Math.min(minimum[2], positions[index + 2]);
    maximum[0] = Math.max(maximum[0], positions[index]);
    maximum[1] = Math.max(maximum[1], positions[index + 1]);
    maximum[2] = Math.max(maximum[2], positions[index + 2]);
  }
  return { min: minimum, max: maximum };
}

function resolvedSegments(
  design: VaseDesign,
  options: MeshGenerationOptions,
): { radialSegments: number; heightSegments: number } {
  const quality = options.quality ?? "export";
  const styleSegments =
    quality === "preview"
      ? {
          smooth: { radial: 96, height: 72 },
          faceted: { radial: 40, height: 40 },
          lowPoly: { radial: 16, height: 18 },
        }[design.geometryStyle]
      : {
          smooth: { radial: 144, height: 120 },
          faceted: { radial: 64, height: 64 },
          lowPoly: { radial: 24, height: 24 },
        }[design.geometryStyle];
  return {
    radialSegments: Math.max(
      12,
      Math.floor(options.radialSegments ?? styleSegments.radial),
    ),
    heightSegments: Math.max(
      4,
      Math.floor(options.heightSegments ?? styleSegments.height),
    ),
  };
}

export function generateVaseMesh(
  design: VaseDesign,
  options: MeshGenerationOptions = {},
): VaseMeshData {
  const { radialSegments, heightSegments } = resolvedSegments(design, options);
  const positions: number[] = [];
  const indices: number[] = [];
  const outerRows: number[][] = [];
  const innerRows: number[][] = [];
  const outerHeights = Array.from(
    { length: heightSegments + 1 },
    (_, row) => row / heightSegments,
  );
  const innerHeights = Array.from({ length: heightSegments + 1 }, (_, row) => {
    const physicalHeight =
      design.baseThickness +
      (design.height - design.baseThickness) * (row / heightSegments);
    return physicalHeight / design.height;
  });
  const outerFrames = createSpineFrames(design, outerHeights);
  const innerFrames = createSpineFrames(design, innerHeights);
  const customRadiusSamples =
    design.crossSection === "custom"
      ? Array.from({ length: radialSegments }, (_, segment) =>
          sampleCustomCrossSectionRadius(
            design.customCrossSection,
            (segment / radialSegments) * Math.PI * 2,
          ),
        )
      : [];

  for (let row = 0; row <= heightSegments; row += 1) {
    const normalizedHeight = outerHeights[row];
    const profile = sampleProfile(design, normalizedHeight);
    const vertices: number[] = [];
    for (let segment = 0; segment < radialSegments; segment += 1) {
      vertices.push(
        appendPoint(
          positions,
          sectionPoint(
            design,
            normalizedHeight,
            (segment / radialSegments) * Math.PI * 2,
            0,
            profile,
            customRadiusSamples[segment],
            outerFrames[row],
          ),
        ),
      );
    }
    outerRows.push(vertices);
  }

  for (let row = 0; row <= heightSegments; row += 1) {
    const normalizedHeight = innerHeights[row];
    const profile = sampleProfile(design, normalizedHeight);
    const vertices: number[] = [];
    for (let segment = 0; segment < radialSegments; segment += 1) {
      vertices.push(
        appendPoint(
          positions,
          sectionPoint(
            design,
            normalizedHeight,
            (segment / radialSegments) * Math.PI * 2,
            design.wallThickness,
            profile,
            customRadiusSamples[segment],
            innerFrames[row],
          ),
        ),
      );
    }
    innerRows.push(vertices);
  }

  for (let row = 0; row < heightSegments; row += 1) {
    for (let segment = 0; segment < radialSegments; segment += 1) {
      const next = (segment + 1) % radialSegments;
      const outerA = outerRows[row][segment];
      const outerB = outerRows[row][next];
      const outerC = outerRows[row + 1][segment];
      const outerD = outerRows[row + 1][next];
      indices.push(outerA, outerC, outerB, outerB, outerC, outerD);

      const innerA = innerRows[row][segment];
      const innerB = innerRows[row][next];
      const innerC = innerRows[row + 1][segment];
      const innerD = innerRows[row + 1][next];
      indices.push(innerA, innerB, innerC, innerB, innerD, innerC);
    }
  }

  const outerTop = outerRows[heightSegments];
  const innerTop = innerRows[heightSegments];
  for (let segment = 0; segment < radialSegments; segment += 1) {
    const next = (segment + 1) % radialSegments;
    indices.push(
      outerTop[segment],
      innerTop[segment],
      outerTop[next],
      outerTop[next],
      innerTop[segment],
      innerTop[next],
    );
  }

  const bottomCenter = appendPoint(positions, { x: 0, y: 0, z: 0 });
  const floorProfile = sampleProfile(
    design,
    design.baseThickness / design.height,
  );
  const floorFrame = rotateFrame(innerFrames[0], floorProfile.rotation);
  const floorPoint =
    design.rim.compatibility === "legacyLean"
      ? framePoint(
          floorFrame,
          { x: 0, y: 0, z: 0 },
          { x: floorProfile.centerX, z: floorProfile.centerY },
        )
      : framePoint(floorFrame, {
          x: floorProfile.centerX,
          y: 0,
          z: floorProfile.centerY,
        });
  const floorCenter = appendPoint(positions, floorPoint);
  const outerBottom = outerRows[0];
  const innerBottom = innerRows[0];
  for (let segment = 0; segment < radialSegments; segment += 1) {
    const next = (segment + 1) % radialSegments;
    indices.push(bottomCenter, outerBottom[segment], outerBottom[next]);
    indices.push(floorCenter, innerBottom[next], innerBottom[segment]);
  }

  const normals = computeNormals(positions, indices);
  if (![...positions, ...normals].every(Number.isFinite)) {
    throw new Error("Vase mesh generation produced an invalid value.");
  }

  return {
    positions,
    normals,
    indices,
    bounds: computeBounds(positions),
    radialSegments,
    heightSegments,
    sections: {
      outerWallTriangles: radialSegments * heightSegments * 2,
      innerWallTriangles: radialSegments * heightSegments * 2,
      rimTriangles: radialSegments * 2,
      baseTriangles: radialSegments * 2,
    },
  };
}

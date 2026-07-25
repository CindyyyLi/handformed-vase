import {
  LOCAL_SECTOR_COUNT,
  type VaseDesign,
  type VaseRing,
} from "@/domain/vase-design";
import type {
  CrossSectionPoint,
  MeshGenerationOptions,
  VaseMeshData,
} from "./mesh-types";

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
  const leanRadians = (design.lean.direction * Math.PI) / 180;
  const leanAmount = design.lean.amount * smoothstep(t);
  return {
    radiusX: sample.radiusX * taperScale,
    radiusY: sample.radiusY * taperScale,
    centerX: sample.centerX + Math.cos(leanRadians) * leanAmount,
    centerY: sample.centerY + Math.sin(leanRadians) * leanAmount,
    rotation:
      sample.rotation +
      design.twist.amount * transformInfluence(t, design.twist.influence),
  };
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
): { x: number; z: number } {
  if (design.crossSection !== "square") {
    return { x: Math.cos(angle) * radiusX, z: Math.sin(angle) * radiusY };
  }

  const normalizedCorner = clamp(
    design.cornerRadius / (Math.min(radiusX, radiusY) * 0.55),
    0.08,
    0.95,
  );
  const exponent = interpolate(10, 2.35, normalizedCorner);
  const power = 2 / exponent;
  return {
    x: signedPower(Math.cos(angle), power) * radiusX,
    z: signedPower(Math.sin(angle), power) * radiusY,
  };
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
    return Math.pow(0.5 + 0.5 * Math.cos(phase), 2) * design.surface.depth;
  }
  if (design.surface.pattern === "fineRibs") {
    return Math.pow(0.5 + 0.5 * Math.cos(phase), 4) * design.surface.depth;
  }
  return (0.5 + 0.5 * Math.sin(phase)) * design.surface.depth;
}

function sectionPoint(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
  inset: number,
  physicalHeight = normalizedHeight * design.height,
): CrossSectionPoint {
  const profile = sampleProfile(design, normalizedHeight);
  const scale = baseScale(design, normalizedHeight);
  const baseRadiusX = Math.max(EPSILON, profile.radiusX * scale - inset);
  const baseRadiusY = Math.max(EPSILON, profile.radiusY * scale - inset);
  const localOffset = sampleLocalOffset(design, normalizedHeight, angle);
  const patternOffset =
    inset > 0 ? 0 : sampleSurfaceOffset(design, normalizedHeight, angle);
  const rimOffset = rimRadialOffset(
    design,
    normalizedHeight,
    Math.min(baseRadiusX, baseRadiusY),
  );
  const radialOffset = localOffset + patternOffset + rimOffset;
  const local = crossSectionCoordinate(
    design,
    angle,
    Math.max(EPSILON, baseRadiusX + radialOffset),
    Math.max(EPSILON, baseRadiusY + radialOffset),
  );
  const rotation = (profile.rotation * Math.PI) / 180;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const wavyHeight =
    design.rimStyle === "wavy"
      ? Math.sin(angle * 3) * 3 * rimStrength(normalizedHeight)
      : 0;

  return {
    x: local.x * cosine - local.z * sine + profile.centerX,
    y: physicalHeight + wavyHeight,
    z: local.x * sine + local.z * cosine + profile.centerY,
  };
}

export function getCrossSectionPoints(
  design: VaseDesign,
  normalizedHeight: number,
  radialSegments = 96,
  inset = 0,
): CrossSectionPoint[] {
  const points: CrossSectionPoint[] = [];
  for (let segment = 0; segment <= radialSegments; segment += 1) {
    const angle = (segment / radialSegments) * Math.PI * 2;
    points.push(sectionPoint(design, normalizedHeight, angle, inset));
  }
  return points;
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
  const styleSegments = {
    smooth: { radial: 96, height: 64 },
    faceted: { radial: 40, height: 40 },
    lowPoly: { radial: 16, height: 18 },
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

  for (let row = 0; row <= heightSegments; row += 1) {
    const normalizedHeight = row / heightSegments;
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
          ),
        ),
      );
    }
    outerRows.push(vertices);
  }

  for (let row = 0; row <= heightSegments; row += 1) {
    const physicalHeight =
      design.baseThickness +
      (design.height - design.baseThickness) * (row / heightSegments);
    const normalizedHeight = physicalHeight / design.height;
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
            physicalHeight,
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
  const floorCenter = appendPoint(positions, {
    x: floorProfile.centerX,
    y: design.baseThickness,
    z: floorProfile.centerY,
  });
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

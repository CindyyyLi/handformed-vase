import type { VaseDesign, VaseRing } from "@/domain/vase-design";
import type {
  CrossSectionPoint,
  MeshGenerationOptions,
  VaseMeshData,
} from "./mesh-types";

const DEFAULT_RADIAL_SEGMENTS = 96;
const DEFAULT_HEIGHT_SEGMENTS = 64;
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
  return amount * amount * (3 - 2 * amount);
}

function interpolateRings(
  lower: VaseRing,
  upper: VaseRing,
  normalizedHeight: number,
): ProfileSample {
  const span = upper.normalizedHeight - lower.normalizedHeight;
  const rawAmount =
    span <= EPSILON ? 0 : (normalizedHeight - lower.normalizedHeight) / span;
  const amount = smoothstep(clamp(rawAmount, 0, 1));

  return {
    radiusX: interpolate(lower.radiusX, upper.radiusX, amount),
    radiusY: interpolate(lower.radiusY, upper.radiusY, amount),
    centerX: interpolate(lower.centerX, upper.centerX, amount),
    centerY: interpolate(lower.centerY, upper.centerY, amount),
    rotation: interpolate(lower.rotation, upper.rotation, amount),
  };
}

export function sampleProfile(
  design: VaseDesign,
  normalizedHeight: number,
): ProfileSample {
  const t = clamp(normalizedHeight, 0, 1);
  const lastRing = design.rings.at(-1);
  if (!lastRing) {
    throw new Error("A vase requires at least one ring.");
  }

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

  const taperScale = Math.max(0.2, 1 - design.taper * t);
  return {
    radiusX: sample.radiusX * taperScale,
    radiusY: sample.radiusY * taperScale,
    centerX: sample.centerX + design.lean.x * t,
    centerY: sample.centerY + design.lean.y * t,
    rotation: sample.rotation + design.twist * t,
  };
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
  if (design.crossSection !== "roundedSquare") {
    return { x: Math.cos(angle) * radiusX, z: Math.sin(angle) * radiusY };
  }

  const exponent = interpolate(7.5, 2.25, design.crossSectionRoundness);
  const power = 2 / exponent;
  return {
    x: signedPower(Math.cos(angle), power) * radiusX,
    z: signedPower(Math.sin(angle), power) * radiusY,
  };
}

function sectionPoint(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
  inset: number,
  physicalHeight = normalizedHeight * design.height,
): CrossSectionPoint {
  const profile = sampleProfile(design, normalizedHeight);
  const radiusX = Math.max(EPSILON, profile.radiusX - inset);
  const radiusY = Math.max(EPSILON, profile.radiusY - inset);
  const local = crossSectionCoordinate(
    design,
    angle,
    radiusX,
    design.crossSection === "round" ? radiusX : radiusY,
  );
  const rotation = (profile.rotation * Math.PI) / 180;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);

  return {
    x: local.x * cosine - local.z * sine + profile.centerX,
    y: physicalHeight,
    z: local.x * sine + local.z * cosine + profile.centerY,
  };
}

export function getCrossSectionPoints(
  design: VaseDesign,
  normalizedHeight: number,
  radialSegments = DEFAULT_RADIAL_SEGMENTS,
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

export function generateVaseMesh(
  design: VaseDesign,
  options: MeshGenerationOptions = {},
): VaseMeshData {
  const radialSegments = Math.max(
    12,
    Math.floor(options.radialSegments ?? DEFAULT_RADIAL_SEGMENTS),
  );
  const heightSegments = Math.max(
    4,
    Math.floor(options.heightSegments ?? DEFAULT_HEIGHT_SEGMENTS),
  );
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

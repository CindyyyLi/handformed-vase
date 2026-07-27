import type { RimInfluence, VaseDesign } from "@/domain/vase-design";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SpineSample {
  point: Vec3;
  tangent: Vec3;
}

export interface SpineFrame extends SpineSample {
  xAxis: Vec3;
  zAxis: Vec3;
}

export const RIM_INFLUENCE_PARAMETERS: Record<
  RimInfluence,
  { start: number; label: string }
> = {
  neck: { start: 0.72, label: "Neck" },
  upperBody: { start: 0.38, label: "Upper Body" },
  wholeBody: { start: 0, label: "Whole Body" },
};

const EPSILON = 0.000001;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(vector: Vec3, amount: number): Vec3 {
  return {
    x: vector.x * amount,
    y: vector.y * amount,
    z: vector.z * amount,
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function normalizeVector(vector: Vec3): Vec3 {
  const length = Math.hypot(vector.x, vector.y, vector.z);
  if (length < EPSILON) return { x: 0, y: 1, z: 0 };
  return scale(vector, 1 / length);
}

export function rimNormal(design: VaseDesign): Vec3 {
  const x = Math.tan((design.rim.tilt.x * Math.PI) / 180);
  const z = Math.tan((design.rim.tilt.z * Math.PI) / 180);
  return normalizeVector({ x, y: 1, z });
}

export function rimInfluenceStrength(
  normalizedHeight: number,
  influence: RimInfluence,
): number {
  const start = RIM_INFLUENCE_PARAMETERS[influence].start;
  if (normalizedHeight <= start) return 0;
  const value = clamp((normalizedHeight - start) / (1 - start), 0, 1);
  return value * value * (3 - 2 * value);
}

function smoothstep(value: number): number {
  const clamped = clamp(value, 0, 1);
  return clamped * clamped * (3 - 2 * clamped);
}

function periodicAngularDistance(first: number, second: number): number {
  return Math.abs(
    Math.atan2(Math.sin(first - second), Math.cos(first - second)),
  );
}

/** Samples sparse rim-local controls with periodic cosine angular falloff. */
export function sampleRimSculptOffset(
  design: VaseDesign,
  normalizedHeight: number,
  angle: number,
): Vec3 {
  const result = { x: 0, y: 0, z: 0 };
  const globalStart = RIM_INFLUENCE_PARAMETERS[design.rim.influence].start;
  for (const point of design.rim.sculptPoints) {
    const distance = periodicAngularDistance(angle, point.angle);
    if (distance > point.angularFalloff) continue;
    const angularWeight =
      (Math.cos((distance / point.angularFalloff) * Math.PI) + 1) / 2;
    const localStart = Math.max(globalStart, 1 - point.verticalFalloff);
    const verticalWeight =
      normalizedHeight <= localStart
        ? 0
        : smoothstep((normalizedHeight - localStart) / (1 - localStart));
    const weight = angularWeight * verticalWeight;
    result.x += point.offset.x * weight;
    result.y += point.offset.y * weight;
    result.z += point.offset.z * weight;
  }
  return result;
}

function hermite(
  p0: number,
  p1: number,
  m0: number,
  m1: number,
  amount: number,
): { value: number; derivative: number } {
  const t2 = amount * amount;
  const t3 = t2 * amount;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + amount;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  const dh00 = 6 * t2 - 6 * amount;
  const dh10 = 3 * t2 - 4 * amount + 1;
  const dh01 = -6 * t2 + 6 * amount;
  const dh11 = 3 * t2 - 2 * amount;
  return {
    value: h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1,
    derivative: dh00 * p0 + dh10 * m0 + dh01 * p1 + dh11 * m1,
  };
}

/**
 * Samples a C1 body spine. The unchanged lower section joins a cubic Hermite
 * segment with an upright incoming tangent and the requested rim normal. A
 * migrated Version 4 lean uses the Whole Body curve, which reproduces its
 * previous smoothstep center offset exactly before the first Rim Sculpt edit.
 */
export function sampleBodySpine(
  design: VaseDesign,
  normalizedHeight: number,
): SpineSample {
  const t = clamp(normalizedHeight, 0, 1);
  const start = RIM_INFLUENCE_PARAMETERS[design.rim.influence].start;
  if (t <= start && start > 0) {
    return {
      point: { x: 0, y: design.height * t, z: 0 },
      tangent: { x: 0, y: 1, z: 0 },
    };
  }

  const span = Math.max(EPSILON, 1 - start);
  const u = clamp((t - start) / span, 0, 1);
  const p0 = { x: 0, y: design.height * start, z: 0 };
  const p1 = {
    x: design.rim.offset.x,
    y: design.height + design.rim.offset.y,
    z: design.rim.offset.z,
  };
  const incomingRise = design.height * span;
  const requestedNormal = rimNormal(design);
  const normalY = Math.max(0.35, requestedNormal.y);
  const m0 = { x: 0, y: incomingRise, z: 0 };
  const m1 = {
    x: (requestedNormal.x / normalY) * incomingRise,
    y: incomingRise,
    z: (requestedNormal.z / normalY) * incomingRise,
  };
  const x = hermite(p0.x, p1.x, m0.x, m1.x, u);
  const y = hermite(p0.y, p1.y, m0.y, m1.y, u);
  const z = hermite(p0.z, p1.z, m0.z, m1.z, u);
  return {
    point: { x: x.value, y: y.value, z: z.value },
    tangent: normalizeVector({
      x: x.derivative / span,
      y: y.derivative / span,
      z: z.derivative / span,
    }),
  };
}

function rotateAroundAxis(vector: Vec3, axis: Vec3, angle: number): Vec3 {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return add(
    add(scale(vector, cosine), scale(cross(axis, vector), sine)),
    scale(axis, dot(axis, vector) * (1 - cosine)),
  );
}

function transportedAxis(axis: Vec3, from: Vec3, to: Vec3): Vec3 {
  const rotationAxis = cross(from, to);
  const sine = Math.hypot(rotationAxis.x, rotationAxis.y, rotationAxis.z);
  const cosine = clamp(dot(from, to), -1, 1);
  if (sine < EPSILON) return axis;
  return rotateAroundAxis(
    axis,
    scale(rotationAxis, 1 / sine),
    Math.atan2(sine, cosine),
  );
}

export function createSpineFrames(
  design: VaseDesign,
  normalizedHeights: number[],
): SpineFrame[] {
  let previousTangent = sampleBodySpine(design, 0).tangent;
  let previousXAxis: Vec3 = { x: 1, y: 0, z: 0 };
  const frames: SpineFrame[] = [];
  const samples =
    normalizedHeights[0] > 0 ? [0, ...normalizedHeights] : normalizedHeights;

  samples.forEach((height, index) => {
    const sample = sampleBodySpine(design, height);
    if (design.rim.compatibility === "legacyLean") {
      const xAxis = { x: 1, y: 0, z: 0 };
      const zAxis = { x: 0, y: 0, z: 1 };
      if (!(normalizedHeights[0] > 0 && index === 0)) {
        frames.push({ ...sample, xAxis, zAxis });
      }
      previousTangent = sample.tangent;
      previousXAxis = xAxis;
      return;
    }

    let xAxis: Vec3;
    if (index === 0) {
      const projected = add(
        { x: 1, y: 0, z: 0 },
        scale(sample.tangent, -dot({ x: 1, y: 0, z: 0 }, sample.tangent)),
      );
      xAxis = normalizeVector(projected);
    } else {
      xAxis = transportedAxis(previousXAxis, previousTangent, sample.tangent);
      xAxis = normalizeVector(
        add(xAxis, scale(sample.tangent, -dot(xAxis, sample.tangent))),
      );
    }
    const zAxis = normalizeVector(cross(xAxis, sample.tangent));
    xAxis = normalizeVector(cross(sample.tangent, zAxis));
    if (!(normalizedHeights[0] > 0 && index === 0)) {
      frames.push({ ...sample, xAxis, zAxis });
    }
    previousTangent = sample.tangent;
    previousXAxis = xAxis;
  });
  return frames;
}

export function rotateFrame(frame: SpineFrame, degrees: number): SpineFrame {
  const angle = (degrees * Math.PI) / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return {
    ...frame,
    xAxis: add(scale(frame.xAxis, cosine), scale(frame.zAxis, sine)),
    zAxis: add(scale(frame.xAxis, -sine), scale(frame.zAxis, cosine)),
  };
}

export function framePoint(
  frame: SpineFrame,
  local: Vec3,
  legacyCenter?: { x: number; z: number },
): Vec3 {
  const point = add(
    add(
      add(frame.point, scale(frame.xAxis, local.x)),
      scale(frame.tangent, local.y),
    ),
    scale(frame.zAxis, local.z),
  );
  return legacyCenter
    ? { x: point.x + legacyCenter.x, y: point.y, z: point.z + legacyCenter.z }
    : point;
}

import { sampleAngularBodyProfileScale } from "@/domain/angular-profile";
import { sampleBodyProfileScale } from "@/domain/parametric-curves";
import type { BodyProfileSide, VaseDesign } from "@/domain/vase-design";
import type { DesignCommand } from "@/editor/commands";
import {
  getCrossSectionPoints,
  getViewSilhouetteSample,
  sampleProfile,
} from "@/geometry/vase-mesh";
import {
  createSpineFrames,
  rimNormal,
  rotateFrame,
} from "@/geometry/rim-spine";

const PROFILE_WIDTH = 1_000;
const PROFILE_HEIGHT = 600;
const PROFILE_CENTER_X = PROFILE_WIDTH / 2;
const PROFILE_TOP = 52;
const PROFILE_BOTTOM = 548;
const PROFILE_SCALE_FACTOR = 2.45;

export interface ClientPoint {
  x: number;
  y: number;
}

export function crossSectionCursorValue(
  center: ClientPoint,
  unitRadiusPx: number,
  cursor: ClientPoint,
): { angle: number; radiusScale: number } {
  const x = cursor.x - center.x;
  const y = cursor.y - center.y;
  return {
    angle: Math.atan2(y, x),
    radiusScale: Math.hypot(x, y) / Math.max(1, unitRadiusPx),
  };
}

export interface ClientBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface VectorLike {
  x: number;
  y: number;
  z: number;
}

export interface CameraDragFrame {
  right: VectorLike;
  up: VectorLike;
  forward: VectorLike;
  zoom: number;
}

export type TransformDragTarget = {
  tool: "twist" | "lean" | "taper";
  side?: "left" | "right";
};

export interface TransformDragContext {
  design: VaseDesign;
  target: TransformDragTarget;
  start: ClientPoint;
  cameraAzimuth: number;
}

export function createTransformDragContext(
  design: VaseDesign,
  target: TransformDragTarget,
  start: ClientPoint,
  cameraAzimuth: number,
): TransformDragContext {
  return {
    design: structuredClone(design),
    target,
    start,
    cameraAzimuth,
  };
}

export function updateTransformDrag(
  context: TransformDragContext,
  cursor: ClientPoint,
  cameraZoom: number,
): DesignCommand {
  const dx = cursor.x - context.start.x;
  if (context.target.tool === "twist") {
    return {
      type: "SET_TWIST",
      amount: context.design.twist.amount + dx * 0.8,
    };
  }
  if (context.target.tool === "taper") {
    const sideSign = context.target.side === "left" ? -1 : 1;
    return {
      type: "SET_TAPER",
      amount: context.design.taper.amount + dx * sideSign * 0.0035,
    };
  }
  const radians = context.cameraAzimuth;
  const screenRight = { x: Math.sin(radians), z: -Math.cos(radians) };
  const startProjected =
    context.design.rim.offset.x * screenRight.x +
    context.design.rim.offset.z * screenRight.z;
  const projected = startProjected + (dx * 100) / Math.max(1, cameraZoom);
  const worldX = screenRight.x * projected;
  const worldZ = screenRight.z * projected;
  let direction = (Math.atan2(worldZ, worldX) * 180) / Math.PI;
  if (direction > 180) direction -= 360;
  if (direction < -180) direction += 360;
  return {
    type: "SET_LEAN",
    amount: Math.hypot(worldX, worldZ),
    direction,
  };
}

export function twoHandTransformCommand(
  snapshot: VaseDesign,
  tool: "lean" | "twist",
  relativeUpperX: number,
  angleDelta: number,
  cameraAzimuth: number,
  cameraZoom: number,
): DesignCommand | null {
  if (tool === "twist") {
    if (Math.abs(angleDelta) < 0.001) return null;
    return {
      type: "SET_TWIST",
      amount: snapshot.twist.amount + (angleDelta * 180 * 1.05) / Math.PI,
    };
  }
  if (Math.abs(relativeUpperX) < 0.01) return null;
  const context = createTransformDragContext(
    snapshot,
    { tool: "lean" },
    { x: 0, y: 0 },
    cameraAzimuth,
  );
  return updateTransformDrag(context, { x: relativeUpperX, y: 0 }, cameraZoom);
}

export type ProfileVisibleSide = "left" | "right";

export interface ProfileDragContext {
  design: VaseDesign;
  pointId: string;
  side: ProfileVisibleSide;
  direction: number;
  bounds: ClientBounds;
}

export interface ProfileHandle {
  pointId: string;
  side: ProfileVisibleSide;
  direction: number;
  clientX: number;
  clientY: number;
  distance: number;
}

export interface ProjectedProfileAnchor {
  clientX: number;
  clientY: number;
  normalizedHeight: number;
  scale: number;
  pixelsPerModelUnit: number;
  profileHeightPx: number;
}

export interface ProjectedProfileDragContext {
  design: VaseDesign;
  pointId: string;
  side: ProfileVisibleSide;
  direction: number;
  start: ClientPoint;
  startNormalizedHeight: number;
  startScale: number;
  pixelsPerModelUnit: number;
  profileHeightPx: number;
  add: boolean;
}

export function createProjectedProfileDragContext(
  design: VaseDesign,
  pointId: string,
  side: ProfileVisibleSide,
  direction: number,
  anchor: ProjectedProfileAnchor,
  add: boolean,
): ProjectedProfileDragContext {
  return {
    design: structuredClone(design),
    pointId,
    side,
    direction,
    start: { x: anchor.clientX, y: anchor.clientY },
    startNormalizedHeight: anchor.normalizedHeight,
    startScale: anchor.scale,
    pixelsPerModelUnit: Math.max(0.1, anchor.pixelsPerModelUnit),
    profileHeightPx: Math.max(40, anchor.profileHeightPx),
    add,
  };
}

/** Shared pointer/gesture operation for controls projected on the 3D vase. */
export function updateProjectedProfileDrag(
  context: ProjectedProfileDragContext,
  cursor: ClientPoint,
): DesignCommand {
  const sideSign = context.side === "left" ? -1 : 1;
  const normalizedHeight = Math.min(
    1,
    Math.max(
      0,
      context.startNormalizedHeight -
        (cursor.y - context.start.y) / context.profileHeightPx,
    ),
  );
  const scale = Math.min(
    125,
    Math.max(
      8,
      context.startScale +
        ((cursor.x - context.start.x) * sideSign) / context.pixelsPerModelUnit,
    ),
  );
  const side: BodyProfileSide =
    context.design.profileSymmetry === "independent" ? context.side : "shared";
  return context.add
    ? {
        type: "ADD_BODY_PROFILE_POINT",
        point: { id: context.pointId, normalizedHeight, scale },
        side,
        directionAngle: context.direction,
      }
    : {
        type: "MOVE_BODY_PROFILE_POINT",
        pointId: context.pointId,
        normalizedHeight,
        scale,
        side,
        directionAngle: context.direction,
      };
}

export function profileAtVisibleSide(
  design: VaseDesign,
  cameraAzimuth: number,
  side: ProfileVisibleSide,
) {
  if (design.profileSymmetry !== "independent") return design.bodyProfile;
  const reference = design.angularBodyProfiles[0].profile;
  return reference.map((point) => {
    const silhouette = getViewSilhouetteSample(
      design,
      point.normalizedHeight,
      cameraAzimuth,
      side,
    );
    return {
      ...point,
      scale: sampleAngularBodyProfileScale(
        design.angularBodyProfiles,
        point.normalizedHeight,
        silhouette.angle,
      ),
    };
  });
}

export function profileSilhouettePoint(
  design: VaseDesign,
  cameraAzimuth: number,
  side: ProfileVisibleSide,
  normalizedHeight: number,
): { x: number; y: number; angle: number } {
  const sample = getViewSilhouetteSample(
    design,
    normalizedHeight,
    cameraAzimuth,
    side,
  );
  return {
    angle: sample.angle,
    x: PROFILE_CENTER_X + sample.screenDistance * PROFILE_SCALE_FACTOR,
    y: PROFILE_BOTTOM - normalizedHeight * (PROFILE_BOTTOM - PROFILE_TOP),
  };
}

export interface ProfileCursorValue {
  direction: number;
  normalizedHeight: number;
  scale: number;
  silhouette: { x: number; y: number; angle: number };
}

export function profileCursorValue(
  design: VaseDesign,
  cameraAzimuth: number,
  side: ProfileVisibleSide,
  cursor: ClientPoint,
  bounds: ClientBounds,
  lockedDirection?: number,
): ProfileCursorValue {
  const x = ((cursor.x - bounds.left) / bounds.width) * PROFILE_WIDTH;
  const y = ((cursor.y - bounds.top) / bounds.height) * PROFILE_HEIGHT;
  const normalizedHeight = Math.min(
    1,
    Math.max(0, (PROFILE_BOTTOM - y) / (PROFILE_BOTTOM - PROFILE_TOP)),
  );
  const silhouette = profileSilhouettePoint(
    design,
    cameraAzimuth,
    side,
    normalizedHeight,
  );
  const direction = lockedDirection ?? silhouette.angle;
  const currentScale =
    design.profileSymmetry === "independent"
      ? sampleAngularBodyProfileScale(
          design.angularBodyProfiles,
          normalizedHeight,
          direction,
        )
      : sampleBodyProfileScale(design.bodyProfile, normalizedHeight);
  const sideSign = side === "left" ? -1 : 1;
  return {
    direction,
    normalizedHeight,
    scale: Math.min(
      125,
      Math.max(
        8,
        currentScale + ((x - silhouette.x) / PROFILE_SCALE_FACTOR) * sideSign,
      ),
    ),
    silhouette,
  };
}

function viewBoxToClient(
  point: { x: number; y: number },
  bounds: ClientBounds,
): ClientPoint {
  return {
    x: bounds.left + (point.x / PROFILE_WIDTH) * bounds.width,
    y: bounds.top + (point.y / PROFILE_HEIGHT) * bounds.height,
  };
}

export function nearestProfileHandle(
  design: VaseDesign,
  cameraAzimuth: number,
  preferredSide: BodyProfileSide,
  cursor: ClientPoint,
  bounds: ClientBounds,
  maximumDistance = 34,
): ProfileHandle | null {
  const sides: ProfileVisibleSide[] =
    design.profileSymmetry === "independent"
      ? ["left", "right"]
      : [preferredSide === "left" ? "left" : "right"];
  const handles = sides.flatMap((side) =>
    profileAtVisibleSide(design, cameraAzimuth, side).map((point) => {
      const screen = profileSilhouettePoint(
        design,
        cameraAzimuth,
        side,
        point.normalizedHeight,
      );
      const client = viewBoxToClient(screen, bounds);
      return {
        pointId: point.id,
        side,
        direction: screen.angle,
        clientX: client.x,
        clientY: client.y,
        distance: Math.hypot(client.x - cursor.x, client.y - cursor.y),
      };
    }),
  );
  const nearest = handles.sort(
    (first, second) => first.distance - second.distance,
  )[0];
  return nearest && nearest.distance <= maximumDistance ? nearest : null;
}

export function createProfileDragContext(
  design: VaseDesign,
  handle: ProfileHandle,
  bounds: ClientBounds,
): ProfileDragContext {
  return {
    design: structuredClone(design),
    pointId: handle.pointId,
    side: handle.side,
    direction: handle.direction,
    bounds,
  };
}

export function updateProfileDrag(
  context: ProfileDragContext,
  cursor: ClientPoint,
  cameraAzimuth: number,
): DesignCommand {
  const value = profileCursorValue(
    context.design,
    cameraAzimuth,
    context.side,
    cursor,
    context.bounds,
    context.direction,
  );
  return {
    type: "MOVE_BODY_PROFILE_POINT",
    pointId: context.pointId,
    normalizedHeight: value.normalizedHeight,
    scale: value.scale,
    side:
      context.design.profileSymmetry === "independent"
        ? context.side
        : "shared",
    directionAngle: context.direction,
  };
}

export function localDetailRadialDelta(
  startClientX: number,
  currentClientX: number,
  outwardSign: number,
): number {
  return Math.max(
    -6,
    Math.min(6, (currentClientX - startClientX) * outwardSign * 0.12),
  );
}

export type RimInteractionTarget =
  | { mode: "move"; id: "move" }
  | { mode: "tilt"; id: "tilt" }
  | {
      mode: "resize";
      id: string;
      resizeAxis: "x" | "z";
      resizeSign: number;
    }
  | {
      mode: "sculpt";
      id: string;
      sculptPointId: string;
    };

export interface RimDragContext {
  target: RimInteractionTarget;
  start: ClientPoint;
  startOffset: VaseDesign["rim"]["offset"];
  startTilt: VaseDesign["rim"]["tilt"];
  startScale: VaseDesign["rim"]["scale"];
  startNormal: VectorLike;
  startSculptOffset: VectorLike;
  center: VectorLike;
  frame: ReturnType<typeof rotateFrame>;
  radiusX: number;
  radiusZ: number;
}

export function createRimDragContext(
  design: VaseDesign,
  target: RimInteractionTarget,
  start: ClientPoint,
): RimDragContext {
  const center = createSpineFrames(design, [1])[0].point;
  const frame = rotateFrame(
    createSpineFrames(design, [1])[0],
    sampleProfile(design, 1).rotation,
  );
  const cardinal = getCrossSectionPoints(design, 1, 4).slice(0, -1);
  const radius = (point: VectorLike) =>
    Math.max(
      8,
      Math.hypot(point.x - center.x, point.y - center.y, point.z - center.z),
    );
  const sculptPoint =
    target.mode === "sculpt"
      ? design.rim.sculptPoints.find(
          (point) => point.id === target.sculptPointId,
        )
      : null;
  return {
    target,
    start,
    startOffset: structuredClone(design.rim.offset),
    startTilt: structuredClone(design.rim.tilt),
    startScale: structuredClone(design.rim.scale),
    startNormal: rimNormal(design),
    startSculptOffset: structuredClone(
      sculptPoint?.offset ?? { x: 0, y: 0, z: 0 },
    ),
    center: structuredClone(center),
    frame,
    radiusX: radius(cardinal[0]),
    radiusZ: radius(cardinal[1]),
  };
}

function scaleVector(vector: VectorLike, scale: number): VectorLike {
  return { x: vector.x * scale, y: vector.y * scale, z: vector.z * scale };
}

function addVector(first: VectorLike, second: VectorLike): VectorLike {
  return {
    x: first.x + second.x,
    y: first.y + second.y,
    z: first.z + second.z,
  };
}

function dotVector(first: VectorLike, second: VectorLike): number {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

export function updateRimDrag(
  context: RimDragContext,
  cursor: ClientPoint,
  camera: CameraDragFrame,
  linked: boolean,
): DesignCommand {
  const unitsPerPixel = 100 / Math.max(1, camera.zoom);
  const worldDelta = addVector(
    scaleVector(camera.right, (cursor.x - context.start.x) * unitsPerPixel),
    scaleVector(camera.up, -(cursor.y - context.start.y) * unitsPerPixel),
  );
  const target = context.target;
  if (target.mode === "move") {
    return {
      type: "SET_RIM_MOVE",
      offset: {
        x: context.startOffset.x + worldDelta.x,
        y: context.startOffset.y + worldDelta.y,
        z: context.startOffset.z + worldDelta.z,
      },
    };
  }
  if (target.mode === "tilt") {
    const requested = addVector(
      scaleVector(context.startNormal, 38),
      worldDelta,
    );
    requested.y = Math.max(14, requested.y);
    return {
      type: "SET_RIM_TILT",
      tilt: {
        x: (Math.atan2(requested.x, requested.y) * 180) / Math.PI,
        z: (Math.atan2(requested.z, requested.y) * 180) / Math.PI,
      },
    };
  }
  if (target.mode === "resize") {
    const axisVector =
      target.resizeAxis === "x" ? context.frame.xAxis : context.frame.zAxis;
    const delta = dotVector(worldDelta, axisVector) * (target.resizeSign || 1);
    const startingScale =
      target.resizeAxis === "x" ? context.startScale.x : context.startScale.z;
    const radius =
      target.resizeAxis === "x" ? context.radiusX : context.radiusZ;
    const requestedScale =
      startingScale + delta / (radius / Math.max(0.4, startingScale));
    return {
      type: "SET_RIM_RESIZE",
      linked,
      ...(linked || target.resizeAxis === "x"
        ? { scaleX: requestedScale }
        : {}),
      ...(!linked && target.resizeAxis === "z"
        ? { scaleZ: requestedScale }
        : {}),
    };
  }
  const topView = Math.abs(camera.forward.y) > 0.82;
  return {
    type: "MOVE_RIM_SCULPT_POINT",
    pointId: target.sculptPointId,
    offset: {
      x:
        context.startSculptOffset.x +
        dotVector(worldDelta, context.frame.xAxis),
      y:
        context.startSculptOffset.y +
        (topView ? 0 : dotVector(worldDelta, context.frame.tangent)),
      z:
        context.startSculptOffset.z +
        dotVector(worldDelta, context.frame.zAxis),
    },
  };
}

export function twoHandResizeCommand(
  startScale: VaseDesign["rim"]["scale"],
  baselineDistance: number,
  currentDistance: number,
): DesignCommand {
  const ratio =
    baselineDistance <= 0.0001 ? 1 : currentDistance / baselineDistance;
  return {
    type: "SET_RIM_RESIZE",
    linked: true,
    scaleX: startScale.x * ratio,
    scaleZ: startScale.z * ratio,
  };
}

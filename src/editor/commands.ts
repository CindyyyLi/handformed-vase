import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  angularEditWeights,
  createAngularBodyProfiles,
  sampleAngularBodyProfile,
  sampleAngularBodyProfileScale,
  viewSideDirection,
} from "@/domain/angular-profile";
import {
  normalizeAngle,
  sampleBodyProfileScale,
} from "@/domain/parametric-curves";
import {
  BODY_PROFILE_MAX_POINTS,
  BODY_PROFILE_MIN_POINTS,
  createCircularCrossSectionPoints,
  createLocalOffsets,
  CUSTOM_CROSS_SECTION_MAX_POINTS,
  CUSTOM_CROSS_SECTION_MIN_POINTS,
  LOCAL_SECTOR_COUNT,
  type BodyProfilePoint,
  type BodyProfileSide,
  type CrossSection,
  type CustomCrossSectionPoint,
  type RimSculptPoint,
  type VaseDesign,
} from "@/domain/vase-design";

export type EditorCommand =
  | {
      type: "SET_MODE";
      mode: VaseDesign["mode"];
      mergeStrategy?: "average" | "left" | "right";
      viewAzimuth?: number;
    }
  | { type: "SET_CROSS_SECTION_PRESET"; crossSection: CrossSection }
  // Kept as a compatibility alias for Phase 2 input adapters.
  | { type: "SET_CROSS_SECTION"; crossSection: CrossSection }
  | { type: "SET_CORNER_RADIUS"; cornerRadius: number }
  | {
      type: "SET_BASE_PROPORTIONS";
      scaleX?: number;
      scaleZ?: number;
      rotation?: number;
    }
  | {
      type: "SET_PROFILE_SYMMETRY";
      symmetry: VaseDesign["profileSymmetry"];
      mergeStrategy?: "average" | "left" | "right";
      viewAzimuth?: number;
    }
  | {
      type: "ADD_BODY_PROFILE_POINT";
      point: BodyProfilePoint;
      side?: BodyProfileSide;
      directionAngle?: number;
    }
  | {
      type: "MOVE_BODY_PROFILE_POINT";
      pointId: string;
      normalizedHeight?: number;
      scale?: number;
      side?: BodyProfileSide;
      directionAngle?: number;
    }
  | {
      type: "DELETE_BODY_PROFILE_POINT";
      pointId: string;
      side?: BodyProfileSide;
      directionAngle?: number;
    }
  | {
      type: "RESET_BODY_PROFILE";
      side?: BodyProfileSide;
      directionAngle?: number;
    }
  | { type: "ADD_CROSS_SECTION_POINT"; point: CustomCrossSectionPoint }
  | {
      type: "MOVE_CROSS_SECTION_POINT";
      pointId: string;
      angle?: number;
      radiusScale?: number;
    }
  | {
      type: "SET_CROSS_SECTION_POINTS";
      points: CustomCrossSectionPoint[];
    }
  | { type: "DELETE_CROSS_SECTION_POINT"; pointId: string }
  | { type: "RESET_CROSS_SECTION" }
  | {
      type: "SET_DIMENSIONS";
      dimensions: Partial<
        Pick<
          VaseDesign,
          "height" | "maxWidth" | "wallThickness" | "baseThickness"
        >
      >;
    }
  | {
      type: "SET_RING_RADII";
      ringIndex: number;
      radiusX?: number;
      radiusY?: number;
      falloff?: number;
    }
  | {
      type: "SET_RING_CENTER";
      ringIndex: number;
      centerX: number;
      centerY: number;
      falloff?: number;
    }
  | {
      type: "APPLY_LOCAL_OFFSET";
      ringIndex: number;
      sectorIndex: number;
      radialDelta: number;
      verticalFalloff?: number;
      angularFalloff?: number;
      response?: "normal" | "strong";
    }
  | {
      type: "REMOVE_LOCAL_DETAIL";
      ringIndex: number;
      sectorIndex: number;
    }
  | { type: "RESET_LOCAL_DETAILS" }
  | {
      type: "SET_TWIST";
      amount?: number;
      influence?: VaseDesign["twist"]["influence"];
    }
  | {
      type: "SET_LEAN";
      amount?: number;
      direction?: number;
    }
  | {
      type: "SET_RIM_MOVE";
      offset: Partial<VaseDesign["rim"]["offset"]>;
    }
  | {
      type: "SET_RIM_TILT";
      tilt: Partial<VaseDesign["rim"]["tilt"]>;
    }
  | {
      type: "SET_RIM_RESIZE";
      scaleX?: number;
      scaleZ?: number;
      linked: boolean;
    }
  | {
      type: "SET_RIM_INFLUENCE";
      influence: VaseDesign["rim"]["influence"];
    }
  | {
      type: "RESET_RIM_MODE";
      mode: "move" | "tilt" | "resize" | "sculpt";
    }
  | { type: "RESET_ALL_RIM_CHANGES" }
  | { type: "ADD_RIM_SCULPT_POINT"; point: RimSculptPoint }
  | {
      type: "MOVE_RIM_SCULPT_POINT";
      pointId: string;
      angle?: number;
      offset?: Partial<RimSculptPoint["offset"]>;
      angularFalloff?: number;
      verticalFalloff?: number;
    }
  | { type: "DELETE_RIM_SCULPT_POINT"; pointId: string }
  | { type: "SET_TAPER"; amount: number }
  | { type: "SET_GEOMETRY_STYLE"; style: VaseDesign["geometryStyle"] }
  | {
      type: "SET_SURFACE";
      surface: Partial<VaseDesign["surface"]>;
    }
  | { type: "SET_RIM_STYLE"; rimStyle: VaseDesign["rimStyle"] }
  | { type: "SET_BASE_STYLE"; baseStyle: VaseDesign["baseStyle"] }
  | { type: "SET_COLOR"; color: VaseDesign["color"] }
  | { type: "SET_MATERIAL"; material: VaseDesign["material"] }
  | { type: "SET_GRADIENT"; gradient: VaseDesign["gradient"] }
  | { type: "RESET_DESIGN" }
  | { type: "UNDO" }
  | { type: "REDO" };

export type DesignCommand = Exclude<
  EditorCommand,
  { type: "UNDO" } | { type: "REDO" }
>;

const TAU = Math.PI * 2;
export const BODY_PROFILE_HEIGHT_GAP = 0.015;
const SECTION_ANGLE_GAP = TAU / 128;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

function blend(current: number, target: number, weight: number): number {
  return current + (target - current) * weight;
}

function cloneProfile(profile: BodyProfilePoint[]): BodyProfilePoint[] {
  return structuredClone(profile);
}

function mergeProfiles(
  design: VaseDesign,
  strategy: "average" | "left" | "right",
  viewAzimuth = Math.PI / 2,
): BodyProfilePoint[] {
  const left = sampleAngularBodyProfile(
    design.angularBodyProfiles,
    viewSideDirection(viewAzimuth, "left"),
  );
  const right = sampleAngularBodyProfile(
    design.angularBodyProfiles,
    viewSideDirection(viewAzimuth, "right"),
  );
  if (strategy === "left") return cloneProfile(left);
  if (strategy === "right") return cloneProfile(right);
  return left.map((point, index) => ({
    ...point,
    id:
      index === 0
        ? "profile-bottom"
        : index === left.length - 1
          ? "profile-top"
          : `profile-merged-${index}`,
    scale: (point.scale + right[index].scale) / 2,
  }));
}

export function ringWeight(
  index: number,
  selected: number,
  falloff: number,
): number {
  if (index === selected) return 1;
  if (falloff <= 0) return 0;
  const distance = Math.abs(index - selected);
  const range = Math.max(1, falloff * 4);
  if (distance > range) return 0;
  return (Math.cos((distance / range) * Math.PI) + 1) / 2;
}

function angularWeight(
  index: number,
  selected: number,
  falloff: number,
): number {
  const direct = Math.abs(index - selected);
  const distance = Math.min(direct, LOCAL_SECTOR_COUNT - direct);
  if (distance === 0) return 1;
  const range = Math.max(1, clamp(falloff, 0, 1) * 4);
  if (distance > range) return 0;
  return (Math.cos((distance / range) * Math.PI) + 1) / 2;
}

function withMaximumWidth(design: VaseDesign): VaseDesign {
  const profileMaximum = Math.max(
    ...design.bodyProfile.map((point) => point.scale),
    ...design.angularBodyProfiles.flatMap((angularProfile) =>
      angularProfile.profile.map((point) => point.scale),
    ),
  );
  const sectionMaximum =
    design.crossSection === "custom"
      ? Math.max(...design.customCrossSection.map((point) => point.radiusScale))
      : 1;
  const baseTransformMaximum = Math.max(
    design.baseTransform.scale.x,
    design.baseTransform.scale.z,
  );
  const localMaximum = Math.max(
    0,
    ...design.rings.flatMap((ring) =>
      ring.localOffsets.map((offset) => offset.radialOffset),
    ),
  );
  const taperMaximum = Math.max(1, 1 + design.taper.amount);
  const patternMaximum =
    design.surface.depth *
    { subtle: 0.55, defined: 1, bold: 1.9 }[design.surface.intensity] *
    (design.surface.pattern === "wideRibs" ? 1.35 : 1.15);
  const maximum = Math.min(
    300,
    Math.max(
      30,
      (profileMaximum *
        sectionMaximum *
        baseTransformMaximum *
        taperMaximum *
        Math.max(design.rim.scale.x, design.rim.scale.z) +
        localMaximum +
        Math.max(
          0,
          ...design.rim.sculptPoints.map((point) =>
            Math.hypot(point.offset.x, point.offset.z),
          ),
        ) +
        patternMaximum) *
        2 +
        Math.hypot(design.rim.offset.x, design.rim.offset.z),
    ),
  );
  return { ...design, maxWidth: maximum };
}

function withRimOffset(
  design: VaseDesign,
  offset: VaseDesign["rim"]["offset"],
  compatibility: VaseDesign["rim"]["compatibility"],
): VaseDesign {
  const amount = Math.hypot(offset.x, offset.z);
  const direction =
    amount < 0.000001 ? 0 : (Math.atan2(offset.z, offset.x) * 180) / Math.PI;
  return withMaximumWidth({
    ...design,
    lean: { amount, direction },
    rim: { ...design.rim, offset, compatibility },
  });
}

function clampTilt(tilt: VaseDesign["rim"]["tilt"]): VaseDesign["rim"]["tilt"] {
  const x = clamp(tilt.x, -42, 42);
  const z = clamp(tilt.z, -42, 42);
  const magnitude = Math.hypot(x, z);
  if (magnitude <= 42) return { x, z };
  return { x: (x / magnitude) * 42, z: (z / magnitude) * 42 };
}

function replaceCrossSection(
  design: VaseDesign,
  crossSection: CrossSection,
): VaseDesign {
  if (design.mode === "wheel" || design.crossSection === crossSection) {
    return design;
  }
  return withMaximumWidth({
    ...design,
    crossSection,
    baseTransform: {
      ...design.baseTransform,
      scale: { x: 1, z: 1 },
      rotation: 0,
    },
  });
}

function addBodyProfilePoint(
  design: VaseDesign,
  requested: BodyProfilePoint,
  side: BodyProfileSide = "shared",
  directionAngle?: number,
): VaseDesign {
  const angular = design.profileSymmetry === "independent" && side !== "shared";
  if (design.profileSymmetry === "independent" && !angular) return design;
  const direction =
    directionAngle ??
    viewSideDirection(Math.PI / 2, side === "left" ? "left" : "right");
  const profile = angular
    ? sampleAngularBodyProfile(design.angularBodyProfiles, direction)
    : design.bodyProfile;
  if (
    profile.length >= BODY_PROFILE_MAX_POINTS ||
    profile.some((point) => point.id === requested.id)
  ) {
    return design;
  }
  const normalizedHeight = clamp(
    requested.normalizedHeight,
    BODY_PROFILE_HEIGHT_GAP,
    1 - BODY_PROFILE_HEIGHT_GAP,
  );
  if (
    profile.some(
      (point) =>
        Math.abs(point.normalizedHeight - normalizedHeight) <
        BODY_PROFILE_HEIGHT_GAP,
    )
  ) {
    return design;
  }
  const minimumScale = Math.max(10, design.wallThickness + 6);
  const point = {
    ...requested,
    normalizedHeight,
    scale: clamp(requested.scale, minimumScale, 125),
  };
  if (!angular) {
    return withMaximumWidth({
      ...design,
      bodyProfile: [...profile, point].sort(
        (a, b) => a.normalizedHeight - b.normalizedHeight,
      ),
    });
  }
  const weights = angularEditWeights(design.angularBodyProfiles, direction);
  const currentTarget = sampleAngularBodyProfileScale(
    design.angularBodyProfiles,
    normalizedHeight,
    direction,
  );
  const angularBodyProfiles = design.angularBodyProfiles.map(
    (angularProfile, index) => {
      const existingScale = sampleBodyProfileScale(
        angularProfile.profile,
        normalizedHeight,
      );
      return {
        ...angularProfile,
        profile: [
          ...angularProfile.profile,
          {
            ...point,
            scale: clamp(
              existingScale + (point.scale - currentTarget) * weights[index],
              minimumScale,
              125,
            ),
          },
        ].sort(
          (first, second) => first.normalizedHeight - second.normalizedHeight,
        ),
      };
    },
  );
  return withMaximumWidth({ ...design, angularBodyProfiles });
}

function moveBodyProfilePoint(
  design: VaseDesign,
  command: Extract<DesignCommand, { type: "MOVE_BODY_PROFILE_POINT" }>,
): VaseDesign {
  const side = command.side ?? "shared";
  const angular = design.profileSymmetry === "independent" && side !== "shared";
  if (design.profileSymmetry === "independent" && !angular) return design;
  const direction =
    command.directionAngle ??
    viewSideDirection(Math.PI / 2, side === "left" ? "left" : "right");
  const profile = angular
    ? sampleAngularBodyProfile(design.angularBodyProfiles, direction)
    : design.bodyProfile;
  const index = profile.findIndex((point) => point.id === command.pointId);
  if (index < 0) return design;
  const current = profile[index];
  const isEndpoint = index === 0 || index === profile.length - 1;
  const lower =
    index === 0
      ? 0
      : profile[index - 1].normalizedHeight + BODY_PROFILE_HEIGHT_GAP;
  const upper =
    index === profile.length - 1
      ? 1
      : profile[index + 1].normalizedHeight - BODY_PROFILE_HEIGHT_GAP;
  const minimumScale = Math.max(10, design.wallThickness + 6);
  const next = {
    ...current,
    normalizedHeight: isEndpoint
      ? current.normalizedHeight
      : clamp(
          command.normalizedHeight ?? current.normalizedHeight,
          lower,
          upper,
        ),
    scale: clamp(command.scale ?? current.scale, minimumScale, 125),
  };
  if (
    next.normalizedHeight === current.normalizedHeight &&
    next.scale === current.scale
  ) {
    return design;
  }
  if (!angular) {
    const bodyProfile = profile.map((point, pointIndex) =>
      pointIndex === index ? next : point,
    );
    return withMaximumWidth({ ...design, bodyProfile });
  }
  const weights = angularEditWeights(design.angularBodyProfiles, direction);
  const currentTargetAtNextHeight = sampleAngularBodyProfileScale(
    design.angularBodyProfiles,
    next.normalizedHeight,
    direction,
  );
  const requestedTarget = clamp(
    command.scale ?? currentTargetAtNextHeight,
    minimumScale,
    125,
  );
  const angularBodyProfiles = design.angularBodyProfiles.map(
    (angularProfile, angleIndex) => ({
      ...angularProfile,
      profile: angularProfile.profile.map((point, pointIndex) =>
        pointIndex === index
          ? {
              ...point,
              normalizedHeight: next.normalizedHeight,
              scale: clamp(
                sampleBodyProfileScale(
                  angularProfile.profile,
                  next.normalizedHeight,
                ) +
                  (requestedTarget - currentTargetAtNextHeight) *
                    weights[angleIndex],
                minimumScale,
                125,
              ),
            }
          : point,
      ),
    }),
  );
  return withMaximumWidth({ ...design, angularBodyProfiles });
}

function deleteBodyProfilePoint(
  design: VaseDesign,
  pointId: string,
  side: BodyProfileSide = "shared",
  directionAngle?: number,
): VaseDesign {
  const angular = design.profileSymmetry === "independent" && side !== "shared";
  if (design.profileSymmetry === "independent" && !angular) return design;
  const direction =
    directionAngle ??
    viewSideDirection(Math.PI / 2, side === "left" ? "left" : "right");
  const profile = angular
    ? sampleAngularBodyProfile(design.angularBodyProfiles, direction)
    : design.bodyProfile;
  if (profile.length <= BODY_PROFILE_MIN_POINTS) return design;
  const index = profile.findIndex((point) => point.id === pointId);
  if (index <= 0 || index === profile.length - 1) return design;
  return withMaximumWidth(
    angular
      ? {
          ...design,
          angularBodyProfiles: design.angularBodyProfiles.map(
            (angularProfile) => ({
              ...angularProfile,
              profile: angularProfile.profile.filter(
                (point) => point.id !== pointId,
              ),
            }),
          ),
        }
      : {
          ...design,
          bodyProfile: profile.filter((point) => point.id !== pointId),
        },
  );
}

function unwrapAngleNear(angle: number, reference: number): number {
  let unwrapped = normalizeAngle(angle);
  while (unwrapped - reference > Math.PI) unwrapped -= TAU;
  while (reference - unwrapped > Math.PI) unwrapped += TAU;
  return unwrapped;
}

function addCrossSectionPoint(
  design: VaseDesign,
  requested: CustomCrossSectionPoint,
): VaseDesign {
  if (
    design.customCrossSection.length >= CUSTOM_CROSS_SECTION_MAX_POINTS ||
    design.customCrossSection.some((point) => point.id === requested.id)
  ) {
    return design;
  }
  const angle = normalizeAngle(requested.angle);
  if (
    design.customCrossSection.some(
      (point) =>
        Math.abs(
          Math.atan2(
            Math.sin(point.angle - angle),
            Math.cos(point.angle - angle),
          ),
        ) < SECTION_ANGLE_GAP,
    )
  ) {
    return design;
  }
  const point = {
    ...requested,
    angle,
    radiusScale: clamp(requested.radiusScale, 0.35, 1.6),
  };
  return withMaximumWidth({
    ...design,
    customCrossSection: [...design.customCrossSection, point].sort(
      (a, b) => a.angle - b.angle,
    ),
  });
}

function moveCrossSectionPoint(
  design: VaseDesign,
  command: Extract<DesignCommand, { type: "MOVE_CROSS_SECTION_POINT" }>,
): VaseDesign {
  const points = design.customCrossSection;
  const index = points.findIndex((point) => point.id === command.pointId);
  if (index < 0) return design;
  const current = points[index];
  const previous = points[(index - 1 + points.length) % points.length];
  const next = points[(index + 1) % points.length];
  const previousAngle = index === 0 ? previous.angle - TAU : previous.angle;
  const nextAngle = index === points.length - 1 ? next.angle + TAU : next.angle;
  const requestedAngle = unwrapAngleNear(
    command.angle ?? current.angle,
    current.angle,
  );
  const angle = normalizeAngle(
    clamp(
      requestedAngle,
      previousAngle + SECTION_ANGLE_GAP,
      nextAngle - SECTION_ANGLE_GAP,
    ),
  );
  const radiusScale = clamp(
    command.radiusScale ?? current.radiusScale,
    0.35,
    1.6,
  );
  if (angle === current.angle && radiusScale === current.radiusScale) {
    return design;
  }
  return withMaximumWidth({
    ...design,
    customCrossSection: points
      .map((point, pointIndex) =>
        pointIndex === index ? { ...point, angle, radiusScale } : point,
      )
      .sort((a, b) => a.angle - b.angle),
  });
}

function setCrossSectionPoints(
  design: VaseDesign,
  requested: CustomCrossSectionPoint[],
): VaseDesign {
  if (requested.length !== design.customCrossSection.length) return design;
  const currentIds = new Set(
    design.customCrossSection.map((point) => point.id),
  );
  if (
    requested.some((point) => !currentIds.has(point.id)) ||
    new Set(requested.map((point) => point.id)).size !== requested.length
  ) {
    return design;
  }
  const points = requested
    .map((point) => ({
      ...point,
      angle: normalizeAngle(point.angle),
      radiusScale: clamp(point.radiusScale, 0.35, 1.6),
    }))
    .sort((first, second) => first.angle - second.angle);
  const ordered = points.every((point, index) => {
    const next = points[(index + 1) % points.length];
    const gap =
      index === points.length - 1
        ? next.angle + TAU - point.angle
        : next.angle - point.angle;
    return gap >= SECTION_ANGLE_GAP;
  });
  if (!ordered) return design;
  if (
    points.every((point, index) => {
      const current = design.customCrossSection[index];
      return (
        current?.id === point.id &&
        current.angle === point.angle &&
        current.radiusScale === point.radiusScale
      );
    })
  ) {
    return design;
  }
  return withMaximumWidth({ ...design, customCrossSection: points });
}

export function applyDesignCommand(
  design: VaseDesign,
  command: DesignCommand,
): VaseDesign {
  switch (command.type) {
    case "SET_MODE":
      if (command.mode === design.mode) return design;
      if (command.mode === "freeform") return { ...design, mode: "freeform" };
      if (design.profileSymmetry === "independent" && !command.mergeStrategy) {
        return design;
      }
      return withMaximumWidth({
        ...design,
        mode: "wheel",
        profileSymmetry: "symmetric",
        bodyProfile:
          design.profileSymmetry === "independent"
            ? mergeProfiles(
                design,
                command.mergeStrategy ?? "average",
                command.viewAzimuth,
              )
            : design.bodyProfile,
        crossSection: "round",
        baseTransform: {
          ...design.baseTransform,
          scale: { x: 1, z: 1 },
          rotation: 0,
        },
        twist: { ...design.twist, amount: 0 },
        rim: {
          ...design.rim,
          scale: {
            x: (design.rim.scale.x + design.rim.scale.z) / 2,
            z: (design.rim.scale.x + design.rim.scale.z) / 2,
          },
          sculptPoints: [],
        },
        rings: design.rings.map((ring) => {
          const radius = (ring.radiusX + ring.radiusY) / 2;
          return {
            ...ring,
            radiusX: radius,
            radiusY: radius,
            centerX: 0,
            centerY: 0,
            rotation: 0,
            localOffsets: createLocalOffsets(),
          };
        }),
      });

    case "SET_CROSS_SECTION_PRESET":
    case "SET_CROSS_SECTION":
      return replaceCrossSection(design, command.crossSection);

    case "SET_CORNER_RADIUS":
      if (
        design.mode === "wheel" ||
        (design.crossSection !== "square" && design.crossSection !== "triangle")
      ) {
        return design;
      }
      return { ...design, cornerRadius: clamp(command.cornerRadius, 3, 24) };

    case "SET_BASE_PROPORTIONS":
      if (design.mode === "wheel" || design.crossSection === "custom") {
        return design;
      }
      return withMaximumWidth({
        ...design,
        baseTransform: {
          ...design.baseTransform,
          scale: {
            x: clamp(command.scaleX ?? design.baseTransform.scale.x, 0.55, 1.6),
            z: clamp(command.scaleZ ?? design.baseTransform.scale.z, 0.55, 1.6),
          },
          rotation:
            command.rotation === undefined
              ? design.baseTransform.rotation
              : Math.max(-180, Math.min(180, command.rotation)),
        },
      });

    case "SET_PROFILE_SYMMETRY": {
      if (
        design.mode === "wheel" ||
        command.symmetry === design.profileSymmetry
      ) {
        return design;
      }
      if (command.symmetry === "independent") {
        return {
          ...design,
          profileSymmetry: "independent",
          angularBodyProfiles: createAngularBodyProfiles(design.bodyProfile),
        };
      }
      if (!command.mergeStrategy) return design;
      const bodyProfile = mergeProfiles(
        design,
        command.mergeStrategy,
        command.viewAzimuth,
      );
      return withMaximumWidth({
        ...design,
        profileSymmetry: "symmetric",
        bodyProfile,
        angularBodyProfiles: createAngularBodyProfiles(bodyProfile),
      });
    }

    case "ADD_BODY_PROFILE_POINT":
      if (
        design.profileSymmetry === "symmetric" &&
        command.side &&
        command.side !== "shared"
      ) {
        return design;
      }
      return addBodyProfilePoint(
        design,
        command.point,
        command.side,
        command.directionAngle,
      );

    case "MOVE_BODY_PROFILE_POINT":
      return moveBodyProfilePoint(design, command);

    case "DELETE_BODY_PROFILE_POINT":
      return deleteBodyProfilePoint(
        design,
        command.pointId,
        command.side,
        command.directionAngle,
      );

    case "RESET_BODY_PROFILE": {
      const side = command.side ?? "shared";
      const neutral = cloneProfile(createDefaultVaseDesign().bodyProfile);
      if (design.profileSymmetry === "independent" && side !== "shared") {
        let next = design;
        const direction =
          command.directionAngle ??
          viewSideDirection(Math.PI / 2, side === "left" ? "left" : "right");
        const activeProfile = sampleAngularBodyProfile(
          next.angularBodyProfiles,
          direction,
        );
        for (const active of activeProfile) {
          next = moveBodyProfilePoint(next, {
            type: "MOVE_BODY_PROFILE_POINT",
            pointId: active.id,
            side,
            directionAngle: direction,
            scale: sampleBodyProfileScale(neutral, active.normalizedHeight),
          });
        }
        return withMaximumWidth(next);
      }
      if (design.profileSymmetry === "independent") return design;
      return withMaximumWidth({
        ...design,
        bodyProfile: neutral,
        angularBodyProfiles: createAngularBodyProfiles(neutral),
      });
    }

    case "ADD_CROSS_SECTION_POINT":
      if (design.mode === "wheel") return design;
      return addCrossSectionPoint(design, command.point);

    case "MOVE_CROSS_SECTION_POINT":
      if (design.mode === "wheel") return design;
      return moveCrossSectionPoint(design, command);

    case "SET_CROSS_SECTION_POINTS":
      if (design.mode === "wheel") return design;
      return setCrossSectionPoints(design, command.points);

    case "DELETE_CROSS_SECTION_POINT":
      if (
        design.mode === "wheel" ||
        design.customCrossSection.length <= CUSTOM_CROSS_SECTION_MIN_POINTS
      ) {
        return design;
      }
      return withMaximumWidth({
        ...design,
        customCrossSection: design.customCrossSection.filter(
          (point) => point.id !== command.pointId,
        ),
      });

    case "RESET_CROSS_SECTION":
      if (design.mode === "wheel") return design;
      return withMaximumWidth({
        ...design,
        customCrossSection: createCircularCrossSectionPoints(),
      });

    case "SET_DIMENSIONS":
      return {
        ...design,
        ...command.dimensions,
        height: clamp(command.dimensions.height ?? design.height, 80, 300),
        maxWidth: clamp(
          command.dimensions.maxWidth ?? design.maxWidth,
          30,
          300,
        ),
        wallThickness: clamp(
          command.dimensions.wallThickness ?? design.wallThickness,
          1.2,
          8,
        ),
        baseThickness: clamp(
          command.dimensions.baseThickness ?? design.baseThickness,
          2,
          12,
        ),
      };

    // Phase 2 compatibility: the fixed lattice is retained only for local
    // detail and migrations. The continuous Body Profile is the silhouette.
    case "SET_RING_RADII": {
      if (!design.rings[command.ringIndex]) return design;
      const selected = design.rings[command.ringIndex];
      const minimumRadius = design.wallThickness + 6;
      const requestedX = clamp(
        command.radiusX ?? selected.radiusX,
        minimumRadius,
        125,
      );
      const requestedY = clamp(
        command.radiusY ?? selected.radiusY,
        minimumRadius,
        125,
      );
      const wheelRadius = clamp(
        command.radiusX ?? command.radiusY ?? selected.radiusX,
        minimumRadius,
        125,
      );
      return {
        ...design,
        rings: design.rings.map((ring, index) => {
          const weight = ringWeight(
            index,
            command.ringIndex,
            clamp(command.falloff ?? 0, 0, 1),
          );
          if (weight === 0) return ring;
          return {
            ...ring,
            radiusX: blend(
              ring.radiusX,
              design.mode === "wheel" ? wheelRadius : requestedX,
              weight,
            ),
            radiusY: blend(
              ring.radiusY,
              design.mode === "wheel" ? wheelRadius : requestedY,
              weight,
            ),
          };
        }),
      };
    }

    case "SET_RING_CENTER":
      if (!design.rings[command.ringIndex] || design.mode === "wheel") {
        return design;
      }
      return {
        ...design,
        rings: design.rings.map((ring, index) => {
          const weight = ringWeight(
            index,
            command.ringIndex,
            clamp(command.falloff ?? 0, 0, 1),
          );
          if (weight === 0) return ring;
          return {
            ...ring,
            centerX: blend(
              ring.centerX,
              clamp(command.centerX, -25, 25),
              weight,
            ),
            centerY: blend(
              ring.centerY,
              clamp(command.centerY, -25, 25),
              weight,
            ),
          };
        }),
      };

    case "APPLY_LOCAL_OFFSET": {
      if (design.mode === "wheel" || !design.rings[command.ringIndex]) {
        return design;
      }
      const selectedSector =
        ((Math.round(command.sectorIndex) % LOCAL_SECTOR_COUNT) +
          LOCAL_SECTOR_COUNT) %
        LOCAL_SECTOR_COUNT;
      const response =
        command.response === "strong"
          ? 3.1
          : command.response === "normal"
            ? 2.35
            : 1;
      const delta = clamp(command.radialDelta * response, -14, 14);
      if (Math.abs(delta) < 0.0001) return design;
      const rings = design.rings.map((ring, ringIndex) => {
        const vertical = ringWeight(
          ringIndex,
          command.ringIndex,
          clamp(command.verticalFalloff ?? 0.35, 0, 1),
        );
        if (vertical === 0) return ring;
        const bodyScale =
          design.profileSymmetry === "independent"
            ? Math.min(
                ...design.angularBodyProfiles.map((angularProfile) =>
                  sampleBodyProfileScale(
                    angularProfile.profile,
                    ring.normalizedHeight,
                  ),
                ),
              )
            : sampleBodyProfileScale(design.bodyProfile, ring.normalizedHeight);
        const endpointProtection = Math.sin(Math.PI * ring.normalizedHeight);
        const minimumOffset = -Math.max(
          0,
          Math.min(12, bodyScale * 0.22, bodyScale - design.wallThickness - 6) *
            endpointProtection,
        );
        const maximumOffset =
          Math.min(16, bodyScale * 0.28) * endpointProtection;
        return {
          ...ring,
          localOffsets: ring.localOffsets.map((offset, sectorIndex) => {
            const angular = angularWeight(
              sectorIndex,
              selectedSector,
              command.angularFalloff ?? 0.45,
            );
            return {
              ...offset,
              radialOffset: clamp(
                offset.radialOffset + delta * vertical * angular,
                minimumOffset,
                maximumOffset,
              ),
            };
          }),
        };
      });
      return withMaximumWidth({ ...design, rings });
    }

    case "REMOVE_LOCAL_DETAIL": {
      if (design.mode === "wheel" || !design.rings[command.ringIndex]) {
        return design;
      }
      const sector =
        ((Math.round(command.sectorIndex) % LOCAL_SECTOR_COUNT) +
          LOCAL_SECTOR_COUNT) %
        LOCAL_SECTOR_COUNT;
      return {
        ...design,
        rings: design.rings.map((ring, ringIndex) =>
          ringIndex !== command.ringIndex
            ? ring
            : {
                ...ring,
                localOffsets: ring.localOffsets.map((offset, sectorIndex) =>
                  sectorIndex === sector
                    ? { ...offset, radialOffset: 0 }
                    : offset,
                ),
              },
        ),
      };
    }

    case "RESET_LOCAL_DETAILS":
      if (design.mode === "wheel") return design;
      return {
        ...design,
        rings: design.rings.map((ring) => ({
          ...ring,
          localOffsets: createLocalOffsets(),
        })),
      };

    case "SET_TWIST":
      if (design.mode === "wheel") return design;
      return {
        ...design,
        twist: {
          amount: clamp(command.amount ?? design.twist.amount, -180, 180),
          influence: command.influence ?? design.twist.influence,
        },
      };

    case "SET_LEAN": {
      const amount = clamp(command.amount ?? design.lean.amount, 0, 40);
      const direction = clamp(
        command.direction ?? design.lean.direction,
        -180,
        180,
      );
      return withRimOffset(
        design,
        {
          ...design.rim.offset,
          x: Math.cos((direction * Math.PI) / 180) * amount,
          z: Math.sin((direction * Math.PI) / 180) * amount,
        },
        design.rim.compatibility,
      );
    }

    case "SET_RIM_MOVE":
      return withRimOffset(
        design,
        {
          x: clamp(command.offset.x ?? design.rim.offset.x, -65, 65),
          y: clamp(command.offset.y ?? design.rim.offset.y, -35, 35),
          z: clamp(command.offset.z ?? design.rim.offset.z, -65, 65),
        },
        "none",
      );

    case "SET_RIM_TILT":
      return {
        ...design,
        rim: {
          ...design.rim,
          tilt: clampTilt({
            x: command.tilt.x ?? design.rim.tilt.x,
            z: command.tilt.z ?? design.rim.tilt.z,
          }),
          compatibility: "none",
        },
      };

    case "SET_RIM_RESIZE": {
      const minimumScale = Math.max(
        0.4,
        (design.wallThickness + 10) /
          Math.max(10, sampleBodyProfileScale(design.bodyProfile, 1)),
      );
      const requestedX = clamp(
        command.scaleX ?? design.rim.scale.x,
        minimumScale,
        1.8,
      );
      const requestedZ = clamp(
        command.scaleZ ?? design.rim.scale.z,
        minimumScale,
        1.8,
      );
      const linkedScale = clamp(
        command.scaleX ?? command.scaleZ ?? design.rim.scale.x,
        minimumScale,
        1.8,
      );
      if (design.mode === "wheel" && !command.linked) return design;
      return withMaximumWidth({
        ...design,
        rim: {
          ...design.rim,
          scale: command.linked
            ? { x: linkedScale, z: linkedScale }
            : { x: requestedX, z: requestedZ },
          compatibility: "none",
        },
      });
    }

    case "SET_RIM_INFLUENCE":
      return {
        ...design,
        rim: {
          ...design.rim,
          influence: command.influence,
          compatibility: "none",
        },
      };

    case "RESET_RIM_MODE":
      if (command.mode === "move") {
        return withRimOffset(design, { x: 0, y: 0, z: 0 }, "none");
      }
      if (command.mode === "tilt") {
        return {
          ...design,
          rim: { ...design.rim, tilt: { x: 0, z: 0 }, compatibility: "none" },
        };
      }
      if (command.mode === "resize") {
        return withMaximumWidth({
          ...design,
          rim: { ...design.rim, scale: { x: 1, z: 1 }, compatibility: "none" },
        });
      }
      return {
        ...design,
        rim: { ...design.rim, sculptPoints: [], compatibility: "none" },
      };

    case "ADD_RIM_SCULPT_POINT":
      if (
        design.mode === "wheel" ||
        design.rim.sculptPoints.length >= LOCAL_SECTOR_COUNT ||
        design.rim.sculptPoints.some((point) => point.id === command.point.id)
      ) {
        return design;
      }
      return withMaximumWidth({
        ...design,
        rim: {
          ...design.rim,
          compatibility: "none",
          sculptPoints: [
            ...design.rim.sculptPoints,
            {
              ...command.point,
              angle: normalizeAngle(command.point.angle),
              offset: {
                x: clamp(command.point.offset.x, -24, 24),
                y: clamp(command.point.offset.y, -24, 24),
                z: clamp(command.point.offset.z, -24, 24),
              },
              angularFalloff: clamp(
                command.point.angularFalloff,
                0.12,
                Math.PI,
              ),
              verticalFalloff: clamp(command.point.verticalFalloff, 0.08, 1),
            },
          ].sort((a, b) => a.angle - b.angle),
        },
      });

    case "MOVE_RIM_SCULPT_POINT": {
      if (design.mode === "wheel") return design;
      const selected = design.rim.sculptPoints.find(
        (point) => point.id === command.pointId,
      );
      if (!selected) return design;
      return withMaximumWidth({
        ...design,
        rim: {
          ...design.rim,
          compatibility: "none",
          sculptPoints: design.rim.sculptPoints
            .map((point) =>
              point.id === command.pointId
                ? {
                    ...point,
                    angle: normalizeAngle(command.angle ?? point.angle),
                    offset: {
                      x: clamp(command.offset?.x ?? point.offset.x, -24, 24),
                      y: clamp(command.offset?.y ?? point.offset.y, -24, 24),
                      z: clamp(command.offset?.z ?? point.offset.z, -24, 24),
                    },
                    angularFalloff: clamp(
                      command.angularFalloff ?? point.angularFalloff,
                      0.12,
                      Math.PI,
                    ),
                    verticalFalloff: clamp(
                      command.verticalFalloff ?? point.verticalFalloff,
                      0.08,
                      1,
                    ),
                  }
                : point,
            )
            .sort((a, b) => a.angle - b.angle),
        },
      });
    }

    case "DELETE_RIM_SCULPT_POINT":
      if (design.mode === "wheel") return design;
      return withMaximumWidth({
        ...design,
        rim: {
          ...design.rim,
          sculptPoints: design.rim.sculptPoints.filter(
            (point) => point.id !== command.pointId,
          ),
          compatibility: "none",
        },
      });

    case "RESET_ALL_RIM_CHANGES":
      return withMaximumWidth({
        ...design,
        lean: { amount: 0, direction: 0 },
        rim: createDefaultVaseDesign().rim,
      });

    case "SET_TAPER":
      return withMaximumWidth({
        ...design,
        taper: { amount: clamp(command.amount, -0.4, 0.4) },
      });

    case "SET_GEOMETRY_STYLE":
      return { ...design, geometryStyle: command.style };

    case "SET_SURFACE": {
      const pattern = command.surface.pattern ?? design.surface.pattern;
      const defaultFrequency =
        command.surface.pattern === "fineRibs"
          ? 22
          : command.surface.pattern === "wideRibs"
            ? 8
            : design.surface.frequency;
      const defaultDepth =
        command.surface.pattern &&
        command.surface.pattern !== "none" &&
        design.surface.depth === 0
          ? 1.8
          : design.surface.depth;
      return withMaximumWidth({
        ...design,
        surface: {
          ...design.surface,
          ...command.surface,
          pattern,
          frequency: Math.round(
            clamp(command.surface.frequency ?? defaultFrequency, 2, 32),
          ),
          depth: clamp(command.surface.depth ?? defaultDepth, 0, 4),
        },
      });
    }

    case "SET_RIM_STYLE":
      return { ...design, rimStyle: command.rimStyle };

    case "SET_BASE_STYLE":
      return { ...design, baseStyle: command.baseStyle };

    case "SET_COLOR":
      return { ...design, color: command.color };

    case "SET_MATERIAL":
      return { ...design, material: command.material };

    case "SET_GRADIENT":
      return { ...design, gradient: command.gradient };

    case "RESET_DESIGN":
      return createDefaultVaseDesign();
  }
}

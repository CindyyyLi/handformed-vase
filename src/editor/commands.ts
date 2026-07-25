import { createDefaultVaseDesign } from "@/domain/default-vase";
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
  type CrossSection,
  type CustomCrossSectionPoint,
  type VaseDesign,
} from "@/domain/vase-design";

export type EditorCommand =
  | { type: "SET_MODE"; mode: VaseDesign["mode"] }
  | { type: "SET_CROSS_SECTION_PRESET"; crossSection: CrossSection }
  // Kept as a compatibility alias for Phase 2 input adapters.
  | { type: "SET_CROSS_SECTION"; crossSection: CrossSection }
  | { type: "SET_CORNER_RADIUS"; cornerRadius: number }
  | { type: "ADD_BODY_PROFILE_POINT"; point: BodyProfilePoint }
  | {
      type: "MOVE_BODY_PROFILE_POINT";
      pointId: string;
      normalizedHeight?: number;
      scale?: number;
    }
  | { type: "DELETE_BODY_PROFILE_POINT"; pointId: string }
  | { type: "RESET_BODY_PROFILE" }
  | { type: "ADD_CROSS_SECTION_POINT"; point: CustomCrossSectionPoint }
  | {
      type: "MOVE_CROSS_SECTION_POINT";
      pointId: string;
      angle?: number;
      radiusScale?: number;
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
    }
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
  | { type: "RESET_DESIGN" }
  | { type: "UNDO" }
  | { type: "REDO" };

export type DesignCommand = Exclude<
  EditorCommand,
  { type: "UNDO" } | { type: "REDO" }
>;

const TAU = Math.PI * 2;
const PROFILE_HEIGHT_GAP = 0.015;
const SECTION_ANGLE_GAP = TAU / 128;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

function blend(current: number, target: number, weight: number): number {
  return current + (target - current) * weight;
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
  );
  const sectionMaximum =
    design.crossSection === "custom"
      ? Math.max(...design.customCrossSection.map((point) => point.radiusScale))
      : 1;
  const localMaximum = Math.max(
    0,
    ...design.rings.flatMap((ring) =>
      ring.localOffsets.map((offset) => offset.radialOffset),
    ),
  );
  const taperMaximum = Math.max(1, 1 + design.taper.amount);
  const maximum = Math.min(
    300,
    Math.max(
      30,
      (profileMaximum * sectionMaximum * taperMaximum +
        localMaximum +
        design.surface.depth) *
        2,
    ),
  );
  return { ...design, maxWidth: maximum };
}

function replaceCrossSection(
  design: VaseDesign,
  crossSection: CrossSection,
): VaseDesign {
  if (design.mode === "wheel" || design.crossSection === crossSection) {
    return design;
  }
  return withMaximumWidth({ ...design, crossSection });
}

function addBodyProfilePoint(
  design: VaseDesign,
  requested: BodyProfilePoint,
): VaseDesign {
  if (
    design.bodyProfile.length >= BODY_PROFILE_MAX_POINTS ||
    design.bodyProfile.some((point) => point.id === requested.id)
  ) {
    return design;
  }
  const normalizedHeight = clamp(
    requested.normalizedHeight,
    PROFILE_HEIGHT_GAP,
    1 - PROFILE_HEIGHT_GAP,
  );
  if (
    design.bodyProfile.some(
      (point) =>
        Math.abs(point.normalizedHeight - normalizedHeight) <
        PROFILE_HEIGHT_GAP,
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
  return withMaximumWidth({
    ...design,
    bodyProfile: [...design.bodyProfile, point].sort(
      (a, b) => a.normalizedHeight - b.normalizedHeight,
    ),
  });
}

function moveBodyProfilePoint(
  design: VaseDesign,
  command: Extract<DesignCommand, { type: "MOVE_BODY_PROFILE_POINT" }>,
): VaseDesign {
  const index = design.bodyProfile.findIndex(
    (point) => point.id === command.pointId,
  );
  if (index < 0) return design;
  const current = design.bodyProfile[index];
  const isEndpoint = index === 0 || index === design.bodyProfile.length - 1;
  const lower =
    index === 0
      ? 0
      : design.bodyProfile[index - 1].normalizedHeight + PROFILE_HEIGHT_GAP;
  const upper =
    index === design.bodyProfile.length - 1
      ? 1
      : design.bodyProfile[index + 1].normalizedHeight - PROFILE_HEIGHT_GAP;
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
  const bodyProfile = design.bodyProfile.map((point, pointIndex) =>
    pointIndex === index ? next : point,
  );
  return withMaximumWidth({ ...design, bodyProfile });
}

function deleteBodyProfilePoint(
  design: VaseDesign,
  pointId: string,
): VaseDesign {
  if (design.bodyProfile.length <= BODY_PROFILE_MIN_POINTS) return design;
  const index = design.bodyProfile.findIndex((point) => point.id === pointId);
  if (index <= 0 || index === design.bodyProfile.length - 1) return design;
  return withMaximumWidth({
    ...design,
    bodyProfile: design.bodyProfile.filter((point) => point.id !== pointId),
  });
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

export function applyDesignCommand(
  design: VaseDesign,
  command: DesignCommand,
): VaseDesign {
  switch (command.type) {
    case "SET_MODE":
      if (command.mode === design.mode) return design;
      if (command.mode === "freeform") return { ...design, mode: "freeform" };
      return withMaximumWidth({
        ...design,
        mode: "wheel",
        crossSection: "round",
        twist: { ...design.twist, amount: 0 },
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
      if (design.mode === "wheel" || design.crossSection !== "square") {
        return design;
      }
      return { ...design, cornerRadius: clamp(command.cornerRadius, 3, 24) };

    case "ADD_BODY_PROFILE_POINT":
      return addBodyProfilePoint(design, command.point);

    case "MOVE_BODY_PROFILE_POINT":
      return moveBodyProfilePoint(design, command);

    case "DELETE_BODY_PROFILE_POINT":
      return deleteBodyProfilePoint(design, command.pointId);

    case "RESET_BODY_PROFILE":
      return withMaximumWidth({
        ...design,
        bodyProfile: createDefaultVaseDesign().bodyProfile,
      });

    case "ADD_CROSS_SECTION_POINT":
      if (design.mode === "wheel") return design;
      return addCrossSectionPoint(design, command.point);

    case "MOVE_CROSS_SECTION_POINT":
      if (design.mode === "wheel") return design;
      return moveCrossSectionPoint(design, command);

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
      const delta = clamp(command.radialDelta, -6, 6);
      if (Math.abs(delta) < 0.0001) return design;
      const rings = design.rings.map((ring, ringIndex) => {
        const vertical = ringWeight(
          ringIndex,
          command.ringIndex,
          clamp(command.verticalFalloff ?? 0.35, 0, 1),
        );
        if (vertical === 0) return ring;
        const bodyScale = sampleBodyProfileScale(
          design.bodyProfile,
          ring.normalizedHeight,
        );
        const minimumOffset = -Math.min(
          10,
          bodyScale - design.wallThickness - 6,
        );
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
                12,
              ),
            };
          }),
        };
      });
      return withMaximumWidth({ ...design, rings });
    }

    case "SET_TWIST":
      if (design.mode === "wheel") return design;
      return {
        ...design,
        twist: {
          amount: clamp(command.amount ?? design.twist.amount, -180, 180),
          influence: command.influence ?? design.twist.influence,
        },
      };

    case "SET_LEAN":
      return {
        ...design,
        lean: {
          amount: clamp(command.amount ?? design.lean.amount, 0, 40),
          direction: clamp(
            command.direction ?? design.lean.direction,
            -180,
            180,
          ),
        },
      };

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
          ? 1.2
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
          depth: clamp(command.surface.depth ?? defaultDepth, 0, 2.4),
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

    case "RESET_DESIGN":
      return createDefaultVaseDesign();
  }
}

import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  createLocalOffsets,
  LOCAL_SECTOR_COUNT,
  type CrossSection,
  type VaseDesign,
} from "@/domain/vase-design";

export type EditorCommand =
  | { type: "SET_MODE"; mode: VaseDesign["mode"] }
  | { type: "SET_CROSS_SECTION"; crossSection: CrossSection }
  | { type: "SET_CORNER_RADIUS"; cornerRadius: number }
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

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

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

function blend(current: number, target: number, weight: number): number {
  return current + (target - current) * weight;
}

function withMaximumWidth(design: VaseDesign): VaseDesign {
  const maxWidth = Math.max(
    ...design.rings.flatMap((ring) => {
      const local = Math.max(
        0,
        ...ring.localOffsets.map((item) => item.radialOffset),
      );
      return [(ring.radiusX + local) * 2, (ring.radiusY + local) * 2];
    }),
  );
  return { ...design, maxWidth };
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

    case "SET_CROSS_SECTION": {
      if (design.mode === "wheel") return design;
      let rings = design.rings;
      if (command.crossSection === "oval" && design.crossSection !== "oval") {
        rings = rings.map((ring) => ({
          ...ring,
          radiusY:
            Math.abs(ring.radiusY - ring.radiusX) < 0.001
              ? ring.radiusX * 0.76
              : ring.radiusY,
        }));
      }
      if (command.crossSection === "round") {
        rings = rings.map((ring) => {
          const radius = (ring.radiusX + ring.radiusY) / 2;
          return { ...ring, radiusX: radius, radiusY: radius };
        });
      }
      return withMaximumWidth({
        ...design,
        crossSection: command.crossSection,
        rings,
      });
    }

    case "SET_CORNER_RADIUS":
      if (design.mode === "wheel" || design.crossSection !== "square") {
        return design;
      }
      return { ...design, cornerRadius: clamp(command.cornerRadius, 3, 24) };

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
      const rings = design.rings.map((ring, index) => {
        const weight = ringWeight(
          index,
          command.ringIndex,
          clamp(command.falloff ?? 0, 0, 1),
        );
        if (weight === 0) return ring;
        const radiusX = design.mode === "wheel" ? wheelRadius : requestedX;
        const radiusY = design.mode === "wheel" ? wheelRadius : requestedY;
        return {
          ...ring,
          radiusX: blend(ring.radiusX, radiusX, weight),
          radiusY: blend(ring.radiusY, radiusY, weight),
        };
      });
      return withMaximumWidth({ ...design, rings });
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
        const minimumOffset = -Math.min(
          10,
          Math.min(ring.radiusX, ring.radiusY) - design.wallThickness - 6,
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
      return {
        ...design,
        taper: { amount: clamp(command.amount, -0.4, 0.4) },
      };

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
      return {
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
      };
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

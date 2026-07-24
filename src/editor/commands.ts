import { createDefaultVaseDesign } from "@/domain/default-vase";
import type { CrossSection, VaseDesign } from "@/domain/vase-design";

export type EditorCommand =
  | { type: "SET_MODE"; mode: VaseDesign["mode"] }
  | { type: "SET_CROSS_SECTION"; crossSection: CrossSection }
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
  | { type: "SET_ROUNDNESS"; roundness: number }
  | { type: "SET_TWIST"; twist: number }
  | { type: "RESET_DESIGN" }
  | { type: "UNDO" }
  | { type: "REDO" };

export type DesignCommand = Exclude<
  EditorCommand,
  { type: "UNDO" } | { type: "REDO" }
>;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

function ringWeight(index: number, selected: number, falloff: number): number {
  if (index === selected) return 1;
  if (falloff <= 0) return 0;
  const distance = Math.abs(index - selected);
  const range = Math.max(1, falloff * 4);
  if (distance > range) return 0;
  return (Math.cos((distance / range) * Math.PI) + 1) / 2;
}

function blend(current: number, target: number, weight: number): number {
  return current + (target - current) * weight;
}

export function applyDesignCommand(
  design: VaseDesign,
  command: DesignCommand,
): VaseDesign {
  switch (command.type) {
    case "SET_MODE":
      return {
        ...design,
        mode: command.mode,
        rings: design.rings.map((ring) =>
          command.mode === "wheel"
            ? {
                ...ring,
                radiusX: (ring.radiusX + ring.radiusY) / 2,
                radiusY: (ring.radiusX + ring.radiusY) / 2,
                centerX: 0,
                centerY: 0,
              }
            : ring,
        ),
      };

    case "SET_CROSS_SECTION":
      if (command.crossSection === "oval" && design.mode === "wheel") {
        return {
          ...design,
          mode: "freeform",
          crossSection: command.crossSection,
          rings: design.rings.map((ring) => ({
            ...ring,
            radiusY: ring.radiusX * 0.76,
          })),
        };
      }
      return { ...design, crossSection: command.crossSection };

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
          0.8,
          12,
        ),
        baseThickness: clamp(
          command.dimensions.baseThickness ?? design.baseThickness,
          1,
          20,
        ),
      };

    case "SET_RING_RADII": {
      if (!design.rings[command.ringIndex]) return design;
      const selected = design.rings[command.ringIndex];
      const requestedX = clamp(command.radiusX ?? selected.radiusX, 3, 150);
      const requestedY = clamp(command.radiusY ?? selected.radiusY, 3, 150);
      const wheelRadius = clamp(
        command.radiusX ?? command.radiusY ?? selected.radiusX,
        3,
        150,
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
      return {
        ...design,
        rings,
        maxWidth: Math.max(
          ...rings.flatMap((ring) => [ring.radiusX * 2, ring.radiusY * 2]),
        ),
      };
    }

    case "SET_RING_CENTER":
      if (!design.rings[command.ringIndex]) return design;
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
            centerX:
              design.mode === "wheel"
                ? 0
                : blend(ring.centerX, command.centerX, weight),
            centerY:
              design.mode === "wheel"
                ? 0
                : blend(ring.centerY, command.centerY, weight),
          };
        }),
      };

    case "SET_ROUNDNESS":
      return {
        ...design,
        crossSectionRoundness: clamp(command.roundness, 0, 1),
      };

    case "SET_TWIST":
      return { ...design, twist: clamp(command.twist, -360, 360) };

    case "RESET_DESIGN":
      return createDefaultVaseDesign();
  }
}

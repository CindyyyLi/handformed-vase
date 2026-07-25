import { z } from "zod";

export const SCHEMA_VERSION = 2 as const;
export const LOCAL_SECTOR_COUNT = 16;

export const FILAMENT_COLORS = {
  frostClear: "#dce8ea",
  iceBlue: "#8dc7df",
  smoke: "#69747c",
  softLavender: "#b6a3cf",
  amber: "#d89a4e",
  neonLime: "#a9e34b",
} as const;

export const localOffsetSchema = z.object({
  angle: z
    .number()
    .finite()
    .min(0)
    .max(Math.PI * 2),
  radialOffset: z.number().finite().min(-12).max(12),
});

export const vaseRingSchema = z.object({
  normalizedHeight: z.number().finite().min(0).max(1),
  radiusX: z.number().finite().positive(),
  radiusY: z.number().finite().positive(),
  centerX: z.number().finite(),
  centerY: z.number().finite(),
  rotation: z.number().finite(),
  localOffsets: z.array(localOffsetSchema).length(LOCAL_SECTOR_COUNT),
});

export const vaseDesignSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    mode: z.enum(["wheel", "freeform"]),
    height: z.number().finite().min(80).max(300),
    maxWidth: z.number().finite().min(30).max(300),
    wallThickness: z.number().finite().min(0.8).max(12),
    baseThickness: z.number().finite().min(1).max(20),
    crossSection: z.enum(["round", "oval", "square"]),
    cornerRadius: z.number().finite().min(3).max(24),
    rings: z.array(vaseRingSchema).min(3).max(64),
    twist: z.object({
      amount: z.number().finite().min(-180).max(180),
      influence: z.enum(["whole", "top", "middle"]),
    }),
    lean: z.object({
      amount: z.number().finite().min(0).max(45),
      direction: z.number().finite().min(-180).max(180),
    }),
    taper: z.object({
      amount: z.number().finite().min(-0.45).max(0.45),
    }),
    geometryStyle: z.enum(["smooth", "faceted", "lowPoly"]),
    surface: z.object({
      pattern: z.enum(["none", "wideRibs", "fineRibs", "waves"]),
      frequency: z.number().int().min(2).max(32),
      depth: z.number().finite().min(0).max(4),
      direction: z.enum(["vertical", "horizontal", "spiral"]),
    }),
    rimStyle: z.enum(["straight", "flared", "wavy", "folded"]),
    baseStyle: z.enum(["flat", "rounded", "footed"]),
    color: z.enum([
      "frostClear",
      "iceBlue",
      "smoke",
      "softLavender",
      "amber",
      "neonLime",
    ]),
    material: z.literal("translucentPLA"),
  })
  .superRefine((design, context) => {
    for (let index = 1; index < design.rings.length; index += 1) {
      if (
        design.rings[index].normalizedHeight <=
        design.rings[index - 1].normalizedHeight
      ) {
        context.addIssue({
          code: "custom",
          path: ["rings", index, "normalizedHeight"],
          message: "Rings must be ordered from bottom to top.",
        });
      }
    }

    if (design.rings[0].normalizedHeight !== 0) {
      context.addIssue({
        code: "custom",
        path: ["rings", 0, "normalizedHeight"],
        message: "The first ring must be at the base.",
      });
    }

    if (design.rings.at(-1)?.normalizedHeight !== 1) {
      context.addIssue({
        code: "custom",
        path: ["rings", design.rings.length - 1, "normalizedHeight"],
        message: "The last ring must be at the rim.",
      });
    }

    if (design.mode === "wheel") {
      if (design.crossSection !== "round" || design.twist.amount !== 0) {
        context.addIssue({
          code: "custom",
          path: ["mode"],
          message: "Wheel designs must use an untwisted round cross-section.",
        });
      }
      design.rings.forEach((ring, index) => {
        if (
          Math.abs(ring.radiusX - ring.radiusY) > 0.0001 ||
          Math.abs(ring.centerX) > 0.0001 ||
          Math.abs(ring.centerY) > 0.0001 ||
          ring.localOffsets.some(
            (offset) => Math.abs(offset.radialOffset) > 0.0001,
          )
        ) {
          context.addIssue({
            code: "custom",
            path: ["rings", index],
            message: "Wheel rings must remain rotationally symmetrical.",
          });
        }
      });
    }
  });

const phaseOneRingSchema = z.object({
  normalizedHeight: z.number().finite().min(0).max(1),
  radiusX: z.number().finite().positive(),
  radiusY: z.number().finite().positive(),
  centerX: z.number().finite(),
  centerY: z.number().finite(),
  rotation: z.number().finite(),
  localOffsets: z
    .array(
      z.object({
        angle: z.number().finite(),
        radialOffset: z.number().finite(),
      }),
    )
    .optional(),
});

const phaseOneDesignSchema = z.object({
  schemaVersion: z.literal(1),
  mode: z.enum(["wheel", "freeform"]),
  height: z.number().finite(),
  maxWidth: z.number().finite(),
  wallThickness: z.number().finite(),
  baseThickness: z.number().finite(),
  crossSection: z.enum(["round", "oval", "roundedSquare"]),
  crossSectionRoundness: z.number().finite(),
  rings: z.array(phaseOneRingSchema).min(3).max(64),
  twist: z.number().finite(),
  lean: z.object({ x: z.number().finite(), y: z.number().finite() }),
  taper: z.number().finite(),
  geometryStyle: z.literal("smooth"),
  surfacePattern: z.literal("none"),
  rimType: z.enum(["soft", "flat"]),
  baseType: z.enum(["flat", "soft"]),
  color: z.string(),
  material: z.enum(["matteCeramic", "glazedCeramic", "stoneware"]),
});

export type VaseDesign = z.infer<typeof vaseDesignSchema>;
export type VaseRing = z.infer<typeof vaseRingSchema>;
export type CrossSection = VaseDesign["crossSection"];
export type LocalOffset = VaseRing["localOffsets"][number];

export function createLocalOffsets(
  source: Array<{ angle: number; radialOffset: number }> = [],
): LocalOffset[] {
  return Array.from({ length: LOCAL_SECTOR_COUNT }, (_, index) => {
    const angle = (index / LOCAL_SECTOR_COUNT) * Math.PI * 2;
    if (source.length === 0) return { angle, radialOffset: 0 };
    const nearest = source.reduce((best, candidate) => {
      const wrapped = Math.abs(
        Math.atan2(
          Math.sin(candidate.angle - angle),
          Math.cos(candidate.angle - angle),
        ),
      );
      const bestWrapped = Math.abs(
        Math.atan2(Math.sin(best.angle - angle), Math.cos(best.angle - angle)),
      );
      return wrapped < bestWrapped ? candidate : best;
    });
    return {
      angle,
      radialOffset: Math.min(12, Math.max(-12, nearest.radialOffset)),
    };
  });
}

export function migrateVaseDesign(value: unknown): VaseDesign {
  const legacy = phaseOneDesignSchema.parse(value);
  const leanAmount = Math.hypot(legacy.lean.x, legacy.lean.y);
  const migrated: VaseDesign = {
    schemaVersion: SCHEMA_VERSION,
    mode: legacy.mode,
    height: legacy.height,
    maxWidth: legacy.maxWidth,
    wallThickness: legacy.wallThickness,
    baseThickness: legacy.baseThickness,
    crossSection:
      legacy.mode === "wheel"
        ? "round"
        : legacy.crossSection === "roundedSquare"
          ? "square"
          : legacy.crossSection,
    cornerRadius: Math.min(
      24,
      Math.max(3, 3 + legacy.crossSectionRoundness * 15),
    ),
    rings: legacy.rings.map((ring) => {
      const radius = (ring.radiusX + ring.radiusY) / 2;
      return {
        ...ring,
        radiusX: legacy.mode === "wheel" ? radius : ring.radiusX,
        radiusY: legacy.mode === "wheel" ? radius : ring.radiusY,
        centerX: legacy.mode === "wheel" ? 0 : ring.centerX,
        centerY: legacy.mode === "wheel" ? 0 : ring.centerY,
        localOffsets:
          legacy.mode === "wheel"
            ? createLocalOffsets()
            : createLocalOffsets(ring.localOffsets),
      };
    }),
    twist: {
      amount:
        legacy.mode === "wheel"
          ? 0
          : Math.min(180, Math.max(-180, legacy.twist)),
      influence: "whole",
    },
    lean: {
      amount: Math.min(45, leanAmount),
      direction:
        leanAmount === 0
          ? 0
          : (Math.atan2(legacy.lean.y, legacy.lean.x) * 180) / Math.PI,
    },
    taper: {
      amount: Math.min(0.45, Math.max(-0.45, -legacy.taper)),
    },
    geometryStyle: "smooth",
    surface: {
      pattern: "none",
      frequency: 8,
      depth: 0,
      direction: "vertical",
    },
    rimStyle: "straight",
    baseStyle: legacy.baseType === "soft" ? "rounded" : "flat",
    color: "frostClear",
    material: "translucentPLA",
  };
  return vaseDesignSchema.parse(migrated);
}

export function parseVaseDesign(value: unknown): VaseDesign {
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    value.schemaVersion === 1
  ) {
    return migrateVaseDesign(value);
  }
  return vaseDesignSchema.parse(value);
}

export function cloneDesign(design: VaseDesign): VaseDesign {
  return structuredClone(design);
}

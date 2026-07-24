import { z } from "zod";

export const SCHEMA_VERSION = 1 as const;

export const localOffsetSchema = z.object({
  angle: z.number().finite(),
  radialOffset: z.number().finite(),
});

export const vaseRingSchema = z.object({
  normalizedHeight: z.number().finite().min(0).max(1),
  radiusX: z.number().finite().positive(),
  radiusY: z.number().finite().positive(),
  centerX: z.number().finite(),
  centerY: z.number().finite(),
  rotation: z.number().finite(),
  localOffsets: z.array(localOffsetSchema).optional(),
});

export const vaseDesignSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    mode: z.enum(["wheel", "freeform"]),
    height: z.number().finite().min(80).max(300),
    maxWidth: z.number().finite().min(30).max(300),
    wallThickness: z.number().finite().min(0.8).max(12),
    baseThickness: z.number().finite().min(1).max(20),
    crossSection: z.enum(["round", "oval", "roundedSquare"]),
    crossSectionRoundness: z.number().finite().min(0).max(1),
    rings: z.array(vaseRingSchema).min(3).max(64),
    twist: z.number().finite().min(-360).max(360),
    lean: z.object({
      x: z.number().finite().min(-100).max(100),
      y: z.number().finite().min(-100).max(100),
    }),
    taper: z.number().finite().min(-0.75).max(0.75),
    geometryStyle: z.enum(["smooth"]),
    surfacePattern: z.enum(["none"]),
    rimType: z.enum(["soft", "flat"]),
    baseType: z.enum(["flat", "soft"]),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    material: z.enum(["matteCeramic", "glazedCeramic", "stoneware"]),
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
  });

export type VaseDesign = z.infer<typeof vaseDesignSchema>;
export type VaseRing = z.infer<typeof vaseRingSchema>;
export type CrossSection = VaseDesign["crossSection"];

export function parseVaseDesign(value: unknown): VaseDesign {
  return vaseDesignSchema.parse(value);
}

export function cloneDesign(design: VaseDesign): VaseDesign {
  return structuredClone(design);
}

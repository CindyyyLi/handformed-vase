import { vaseDesignSchema } from "@/domain/vase-design";
import { z } from "zod";

export const emailSchema = z.string().trim().email().max(254);

export const physicalPrintRequestSchema = z
  .object({
    customer: z.object({
      name: z.string().trim().min(2).max(120),
      email: emailSchema,
      phone: z.string().trim().max(40).optional().default(""),
      country: z.string().trim().min(2).max(80),
      postalCode: z.string().trim().min(2).max(20),
    }),
    quantity: z.number().int().min(1).max(20),
    physicalSize: z.enum(["small", "design", "large"]),
    notes: z.string().trim().max(1200).optional().default(""),
    previewDataUrl: z
      .string()
      .startsWith("data:image/png;base64,")
      .max(4_000_000),
    design: vaseDesignSchema,
  })
  .strict();

export const digitalCheckoutRequestSchema = z
  .object({
    email: emailSchema,
    design: vaseDesignSchema,
  })
  .strict();

export type PhysicalPrintRequest = z.infer<typeof physicalPrintRequestSchema>;

export function serializeDesignForOrder(
  design: z.infer<typeof vaseDesignSchema>,
) {
  return {
    design_json: design,
    design_version: design.schemaVersion,
    material: design.material,
    color: design.color,
    gradient: design.gradient,
  };
}

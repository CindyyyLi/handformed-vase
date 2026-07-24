import { createDefaultVaseDesign } from "@/domain/default-vase";
import { parseVaseDesign, vaseDesignSchema } from "@/domain/vase-design";
import { describe, expect, it } from "vitest";

describe("VaseDesign schema", () => {
  it("accepts the default design", () => {
    expect(vaseDesignSchema.safeParse(createDefaultVaseDesign()).success).toBe(
      true,
    );
  });

  it("parses saved schema data", () => {
    const design = createDefaultVaseDesign();
    expect(parseVaseDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("rejects unsupported versions and unordered rings", () => {
    const design = createDefaultVaseDesign();
    expect(
      vaseDesignSchema.safeParse({ ...design, schemaVersion: 2 }).success,
    ).toBe(false);
    const rings = design.rings.map((ring) => ({ ...ring }));
    rings[2].normalizedHeight = rings[1].normalizedHeight;
    expect(vaseDesignSchema.safeParse({ ...design, rings }).success).toBe(
      false,
    );
  });
});

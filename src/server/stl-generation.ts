import { parseVaseDesign } from "@/domain/vase-design";
import { meshToAsciiStl } from "@/export/stl";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { validatePrint } from "@/validation/print-validation";

export function generateStlFromDesign(value: unknown): string {
  const design = parseVaseDesign(value);
  const mesh = generateVaseMesh(design);
  const validation = validatePrint(design, mesh);
  if (validation.status === "Cannot Apply") {
    throw new Error(
      "The saved design does not pass automatic print validation.",
    );
  }
  return meshToAsciiStl(mesh, "handformed-paid-vase");
}

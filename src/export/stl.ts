import type { VaseMeshData } from "@/geometry/mesh-types";

function format(value: number): string {
  return Number(value.toFixed(6)).toString();
}

export function meshToAsciiStl(
  mesh: VaseMeshData,
  name = "handformed-vase",
): string {
  const lines = [`solid ${name}`];
  for (let index = 0; index < mesh.indices.length; index += 3) {
    const ia = mesh.indices[index] * 3;
    const ib = mesh.indices[index + 1] * 3;
    const ic = mesh.indices[index + 2] * 3;
    const ab = [
      mesh.positions[ib] - mesh.positions[ia],
      mesh.positions[ib + 1] - mesh.positions[ia + 1],
      mesh.positions[ib + 2] - mesh.positions[ia + 2],
    ];
    const ac = [
      mesh.positions[ic] - mesh.positions[ia],
      mesh.positions[ic + 1] - mesh.positions[ia + 1],
      mesh.positions[ic + 2] - mesh.positions[ia + 2],
    ];
    const normal = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const length = Math.hypot(...normal) || 1;
    lines.push(
      `  facet normal ${format(normal[0] / length)} ${format(normal[1] / length)} ${format(normal[2] / length)}`,
      "    outer loop",
      `      vertex ${format(mesh.positions[ia])} ${format(mesh.positions[ia + 1])} ${format(mesh.positions[ia + 2])}`,
      `      vertex ${format(mesh.positions[ib])} ${format(mesh.positions[ib + 1])} ${format(mesh.positions[ib + 2])}`,
      `      vertex ${format(mesh.positions[ic])} ${format(mesh.positions[ic + 1])} ${format(mesh.positions[ic + 2])}`,
      "    endloop",
      "  endfacet",
    );
  }
  lines.push(`endsolid ${name}`);
  return lines.join("\n");
}

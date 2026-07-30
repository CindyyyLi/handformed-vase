import type { VaseDesign } from "@/domain/vase-design";
import type { VaseMeshData } from "@/geometry/mesh-types";

export const BASE_PREVIEW_CAMERAS = {
  front: { position: [0, 0, 4.8] as const, label: "FRONT" },
  side: { position: [4.8, 0, 0] as const, label: "SIDE" },
} as const;

export const BASE_PREVIEW_TARGET_FPS = 12;
export const BASE_PREVIEW_INTERVAL_MS = 1_000 / BASE_PREVIEW_TARGET_FPS;

export function shouldRenderBasePreviews({
  documentVisible,
  intersecting,
  collapsed,
}: {
  documentVisible: boolean;
  intersecting: boolean;
  collapsed: boolean;
}): boolean {
  return documentVisible && intersecting && !collapsed;
}

export type BasePreviewView = keyof typeof BASE_PREVIEW_CAMERAS;

const PREVIEW_WIDTH = 100;
const PREVIEW_HEIGHT = 136;
const PREVIEW_MARGIN = 9;

/**
 * Projects the generated outer wall into a lightweight Front/Side silhouette.
 * Both thumbnails consume the same deterministic preview mesh, avoiding extra
 * WebGL contexts and geometry generation during camera shaping.
 */
export function basePreviewSilhouette(
  mesh: VaseMeshData,
  view: BasePreviewView,
): string {
  const rows = Array.from({ length: mesh.heightSegments + 1 }, (_, row) => {
    let minimum = Infinity;
    let maximum = -Infinity;
    let height = 0;
    for (let segment = 0; segment < mesh.radialSegments; segment += 1) {
      const index = (row * mesh.radialSegments + segment) * 3;
      const horizontal =
        view === "front" ? mesh.positions[index] : mesh.positions[index + 2];
      height = mesh.positions[index + 1];
      minimum = Math.min(minimum, horizontal);
      maximum = Math.max(maximum, horizontal);
    }
    return { minimum, maximum, height };
  });
  if (rows.length === 0 || !Number.isFinite(rows[0]?.minimum)) return "";

  const minimumX = Math.min(...rows.map((row) => row.minimum));
  const maximumX = Math.max(...rows.map((row) => row.maximum));
  const minimumY = Math.min(...rows.map((row) => row.height));
  const maximumY = Math.max(...rows.map((row) => row.height));
  const scale = Math.min(
    (PREVIEW_WIDTH - PREVIEW_MARGIN * 2) / Math.max(1, maximumX - minimumX),
    (PREVIEW_HEIGHT - PREVIEW_MARGIN * 2) / Math.max(1, maximumY - minimumY),
  );
  const centerX = (minimumX + maximumX) / 2;
  const centerY = (minimumY + maximumY) / 2;
  const project = (horizontal: number, height: number) =>
    `${(PREVIEW_WIDTH / 2 + (horizontal - centerX) * scale).toFixed(2)},${(
      PREVIEW_HEIGHT / 2 -
      (height - centerY) * scale
    ).toFixed(2)}`;
  const left = rows.map((row) => project(row.minimum, row.height));
  const right = rows
    .slice()
    .reverse()
    .map((row) => project(row.maximum, row.height));
  return `M ${left.join(" L ")} L ${right.join(" L ")} Z`;
}

export function basePreviewDesignToken(design: VaseDesign): string {
  return JSON.stringify({
    schemaVersion: design.schemaVersion,
    crossSection: design.crossSection,
    baseTransform: design.baseTransform,
    customCrossSection: design.customCrossSection,
    rings: design.rings,
    material: design.material,
    color: design.color,
  });
}

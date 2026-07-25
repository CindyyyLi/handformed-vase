export interface MeshGenerationOptions {
  radialSegments?: number;
  heightSegments?: number;
  quality?: "preview" | "export";
}

export interface MeshBounds {
  min: [number, number, number];
  max: [number, number, number];
}

export interface VaseMeshData {
  positions: number[];
  normals: number[];
  indices: number[];
  bounds: MeshBounds;
  radialSegments: number;
  heightSegments: number;
  sections: {
    outerWallTriangles: number;
    innerWallTriangles: number;
    rimTriangles: number;
    baseTriangles: number;
  };
}

export interface CrossSectionPoint {
  x: number;
  y: number;
  z: number;
}

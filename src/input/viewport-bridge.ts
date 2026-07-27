import type {
  CameraDragFrame,
  RimInteractionTarget,
} from "./modeling-interactions";

export interface SurfaceRegion {
  ringIndex: number;
  sectorIndex: number;
}

export type ViewportGestureTarget =
  | {
      kind: "surface";
      id: string;
      region: SurfaceRegion;
    }
  | {
      kind: "rim";
      id: string;
      target: RimInteractionTarget;
    }
  | {
      kind: "rim-candidate";
      id: string;
      angle: number;
      sectorIndex: number;
    };

export interface ViewportProbeResult {
  target: ViewportGestureTarget;
  snapClientX: number;
  snapClientY: number;
  distance: number;
}

type Probe = (clientX: number, clientY: number) => ViewportProbeResult | null;
type CameraReader = () => CameraDragFrame | null;

export class ViewportInteractionBridge {
  private probe: Probe | null = null;
  private cameraReader: CameraReader | null = null;

  register(probe: Probe, cameraReader: CameraReader): () => void {
    this.probe = probe;
    this.cameraReader = cameraReader;
    return () => {
      if (this.probe === probe) this.probe = null;
      if (this.cameraReader === cameraReader) this.cameraReader = null;
    };
  }

  resolve(clientX: number, clientY: number): ViewportProbeResult | null {
    return this.probe?.(clientX, clientY) ?? null;
  }

  camera(): CameraDragFrame | null {
    return this.cameraReader?.() ?? null;
  }
}

import type {
  CameraDragFrame,
  ClientBounds,
  ProfileHandle,
  ProjectedProfileAnchor,
  RimInteractionTarget,
  TransformDragTarget,
} from "./modeling-interactions";
import {
  hitTestProjectedControls,
  type ProjectedControl,
} from "./projected-controls";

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
    }
  | {
      kind: "profile";
      id: string;
      handle: ProfileHandle;
      anchor: ProjectedProfileAnchor;
    }
  | {
      kind: "profile-add";
      id: string;
      pointId: string;
      side: "left" | "right";
      direction: number;
      normalizedHeight: number;
      scale: number;
      anchor: ProjectedProfileAnchor;
    }
  | {
      kind: "base-point";
      id: string;
      pointId: string;
      centerClientX: number;
      centerClientY: number;
      targetClientX: number;
      targetClientY: number;
      unitRadiusPx: number;
    }
  | {
      kind: "base-add";
      id: string;
      pointId: string;
      angle: number;
      radiusScale: number;
      centerClientX: number;
      centerClientY: number;
      targetClientX: number;
      targetClientY: number;
      unitRadiusPx: number;
    }
  | {
      kind: "base-outline";
      id: string;
      pointId: string;
      angle: number;
      radiusScale: number;
      centerClientX: number;
      centerClientY: number;
      targetClientX: number;
      targetClientY: number;
      unitRadiusPx: number;
    }
  | {
      kind: "base-proportion";
      id: string;
      axis: "x" | "z";
      sign: -1 | 1;
      centerClientX: number;
      centerClientY: number;
      targetClientX: number;
      targetClientY: number;
      unitRadiusPx: number;
    }
  | {
      kind: "view";
      id: string;
      preset: "front" | "back" | "left" | "right" | "top";
    }
  | {
      kind: "orbit-action";
      id: string;
      action: "edit-this-view" | "front-and-edit";
    }
  | {
      kind: "transform";
      id: string;
      target: TransformDragTarget;
    };

export interface ViewportProbeResult {
  target: ViewportGestureTarget;
  snapClientX: number;
  snapClientY: number;
  distance: number;
  hitRadius: number;
  magnetRadius: number;
  priority: number;
}

export interface ProjectedHoverState {
  id: string | null;
  armed: boolean;
  progress: number;
  state: "none" | "near" | "acquired" | "armed" | "dragging" | "applied";
  clientX: number | null;
  clientY: number | null;
  distance: number | null;
  hitRadius: number | null;
  magnetRadius: number | null;
  priority: number | null;
  targetKind: ViewportGestureTarget["kind"] | null;
}

export interface ViewportResolveOptions {
  mode?: "gesture" | "pointer";
  targetId?: string;
  radiusPadding?: number;
  accept?: (target: ViewportGestureTarget) => boolean;
}

type Probe = (
  clientX: number,
  clientY: number,
  options?: ViewportResolveOptions,
) => ViewportProbeResult | null;
type CameraReader = () => CameraDragFrame | null;

export class ViewportInteractionBridge {
  private probe: Probe | null = null;
  private cameraReader: CameraReader | null = null;
  private projected = new Map<
    string,
    readonly ProjectedControl<ViewportGestureTarget>[]
  >();
  private regions = new Map<string, ClientBounds>();

  register(probe: Probe, cameraReader: CameraReader): () => void {
    this.probe = probe;
    this.cameraReader = cameraReader;
    return () => {
      if (this.probe === probe) this.probe = null;
      if (this.cameraReader === cameraReader) this.cameraReader = null;
    };
  }

  resolve(
    clientX: number,
    clientY: number,
    options: ViewportResolveOptions = {},
  ): ViewportProbeResult | null {
    const projected = hitTestProjectedControls(
      [...this.projected.values()].flat(),
      clientX,
      clientY,
      options,
    );
    const probed = this.probe?.(clientX, clientY, options) ?? null;
    if (!projected) return probed;
    if (!probed) return projected;
    const projectedScore = projected.distance - projected.priority * 1_000;
    const probedScore = probed.distance - probed.priority * 1_000;
    return projectedScore <= probedScore ? projected : probed;
  }

  updateProjectedControls(
    owner: string,
    controls: readonly ProjectedControl<ViewportGestureTarget>[],
  ): void {
    this.projected.set(owner, controls);
  }

  clearProjectedControls(owner: string): void {
    this.projected.delete(owner);
  }

  projectedControls(): readonly ProjectedControl<ViewportGestureTarget>[] {
    return [...this.projected.values()].flat();
  }

  updateInteractionRegion(owner: string, bounds: ClientBounds): void {
    this.regions.set(owner, bounds);
  }

  clearInteractionRegion(owner: string): void {
    this.regions.delete(owner);
  }

  containsInteractionPoint(owner: string, clientX: number, clientY: number) {
    const bounds = this.regions.get(owner);
    return Boolean(
      bounds &&
      clientX >= bounds.left &&
      clientX <= bounds.left + bounds.width &&
      clientY >= bounds.top &&
      clientY <= bounds.top + bounds.height,
    );
  }

  interactionRegion(owner: string): ClientBounds | null {
    return this.regions.get(owner) ?? null;
  }

  camera(): CameraDragFrame | null {
    return this.cameraReader?.() ?? null;
  }
}

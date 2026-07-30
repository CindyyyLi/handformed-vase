export interface ProjectedControl<TTarget> {
  target: TTarget;
  clientX: number;
  clientY: number;
  hitRadius: number;
  pointerHitRadius?: number;
  magnetRadius?: number;
  releasePadding?: number;
  priority?: number;
  geometry?:
    | { kind: "point" }
    | {
        kind: "segment";
        startClientX: number;
        startClientY: number;
        endClientX: number;
        endClientY: number;
      };
  resolveTarget?: (projection: ProjectedControlProjection) => TTarget | null;
  acceptPoint?: (clientX: number, clientY: number) => boolean;
}

export interface ProjectedControlProjection {
  clientX: number;
  clientY: number;
  parameter: number;
}

export interface ProjectedHit<TTarget> {
  target: TTarget;
  snapClientX: number;
  snapClientY: number;
  distance: number;
  hitRadius: number;
  magnetRadius: number;
  priority: number;
}

export interface ProjectedHitTestOptions<TTarget> {
  mode?: "gesture" | "pointer";
  radiusPadding?: number;
  targetId?: string;
  accept?: (target: TTarget) => boolean;
}

function targetId(target: unknown): string | null {
  if (!target || typeof target !== "object" || !("id" in target)) return null;
  return typeof target.id === "string" ? target.id : null;
}

export function projectPointToControl<TTarget>(
  control: ProjectedControl<TTarget>,
  clientX: number,
  clientY: number,
): ProjectedControlProjection & { distance: number } {
  if (control.geometry?.kind !== "segment") {
    return {
      clientX: control.clientX,
      clientY: control.clientY,
      distance: Math.hypot(
        clientX - control.clientX,
        clientY - control.clientY,
      ),
      parameter: 0,
    };
  }
  const { startClientX, startClientY, endClientX, endClientY } =
    control.geometry;
  const dx = endClientX - startClientX;
  const dy = endClientY - startClientY;
  const lengthSquared = dx * dx + dy * dy;
  const parameter =
    lengthSquared <= Number.EPSILON
      ? 0
      : Math.min(
          1,
          Math.max(
            0,
            ((clientX - startClientX) * dx + (clientY - startClientY) * dy) /
              lengthSquared,
          ),
        );
  const projectedX = startClientX + dx * parameter;
  const projectedY = startClientY + dy * parameter;
  return {
    clientX: projectedX,
    clientY: projectedY,
    distance: Math.hypot(clientX - projectedX, clientY - projectedY),
    parameter,
  };
}

export function hitTestProjectedControls<TTarget>(
  controls: readonly ProjectedControl<TTarget>[],
  clientX: number,
  clientY: number,
  options: ProjectedHitTestOptions<TTarget> = {},
): ProjectedHit<TTarget> | null {
  let nearest: (ProjectedHit<TTarget> & { score: number }) | null = null;
  for (const control of controls) {
    if (control.acceptPoint && !control.acceptPoint(clientX, clientY)) continue;
    if (options.targetId && targetId(control.target) !== options.targetId) {
      continue;
    }
    const projection = projectPointToControl(control, clientX, clientY);
    const hitRadius =
      (options.mode === "pointer"
        ? (control.pointerHitRadius ?? control.hitRadius)
        : control.hitRadius) + (options.radiusPadding ?? 0);
    if (projection.distance > hitRadius) continue;
    const resolvedTarget =
      control.resolveTarget?.(projection) ?? control.target;
    if (
      !resolvedTarget ||
      (options.accept && !options.accept(resolvedTarget))
    ) {
      continue;
    }
    const priority = control.priority ?? 0;
    const score = projection.distance - priority * 1_000;
    if (!nearest || score < nearest.score) {
      nearest = {
        target: resolvedTarget,
        snapClientX: projection.clientX,
        snapClientY: projection.clientY,
        distance: projection.distance,
        hitRadius:
          options.mode === "pointer"
            ? (control.pointerHitRadius ?? control.hitRadius)
            : control.hitRadius,
        magnetRadius: control.magnetRadius ?? 14,
        priority,
        score,
      };
    }
  }
  if (!nearest) return null;
  return {
    target: nearest.target,
    snapClientX: nearest.snapClientX,
    snapClientY: nearest.snapClientY,
    distance: nearest.distance,
    hitRadius: nearest.hitRadius,
    magnetRadius: nearest.magnetRadius,
    priority: nearest.priority,
  };
}

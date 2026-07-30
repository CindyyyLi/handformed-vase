export type AcquisitionState = "none" | "near" | "acquired" | "dragging";

export interface AcquisitionHit<TTarget> {
  target: TTarget;
  snapClientX: number;
  snapClientY: number;
  distance: number;
  hitRadius: number;
  magnetRadius: number;
  priority: number;
}

export interface AcquisitionResult<TTarget> {
  target: TTarget | null;
  state: AcquisitionState;
  acquired: boolean;
  retained: boolean;
  magnetic: boolean;
  displayClientX: number;
  displayClientY: number;
  snapClientX: number | null;
  snapClientY: number | null;
  distance: number | null;
  hitRadius: number | null;
  magnetRadius: number | null;
  priority: number | null;
}

export interface AcquisitionResolveOptions<TTarget> {
  targetId?: string;
  radiusPadding?: number;
  accept?: (target: TTarget) => boolean;
}

export type AcquisitionResolver<TTarget> = (
  clientX: number,
  clientY: number,
  options?: AcquisitionResolveOptions<TTarget>,
) => AcquisitionHit<TTarget> | null;

function targetId(target: unknown): string | null {
  if (!target || typeof target !== "object" || !("id" in target)) return null;
  return typeof target.id === "string" ? target.id : null;
}

/** CSS-pixel target acquisition with priority, magnetic easing and release hysteresis. */
export class MagneticTargetTracker<TTarget> {
  private acquiredId: string | null = null;
  private displayed: { x: number; y: number } | null = null;
  private lastHit: AcquisitionHit<TTarget> | null = null;

  reset(): void {
    this.acquiredId = null;
    this.displayed = null;
    this.lastHit = null;
  }

  update(
    clientX: number,
    clientY: number,
    resolve: AcquisitionResolver<TTarget>,
    options: {
      dragging?: boolean;
      accept?: (target: TTarget) => boolean;
      nearPadding?: number;
      releasePadding?: number;
    } = {},
  ): AcquisitionResult<TTarget> {
    const accept = options.accept;
    if (options.dragging) {
      this.displayed = { x: clientX, y: clientY };
      const hit = this.acquiredId
        ? resolve(clientX, clientY, {
            accept,
            radiusPadding: options.releasePadding ?? 10,
            targetId: this.acquiredId,
          })
        : null;
      return this.result(
        hit ?? this.lastHit,
        "dragging",
        clientX,
        clientY,
        true,
        false,
      );
    }

    const retained = this.acquiredId
      ? resolve(clientX, clientY, {
          accept,
          radiusPadding: options.releasePadding ?? 10,
          targetId: this.acquiredId,
        })
      : null;
    const exact = resolve(clientX, clientY, { accept });
    let hit = exact;
    let isRetained = false;
    if (
      retained &&
      (!exact ||
        retained.priority >= exact.priority ||
        exact.distance > exact.magnetRadius)
    ) {
      hit = retained;
      isRetained = true;
    }

    if (hit) {
      this.lastHit = hit;
      this.acquiredId = targetId(hit.target);
      const magnetic = hit.distance <= hit.magnetRadius;
      const influence = magnetic
        ? 0.22 + 0.48 * (1 - hit.distance / Math.max(1, hit.magnetRadius))
        : 0;
      const desired = {
        x: clientX + (hit.snapClientX - clientX) * influence,
        y: clientY + (hit.snapClientY - clientY) * influence,
      };
      const previous = this.displayed ?? { x: clientX, y: clientY };
      this.displayed = {
        x: previous.x + (desired.x - previous.x) * 0.42,
        y: previous.y + (desired.y - previous.y) * 0.42,
      };
      return this.result(
        hit,
        "acquired",
        this.displayed.x,
        this.displayed.y,
        isRetained,
        magnetic,
      );
    }

    this.acquiredId = null;
    this.lastHit = null;
    const near = resolve(clientX, clientY, {
      accept,
      radiusPadding: options.nearPadding ?? 8,
    });
    this.displayed = { x: clientX, y: clientY };
    return this.result(
      near,
      near ? "near" : "none",
      clientX,
      clientY,
      false,
      false,
    );
  }

  private result(
    hit: AcquisitionHit<TTarget> | null,
    state: AcquisitionState,
    displayClientX: number,
    displayClientY: number,
    retained: boolean,
    magnetic: boolean,
  ): AcquisitionResult<TTarget> {
    return {
      target: hit?.target ?? null,
      state,
      acquired: state === "acquired" || state === "dragging",
      retained,
      magnetic,
      displayClientX,
      displayClientY,
      snapClientX: hit?.snapClientX ?? null,
      snapClientY: hit?.snapClientY ?? null,
      distance: hit?.distance ?? null,
      hitRadius: hit?.hitRadius ?? null,
      magnetRadius: hit?.magnetRadius ?? null,
      priority: hit?.priority ?? null,
    };
  }
}

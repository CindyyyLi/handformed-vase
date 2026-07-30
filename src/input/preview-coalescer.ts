export interface FrameScheduler {
  request(callback: FrameRequestCallback): number;
  cancel(id: number): void;
}

const browserFrameScheduler: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

/** Keeps only the newest modeling preview and emits at most once per frame. */
export class PreviewFrameCoalescer<T> {
  private frame: number | null = null;
  private latest: T | null = null;

  constructor(
    private readonly emit: (value: T | null) => void,
    private readonly scheduler: FrameScheduler = browserFrameScheduler,
  ) {}

  schedule(value: T): void {
    this.latest = value;
    if (this.frame !== null) return;
    this.frame = this.scheduler.request(() => {
      this.frame = null;
      const latest = this.latest;
      this.latest = null;
      this.emit(latest);
    });
  }

  clear(): void {
    if (this.frame !== null) this.scheduler.cancel(this.frame);
    this.frame = null;
    this.latest = null;
    this.emit(null);
  }

  dispose(): void {
    if (this.frame !== null) this.scheduler.cancel(this.frame);
    this.frame = null;
    this.latest = null;
  }

  get queuedUpdates(): number {
    return this.latest === null ? 0 : 1;
  }
}

const smoothingFactor = (cutoff: number, elapsedSeconds: number): number => {
  const timeConstant = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + timeConstant / Math.max(0.000001, elapsedSeconds));
};

class LowPassFilter {
  private previous: number | null = null;

  filter(value: number, alpha: number): number {
    const filtered =
      this.previous === null
        ? value
        : alpha * value + (1 - alpha) * this.previous;
    this.previous = filtered;
    return filtered;
  }

  reset(): void {
    this.previous = null;
  }
}

export class OneEuroFilter {
  private readonly valueFilter = new LowPassFilter();
  private readonly derivativeFilter = new LowPassFilter();
  private previousRaw: number | null = null;
  private previousTime: number | null = null;

  constructor(
    private readonly minimumCutoff = 1.35,
    private readonly beta = 0.035,
    private readonly derivativeCutoff = 1,
  ) {}

  filter(value: number, timestampMs: number): number {
    if (this.previousTime === null || this.previousRaw === null) {
      this.previousTime = timestampMs;
      this.previousRaw = value;
      return this.valueFilter.filter(value, 1);
    }
    const elapsed = Math.max(1, timestampMs - this.previousTime) / 1_000;
    const derivative = (value - this.previousRaw) / elapsed;
    const filteredDerivative = this.derivativeFilter.filter(
      derivative,
      smoothingFactor(this.derivativeCutoff, elapsed),
    );
    const cutoff =
      this.minimumCutoff + this.beta * Math.abs(filteredDerivative);
    const filtered = this.valueFilter.filter(
      value,
      smoothingFactor(cutoff, elapsed),
    );
    this.previousRaw = value;
    this.previousTime = timestampMs;
    return filtered;
  }

  reset(): void {
    this.valueFilter.reset();
    this.derivativeFilter.reset();
    this.previousRaw = null;
    this.previousTime = null;
  }
}

export class CursorFilter {
  private x = new OneEuroFilter();
  private y = new OneEuroFilter();
  private responsive = false;

  filter(
    point: { x: number; y: number },
    timestampMs: number,
    responsive = false,
  ): { x: number; y: number } {
    if (responsive !== this.responsive) {
      this.responsive = responsive;
      this.x = responsive ? new OneEuroFilter(3.1, 0.11) : new OneEuroFilter();
      this.y = responsive ? new OneEuroFilter(3.1, 0.11) : new OneEuroFilter();
    }
    return {
      x: this.x.filter(point.x, timestampMs),
      y: this.y.filter(point.y, timestampMs),
    };
  }

  reset(): void {
    this.x.reset();
    this.y.reset();
    this.responsive = false;
  }
}

export const ADD_POINT_HOVER_DWELL_MS = 320;

export interface AddPointHoverState {
  targetId: string | null;
  progress: number;
  armed: boolean;
}

export class AddPointHoverArmer {
  private targetId: string | null = null;
  private startedAt = 0;
  private armed = false;

  update(targetId: string | null, timestampMs: number): AddPointHoverState {
    if (!targetId) {
      this.reset();
      return { targetId: null, progress: 0, armed: false };
    }
    if (targetId !== this.targetId) {
      this.targetId = targetId;
      this.startedAt = timestampMs;
    }
    const progress = Math.min(
      1,
      Math.max(0, timestampMs - this.startedAt) / ADD_POINT_HOVER_DWELL_MS,
    );
    this.armed = progress >= 1;
    return { targetId, progress, armed: this.armed };
  }

  isArmed(targetId: string): boolean {
    return this.targetId === targetId && this.armed;
  }

  reset(): void {
    this.targetId = null;
    this.startedAt = 0;
    this.armed = false;
  }
}

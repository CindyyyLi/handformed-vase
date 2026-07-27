export class InferenceGate {
  private inFlight = false;
  private paused = false;
  private dropped = 0;

  begin(): boolean {
    if (this.paused || this.inFlight) {
      this.dropped += 1;
      return false;
    }
    this.inFlight = true;
    return true;
  }

  complete(): void {
    this.inFlight = false;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  reset(): void {
    this.inFlight = false;
    this.paused = false;
    this.dropped = 0;
  }

  get droppedFrames(): number {
    return this.dropped;
  }
}

export function stopMediaTracks(
  stream: Pick<MediaStream, "getTracks"> | null,
): number {
  const tracks = stream?.getTracks() ?? [];
  tracks.forEach((track) => track.stop());
  return tracks.length;
}

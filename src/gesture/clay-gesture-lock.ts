import type { RecognizedClayGesture } from "./base-clay-types";

type ClayGesture = Exclude<RecognizedClayGesture, null>;

/**
 * Owns the semantic gesture after a recognizer reaches Armed/Attached.
 * Candidate poses may change before acquisition, but never steal an active edit.
 */
export class ClayGestureLock {
  private owner: ClayGesture | null = null;

  get current(): RecognizedClayGesture {
    return this.owner;
  }

  arm(candidate: ClayGesture): ClayGesture {
    this.owner ??= candidate;
    return this.owner;
  }

  allows(candidate: ClayGesture): boolean {
    return this.owner === null || this.owner === candidate;
  }

  release(): void {
    this.owner = null;
  }
}

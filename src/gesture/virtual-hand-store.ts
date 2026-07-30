import {
  EMPTY_BASE_CLAY_FEEDBACK,
  type BaseClayFeedback,
} from "./base-clay-types";

export class VirtualHandStore {
  private feedback: BaseClayFeedback = EMPTY_BASE_CLAY_FEEDBACK;
  private readonly listeners = new Set<() => void>();

  publish(feedback: BaseClayFeedback): void {
    this.feedback = feedback;
    this.listeners.forEach((listener) => listener());
  }

  getSnapshot = (): BaseClayFeedback => this.feedback;
  getServerSnapshot = (): BaseClayFeedback => EMPTY_BASE_CLAY_FEEDBACK;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

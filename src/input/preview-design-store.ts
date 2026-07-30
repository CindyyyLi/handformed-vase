import type { VaseDesign } from "@/domain/vase-design";
import { applyDesignCommand, type DesignCommand } from "@/editor/commands";

export class PreviewDesignStore {
  private design: VaseDesign;
  private committedDesign: VaseDesign;
  private serverDesign: VaseDesign;
  private readonly listeners = new Set<() => void>();

  constructor(design: VaseDesign) {
    this.design = design;
    this.committedDesign = design;
    this.serverDesign = design;
  }

  publish(design: VaseDesign): void {
    if (this.design === design) return;
    this.design = design;
    this.listeners.forEach((listener) => listener());
  }

  setCommittedDesign(design: VaseDesign): void {
    this.committedDesign = design;
    this.serverDesign = design;
    this.publish(design);
  }

  publishCommand(command: DesignCommand): void {
    this.publish(applyDesignCommand(this.committedDesign, command));
  }

  reset(): void {
    this.publish(this.committedDesign);
  }

  getSnapshot = (): VaseDesign => this.design;
  getServerSnapshot = (): VaseDesign => this.serverDesign;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

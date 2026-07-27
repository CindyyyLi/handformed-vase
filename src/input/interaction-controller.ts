import type { DesignCommand } from "@/editor/commands";

export type InteractionSource = "pointer" | "touch" | "gesture";
export type InteractionKind = "design" | "camera";

export interface InteractionSession {
  id: string;
  source: InteractionSource;
  kind: InteractionKind;
  startedAt: number;
}

export interface InteractionControllerCallbacks {
  preview(command: DesignCommand | null): void;
  commit(command: DesignCommand): void;
  ownerChanged?(session: InteractionSession | null): void;
}

export interface InteractionController {
  beginInteraction(
    source: InteractionSource,
    id: string,
    kind?: InteractionKind,
  ): boolean;
  updateInteraction(
    source: InteractionSource,
    id: string,
    command?: DesignCommand | null,
  ): boolean;
  commitInteraction(source: InteractionSource, id: string): boolean;
  cancelInteraction(source?: InteractionSource, id?: string): boolean;
  getSession(): InteractionSession | null;
  getPendingCommand(): DesignCommand | null;
}

export function createInteractionController(
  callbacks: InteractionControllerCallbacks,
): InteractionController {
  let session: InteractionSession | null = null;
  let pending: DesignCommand | null = null;

  const owns = (source: InteractionSource, id: string) =>
    session?.source === source && session.id === id;

  const clear = () => {
    session = null;
    pending = null;
    callbacks.ownerChanged?.(null);
  };

  return {
    beginInteraction(source, id, kind = "design") {
      if (session) return owns(source, id);
      session = { source, id, kind, startedAt: Date.now() };
      pending = null;
      callbacks.ownerChanged?.(session);
      return true;
    },
    updateInteraction(source, id, command) {
      if (!owns(source, id)) return false;
      if (session?.kind === "design" && command !== undefined) {
        pending = command;
        callbacks.preview(command);
      }
      return true;
    },
    commitInteraction(source, id) {
      if (!owns(source, id)) return false;
      const command = pending;
      const kind = session?.kind;
      clear();
      if (kind === "design" && command) callbacks.commit(command);
      else callbacks.preview(null);
      return true;
    },
    cancelInteraction(source, id) {
      if (
        !session ||
        (source !== undefined && session.source !== source) ||
        (id !== undefined && session.id !== id)
      ) {
        return false;
      }
      const kind = session.kind;
      clear();
      if (kind === "design") callbacks.preview(null);
      return true;
    },
    getSession: () => session,
    getPendingCommand: () => pending,
  };
}

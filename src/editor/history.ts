import type { VaseDesign } from "@/domain/vase-design";
import { applyDesignCommand, type EditorCommand } from "./commands";

export interface EditorHistory {
  present: VaseDesign;
  past: VaseDesign[];
  future: VaseDesign[];
}

const HISTORY_LIMIT = 100;

function designsMatch(a: VaseDesign, b: VaseDesign): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function reduceEditorHistory(
  history: EditorHistory,
  command: EditorCommand,
): EditorHistory {
  if (command.type === "UNDO") {
    const previous = history.past.at(-1);
    if (!previous) return history;
    return {
      present: previous,
      past: history.past.slice(0, -1),
      future: [history.present, ...history.future],
    };
  }

  if (command.type === "REDO") {
    const next = history.future[0];
    if (!next) return history;
    return {
      present: next,
      past: [...history.past, history.present].slice(-HISTORY_LIMIT),
      future: history.future.slice(1),
    };
  }

  const next = applyDesignCommand(history.present, command);
  if (designsMatch(next, history.present)) return history;
  return {
    present: next,
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    future: [],
  };
}

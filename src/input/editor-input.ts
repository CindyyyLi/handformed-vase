import type { EditorCommand } from "@/editor/commands";

export interface EditorCommandTarget {
  dispatch(command: EditorCommand): void;
}

export interface EditorInputAdapter {
  emit(command: EditorCommand): void;
}

export function createEditorInputAdapter(
  target: EditorCommandTarget,
): EditorInputAdapter {
  return {
    emit(command) {
      target.dispatch(command);
    },
  };
}

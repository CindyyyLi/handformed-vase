"use client";

import { createDefaultVaseDesign } from "@/domain/default-vase";
import { parseVaseDesign, type VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { reduceEditorHistory, type EditorHistory } from "@/editor/history";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import {
  validatePrint,
  type PrintValidationResult,
} from "@/validation/print-validation";
import { create } from "zustand";

const STORAGE_KEY = "handformed:vase-design:v1";

function validationFor(design: VaseDesign): PrintValidationResult {
  try {
    return validatePrint(
      design,
      generateVaseMesh(design, { radialSegments: 32, heightSegments: 24 }),
    );
  } catch {
    return {
      status: "Cannot Apply",
      messages: [
        {
          code: "mesh-failure",
          level: "error",
          message:
            "This shape could not be prepared. Try resetting the latest change.",
        },
      ],
    };
  }
}

interface EditorStore extends EditorHistory {
  validation: PrintValidationResult;
  selectedRing: number;
  falloff: number;
  lastSavedAt: number | null;
  isInitialized: boolean;
  dispatch: (command: EditorCommand) => void;
  selectRing: (ringIndex: number) => void;
  setFalloff: (falloff: number) => void;
  saveLocally: () => boolean;
  loadLocally: () => boolean;
}

const initialDesign = createDefaultVaseDesign();

export const useEditorStore = create<EditorStore>((set, get) => ({
  present: initialDesign,
  past: [],
  future: [],
  validation: validationFor(initialDesign),
  selectedRing: Math.floor(initialDesign.rings.length / 2),
  falloff: 0.45,
  lastSavedAt: null,
  isInitialized: false,

  dispatch: (command) => {
    set((state) => {
      const next = reduceEditorHistory(state, command);
      if (next === state) return state;
      return {
        ...next,
        validation: validationFor(next.present),
        selectedRing: Math.min(
          state.selectedRing,
          next.present.rings.length - 1,
        ),
      };
    });
  },

  selectRing: (ringIndex) =>
    set((state) => ({
      selectedRing: Math.round(
        Math.min(state.present.rings.length - 1, Math.max(0, ringIndex)),
      ),
    })),

  setFalloff: (falloff) => set({ falloff: Math.min(1, Math.max(0, falloff)) }),

  saveLocally: () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(get().present));
      set({ lastSavedAt: Date.now() });
      return true;
    } catch {
      return false;
    }
  },

  loadLocally: () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        set({ isInitialized: true });
        return false;
      }
      const design = parseVaseDesign(JSON.parse(saved));
      set({
        present: design,
        past: [],
        future: [],
        validation: validationFor(design),
        selectedRing: Math.min(get().selectedRing, design.rings.length - 1),
        isInitialized: true,
      });
      return true;
    } catch {
      set({ isInitialized: true });
      return false;
    }
  },
}));

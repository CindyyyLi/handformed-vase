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

export const STORAGE_KEY = "handformed:vase-design:v7";
export const VERSION_SIX_STORAGE_KEY = "handformed:vase-design:v6";
export const VERSION_FIVE_STORAGE_KEY = "handformed:vase-design:v5";
export const PHASE_FOUR_STORAGE_KEY = "handformed:vase-design:v4";
export const PHASE_THREE_STORAGE_KEY = "handformed:vase-design:v3";
export const PHASE_TWO_STORAGE_KEY = "handformed:vase-design:v2";
export const LEGACY_STORAGE_KEY = "handformed:vase-design:v1";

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

function persistDesign(design: VaseDesign): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(design));
    return true;
  } catch {
    return false;
  }
}

interface EditorStore extends EditorHistory {
  validation: PrintValidationResult;
  selectedRing: number;
  falloff: number;
  angularFalloff: number;
  selectedSector: number;
  lastSavedAt: number | null;
  loadNotice: string | null;
  isInitialized: boolean;
  dispatch: (command: EditorCommand) => void;
  selectRing: (ringIndex: number) => void;
  selectSector: (sectorIndex: number) => void;
  setFalloff: (falloff: number) => void;
  setAngularFalloff: (falloff: number) => void;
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
  angularFalloff: 0.45,
  selectedSector: 0,
  lastSavedAt: null,
  loadNotice: null,
  isInitialized: false,

  dispatch: (command) => {
    set((state) => {
      const next = reduceEditorHistory(state, command);
      if (next.present === state.present) return state;
      persistDesign(next.present);
      return {
        ...next,
        validation: validationFor(next.present),
        selectedRing: Math.min(
          state.selectedRing,
          next.present.rings.length - 1,
        ),
        lastSavedAt: Date.now(),
      };
    });
  },

  selectRing: (ringIndex) =>
    set((state) => ({
      selectedRing: Math.round(
        Math.min(state.present.rings.length - 1, Math.max(0, ringIndex)),
      ),
    })),

  selectSector: (sectorIndex) =>
    set({ selectedSector: ((Math.round(sectorIndex) % 16) + 16) % 16 }),

  setFalloff: (falloff) => set({ falloff: Math.min(1, Math.max(0, falloff)) }),

  setAngularFalloff: (falloff) =>
    set({ angularFalloff: Math.min(1, Math.max(0, falloff)) }),

  saveLocally: () => {
    const success = persistDesign(get().present);
    if (success) set({ lastSavedAt: Date.now() });
    return success;
  },

  loadLocally: () => {
    try {
      const current = localStorage.getItem(STORAGE_KEY);
      const versionSix = current
        ? null
        : localStorage.getItem(VERSION_SIX_STORAGE_KEY);
      const versionFive =
        current || versionSix
          ? null
          : localStorage.getItem(VERSION_FIVE_STORAGE_KEY);
      const phaseFour =
        current || versionSix || versionFive
          ? null
          : localStorage.getItem(PHASE_FOUR_STORAGE_KEY);
      const phaseThree =
        current || versionSix || versionFive || phaseFour
          ? null
          : localStorage.getItem(PHASE_THREE_STORAGE_KEY);
      const phaseTwo =
        current || versionSix || versionFive || phaseFour || phaseThree
          ? null
          : localStorage.getItem(PHASE_TWO_STORAGE_KEY);
      const legacy =
        current ||
        versionSix ||
        versionFive ||
        phaseFour ||
        phaseThree ||
        phaseTwo
          ? null
          : localStorage.getItem(LEGACY_STORAGE_KEY);
      const saved =
        current ??
        versionSix ??
        versionFive ??
        phaseFour ??
        phaseThree ??
        phaseTwo ??
        legacy;
      if (!saved) {
        set({ isInitialized: true, loadNotice: null });
        return false;
      }
      const design = parseVaseDesign(JSON.parse(saved));
      persistDesign(design);
      set({
        present: design,
        past: [],
        future: [],
        validation: validationFor(design),
        selectedRing: Math.min(get().selectedRing, design.rings.length - 1),
        isInitialized: true,
        loadNotice:
          versionSix ||
          versionFive ||
          phaseFour ||
          phaseThree ||
          phaseTwo ||
          legacy
            ? "Your saved vase was upgraded to Version 7 without changing its shape."
            : null,
      });
      return true;
    } catch {
      set({
        isInitialized: true,
        loadNotice:
          "We could not open the saved vase, so a safe new design is shown. The saved copy was left unchanged.",
      });
      return false;
    }
  },
}));

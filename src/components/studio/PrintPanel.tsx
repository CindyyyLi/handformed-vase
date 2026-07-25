import type { VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import {
  generateVaseMesh,
  getMinimumCrossSectionRadius,
} from "@/geometry/vase-mesh";
import type { PrintValidationResult } from "@/validation/print-validation";
import { useMemo } from "react";
import { PanelSection, RangeControl } from "./ControlPrimitives";

interface PrintPanelProps {
  design: VaseDesign;
  validation: PrintValidationResult;
  emit: (command: EditorCommand) => void;
  onExport: () => void;
}

function statusColor(status: PrintValidationResult["status"]): string {
  if (status === "Print Ready") return "bg-[#5f8973]";
  if (status === "Warning — Adjusted for Printing") return "bg-[#b78b48]";
  return "bg-[#a55347]";
}

export function PrintPanel({
  design,
  validation,
  emit,
  onExport,
}: PrintPanelProps) {
  const mesh = useMemo(
    () =>
      generateVaseMesh(design, {
        radialSegments: 32,
        heightSegments: 32,
        quality: "preview",
      }),
    [design],
  );
  const width = Math.max(
    mesh.bounds.max[0] - mesh.bounds.min[0],
    mesh.bounds.max[2] - mesh.bounds.min[2],
  );
  const opening =
    getMinimumCrossSectionRadius(design, 1) * 2 - design.wallThickness * 2;

  return (
    <aside className="studio-panel right-panel" aria-label="Print controls">
      <PanelSection eyebrow="Object" title="Real dimensions">
        <dl className="space-y-3 text-[11px]">
          <div className="dimension-row">
            <dt>Height</dt>
            <dd>{(design.height / 10).toFixed(1)} cm</dd>
          </div>
          <div className="dimension-row">
            <dt>Maximum width</dt>
            <dd>{(width / 10).toFixed(1)} cm</dd>
          </div>
          <div className="dimension-row">
            <dt>Opening width</dt>
            <dd>{Math.max(0, opening).toFixed(1)} mm</dd>
          </div>
          <div className="dimension-row">
            <dt>Material</dt>
            <dd>Translucent PLA</dd>
          </div>
        </dl>
      </PanelSection>

      <PanelSection eyebrow="Structure" title="Built for printing">
        <div className="space-y-5">
          <RangeControl
            label="Wall thickness"
            max={6}
            min={1.2}
            onChange={(wallThickness) =>
              emit({ type: "SET_DIMENSIONS", dimensions: { wallThickness } })
            }
            step={0.1}
            testId="wall-thickness"
            unit=" mm"
            value={design.wallThickness}
          />
          <RangeControl
            label="Base thickness"
            max={10}
            min={2}
            onChange={(baseThickness) =>
              emit({ type: "SET_DIMENSIONS", dimensions: { baseThickness } })
            }
            step={0.5}
            testId="base-thickness"
            unit=" mm"
            value={design.baseThickness}
          />
        </div>
      </PanelSection>

      <PanelSection eyebrow="Live check" title="Print status">
        <div
          className="rounded-xl border border-[#d9dddc] bg-[#fbfdfc] p-3"
          data-testid="print-status"
        >
          <div className="flex items-start gap-2.5">
            <span
              className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${statusColor(validation.status)}`}
            />
            <strong className="text-[11px] font-semibold leading-snug">
              {validation.status}
            </strong>
          </div>
          <div className="mt-3 border-t border-[#e5eae9] pt-3">
            {validation.messages.length === 0 ? (
              <p className="text-[10px] leading-relaxed text-[#727b7c]">
                The form fits the current print guidelines.
              </p>
            ) : (
              <ul className="space-y-2">
                {validation.messages.slice(0, 4).map((entry) => (
                  <li
                    className="flex gap-2 text-[9px] leading-relaxed text-[#727b7c]"
                    key={entry.code}
                  >
                    <span aria-hidden="true">—</span>
                    {entry.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </PanelSection>

      <div className="mt-auto p-5">
        <button
          className="export-button"
          data-testid="export-stl"
          disabled={validation.status === "Cannot Apply"}
          onClick={onExport}
          type="button"
        >
          Export STL <span aria-hidden="true">↓</span>
        </button>
        <p className="mt-2 text-center text-[9px] text-[#929a9a]">
          Millimetres · Printable geometry
        </p>
      </div>
    </aside>
  );
}

import type { VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import type { PrintValidationResult } from "@/validation/print-validation";
import { PanelSection, RangeControl } from "./ControlPrimitives";

interface PrintPanelProps {
  design: VaseDesign;
  validation: PrintValidationResult;
  emit: (command: EditorCommand) => void;
  onExport: () => void;
}

function statusColor(status: PrintValidationResult["status"]): string {
  if (status === "Print Ready") return "bg-[#56715f]";
  if (status === "Adjusted or Warning") return "bg-[#b28243]";
  return "bg-[#a55347]";
}

export function PrintPanel({
  design,
  validation,
  emit,
  onExport,
}: PrintPanelProps) {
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
            <dd>{(design.maxWidth / 10).toFixed(1)} cm</dd>
          </div>
          <div className="dimension-row">
            <dt>Material</dt>
            <dd>Matte ceramic</dd>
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
            unit=" mm"
            value={design.baseThickness}
          />
        </div>
      </PanelSection>

      <PanelSection eyebrow="Live check" title="Print status">
        <div
          className="rounded-xl border border-[#dedbd2] bg-[#fffdfa] p-3"
          data-testid="print-status"
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 rounded-full ${statusColor(validation.status)}`}
            />
            <strong className="text-[12px] font-semibold">
              {validation.status}
            </strong>
          </div>
          <div className="mt-3 border-t border-[#ece8df] pt-3">
            {validation.messages.length === 0 ? (
              <p className="text-[10px] leading-relaxed text-[#777970]">
                The form fits the current print guidelines.
              </p>
            ) : (
              <ul className="space-y-2">
                {validation.messages.slice(0, 3).map((entry) => (
                  <li
                    className="flex gap-2 text-[10px] leading-relaxed text-[#777970]"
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
          className="w-full rounded-full bg-[#292b27] px-5 py-3.5 text-[11px] font-semibold text-white transition hover:bg-[#8f4f35] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={validation.status === "Cannot Apply"}
          onClick={onExport}
          type="button"
        >
          Export STL{" "}
          <span className="ml-3" aria-hidden="true">
            ↓
          </span>
        </button>
        <p className="mt-2 text-center text-[9px] text-[#999b94]">
          Millimetres · Open in your slicer
        </p>
      </div>
    </aside>
  );
}

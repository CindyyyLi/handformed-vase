import type { VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import {
  PanelSection,
  RangeControl,
  SegmentedControl,
} from "./ControlPrimitives";

interface ShapePanelProps {
  design: VaseDesign;
  emit: (command: EditorCommand) => void;
}

export function ShapePanel({ design, emit }: ShapePanelProps) {
  return (
    <aside className="studio-panel left-panel" aria-label="Shape controls">
      <PanelSection eyebrow="Method" title="How should it move?">
        <SegmentedControl
          label="Design mode"
          options={[
            { value: "wheel", label: "Wheel" },
            { value: "freeform", label: "Freeform" },
          ]}
          value={design.mode}
          onChange={(mode) => emit({ type: "SET_MODE", mode })}
        />
        <p className="mt-3 text-[10px] leading-relaxed text-[#8a8c84]">
          {design.mode === "wheel"
            ? "Balanced shaping keeps both sides in harmony."
            : "Shape each axis independently for expressive forms."}
        </p>
      </PanelSection>

      <PanelSection eyebrow="Section" title="Choose a character">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["round", "Round", "rounded-full"],
              ["oval", "Oval", "rounded-[50%] scale-x-75"],
              ["roundedSquare", "Soft square", "rounded-[7px]"],
            ] as const
          ).map(([value, label, shape]) => (
            <button
              aria-pressed={design.crossSection === value}
              className={`group rounded-xl border p-2 pb-2.5 transition ${
                design.crossSection === value
                  ? "border-[#a56043] bg-[#f5e9e1]"
                  : "border-[#dfdcd4] bg-[#fbfaf6] hover:border-[#b9b5ab]"
              }`}
              data-testid={`cross-section-${value}`}
              key={value}
              onClick={() =>
                emit({ type: "SET_CROSS_SECTION", crossSection: value })
              }
              type="button"
            >
              <span
                className={`mx-auto mb-2 block h-7 w-7 border border-[#777970] ${shape}`}
              />
              <span className="block text-[9px] text-[#60625c]">{label}</span>
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection eyebrow="Scale" title="Set the height">
        <div className="grid grid-cols-3 gap-2">
          {[150, 200, 250].map((height) => (
            <button
              aria-pressed={design.height === height}
              className={`rounded-lg border px-2 py-3 text-[11px] ${
                design.height === height
                  ? "border-[#353730] bg-[#353730] text-white"
                  : "border-[#dedbd2] text-[#70726b] hover:border-[#aaa79e]"
              }`}
              key={height}
              onClick={() =>
                emit({ type: "SET_DIMENSIONS", dimensions: { height } })
              }
              type="button"
            >
              {height / 10} cm
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection eyebrow="Expression" title="Refine the form">
        <div className="space-y-5">
          <RangeControl
            label="Cross-section roundness"
            max={1}
            min={0}
            onChange={(roundness) => emit({ type: "SET_ROUNDNESS", roundness })}
            step={0.01}
            value={design.crossSectionRoundness}
          />
          <RangeControl
            label="Progressive twist"
            max={180}
            min={-180}
            onChange={(twist) => emit({ type: "SET_TWIST", twist })}
            step={1}
            unit="°"
            value={design.twist}
          />
        </div>
      </PanelSection>
    </aside>
  );
}

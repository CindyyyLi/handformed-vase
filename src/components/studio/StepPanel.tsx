import { FILAMENT_COLORS, type VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import type { PrintValidationResult } from "@/validation/print-validation";
import { useMemo } from "react";
import {
  OptionCards,
  PanelSection,
  RangeControl,
  SegmentedControl,
  ToolNote,
} from "./ControlPrimitives";
import type { StudioStep } from "./StudioHeader";

export type ShapeTool = "orbit" | "band" | "point";
export type BandScope = "all" | "current";

interface StepPanelProps {
  step: StudioStep;
  design: VaseDesign;
  validation: PrintValidationResult;
  shapeTool: ShapeTool;
  bandScope: BandScope;
  emit: (command: EditorCommand) => void;
  onShapeToolChange: (tool: ShapeTool) => void;
  onBandScopeChange: (scope: BandScope) => void;
  onSave: () => void;
  onExport: () => void;
  onBackToEdit: () => void;
}

const colorLabels: Record<VaseDesign["color"], string> = {
  frostClear: "Frost Clear",
  iceBlue: "Ice Blue",
  smoke: "Smoke",
  softLavender: "Soft Lavender",
  amber: "Amber",
  neonLime: "Neon Lime",
};

const titleCase = (value: string): string =>
  value
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (letter) => letter.toUpperCase());

function HeightChoices({
  design,
  emit,
}: {
  design: VaseDesign;
  emit: StepPanelProps["emit"];
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {[150, 200, 250].map((height) => (
        <button
          aria-pressed={design.height === height}
          className={`rounded-lg border px-2 py-3 text-[11px] ${
            design.height === height
              ? "border-[#35454b] bg-[#35454b] text-white"
              : "border-[#d9dddc] text-[#707879] hover:border-[#9eaaab]"
          }`}
          data-testid={`height-${height}`}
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
  );
}

function BasePanel({ design, emit }: Pick<StepPanelProps, "design" | "emit">) {
  return (
    <>
      <PanelSection eyebrow="Base · Mode" title="Choose how to shape">
        <SegmentedControl
          label="Design mode"
          options={[
            { value: "wheel", label: "Wheel" },
            { value: "freeform", label: "Freeform" },
          ]}
          value={design.mode}
          onChange={(mode) => emit({ type: "SET_MODE", mode })}
          testIdPrefix="mode"
        />
        <p className="mt-3 text-[10px] leading-relaxed text-[#7b8485]">
          {design.mode === "wheel"
            ? "A simple pottery-wheel form. Every height stays perfectly round and centered."
            : "Begin with a cross-section, then shape axes and local regions independently."}
        </p>
        {design.mode === "freeform" ? (
          <div className="mt-3">
            <ToolNote>
              Returning to Wheel averages each band into a circle and removes
              local offsets and twist. Your height and overall silhouette are
              preserved.
            </ToolNote>
          </div>
        ) : null}
      </PanelSection>

      {design.mode === "freeform" ? (
        <PanelSection eyebrow="Base · Section" title="Starting cross-section">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["round", "Round"],
                ["oval", "Oval"],
                ["square", "Square"],
              ] as const
            ).map(([value, label]) => (
              <button
                aria-pressed={design.crossSection === value}
                className={`cross-section-choice ${
                  design.crossSection === value ? "selected" : ""
                }`}
                data-testid={`cross-section-${value}`}
                key={value}
                onClick={() =>
                  emit({ type: "SET_CROSS_SECTION", crossSection: value })
                }
                type="button"
              >
                <span className={`cross-section-preview ${value}`} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {design.crossSection === "square" ? (
            <div className="mt-5">
              <RangeControl
                label="Corner radius"
                max={24}
                min={3}
                onChange={(cornerRadius) =>
                  emit({ type: "SET_CORNER_RADIUS", cornerRadius })
                }
                step={1}
                testId="corner-radius"
                unit=" mm"
                value={design.cornerRadius}
              />
              <p className="mt-2 text-[9px] leading-relaxed text-[#858d8d]">
                Corners stay gently rounded to keep walls continuous and
                printable.
              </p>
            </div>
          ) : null}
        </PanelSection>
      ) : (
        <PanelSection eyebrow="Base · Form" title="A balanced beginning">
          <div className="wheel-preview" aria-label="Round wheel cross-section">
            <span />
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-[#7b8485]">
            Wheel Mode always begins round. Shape its silhouette one horizontal
            band at a time in the next step.
          </p>
        </PanelSection>
      )}

      <PanelSection eyebrow="Base · Scale" title="Set the height">
        <HeightChoices design={design} emit={emit} />
      </PanelSection>
    </>
  );
}

function ShapePanel({
  design,
  shapeTool,
  bandScope,
  onShapeToolChange,
  onBandScopeChange,
}: Pick<
  StepPanelProps,
  | "design"
  | "shapeTool"
  | "bandScope"
  | "onShapeToolChange"
  | "onBandScopeChange"
>) {
  const tools =
    design.mode === "wheel"
      ? ([
          { value: "band", label: "Band" },
          { value: "orbit", label: "Orbit" },
        ] as const)
      : ([
          { value: "band", label: "Band" },
          { value: "point", label: "Point" },
          { value: "orbit", label: "Orbit" },
        ] as const);
  return (
    <>
      <PanelSection eyebrow="Shape · Tool" title="Shape the silhouette">
        <SegmentedControl
          label="Shape tool"
          options={[...tools]}
          value={shapeTool}
          onChange={onShapeToolChange}
          testIdPrefix="shape-tool"
        />
        <div className="mt-4">
          <ToolNote>
            {shapeTool === "orbit"
              ? "Drag in the viewport to rotate the camera. Orbit mode never edits the vase."
              : shapeTool === "point"
                ? "Hover to find a surface region. Drag away from the center for a bulge or toward it for an indentation."
                : design.mode === "wheel"
                  ? "Choose a height, then change its diameter. Falloff blends the edit into neighboring bands."
                  : "Choose a height and adjust both axes, or focus the edit on the current visible side."}
          </ToolNote>
        </div>
      </PanelSection>

      {design.mode === "freeform" && shapeTool === "band" ? (
        <PanelSection eyebrow="Shape · Reach" title="Where should it move?">
          <SegmentedControl
            label="Band reach"
            options={[
              { value: "all", label: "All Sides" },
              { value: "current", label: "Current Side" },
            ]}
            value={bandScope}
            onChange={onBandScopeChange}
            testIdPrefix="band-scope"
          />
          <p className="mt-3 text-[9px] leading-relaxed text-[#858d8d]">
            Current Side uses the same smooth 16-sector offset system as the
            Point tool; it never moves arbitrary mesh vertices.
          </p>
        </PanelSection>
      ) : null}

      <PanelSection eyebrow="Shape · Safety" title="Print-aware editing">
        <p className="text-[10px] leading-relaxed text-[#7b8485]">
          Local depth and band radii are limited before they can cross the inner
          wall. Print status refreshes after every committed edit.
        </p>
      </PanelSection>
    </>
  );
}

function TransformPanel({
  design,
  emit,
}: Pick<StepPanelProps, "design" | "emit">) {
  return (
    <>
      <PanelSection eyebrow="Transform · Twist" title="Rotate over height">
        {design.mode === "wheel" ? (
          <ToolNote>
            Twist is unavailable in Wheel Mode because rotating a smooth round
            cross-section would not change its visible form.
          </ToolNote>
        ) : (
          <div className="space-y-5">
            <RangeControl
              label="Twist amount"
              max={180}
              min={-180}
              onChange={(amount) => emit({ type: "SET_TWIST", amount })}
              step={1}
              testId="twist-amount"
              unit="°"
              value={design.twist.amount}
            />
            <SegmentedControl
              label="Twist influence"
              options={[
                { value: "whole", label: "Whole" },
                { value: "top", label: "Top" },
                { value: "middle", label: "Middle" },
              ]}
              value={design.twist.influence}
              onChange={(influence) => emit({ type: "SET_TWIST", influence })}
              testIdPrefix="twist-influence"
            />
          </div>
        )}
      </PanelSection>

      <PanelSection eyebrow="Transform · Lean" title="Shift the centerline">
        <div className="space-y-5">
          <RangeControl
            label="Lean amount"
            max={40}
            min={0}
            onChange={(amount) => emit({ type: "SET_LEAN", amount })}
            step={1}
            testId="lean-amount"
            unit=" mm"
            value={design.lean.amount}
          />
          <RangeControl
            label="Lean direction"
            max={180}
            min={-180}
            onChange={(direction) => emit({ type: "SET_LEAN", direction })}
            step={5}
            testId="lean-direction"
            unit="°"
            value={design.lean.direction}
          />
        </div>
      </PanelSection>

      <PanelSection eyebrow="Transform · Taper" title="Widen or narrow">
        <RangeControl
          label="Top taper"
          max={0.4}
          min={-0.4}
          onChange={(amount) => emit({ type: "SET_TAPER", amount })}
          step={0.01}
          testId="taper-amount"
          formatValue={(value) =>
            `${value > 0 ? "+" : ""}${Math.round(value * 100)}%`
          }
          value={design.taper.amount}
        />
        <p className="mt-3 text-[9px] leading-relaxed text-[#858d8d]">
          Negative values narrow the top; positive values widen it. The base
          remains unchanged.
        </p>
      </PanelSection>
    </>
  );
}

function SurfacePanel({
  design,
  emit,
}: Pick<StepPanelProps, "design" | "emit">) {
  return (
    <>
      <PanelSection eyebrow="Surface · Geometry" title="Choose a mesh style">
        <OptionCards
          columns={1}
          label="Geometry style"
          onChange={(style) => emit({ type: "SET_GEOMETRY_STYLE", style })}
          options={[
            {
              value: "smooth",
              label: "Smooth",
              description: "Fine, flowing facets",
            },
            {
              value: "faceted",
              label: "Faceted",
              description: "Crisp medium facets",
            },
            {
              value: "lowPoly",
              label: "Low-poly",
              description: "Bold simplified planes",
            },
          ]}
          testIdPrefix="geometry-style"
          value={design.geometryStyle}
        />
      </PanelSection>

      <PanelSection eyebrow="Surface · Pattern" title="Add printable relief">
        <OptionCards
          label="Surface pattern"
          onChange={(pattern) =>
            emit({ type: "SET_SURFACE", surface: { pattern } })
          }
          options={[
            { value: "none", label: "None" },
            { value: "wideRibs", label: "Wide Ribs" },
            { value: "fineRibs", label: "Fine Ribs" },
            { value: "waves", label: "Waves" },
          ]}
          testIdPrefix="surface-pattern"
          value={design.surface.pattern}
        />
        {design.surface.pattern !== "none" ? (
          <div className="mt-5 space-y-5" data-testid="pattern-controls">
            <RangeControl
              label="Pattern frequency"
              max={32}
              min={2}
              onChange={(frequency) =>
                emit({ type: "SET_SURFACE", surface: { frequency } })
              }
              step={1}
              testId="pattern-frequency"
              value={design.surface.frequency}
            />
            <RangeControl
              label="Pattern depth"
              max={2.4}
              min={0}
              onChange={(depth) =>
                emit({ type: "SET_SURFACE", surface: { depth } })
              }
              step={0.1}
              testId="pattern-depth"
              unit=" mm"
              value={design.surface.depth}
            />
            <SegmentedControl
              label="Pattern direction"
              options={[
                { value: "vertical", label: "Vertical" },
                { value: "horizontal", label: "Horizontal" },
                { value: "spiral", label: "Spiral" },
              ]}
              value={design.surface.direction}
              onChange={(direction) =>
                emit({ type: "SET_SURFACE", surface: { direction } })
              }
              testIdPrefix="pattern-direction"
            />
          </div>
        ) : null}
      </PanelSection>
    </>
  );
}

function FinishPanel({
  design,
  emit,
}: Pick<StepPanelProps, "design" | "emit">) {
  return (
    <>
      <PanelSection eyebrow="Finish · Rim" title="Complete the opening">
        <OptionCards
          label="Rim style"
          onChange={(rimStyle) => emit({ type: "SET_RIM_STYLE", rimStyle })}
          options={[
            { value: "straight", label: "Straight" },
            { value: "flared", label: "Flared" },
            { value: "wavy", label: "Wavy" },
            { value: "folded", label: "Folded" },
          ]}
          testIdPrefix="rim-style"
          value={design.rimStyle}
        />
      </PanelSection>

      <PanelSection eyebrow="Finish · Base" title="Set the footing">
        <OptionCards
          label="Base style"
          onChange={(baseStyle) => emit({ type: "SET_BASE_STYLE", baseStyle })}
          options={[
            { value: "flat", label: "Flat" },
            { value: "rounded", label: "Rounded" },
            { value: "footed", label: "Footed" },
          ]}
          testIdPrefix="base-style"
          value={design.baseStyle}
        />
      </PanelSection>

      <PanelSection eyebrow="Finish · Material" title="Translucent PLA">
        <div
          aria-label="Material: Translucent PLA"
          className="material-card"
          data-testid="material-translucentPLA"
        >
          <span className="material-orb" />
          <span>
            <strong>Translucent PLA</strong>
            <small>Frosted, layer-readable, FDM ready</small>
          </span>
        </div>
        <p className="mt-3 text-[9px] leading-relaxed text-[#858d8d]">
          This is the only supported production material in Phase 2.
        </p>
      </PanelSection>

      <PanelSection eyebrow="Finish · Color" title="Choose a filament tint">
        <div className="grid grid-cols-3 gap-3" role="group" aria-label="Color">
          {(Object.keys(FILAMENT_COLORS) as VaseDesign["color"][]).map(
            (color) => (
              <button
                aria-label={colorLabels[color]}
                aria-pressed={design.color === color}
                className={`filament-color ${design.color === color ? "selected" : ""}`}
                data-testid={`color-${color}`}
                key={color}
                onClick={() => emit({ type: "SET_COLOR", color })}
                title={colorLabels[color]}
                type="button"
              >
                <span style={{ backgroundColor: FILAMENT_COLORS[color] }} />
                <small>{colorLabels[color]}</small>
              </button>
            ),
          )}
        </div>
      </PanelSection>
    </>
  );
}

function ReviewPanel({
  design,
  validation,
  onSave,
  onExport,
  onBackToEdit,
}: Pick<
  StepPanelProps,
  "design" | "validation" | "onSave" | "onExport" | "onBackToEdit"
>) {
  const mesh = useMemo(() => generateVaseMesh(design), [design]);
  const maximumWidth = Math.max(
    mesh.bounds.max[0] - mesh.bounds.min[0],
    mesh.bounds.max[2] - mesh.bounds.min[2],
  );
  const rim = design.rings.at(-1)!;
  const opening =
    Math.min(rim.radiusX, rim.radiusY) * (1 + design.taper.amount) * 2 -
    design.wallThickness * 2;
  const transformSummary = [
    design.mode === "freeform" && design.twist.amount !== 0
      ? `${design.twist.amount}° ${design.twist.influence} twist`
      : null,
    design.lean.amount ? `${design.lean.amount} mm lean` : null,
    design.taper.amount
      ? `${Math.round(design.taper.amount * 100)}% taper`
      : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <PanelSection eyebrow="Review · Preview" title="Your finished form">
        <ToolNote>
          The preview rotates automatically. Drag at any time to inspect the
          vase from every angle.
        </ToolNote>
        <dl className="review-list mt-4">
          <div>
            <dt>Height</dt>
            <dd>{(design.height / 10).toFixed(1)} cm</dd>
          </div>
          <div>
            <dt>Maximum width</dt>
            <dd>{(maximumWidth / 10).toFixed(1)} cm</dd>
          </div>
          <div>
            <dt>Opening width</dt>
            <dd>{opening.toFixed(1)} mm</dd>
          </div>
          <div>
            <dt>Wall / base</dt>
            <dd>
              {design.wallThickness.toFixed(1)} /{" "}
              {design.baseThickness.toFixed(1)} mm
            </dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>{titleCase(design.mode)}</dd>
          </div>
          <div>
            <dt>Cross-section</dt>
            <dd>{titleCase(design.crossSection)}</dd>
          </div>
          <div>
            <dt>Transform</dt>
            <dd>{transformSummary || "None"}</dd>
          </div>
          <div>
            <dt>Surface</dt>
            <dd>
              {titleCase(design.geometryStyle)} ·{" "}
              {titleCase(design.surface.pattern)}
            </dd>
          </div>
          <div>
            <dt>Finish</dt>
            <dd>
              {titleCase(design.rimStyle)} rim · {titleCase(design.baseStyle)}{" "}
              base
            </dd>
          </div>
          <div>
            <dt>Filament</dt>
            <dd>{colorLabels[design.color]} · Translucent PLA</dd>
          </div>
        </dl>
      </PanelSection>
      <PanelSection eyebrow="Review · Print" title={validation.status}>
        {validation.messages.length ? (
          <ul className="space-y-2 text-[10px] leading-relaxed text-[#70797a]">
            {validation.messages.map((entry) => (
              <li key={entry.code}>— {entry.message}</li>
            ))}
          </ul>
        ) : (
          <p className="text-[10px] leading-relaxed text-[#70797a]">
            Dimensions and mesh checks are within the current production
            guidelines.
          </p>
        )}
      </PanelSection>
      <div className="space-y-2 p-5">
        <button
          className="review-primary"
          data-testid="review-save"
          onClick={onSave}
          type="button"
        >
          Save Design
        </button>
        <button
          className="review-secondary"
          data-testid="review-export"
          disabled={validation.status === "Cannot Apply"}
          onClick={onExport}
          type="button"
        >
          Export STL
        </button>
        <button
          className="review-link"
          data-testid="review-back-to-edit"
          onClick={onBackToEdit}
          type="button"
        >
          Back to Edit
        </button>
      </div>
    </>
  );
}

export function StepPanel(props: StepPanelProps) {
  return (
    <aside
      className="studio-panel left-panel"
      aria-label={`${titleCase(props.step)} controls`}
      data-testid={`panel-${props.step}`}
    >
      {props.step === "base" ? <BasePanel {...props} /> : null}
      {props.step === "shape" ? <ShapePanel {...props} /> : null}
      {props.step === "transform" ? <TransformPanel {...props} /> : null}
      {props.step === "surface" ? <SurfacePanel {...props} /> : null}
      {props.step === "finish" ? <FinishPanel {...props} /> : null}
      {props.step === "review" ? <ReviewPanel {...props} /> : null}
    </aside>
  );
}

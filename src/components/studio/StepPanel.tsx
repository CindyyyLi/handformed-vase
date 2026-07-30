import {
  FILAMENT_COLORS,
  GRADIENT_LABELS,
  MATERIAL_LABELS,
  type BodyProfileSide,
  type VaseDesign,
} from "@/domain/vase-design";
import type { DesignCommand, EditorCommand } from "@/editor/commands";
import {
  generateVaseMesh,
  getMinimumCrossSectionRadius,
} from "@/geometry/vase-mesh";
import type { PrintValidationResult } from "@/validation/print-validation";
import { RIM_INFLUENCE_PARAMETERS } from "@/geometry/rim-spine";
import { useMemo, useState } from "react";
import {
  OptionCards,
  PanelSection,
  RangeControl,
  SegmentedControl,
  ToolNote,
} from "./ControlPrimitives";
import { CrossSectionEditor } from "./CrossSectionEditor";
import { ReviewPurchase } from "./ReviewPurchase";
import type { StudioStep } from "./StudioHeader";

export type ShapeTool = "profile" | "point" | "rim";
export type RimMode = "move" | "tilt" | "resize" | "sculpt";
export type TransformTool = "twist" | "lean" | "taper";

interface StepPanelProps {
  step: StudioStep;
  design: VaseDesign;
  validation: PrintValidationResult;
  shapeTool: ShapeTool;
  emit: (command: EditorCommand) => void;
  onPreview: (command: DesignCommand | null) => void;
  onShapeToolChange: (tool: ShapeTool) => void;
  transformTool: TransformTool;
  onTransformToolChange: (tool: TransformTool) => void;
  rimMode: RimMode;
  onRimModeChange: (mode: RimMode) => void;
  linkRimProportions: boolean;
  onLinkRimProportionsChange: (linked: boolean) => void;
  profileSide: BodyProfileSide;
  profileAzimuth: number;
  onProfileSideChange: (side: BodyProfileSide) => void;
  onSave: () => void;
  onExport: () => void;
  onBackToEdit: () => void;
}

const colorLabels: Record<VaseDesign["color"], string> = {
  frostClear: "Frost Clear",
  white: "White",
  black: "Black",
  iceBlue: "Ice Blue",
  smoke: "Smoke",
  lavender: "Lavender",
  sage: "Sage",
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

function BasePanel({
  design,
  emit,
  onPreview,
  profileAzimuth,
}: Pick<StepPanelProps, "design" | "emit" | "onPreview" | "profileAzimuth">) {
  const [showWheelMerge, setShowWheelMerge] = useState(false);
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
          onChange={(mode) => {
            if (mode === "wheel" && design.profileSymmetry === "independent") {
              setShowWheelMerge(true);
            } else {
              emit({ type: "SET_MODE", mode });
            }
          }}
          testIdPrefix="mode"
        />
        <p className="mt-3 text-[10px] leading-relaxed text-[#7b8485]">
          {design.mode === "wheel"
            ? "A simple pottery-wheel form. Every height stays perfectly round and centered."
            : "Choose one top-view cross-section, then scale that same section continuously through height."}
        </p>
        {design.mode === "freeform" ? (
          <div className="mt-3">
            <ToolNote>
              Returning to Wheel restores circular symmetry while preserving
              your Body Profile and saved custom Cross Section.
            </ToolNote>
            {showWheelMerge ? (
              <div
                className="profile-merge"
                role="dialog"
                aria-label="Choose Wheel profile"
              >
                <strong>Wheel requires one symmetric profile</strong>
                <p>
                  Choose how to combine the two sides before switching modes.
                </p>
                {(["average", "left", "right"] as const).map((strategy) => (
                  <button
                    key={strategy}
                    onClick={() => {
                      emit({
                        type: "SET_MODE",
                        mode: "wheel",
                        mergeStrategy: strategy,
                        viewAzimuth: profileAzimuth,
                      });
                      setShowWheelMerge(false);
                    }}
                    type="button"
                  >
                    {strategy === "average"
                      ? "Average Both · Recommended"
                      : `Use ${strategy[0].toUpperCase() + strategy.slice(1)}`}
                  </button>
                ))}
                <button onClick={() => setShowWheelMerge(false)} type="button">
                  Cancel
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </PanelSection>

      {design.mode === "freeform" ? (
        <PanelSection eyebrow="Base · Section" title="Starting cross-section">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["round", "Round"],
                ["square", "Rectangle"],
                ["triangle", "Triangle"],
                ["custom", "Freeform"],
              ] as const
            ).map(([value, label]) => (
              <button
                aria-pressed={
                  design.crossSection === value ||
                  (value === "round" && design.crossSection === "oval")
                }
                className={`cross-section-choice ${
                  design.crossSection === value ||
                  (value === "round" && design.crossSection === "oval")
                    ? "selected"
                    : ""
                }`}
                data-testid={`cross-section-${value}`}
                key={value}
                onClick={() =>
                  emit({
                    type: "SET_CROSS_SECTION_PRESET",
                    crossSection: value,
                  })
                }
                type="button"
              >
                <span className={`cross-section-preview ${value}`} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {design.crossSection !== "custom" ? (
            <div className="base-proportion-controls mt-5">
              <RangeControl
                label="Width"
                max={160}
                min={55}
                onChange={(value) =>
                  emit({ type: "SET_BASE_PROPORTIONS", scaleX: value / 100 })
                }
                step={1}
                testId="base-width"
                unit="%"
                value={Math.round(design.baseTransform.scale.x * 100)}
              />
              <RangeControl
                label="Depth"
                max={160}
                min={55}
                onChange={(value) =>
                  emit({ type: "SET_BASE_PROPORTIONS", scaleZ: value / 100 })
                }
                step={1}
                testId="base-depth"
                unit="%"
                value={Math.round(design.baseTransform.scale.z * 100)}
              />
              {design.crossSection === "square" ||
              design.crossSection === "triangle" ? (
                <RangeControl
                  label="Rotation"
                  max={180}
                  min={-180}
                  onChange={(rotation) =>
                    emit({ type: "SET_BASE_PROPORTIONS", rotation })
                  }
                  step={1}
                  testId="base-rotation"
                  unit="°"
                  value={design.baseTransform.rotation}
                />
              ) : null}
            </div>
          ) : null}
          {design.crossSection === "square" ||
          design.crossSection === "triangle" ? (
            <div className="mt-5">
              <RangeControl
                label="Corner softness"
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
                Corners stay softly rounded so the walls remain continuous and
                printable.
              </p>
            </div>
          ) : null}
          <div className="mt-5">
            <ToolNote>
              Top View opens automatically. Shape with touch, squeeze, pull,
              both hands, mouse, or touch controls.
            </ToolNote>
            {design.crossSection === "custom" ? (
              <details className="base-precision-panel">
                <summary>Detailed contour controls</summary>
                <CrossSectionEditor
                  design={design}
                  onCommit={emit}
                  onPreview={onPreview}
                />
              </details>
            ) : null}
          </div>
        </PanelSection>
      ) : (
        <PanelSection eyebrow="Base · Form" title="A balanced beginning">
          <div className="wheel-preview" aria-label="Round wheel cross-section">
            <span />
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-[#7b8485]">
            Wheel Mode always begins round. Shape its silhouette one horizontal
            position at a time with the continuous Body Profile in the next
            step.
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
  emit,
  onShapeToolChange,
  profileSide,
  profileAzimuth,
  onProfileSideChange,
  rimMode,
  onRimModeChange,
  linkRimProportions,
  onLinkRimProportionsChange,
}: Pick<
  StepPanelProps,
  | "design"
  | "shapeTool"
  | "emit"
  | "onShapeToolChange"
  | "profileSide"
  | "profileAzimuth"
  | "onProfileSideChange"
  | "rimMode"
  | "onRimModeChange"
  | "linkRimProportions"
  | "onLinkRimProportionsChange"
>) {
  const [showMerge, setShowMerge] = useState(false);
  const [rimConversion, setRimConversion] = useState<
    "sculpt" | "unlinkedResize" | null
  >(null);
  const tools =
    design.mode === "wheel"
      ? ([
          { value: "profile", label: "Body Profile" },
          { value: "rim", label: "Rim Sculpt" },
        ] as const)
      : ([
          { value: "profile", label: "Body Profile" },
          { value: "point", label: "Local Detail" },
          { value: "rim", label: "Rim Sculpt" },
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
            {shapeTool === "point"
              ? "The existing 16-sector local deformation tool remains available for Freeform surface shaping."
              : shapeTool === "rim"
                ? "Orbit to the angle you want, choose Edit This View, then manipulate the opening directly."
                : "Orbit to any side angle, choose Edit This View, then pull the visible outline or click it to add a control point."}
          </ToolNote>
        </div>
      </PanelSection>

      {design.mode === "freeform" && shapeTool === "profile" ? (
        <PanelSection eyebrow="Shape · Symmetry" title="Control each side">
          <SegmentedControl
            label="Body profile symmetry"
            options={[
              { value: "symmetric", label: "Symmetric" },
              { value: "independent", label: "Independent Sides" },
            ]}
            value={design.profileSymmetry}
            onChange={(symmetry) => {
              if (symmetry === "independent") {
                emit({ type: "SET_PROFILE_SYMMETRY", symmetry });
                onProfileSideChange("right");
              } else {
                setShowMerge(true);
              }
            }}
            testIdPrefix="profile-symmetry"
          />
          {design.profileSymmetry === "independent" ? (
            <div className="mt-3">
              <SegmentedControl
                label="Editing side"
                options={[
                  { value: "left", label: "Left" },
                  { value: "right", label: "Right" },
                ]}
                value={profileSide === "left" ? "left" : "right"}
                onChange={onProfileSideChange}
                testIdPrefix="profile-side"
              />
            </div>
          ) : null}
          {showMerge ? (
            <div
              className="profile-merge"
              role="dialog"
              aria-label="Merge independent profiles"
            >
              <strong>Return to Symmetric?</strong>
              <p>Choose how the two side curves become one shared profile.</p>
              <button
                autoFocus
                onClick={() => {
                  emit({
                    type: "SET_PROFILE_SYMMETRY",
                    symmetry: "symmetric",
                    mergeStrategy: "average",
                    viewAzimuth: profileAzimuth,
                  });
                  onProfileSideChange("shared");
                  setShowMerge(false);
                }}
                type="button"
              >
                Average Both · Recommended
              </button>
              {(["left", "right"] as const).map((strategy) => (
                <button
                  key={strategy}
                  onClick={() => {
                    emit({
                      type: "SET_PROFILE_SYMMETRY",
                      symmetry: "symmetric",
                      mergeStrategy: strategy,
                      viewAzimuth: profileAzimuth,
                    });
                    onProfileSideChange("shared");
                    setShowMerge(false);
                  }}
                  type="button"
                >
                  Use {strategy[0].toUpperCase() + strategy.slice(1)}
                </button>
              ))}
              <button onClick={() => setShowMerge(false)} type="button">
                Cancel
              </button>
            </div>
          ) : null}
        </PanelSection>
      ) : null}

      {shapeTool === "rim" ? (
        <>
          <PanelSection eyebrow="Shape · Rim Sculpt" title="Shape the opening">
            <SegmentedControl
              label="Rim mode"
              options={[
                { value: "move", label: "Move" },
                { value: "tilt", label: "Tilt" },
                { value: "resize", label: "Resize" },
                { value: "sculpt", label: "Sculpt" },
              ]}
              value={rimMode}
              onChange={(mode) => {
                if (mode === "sculpt" && design.mode === "wheel") {
                  setRimConversion("sculpt");
                } else {
                  onRimModeChange(mode);
                }
              }}
              testIdPrefix="rim-mode"
            />
            <p className="mt-3 text-[10px] leading-relaxed text-[#7b8485]">
              {rimMode === "move"
                ? "Drag the center handle in the current editing plane. The base remains fixed."
                : rimMode === "tilt"
                  ? "Drag the orange normal handle to orient the opening and bend the upper wall into it."
                  : rimMode === "resize"
                    ? "Drag the rim outline handles in its tilted local plane."
                    : "Select a rim point, then pull it in the current editing plane."}
            </p>
            {rimMode === "resize" ? (
              <button
                aria-pressed={linkRimProportions}
                className={`rim-link-toggle ${linkRimProportions ? "active" : ""}`}
                data-testid="rim-link-proportions"
                onClick={() => {
                  if (design.mode === "wheel" && linkRimProportions) {
                    setRimConversion("unlinkedResize");
                  } else {
                    onLinkRimProportionsChange(!linkRimProportions);
                  }
                }}
                type="button"
              >
                <span>{linkRimProportions ? "Linked" : "Unlinked"}</span>
                Link Proportions
              </button>
            ) : null}
          </PanelSection>

          <PanelSection eyebrow="Shape · Influence" title="How much follows">
            <SegmentedControl
              label="Rim influence"
              options={(["neck", "upperBody", "wholeBody"] as const).map(
                (value) => ({
                  value,
                  label: RIM_INFLUENCE_PARAMETERS[value].label,
                }),
              )}
              value={design.rim.influence}
              onChange={(influence) =>
                emit({ type: "SET_RIM_INFLUENCE", influence })
              }
              testIdPrefix="rim-influence"
            />
            <div className="rim-reset-actions">
              <button
                onClick={() => emit({ type: "RESET_RIM_MODE", mode: rimMode })}
                type="button"
              >
                Reset Current Rim Mode
              </button>
              <button
                onClick={() => emit({ type: "RESET_ALL_RIM_CHANGES" })}
                type="button"
              >
                Reset All Rim Changes
              </button>
            </div>
            <details className="rim-advanced">
              <summary>Advanced</summary>
              <div className="space-y-5 pt-4">
                {rimMode === "move" ? (
                  <>
                    <RangeControl
                      label="Rim X"
                      max={65}
                      min={-65}
                      onChange={(x) =>
                        emit({ type: "SET_RIM_MOVE", offset: { x } })
                      }
                      step={1}
                      unit=" mm"
                      value={design.rim.offset.x}
                    />
                    <RangeControl
                      label="Rim height offset"
                      max={35}
                      min={-35}
                      onChange={(y) =>
                        emit({ type: "SET_RIM_MOVE", offset: { y } })
                      }
                      step={1}
                      unit=" mm"
                      value={design.rim.offset.y}
                    />
                    <RangeControl
                      label="Rim Z"
                      max={65}
                      min={-65}
                      onChange={(z) =>
                        emit({ type: "SET_RIM_MOVE", offset: { z } })
                      }
                      step={1}
                      unit=" mm"
                      value={design.rim.offset.z}
                    />
                  </>
                ) : rimMode === "tilt" ? (
                  <>
                    <RangeControl
                      label="Tilt X"
                      max={42}
                      min={-42}
                      onChange={(x) =>
                        emit({ type: "SET_RIM_TILT", tilt: { x } })
                      }
                      step={1}
                      unit="°"
                      value={design.rim.tilt.x}
                    />
                    <RangeControl
                      label="Tilt Z"
                      max={42}
                      min={-42}
                      onChange={(z) =>
                        emit({ type: "SET_RIM_TILT", tilt: { z } })
                      }
                      step={1}
                      unit="°"
                      value={design.rim.tilt.z}
                    />
                  </>
                ) : rimMode === "resize" ? (
                  <>
                    <RangeControl
                      label={
                        linkRimProportions ? "Opening scale" : "Opening width"
                      }
                      max={1.8}
                      min={0.4}
                      onChange={(scaleX) =>
                        emit({
                          type: "SET_RIM_RESIZE",
                          scaleX,
                          linked: linkRimProportions,
                        })
                      }
                      step={0.01}
                      formatValue={(value) => `${Math.round(value * 100)}%`}
                      value={design.rim.scale.x}
                    />
                    {!linkRimProportions ? (
                      <RangeControl
                        label="Opening depth"
                        max={1.8}
                        min={0.4}
                        onChange={(scaleZ) =>
                          emit({
                            type: "SET_RIM_RESIZE",
                            scaleZ,
                            linked: false,
                          })
                        }
                        step={0.01}
                        formatValue={(value) => `${Math.round(value * 100)}%`}
                        value={design.rim.scale.z}
                      />
                    ) : null}
                  </>
                ) : (
                  <ToolNote>
                    Select a local point in the viewport. Precise point falloff
                    controls appear in the Sculpt editor below the vase.
                  </ToolNote>
                )}
              </div>
            </details>
          </PanelSection>
          {rimConversion ? (
            <div
              className="profile-merge rim-conversion-dialog"
              role="dialog"
              aria-label="Convert Wheel vase to Freeform"
            >
              <strong>This rim edit needs Freeform</strong>
              <p>
                Local Sculpt and unlinked width/depth changes break rotational
                symmetry. The current visible shape will be preserved.
              </p>
              <button
                autoFocus
                onClick={() => {
                  emit({ type: "SET_MODE", mode: "freeform" });
                  if (rimConversion === "sculpt") onRimModeChange("sculpt");
                  else onLinkRimProportionsChange(false);
                  setRimConversion(null);
                }}
                type="button"
              >
                Convert to Freeform
              </button>
              <button onClick={() => setRimConversion(null)} type="button">
                Cancel
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      <PanelSection eyebrow="Shape · Safety" title="Print-aware editing">
        <p className="text-[10px] leading-relaxed text-[#7b8485]">
          Body width, point spacing, and local depth are limited before they can
          cross the inner wall. Print status refreshes after every committed
          edit.
        </p>
      </PanelSection>
    </>
  );
}

function TransformPanel({
  design,
  emit,
  transformTool,
  onTransformToolChange,
}: Pick<
  StepPanelProps,
  "design" | "emit" | "transformTool" | "onTransformToolChange"
>) {
  return (
    <>
      <PanelSection eyebrow="Transform · Direct" title="Choose a handle">
        <SegmentedControl
          label="Transform tool"
          onChange={onTransformToolChange}
          options={[
            { value: "twist", label: "Twist" },
            { value: "lean", label: "Lean" },
            { value: "taper", label: "Taper" },
          ]}
          testIdPrefix="transform-tool"
          value={transformTool}
        />
        <ToolNote>
          Drag the visible handle on the vase. Sliders below remain available
          for precise and keyboard input.
        </ToolNote>
      </PanelSection>
      {transformTool === "twist" ? (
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
      ) : null}

      {transformTool === "lean" ? (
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
      ) : null}

      {transformTool === "taper" ? (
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
      ) : null}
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
            <SegmentedControl
              label="Pattern intensity"
              options={[
                { value: "subtle", label: "Subtle" },
                { value: "defined", label: "Defined" },
                { value: "bold", label: "Bold" },
              ]}
              value={design.surface.intensity}
              onChange={(intensity) =>
                emit({ type: "SET_SURFACE", surface: { intensity } })
              }
              testIdPrefix="pattern-intensity"
            />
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

      <PanelSection eyebrow="Finish · Material" title="Choose a PLA finish">
        <OptionCards
          columns={1}
          label="Material"
          onChange={(material) => emit({ type: "SET_MATERIAL", material })}
          options={[
            {
              value: "translucentPLA",
              label: "Translucent PLA",
              description: "Frosted, layered, technological",
            },
            {
              value: "mattePLA",
              label: "Matte PLA",
              description: "Soft highlights and low gloss",
            },
            {
              value: "silkPLA",
              label: "Silk PLA",
              description: "Smooth, brighter highlights",
            },
          ]}
          testIdPrefix="material"
          value={design.material}
        />
      </PanelSection>

      <PanelSection eyebrow="Finish · Gradient" title="Color over height">
        <div className="gradient-options" role="group" aria-label="Gradient">
          {(Object.keys(GRADIENT_LABELS) as VaseDesign["gradient"][]).map(
            (gradient) => (
              <button
                aria-pressed={design.gradient === gradient}
                className={design.gradient === gradient ? "selected" : ""}
                data-gradient={gradient}
                key={gradient}
                onClick={() => emit({ type: "SET_GRADIENT", gradient })}
                type="button"
              >
                <span />
                {GRADIENT_LABELS[gradient]}
              </button>
            ),
          )}
        </div>
        <p className="mt-3 text-[9px] leading-relaxed text-[#858d8d]">
          Gradients preview vertically. Real gradient-filament transition
          placement can vary during printing.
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
  onBackToEdit,
}: Pick<StepPanelProps, "design" | "validation" | "onSave" | "onBackToEdit">) {
  const mesh = useMemo(() => generateVaseMesh(design), [design]);
  const maximumWidth = Math.max(
    mesh.bounds.max[0] - mesh.bounds.min[0],
    mesh.bounds.max[2] - mesh.bounds.min[2],
  );
  const opening =
    getMinimumCrossSectionRadius(design, 1) * 2 - design.wallThickness * 2;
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
            <dd>
              {design.crossSection === "custom"
                ? "Freeform"
                : design.crossSection === "square"
                  ? "Rectangle"
                  : design.crossSection === "oval"
                    ? "Legacy Oval"
                    : titleCase(design.crossSection)}
            </dd>
          </div>
          <div>
            <dt>Transform</dt>
            <dd>{transformSummary || "None"}</dd>
          </div>
          <div>
            <dt>Surface</dt>
            <dd>
              {titleCase(design.geometryStyle)} ·{" "}
              {titleCase(design.surface.pattern)} ·{" "}
              {titleCase(design.surface.intensity)}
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
            <dd>
              {MATERIAL_LABELS[design.material]} ·{" "}
              {design.gradient === "none"
                ? colorLabels[design.color]
                : GRADIENT_LABELS[design.gradient]}
            </dd>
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
        <ReviewPurchase design={design} validation={validation} />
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

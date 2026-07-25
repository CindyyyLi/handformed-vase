import type { VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { RangeControl } from "./ControlPrimitives";
import type { BandScope, ShapeTool } from "./StepPanel";

interface RingEditorProps {
  design: VaseDesign;
  selectedRing: number;
  selectedSector: number;
  falloff: number;
  angularFalloff: number;
  shapeTool: ShapeTool;
  bandScope: BandScope;
  emit: (command: EditorCommand) => void;
  onSelectRing: (ring: number) => void;
  onFalloffChange: (falloff: number) => void;
  onAngularFalloffChange: (falloff: number) => void;
}

export function RingEditor({
  design,
  selectedRing,
  selectedSector,
  falloff,
  angularFalloff,
  shapeTool,
  bandScope,
  emit,
  onSelectRing,
  onFalloffChange,
  onAngularFalloffChange,
}: RingEditorProps) {
  const ring = design.rings[selectedRing];
  const height = Math.round(ring.normalizedHeight * design.height);
  const localOffset = ring.localOffsets[selectedSector]?.radialOffset ?? 0;
  const emitRadius = (axis: "x" | "y", value: number) => {
    emit({
      type: "SET_RING_RADII",
      ringIndex: selectedRing,
      ...(axis === "x" ? { radiusX: value } : { radiusY: value }),
      falloff,
    });
  };
  const emitLocalTarget = (value: number) => {
    emit({
      type: "APPLY_LOCAL_OFFSET",
      ringIndex: selectedRing,
      sectorIndex: selectedSector,
      radialDelta: value - localOffset,
      verticalFalloff: falloff,
      angularFalloff,
    });
  };

  if (shapeTool === "orbit") {
    return (
      <section className="ring-editor orbit-editor" aria-label="Orbit controls">
        <div className="ring-editor-copy">
          <p className="ring-eyebrow">Camera mode</p>
          <h2>Inspect the form</h2>
          <p>
            Drag to orbit. Scroll to zoom. Camera movement cannot edit geometry.
          </p>
        </div>
        <div className="orbit-hint">ORBIT ONLY · SHAPING PAUSED</div>
      </section>
    );
  }

  const currentSide =
    design.mode === "freeform" &&
    (shapeTool === "point" || bandScope === "current");

  return (
    <section
      className="ring-editor"
      aria-label="Selected height controls"
      data-testid="shape-editor"
    >
      <div className="ring-editor-copy">
        <p className="ring-eyebrow">
          {shapeTool === "point" ? "Point region" : "Editing band"}{" "}
          {selectedRing + 1}
        </p>
        <h2>Shape at {(height / 10).toFixed(1)} cm</h2>
        <p>
          {shapeTool === "point"
            ? `Sector ${selectedSector + 1} of 16 · drag in the viewport or use Local depth.`
            : currentSide
              ? `Editing visible sector ${selectedSector + 1} with smooth angular falloff.`
              : design.mode === "wheel"
                ? "Adjust the full diameter; rotational symmetry stays locked."
                : "Adjust both axes across the complete cross-section."}
        </p>
      </div>

      <RangeControl
        label="Selected height"
        max={design.rings.length - 1}
        min={0}
        onChange={onSelectRing}
        step={1}
        testId="selected-ring-control"
        value={selectedRing}
      />
      <RangeControl
        label="Vertical falloff"
        max={1}
        min={0}
        onChange={onFalloffChange}
        step={0.05}
        testId="vertical-falloff"
        value={falloff}
      />

      {currentSide ? (
        <>
          <RangeControl
            label="Angular falloff"
            max={1}
            min={0.15}
            onChange={onAngularFalloffChange}
            step={0.05}
            testId="angular-falloff"
            value={angularFalloff}
          />
          <RangeControl
            label={
              shapeTool === "point" ? "Local depth" : "Current side offset"
            }
            max={12}
            min={-10}
            onChange={emitLocalTarget}
            step={0.5}
            testId={shapeTool === "point" ? "point-depth" : "band-local-offset"}
            unit=" mm"
            value={localOffset}
          />
        </>
      ) : design.mode === "wheel" ? (
        <RangeControl
          label="Band diameter"
          max={160}
          min={24}
          onChange={(diameter) => emitRadius("x", diameter / 2)}
          step={2}
          testId="band-diameter"
          unit=" mm"
          value={ring.radiusX * 2}
        />
      ) : (
        <>
          <RangeControl
            label="Radius X"
            max={80}
            min={12}
            onChange={(value) => emitRadius("x", value)}
            step={1}
            testId="ring-radius-x"
            unit=" mm"
            value={ring.radiusX}
          />
          <RangeControl
            label="Radius Y"
            max={80}
            min={12}
            onChange={(value) => emitRadius("y", value)}
            step={1}
            testId="ring-radius-y"
            unit=" mm"
            value={ring.radiusY}
          />
        </>
      )}
    </section>
  );
}

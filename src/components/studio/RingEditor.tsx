import type { VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { RangeControl } from "./ControlPrimitives";

interface RingEditorProps {
  design: VaseDesign;
  selectedRing: number;
  falloff: number;
  emit: (command: EditorCommand) => void;
  onSelectRing: (ring: number) => void;
  onFalloffChange: (falloff: number) => void;
}

export function RingEditor({
  design,
  selectedRing,
  falloff,
  emit,
  onSelectRing,
  onFalloffChange,
}: RingEditorProps) {
  const ring = design.rings[selectedRing];
  const height = Math.round(ring.normalizedHeight * design.height);
  const emitRadius = (axis: "x" | "y", value: number) => {
    emit({
      type: "SET_RING_RADII",
      ringIndex: selectedRing,
      ...(axis === "x" ? { radiusX: value } : { radiusY: value }),
      falloff,
    });
  };

  return (
    <section className="ring-editor" aria-label="Selected height controls">
      <div className="ring-editor-copy">
        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#a06a51]">
          Editing band {selectedRing + 1}
        </p>
        <h2 className="mt-1 font-[Georgia] text-lg">
          Shape at {(height / 10).toFixed(1)} cm
        </h2>
        <p className="mt-1 text-[10px] leading-relaxed text-[#85877f]">
          Pull this height outward or inward. Falloff blends the change into
          nearby bands.
        </p>
      </div>

      <div className="min-w-0 flex-1">
        <RangeControl
          label="Selected height"
          max={design.rings.length - 1}
          min={0}
          onChange={onSelectRing}
          step={1}
          testId="selected-ring-control"
          value={selectedRing}
        />
      </div>
      <div className="min-w-0 flex-1">
        <RangeControl
          label="Editing falloff"
          max={1}
          min={0}
          onChange={onFalloffChange}
          step={0.05}
          value={falloff}
        />
      </div>
      <div className="min-w-0 flex-1">
        <RangeControl
          label={design.mode === "wheel" ? "Radius (linked)" : "Radius X"}
          max={75}
          min={12}
          onChange={(value) => emitRadius("x", value)}
          step={1}
          testId="ring-radius-x"
          unit=" mm"
          value={ring.radiusX}
        />
      </div>
      <div className="min-w-0 flex-1">
        <RangeControl
          disabled={design.mode === "wheel"}
          label={design.mode === "wheel" ? "Radius Y (linked)" : "Radius Y"}
          max={75}
          min={12}
          onChange={(value) => emitRadius("y", value)}
          step={1}
          testId="ring-radius-y"
          unit=" mm"
          value={ring.radiusY}
        />
      </div>
    </section>
  );
}

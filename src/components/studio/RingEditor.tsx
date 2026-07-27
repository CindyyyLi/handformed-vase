import type { VaseDesign } from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { RangeControl, SegmentedControl } from "./ControlPrimitives";

export type DetailSize = "small" | "medium" | "large";
export type DetailResponse = "normal" | "strong";

interface RingEditorProps {
  design: VaseDesign;
  selectedRing: number;
  selectedSector: number;
  falloff: number;
  angularFalloff: number;
  detailSize: DetailSize;
  response: DetailResponse;
  emit: (command: EditorCommand) => void;
  onDetailSizeChange: (size: DetailSize) => void;
  onResponseChange: (response: DetailResponse) => void;
  onFalloffChange: (falloff: number) => void;
  onAngularFalloffChange: (falloff: number) => void;
}

export function RingEditor({
  design,
  selectedRing,
  selectedSector,
  falloff,
  angularFalloff,
  detailSize,
  response,
  emit,
  onDetailSizeChange,
  onResponseChange,
  onFalloffChange,
  onAngularFalloffChange,
}: RingEditorProps) {
  const ring = design.rings[selectedRing];
  const height = Math.round(ring.normalizedHeight * design.height);
  const localOffset = ring.localOffsets[selectedSector]?.radialOffset ?? 0;
  const responseScale = response === "strong" ? 3.1 : 2.35;

  return (
    <section
      className="ring-editor local-detail-editor"
      aria-label="Local Detail controls"
      data-testid="shape-editor"
    >
      <div className="ring-editor-copy">
        <p className="ring-eyebrow">
          Local Detail · {(height / 10).toFixed(1)} cm
        </p>
        <h2>Drag the surface directly</h2>
        <p>
          Sector {selectedSector + 1} of 16 · pull outward or push inward. Safe
          limits protect the base, rim, and inner wall.
        </p>
      </div>

      <SegmentedControl
        label="Detail Size"
        options={[
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
        ]}
        value={detailSize}
        onChange={onDetailSizeChange}
        testIdPrefix="detail-size"
      />
      <SegmentedControl
        label="Response"
        options={[
          { value: "normal", label: "Normal" },
          { value: "strong", label: "Strong" },
        ]}
        value={response}
        onChange={onResponseChange}
        testIdPrefix="detail-response"
      />
      <div className="local-detail-actions">
        <button
          onClick={() =>
            emit({
              type: "REMOVE_LOCAL_DETAIL",
              ringIndex: selectedRing,
              sectorIndex: selectedSector,
            })
          }
          type="button"
        >
          Remove Detail
        </button>
        <button
          onClick={() => emit({ type: "RESET_LOCAL_DETAILS" })}
          type="button"
        >
          Reset Local Details
        </button>
        <details className="local-detail-advanced">
          <summary>Advanced</summary>
          <div>
            <RangeControl
              label="Vertical falloff"
              max={1}
              min={0.1}
              onChange={onFalloffChange}
              step={0.05}
              testId="vertical-falloff"
              value={falloff}
            />
            <RangeControl
              label="Angular falloff"
              max={1}
              min={0.1}
              onChange={onAngularFalloffChange}
              step={0.05}
              testId="angular-falloff"
              value={angularFalloff}
            />
            <RangeControl
              label="Precise depth"
              max={12}
              min={-10}
              onChange={(value) =>
                emit({
                  type: "APPLY_LOCAL_OFFSET",
                  ringIndex: selectedRing,
                  sectorIndex: selectedSector,
                  radialDelta: (value - localOffset) / responseScale,
                  verticalFalloff: falloff,
                  angularFalloff,
                  response,
                })
              }
              step={0.5}
              testId="point-depth"
              unit=" mm"
              value={localOffset}
            />
          </div>
        </details>
      </div>
    </section>
  );
}

import {
  createAvailablePointId,
  sampleBodyProfileScale,
} from "@/domain/parametric-curves";
import {
  BODY_PROFILE_MAX_POINTS,
  BODY_PROFILE_MIN_POINTS,
  type VaseDesign,
} from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { RangeControl } from "./ControlPrimitives";

export function BodyProfileEditor({
  design,
  selectedPointId,
  emit,
  onSelectPoint,
}: {
  design: VaseDesign;
  selectedPointId: string | null;
  emit: (command: EditorCommand) => void;
  onSelectPoint: (pointId: string | null) => void;
}) {
  const selectedIndex = Math.max(
    0,
    design.bodyProfile.findIndex((point) => point.id === selectedPointId),
  );
  const selected = design.bodyProfile[selectedIndex];
  const endpoint =
    selectedIndex === 0 || selectedIndex === design.bodyProfile.length - 1;

  const addAtLargestGap = () => {
    let bestIndex = 0;
    let bestGap = -Infinity;
    for (let index = 0; index < design.bodyProfile.length - 1; index += 1) {
      const gap =
        design.bodyProfile[index + 1].normalizedHeight -
        design.bodyProfile[index].normalizedHeight;
      if (gap > bestGap) {
        bestGap = gap;
        bestIndex = index;
      }
    }
    const normalizedHeight =
      design.bodyProfile[bestIndex].normalizedHeight + bestGap / 2;
    const id = createAvailablePointId(
      "profile",
      design.bodyProfile.map((point) => point.id),
    );
    emit({
      type: "ADD_BODY_PROFILE_POINT",
      point: {
        id,
        normalizedHeight,
        scale: sampleBodyProfileScale(design.bodyProfile, normalizedHeight),
      },
    });
    onSelectPoint(id);
  };

  return (
    <section
      aria-label="Body Profile controls"
      className="ring-editor body-profile-editor"
      data-testid="body-profile-controls"
    >
      <div className="ring-editor-copy">
        <p className="ring-eyebrow">Continuous Body Profile</p>
        <h2>Pull the visible outline</h2>
        <p>
          Click the silhouette to insert a point. Drag horizontally for width
          and vertically for height; Base and Rim heights stay locked.
        </p>
      </div>
      <div className="body-profile-actions">
        <button
          data-testid="add-body-profile-point"
          disabled={design.bodyProfile.length >= BODY_PROFILE_MAX_POINTS}
          onClick={addAtLargestGap}
          type="button"
        >
          + Add Point
        </button>
        <button
          data-testid="delete-body-profile-point"
          disabled={
            endpoint || design.bodyProfile.length <= BODY_PROFILE_MIN_POINTS
          }
          onClick={() =>
            emit({
              type: "DELETE_BODY_PROFILE_POINT",
              pointId: selected.id,
            })
          }
          type="button"
        >
          Delete Point
        </button>
        <button
          data-testid="reset-body-profile"
          onClick={() => {
            emit({ type: "RESET_BODY_PROFILE" });
            onSelectPoint("profile-middle");
          }}
          type="button"
        >
          Reset Profile
        </button>
      </div>
      <RangeControl
        label="Selected width"
        max={125}
        min={10}
        onChange={(scale) =>
          emit({
            type: "MOVE_BODY_PROFILE_POINT",
            pointId: selected.id,
            scale,
          })
        }
        step={1}
        testId="body-profile-scale"
        unit=" mm"
        value={selected.scale}
      />
      <RangeControl
        disabled={endpoint}
        label="Selected height"
        max={1}
        min={0}
        onChange={(normalizedHeight) =>
          emit({
            type: "MOVE_BODY_PROFILE_POINT",
            pointId: selected.id,
            normalizedHeight,
          })
        }
        step={0.01}
        testId="body-profile-height"
        formatValue={(value) => `${Math.round(value * 100)}%`}
        value={selected.normalizedHeight}
      />
    </section>
  );
}

import {
  createAvailablePointId,
  sampleBodyProfileScale,
} from "@/domain/parametric-curves";
import { sampleAngularBodyProfileScale } from "@/domain/angular-profile";
import {
  BODY_PROFILE_MAX_POINTS,
  BODY_PROFILE_MIN_POINTS,
  type BodyProfileSide,
  type VaseDesign,
} from "@/domain/vase-design";
import type { EditorCommand } from "@/editor/commands";
import { getViewSilhouetteSample } from "@/geometry/vase-mesh";
import { RangeControl } from "./ControlPrimitives";

export function BodyProfileEditor({
  design,
  selectedPointId,
  profileSide,
  cameraAzimuth,
  disabled,
  emit,
  onSelectPoint,
}: {
  design: VaseDesign;
  selectedPointId: string | null;
  profileSide: BodyProfileSide;
  cameraAzimuth: number;
  disabled: boolean;
  emit: (command: EditorCommand) => void;
  onSelectPoint: (pointId: string | null) => void;
}) {
  const commandSide: BodyProfileSide =
    design.profileSymmetry === "independent"
      ? profileSide === "left"
        ? "left"
        : "right"
      : "shared";
  const activeSide = profileSide === "left" ? "left" : "right";
  const profile =
    design.profileSymmetry === "independent"
      ? design.angularBodyProfiles[0].profile.map((point) => {
          const direction = getViewSilhouetteSample(
            design,
            point.normalizedHeight,
            cameraAzimuth,
            activeSide,
          ).angle;
          return {
            ...point,
            scale: sampleAngularBodyProfileScale(
              design.angularBodyProfiles,
              point.normalizedHeight,
              direction,
            ),
          };
        })
      : design.bodyProfile;
  const selectedIndex = Math.max(
    0,
    profile.findIndex((point) => point.id === selectedPointId),
  );
  const selected = profile[selectedIndex];
  const endpoint = selectedIndex === 0 || selectedIndex === profile.length - 1;
  const selectedDirection = getViewSilhouetteSample(
    design,
    selected.normalizedHeight,
    cameraAzimuth,
    activeSide,
  ).angle;

  const addAtLargestGap = () => {
    let bestIndex = 0;
    let bestGap = -Infinity;
    for (let index = 0; index < profile.length - 1; index += 1) {
      const gap =
        profile[index + 1].normalizedHeight - profile[index].normalizedHeight;
      if (gap > bestGap) {
        bestGap = gap;
        bestIndex = index;
      }
    }
    const normalizedHeight = profile[bestIndex].normalizedHeight + bestGap / 2;
    const id = createAvailablePointId(
      "profile",
      profile.map((point) => point.id),
    );
    emit({
      type: "ADD_BODY_PROFILE_POINT",
      point: {
        id,
        normalizedHeight,
        scale: sampleBodyProfileScale(profile, normalizedHeight),
      },
      side: commandSide,
      directionAngle: getViewSilhouetteSample(
        design,
        normalizedHeight,
        cameraAzimuth,
        activeSide,
      ).angle,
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
          disabled={disabled || profile.length >= BODY_PROFILE_MAX_POINTS}
          onClick={addAtLargestGap}
          type="button"
        >
          + Add Point
        </button>
        <button
          data-testid="delete-body-profile-point"
          disabled={
            disabled || endpoint || profile.length <= BODY_PROFILE_MIN_POINTS
          }
          onClick={() =>
            emit({
              type: "DELETE_BODY_PROFILE_POINT",
              pointId: selected.id,
              side: commandSide,
              directionAngle: selectedDirection,
            })
          }
          type="button"
        >
          Delete Point
        </button>
        <button
          data-testid="reset-body-profile"
          disabled={disabled}
          onClick={() => {
            emit({
              type: "RESET_BODY_PROFILE",
              side: commandSide,
              directionAngle: selectedDirection,
            });
            onSelectPoint(
              profile.find((point) => point.id === "profile-middle")?.id ??
                profile[Math.floor(profile.length / 2)].id,
            );
          }}
          type="button"
        >
          Reset Profile
        </button>
      </div>
      <RangeControl
        disabled={disabled}
        label="Selected width"
        max={125}
        min={10}
        onChange={(scale) =>
          emit({
            type: "MOVE_BODY_PROFILE_POINT",
            pointId: selected.id,
            scale,
            side: commandSide,
            directionAngle: selectedDirection,
          })
        }
        step={1}
        testId="body-profile-scale"
        unit=" mm"
        value={selected.scale}
      />
      <RangeControl
        disabled={disabled || endpoint}
        label="Selected height"
        max={1}
        min={0}
        onChange={(normalizedHeight) =>
          emit({
            type: "MOVE_BODY_PROFILE_POINT",
            pointId: selected.id,
            normalizedHeight,
            side: commandSide,
            directionAngle: selectedDirection,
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

"use client";

import { meshToAsciiStl } from "@/export/stl";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { createEditorInputAdapter } from "@/input/editor-input";
import { createInteractionController } from "@/input/interaction-controller";
import { ViewportInteractionBridge } from "@/input/viewport-bridge";
import { useEditorStore } from "@/store/editor-store";
import {
  applyDesignCommand,
  type DesignCommand,
  type EditorCommand,
} from "@/editor/commands";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BodyProfileSide } from "@/domain/vase-design";
import { BodyProfileEditor } from "./BodyProfileEditor";
import { PrintPanel } from "./PrintPanel";
import { RingEditor, type DetailResponse, type DetailSize } from "./RingEditor";
import { RangeControl } from "./ControlPrimitives";
import { StepPanel, type RimMode, type ShapeTool } from "./StepPanel";
import { STUDIO_STEPS, StudioHeader, type StudioStep } from "./StudioHeader";
import { GestureMode } from "./GestureMode";
import {
  VaseViewport,
  BODY_PROFILE_MAX_CAMERA_ELEVATION,
  type CameraView,
  type GestureOrbitRequest,
  type SurfaceRegion,
  type ViewPreset,
} from "./VaseViewport";

const stepCopy: Record<Exclude<StudioStep, "shape">, [string, string]> = {
  base: [
    "Set a dependable starting form",
    "Wheel stays round and direct. Freeform adds Round, Oval, and printable Square starting sections.",
  ],
  transform: [
    "Transform without losing editability",
    "Twist, lean, and taper are evaluated parametrically over height and remain fully undoable.",
  ],
  surface: [
    "Build detail into the mesh",
    "Geometry styles and patterns are regenerated in the printable model and included in STL export.",
  ],
  finish: [
    "Finish the printable object",
    "Rim and base profiles stay connected while material, solid color, and gradients remain visual finish metadata.",
  ],
  review: [
    "Inspect every angle",
    "The camera rotates automatically; dimensions and the current print status remain live.",
  ],
};

type OrbitSource = "button" | "space" | "auto";

export function StudioEditor() {
  const {
    present: design,
    past,
    future,
    validation,
    selectedRing,
    selectedSector,
    falloff,
    angularFalloff,
    isInitialized,
    loadNotice,
    dispatch,
    selectRing,
    selectSector,
    setFalloff,
    setAngularFalloff,
    saveLocally,
    loadLocally,
  } = useEditorStore();
  const adapter = useMemo(
    () => createEditorInputAdapter({ dispatch }),
    [dispatch],
  );
  const [saved, setSaved] = useState(false);
  const [activeStep, setActiveStep] = useState<StudioStep>("base");
  const [shapeTool, setShapeTool] = useState<ShapeTool>("profile");
  const [rimMode, setRimMode] = useState<RimMode>("move");
  const [linkRimProportions, setLinkRimProportions] = useState(true);
  const [profileSide, setProfileSide] = useState<BodyProfileSide>("shared");
  const [orbitSource, setOrbitSource] = useState<OrbitSource | null>(null);
  const orbitSourceRef = useRef<OrbitSource | null>(null);
  const editingToolBeforeOrbit = useRef<ShapeTool>("profile");
  const [cameraView, setCameraView] = useState<CameraView>({
    azimuth: Math.PI / 2,
    elevation: 0.07,
    zoom: 174,
  });
  const [profileAzimuth, setProfileAzimuth] = useState(Math.PI / 2);
  const [viewRequest, setViewRequest] = useState<{
    preset: ViewPreset;
    nonce: number;
  }>({ preset: "front", nonce: 0 });
  const [detailSize, setDetailSize] = useState<DetailSize>("medium");
  const [detailResponse, setDetailResponse] =
    useState<DetailResponse>("normal");
  const [previewCommand, setPreviewCommand] = useState<DesignCommand | null>(
    null,
  );
  const [selectedProfilePointId, setSelectedProfilePointId] = useState<
    string | null
  >("profile-middle");
  const [selectedRimPointId, setSelectedRimPointId] = useState<string | null>(
    null,
  );
  const [gestureHoveredHandle, setGestureHoveredHandle] = useState<
    string | null
  >(null);
  const [gestureOrbitActive, setGestureOrbitActive] = useState(false);
  const [gestureOrbitRequest, setGestureOrbitRequest] =
    useState<GestureOrbitRequest>({
      deltaAzimuth: 0,
      deltaElevation: 0,
      nonce: 0,
    });

  useEffect(() => {
    loadLocally();
  }, [loadLocally]);

  const activeProfile =
    design.profileSymmetry === "independent"
      ? design.angularBodyProfiles[0].profile
      : design.bodyProfile;
  const effectiveSelectedProfilePointId = activeProfile.some(
    (point) => point.id === selectedProfilePointId,
  )
    ? selectedProfilePointId
    : (activeProfile[Math.floor(activeProfile.length / 2)]?.id ?? null);
  const effectiveSelectedRimPointId = design.rim.sculptPoints.some(
    (point) => point.id === selectedRimPointId,
  )
    ? selectedRimPointId
    : null;
  const selectedRimPoint = design.rim.sculptPoints.find(
    (point) => point.id === effectiveSelectedRimPointId,
  );

  const previewDesign = useMemo(
    () =>
      previewCommand ? applyDesignCommand(design, previewCommand) : design,
    [design, previewCommand],
  );

  const interactionController = useMemo(
    () =>
      createInteractionController({
        preview: setPreviewCommand,
        commit: (command) => {
          setPreviewCommand(null);
          adapter.emit(command);
        },
      }),
    [adapter],
  );
  const viewportBridge = useMemo(() => new ViewportInteractionBridge(), []);

  const commitCommand = useCallback(
    (command: EditorCommand) => {
      interactionController.cancelInteraction();
      setPreviewCommand(null);
      adapter.emit(command);
    },
    [adapter, interactionController],
  );

  const createLocalDetailCommand = useCallback(
    (region: SurfaceRegion, radialDelta: number): DesignCommand => ({
      type: "APPLY_LOCAL_OFFSET",
      ...region,
      radialDelta,
      verticalFalloff: falloff,
      angularFalloff,
      response: detailResponse,
    }),
    [angularFalloff, detailResponse, falloff],
  );

  const handleSave = () => {
    const success = saveLocally();
    setSaved(success);
    if (success) window.setTimeout(() => setSaved(false), 1800);
  };

  const handleExport = () => {
    const mesh = generateVaseMesh(design);
    const stl = meshToAsciiStl(mesh, "handformed-vase");
    const blob = new Blob([stl], { type: "model/stl" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `handformed-${Math.round(design.height / 10)}cm-${design.crossSection}.stl`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleReset = () => {
    interactionController.cancelInteraction();
    adapter.emit({ type: "RESET_DESIGN" });
    setActiveStep("base");
    setShapeTool("profile");
    setRimMode("move");
    setLinkRimProportions(true);
    editingToolBeforeOrbit.current = "profile";
    setProfileSide("shared");
    orbitSourceRef.current = null;
    setOrbitSource(null);
    setProfileAzimuth(Math.PI / 2);
    setPreviewCommand(null);
    setSelectedProfilePointId("profile-middle");
    setSelectedRimPointId(null);
  };

  const activeIndex = STUDIO_STEPS.indexOf(activeStep);
  const previousStep = activeIndex > 0 ? STUDIO_STEPS[activeIndex - 1] : null;
  const nextStep =
    activeIndex < STUDIO_STEPS.length - 1
      ? STUDIO_STEPS[activeIndex + 1]
      : null;
  const effectiveShapeTool: ShapeTool =
    design.mode === "wheel" && shapeTool === "point" ? "profile" : shapeTool;
  const effectiveRimMode: RimMode =
    design.mode === "wheel" && rimMode === "sculpt" ? "move" : rimMode;
  const effectiveLinkRimProportions =
    design.mode === "wheel" ? true : linkRimProportions;
  const viewportTool: ShapeTool = effectiveShapeTool;
  const orbitModeActive = orbitSource !== null;
  const manualOrbitActive = orbitSource === "button";
  const autoRotate = orbitSource === "auto";
  const geometryEditingActive = activeStep === "shape" && !orbitModeActive;
  const cameraControlsActive = orbitModeActive || activeStep === "review";
  const localEditing =
    geometryEditingActive &&
    design.mode === "freeform" &&
    effectiveShapeTool === "point";

  const handleSelectRegion = (region: SurfaceRegion) => {
    selectRing(region.ringIndex);
    selectSector(region.sectorIndex);
  };

  const requestView = (preset: ViewPreset) => {
    setViewRequest((current) => ({
      preset,
      nonce: current.nonce + 1,
    }));
    const azimuths: Partial<Record<ViewPreset, number>> = {
      front: Math.PI / 2,
      side: 0,
      reset: Math.atan2(4.5, 3.5),
    };
    if (azimuths[preset] !== undefined) {
      setProfileAzimuth(azimuths[preset]);
    }
  };

  const enterOrbit = useCallback(
    (source: OrbitSource) => {
      if (source === "space" && orbitSourceRef.current !== null) return;
      if (orbitSourceRef.current === null) {
        editingToolBeforeOrbit.current = effectiveShapeTool;
      }
      interactionController.cancelInteraction();
      setPreviewCommand(null);
      orbitSourceRef.current = source;
      setOrbitSource(source);
    },
    [effectiveShapeTool, interactionController],
  );

  const resumeEditing = useCallback(() => {
    orbitSourceRef.current = null;
    setOrbitSource(null);
    setShapeTool(
      design.mode === "wheel" && editingToolBeforeOrbit.current === "point"
        ? "profile"
        : editingToolBeforeOrbit.current,
    );
    setProfileAzimuth(cameraView.azimuth);
  }, [cameraView.azimuth, design.mode]);

  const frontAndEdit = () => {
    requestView("front");
    orbitSourceRef.current = null;
    setOrbitSource(null);
    setShapeTool(
      design.mode === "wheel" && editingToolBeforeOrbit.current === "point"
        ? "profile"
        : editingToolBeforeOrbit.current,
    );
    setProfileAzimuth(Math.PI / 2);
  };

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);
    const keyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) enterOrbit("space");
      } else if (event.key === "Escape" && orbitSourceRef.current !== null) {
        resumeEditing();
      }
    };
    const finishTemporaryOrbit = () => {
      if (orbitSourceRef.current === "space") resumeEditing();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") finishTemporaryOrbit();
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", finishTemporaryOrbit);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", finishTemporaryOrbit);
    };
  }, [enterOrbit, resumeEditing]);

  return (
    <main
      className="studio-app"
      data-ready={isInitialized}
      data-testid="studio-app"
    >
      {loadNotice ? (
        <div className="persistence-notice" data-testid="persistence-notice">
          {loadNotice}
        </div>
      ) : null}
      <StudioHeader
        activeStep={activeStep}
        canRedo={future.length > 0}
        canUndo={past.length > 0}
        onRedo={() => adapter.emit({ type: "REDO" })}
        onReset={handleReset}
        onSave={handleSave}
        onStepChange={(step) => {
          interactionController.cancelInteraction();
          setActiveStep(step);
        }}
        onUndo={() => adapter.emit({ type: "UNDO" })}
        saved={saved}
        gestureControl={
          <GestureMode
            activeStep={activeStep}
            createLocalDetailCommand={createLocalDetailCommand}
            design={design}
            interactionController={interactionController}
            linkRimProportions={effectiveLinkRimProportions}
            onGestureHover={setGestureHoveredHandle}
            onGestureOrbit={(deltaAzimuth, deltaElevation) =>
              setGestureOrbitRequest((current) => ({
                deltaAzimuth,
                deltaElevation,
                nonce: current.nonce + 1,
              }))
            }
            onGestureOrbitActive={setGestureOrbitActive}
            onSelectProfilePoint={setSelectedProfilePointId}
            onSelectProfileSide={setProfileSide}
            onSelectRegion={handleSelectRegion}
            onSelectRimPoint={setSelectedRimPointId}
            orbitModeActive={orbitModeActive}
            profileAzimuth={profileAzimuth}
            profileSide={profileSide}
            rimMode={effectiveRimMode}
            shapeTool={effectiveShapeTool}
            viewportBridge={viewportBridge}
          />
        }
      />
      <div className="studio-workspace">
        <StepPanel
          design={previewDesign}
          emit={commitCommand}
          onBackToEdit={() => setActiveStep("finish")}
          onExport={handleExport}
          onPreview={setPreviewCommand}
          onSave={handleSave}
          onShapeToolChange={(tool) => {
            if (orbitSourceRef.current !== null) return;
            interactionController.cancelInteraction();
            editingToolBeforeOrbit.current = tool;
            setShapeTool(tool);
          }}
          rimMode={effectiveRimMode}
          onRimModeChange={(mode) => {
            interactionController.cancelInteraction();
            setRimMode(mode);
          }}
          linkRimProportions={effectiveLinkRimProportions}
          onLinkRimProportionsChange={(linked) => {
            interactionController.cancelInteraction();
            setLinkRimProportions(linked);
          }}
          onProfileSideChange={(side) => {
            interactionController.cancelInteraction();
            setProfileSide(side);
          }}
          profileAzimuth={profileAzimuth}
          profileSide={profileSide}
          shapeTool={effectiveShapeTool}
          step={activeStep}
          validation={validation}
        />
        <section className="studio-center" aria-label="3D vase editor">
          <VaseViewport
            design={previewDesign}
            localEditing={localEditing}
            autoRotate={autoRotate}
            orbitActive={cameraControlsActive && !gestureOrbitActive}
            orbitButtonActive={manualOrbitActive}
            orbitModeActive={orbitModeActive}
            canResumeEditing={activeStep !== "review"}
            geometryEditingActive={geometryEditingActive}
            cameraView={cameraView}
            onCameraViewChange={setCameraView}
            onEditThisView={resumeEditing}
            onFrontAndEdit={frontAndEdit}
            onAutoRotateChange={(active) =>
              active ? enterOrbit("auto") : resumeEditing()
            }
            onOrbitChange={(active) => {
              if (active) enterOrbit("button");
              else resumeEditing();
            }}
            onView={requestView}
            createLocalDetailCommand={createLocalDetailCommand}
            gestureHoveredHandle={gestureHoveredHandle}
            gestureOrbitRequest={gestureOrbitRequest}
            interactionController={interactionController}
            onSelectRegion={handleSelectRegion}
            onSelectRing={selectRing}
            onCommit={commitCommand}
            rimMode={effectiveRimMode}
            linkRimProportions={effectiveLinkRimProportions}
            selectedRimPointId={effectiveSelectedRimPointId}
            onSelectRimPoint={setSelectedRimPointId}
            onSelectProfilePoint={setSelectedProfilePointId}
            onSelectProfileSide={setProfileSide}
            profileSide={profileSide}
            profileAzimuth={profileAzimuth}
            reviewMode={activeStep === "review"}
            selectedProfilePointId={effectiveSelectedProfilePointId}
            selectedRing={selectedRing}
            selectedSector={selectedSector}
            shapeTool={viewportTool}
            viewRequest={viewRequest}
            viewportBridge={viewportBridge}
          />
          <div className="studio-bottom">
            {activeStep === "shape" && effectiveShapeTool === "profile" ? (
              <BodyProfileEditor
                cameraAzimuth={profileAzimuth}
                design={previewDesign}
                disabled={
                  !geometryEditingActive ||
                  Math.abs(cameraView.elevation) >=
                    BODY_PROFILE_MAX_CAMERA_ELEVATION
                }
                emit={commitCommand}
                profileSide={profileSide}
                onSelectPoint={setSelectedProfilePointId}
                selectedPointId={effectiveSelectedProfilePointId}
              />
            ) : activeStep === "shape" && effectiveShapeTool === "point" ? (
              <RingEditor
                angularFalloff={angularFalloff}
                detailSize={detailSize}
                design={previewDesign}
                emit={commitCommand}
                falloff={falloff}
                onDetailSizeChange={(size) => {
                  setDetailSize(size);
                  const amount = { small: 0.25, medium: 0.45, large: 0.78 }[
                    size
                  ];
                  setFalloff(amount);
                  setAngularFalloff(amount);
                }}
                onResponseChange={setDetailResponse}
                onAngularFalloffChange={setAngularFalloff}
                onFalloffChange={setFalloff}
                selectedRing={selectedRing}
                selectedSector={selectedSector}
                response={detailResponse}
              />
            ) : activeStep === "shape" ? (
              <section
                className="ring-editor rim-sculpt-editor"
                aria-label="Rim Sculpt controls"
                data-testid="rim-sculpt-editor"
              >
                <div className="ring-editor-copy">
                  <p className="ring-eyebrow">
                    Rim Sculpt ·{" "}
                    {effectiveRimMode[0].toUpperCase() +
                      effectiveRimMode.slice(1)}
                  </p>
                  <h2>Work directly on the opening</h2>
                  <p>
                    {effectiveRimMode === "move"
                      ? "Drag the center dot to bend the vase toward this view."
                      : effectiveRimMode === "tilt"
                        ? "Drag the orange orientation handle to set the rim plane."
                        : effectiveRimMode === "resize"
                          ? `Drag a square handle to ${effectiveLinkRimProportions ? "scale the opening uniformly" : "change width or depth independently"}.`
                          : "Choose a rim point and pull it in 3D; nearby rim and neck regions follow smoothly."}
                  </p>
                </div>
                <div className="rim-editor-readout" aria-live="polite">
                  <span>
                    Influence ·{" "}
                    {design.rim.influence === "upperBody"
                      ? "Upper Body"
                      : design.rim.influence === "wholeBody"
                        ? "Whole Body"
                        : "Neck"}
                  </span>
                  <strong>
                    {effectiveRimMode === "tilt"
                      ? `${Math.hypot(design.rim.tilt.x, design.rim.tilt.z).toFixed(1)}°`
                      : effectiveRimMode === "resize"
                        ? `${Math.round(design.rim.scale.x * 100)}% × ${Math.round(design.rim.scale.z * 100)}%`
                        : effectiveRimMode === "sculpt"
                          ? selectedRimPoint
                            ? `${Math.hypot(selectedRimPoint.offset.x, selectedRimPoint.offset.y, selectedRimPoint.offset.z).toFixed(1)} mm`
                            : "Choose a point"
                          : `${Math.hypot(design.rim.offset.x, design.rim.offset.y, design.rim.offset.z).toFixed(1)} mm`}
                  </strong>
                </div>
                {effectiveRimMode === "sculpt" ? (
                  <div className="rim-point-controls">
                    {selectedRimPoint ? (
                      <>
                        <RangeControl
                          label="Angular falloff"
                          max={Math.PI}
                          min={0.12}
                          onChange={(angularFalloff) =>
                            commitCommand({
                              type: "MOVE_RIM_SCULPT_POINT",
                              pointId: selectedRimPoint.id,
                              angularFalloff,
                            })
                          }
                          step={0.05}
                          formatValue={(value) =>
                            `${Math.round((value * 180) / Math.PI)}°`
                          }
                          value={selectedRimPoint.angularFalloff}
                        />
                        <RangeControl
                          label="Vertical falloff"
                          max={1}
                          min={0.08}
                          onChange={(verticalFalloff) =>
                            commitCommand({
                              type: "MOVE_RIM_SCULPT_POINT",
                              pointId: selectedRimPoint.id,
                              verticalFalloff,
                            })
                          }
                          step={0.04}
                          formatValue={(value) => `${Math.round(value * 100)}%`}
                          value={selectedRimPoint.verticalFalloff}
                        />
                        <button
                          onClick={() => {
                            commitCommand({
                              type: "DELETE_RIM_SCULPT_POINT",
                              pointId: selectedRimPoint.id,
                            });
                            setSelectedRimPointId(null);
                          }}
                          type="button"
                        >
                          Delete Selected Point
                        </button>
                      </>
                    ) : (
                      <p>
                        Choose one of the rim markers to add a sculpt point.
                      </p>
                    )}
                  </div>
                ) : null}
              </section>
            ) : (
              <section className="step-footer-copy">
                <p>
                  {activeStep === "review"
                    ? "360° review"
                    : `Step ${activeIndex + 1} of 6`}
                </p>
                <h2>{stepCopy[activeStep][0]}</h2>
                <span>{stepCopy[activeStep][1]}</span>
              </section>
            )}
            <nav className="step-navigation" aria-label="Step navigation">
              <button
                disabled={!previousStep}
                onClick={() => previousStep && setActiveStep(previousStep)}
                type="button"
              >
                ← Back
              </button>
              {nextStep ? (
                <button
                  className="next"
                  data-testid="next-step"
                  onClick={() => setActiveStep(nextStep)}
                  type="button"
                >
                  Next: {nextStep} →
                </button>
              ) : (
                <button onClick={() => setActiveStep("finish")} type="button">
                  Back to Edit
                </button>
              )}
            </nav>
          </div>
        </section>
        <PrintPanel
          design={design}
          emit={adapter.emit}
          onExport={handleExport}
          validation={validation}
        />
      </div>
    </main>
  );
}

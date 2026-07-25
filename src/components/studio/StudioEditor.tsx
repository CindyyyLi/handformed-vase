"use client";

import { meshToAsciiStl } from "@/export/stl";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { createEditorInputAdapter } from "@/input/editor-input";
import { useEditorStore } from "@/store/editor-store";
import {
  applyDesignCommand,
  type DesignCommand,
  type EditorCommand,
} from "@/editor/commands";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BodyProfileEditor } from "./BodyProfileEditor";
import { PrintPanel } from "./PrintPanel";
import { RingEditor } from "./RingEditor";
import { StepPanel, type ShapeTool } from "./StepPanel";
import { STUDIO_STEPS, StudioHeader, type StudioStep } from "./StudioHeader";
import { VaseViewport, type SurfaceRegion } from "./VaseViewport";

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
    "Rim and base profiles stay connected while translucent PLA color controls only the visual finish.",
  ],
  review: [
    "Inspect every angle",
    "The camera rotates automatically; dimensions and the current print status remain live.",
  ],
};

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
  const [previewCommand, setPreviewCommand] = useState<DesignCommand | null>(
    null,
  );
  const [selectedProfilePointId, setSelectedProfilePointId] = useState<
    string | null
  >("profile-middle");

  useEffect(() => {
    loadLocally();
  }, [loadLocally]);

  const effectiveSelectedProfilePointId = design.bodyProfile.some(
    (point) => point.id === selectedProfilePointId,
  )
    ? selectedProfilePointId
    : (design.bodyProfile[Math.floor(design.bodyProfile.length / 2)]?.id ??
      null);

  const previewDesign = useMemo(
    () =>
      previewCommand ? applyDesignCommand(design, previewCommand) : design,
    [design, previewCommand],
  );

  const commitCommand = useCallback(
    (command: EditorCommand) => {
      setPreviewCommand(null);
      adapter.emit(command);
    },
    [adapter],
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
    adapter.emit({ type: "RESET_DESIGN" });
    setActiveStep("base");
    setShapeTool("profile");
    setPreviewCommand(null);
    setSelectedProfilePointId("profile-middle");
  };

  const activeIndex = STUDIO_STEPS.indexOf(activeStep);
  const previousStep = activeIndex > 0 ? STUDIO_STEPS[activeIndex - 1] : null;
  const nextStep =
    activeIndex < STUDIO_STEPS.length - 1
      ? STUDIO_STEPS[activeIndex + 1]
      : null;
  const effectiveShapeTool: ShapeTool =
    design.mode === "wheel" && shapeTool === "point" ? "profile" : shapeTool;
  const viewportTool: ShapeTool =
    activeStep === "shape" ? effectiveShapeTool : "orbit";
  const localEditing =
    activeStep === "shape" &&
    design.mode === "freeform" &&
    effectiveShapeTool === "point";

  const handleSelectRegion = (region: SurfaceRegion) => {
    selectRing(region.ringIndex);
    selectSector(region.sectorIndex);
  };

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
        onStepChange={setActiveStep}
        onUndo={() => adapter.emit({ type: "UNDO" })}
        saved={saved}
      />
      <div className="studio-workspace">
        <StepPanel
          design={previewDesign}
          emit={commitCommand}
          onBackToEdit={() => setActiveStep("finish")}
          onExport={handleExport}
          onPreview={setPreviewCommand}
          onSave={handleSave}
          onShapeToolChange={setShapeTool}
          shapeTool={effectiveShapeTool}
          step={activeStep}
          validation={validation}
        />
        <section className="studio-center" aria-label="3D vase editor">
          <VaseViewport
            design={previewDesign}
            localEditing={localEditing}
            onApplyPoint={(region, radialDelta) =>
              adapter.emit({
                type: "APPLY_LOCAL_OFFSET",
                ...region,
                radialDelta,
                verticalFalloff: falloff,
                angularFalloff,
              })
            }
            onSelectRegion={handleSelectRegion}
            onSelectRing={selectRing}
            onCommit={commitCommand}
            onPreview={setPreviewCommand}
            onSelectProfilePoint={setSelectedProfilePointId}
            reviewMode={activeStep === "review"}
            selectedProfilePointId={effectiveSelectedProfilePointId}
            selectedRing={selectedRing}
            selectedSector={selectedSector}
            shapeTool={viewportTool}
          />
          <div className="studio-bottom">
            {activeStep === "shape" && effectiveShapeTool === "profile" ? (
              <BodyProfileEditor
                design={previewDesign}
                emit={commitCommand}
                onSelectPoint={setSelectedProfilePointId}
                selectedPointId={effectiveSelectedProfilePointId}
              />
            ) : activeStep === "shape" ? (
              <RingEditor
                angularFalloff={angularFalloff}
                design={previewDesign}
                emit={commitCommand}
                falloff={falloff}
                onAngularFalloffChange={setAngularFalloff}
                onFalloffChange={setFalloff}
                onSelectRing={selectRing}
                selectedRing={selectedRing}
                selectedSector={selectedSector}
                shapeTool={effectiveShapeTool}
              />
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

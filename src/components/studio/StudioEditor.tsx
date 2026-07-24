"use client";

import { meshToAsciiStl } from "@/export/stl";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { createEditorInputAdapter } from "@/input/editor-input";
import { useEditorStore } from "@/store/editor-store";
import { useEffect, useMemo, useState } from "react";
import { PrintPanel } from "./PrintPanel";
import { RingEditor } from "./RingEditor";
import { ShapePanel } from "./ShapePanel";
import { StudioHeader } from "./StudioHeader";
import { VaseViewport } from "./VaseViewport";

export function StudioEditor() {
  const {
    present: design,
    past,
    future,
    validation,
    selectedRing,
    falloff,
    isInitialized,
    dispatch,
    selectRing,
    setFalloff,
    saveLocally,
    loadLocally,
  } = useEditorStore();
  const adapter = useMemo(
    () => createEditorInputAdapter({ dispatch }),
    [dispatch],
  );
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    loadLocally();
  }, [loadLocally]);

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

  return (
    <main
      className="studio-app"
      data-ready={isInitialized}
      data-testid="studio-app"
    >
      <StudioHeader
        canRedo={future.length > 0}
        canUndo={past.length > 0}
        onRedo={() => adapter.emit({ type: "REDO" })}
        onReset={() => adapter.emit({ type: "RESET_DESIGN" })}
        onSave={handleSave}
        onUndo={() => adapter.emit({ type: "UNDO" })}
        saved={saved}
      />
      <div className="studio-workspace">
        <ShapePanel design={design} emit={adapter.emit} />
        <section className="studio-center" aria-label="3D vase editor">
          <VaseViewport
            design={design}
            onSelectRing={selectRing}
            selectedRing={selectedRing}
          />
          <RingEditor
            design={design}
            emit={adapter.emit}
            falloff={falloff}
            onFalloffChange={setFalloff}
            onSelectRing={selectRing}
            selectedRing={selectedRing}
          />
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

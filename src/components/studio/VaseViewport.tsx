"use client";

import {
  FILAMENT_COLORS,
  LOCAL_SECTOR_COUNT,
  type VaseDesign,
} from "@/domain/vase-design";
import { generateVaseMesh, getCrossSectionPoints } from "@/geometry/vase-mesh";
import type { DesignCommand } from "@/editor/commands";
import {
  ContactShadows,
  Grid,
  Line,
  OrbitControls,
  OrthographicCamera,
} from "@react-three/drei";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  SRGBColorSpace,
} from "three";
import type { ShapeTool } from "./StepPanel";
import { BodyProfileOverlay } from "./BodyProfileOverlay";

export interface SurfaceRegion {
  ringIndex: number;
  sectorIndex: number;
}

interface DragState extends SurfaceRegion {
  startClientX: number;
  outwardSign: number;
}

function nearestRegion(
  design: VaseDesign,
  point: { x: number; y: number; z: number },
): SurfaceRegion {
  const normalizedHeight = Math.min(1, Math.max(0, point.y / design.height));
  let ringIndex = 0;
  let ringDistance = Infinity;
  design.rings.forEach((ring, index) => {
    const distance = Math.abs(ring.normalizedHeight - normalizedHeight);
    if (distance < ringDistance) {
      ringDistance = distance;
      ringIndex = index;
    }
  });
  const angle = Math.atan2(point.z, point.x);
  const normalizedAngle =
    (((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
  const sectorIndex =
    Math.round(normalizedAngle * LOCAL_SECTOR_COUNT) % LOCAL_SECTOR_COUNT;
  return { ringIndex, sectorIndex };
}

function VaseModel({
  design,
  selectedRing,
  selectedSector,
  shapeTool,
  localEditing,
  onSelectRing,
  onSelectRegion,
  onApplyPoint,
}: {
  design: VaseDesign;
  selectedRing: number;
  selectedSector: number;
  shapeTool: ShapeTool;
  localEditing: boolean;
  onSelectRing: (ringIndex: number) => void;
  onSelectRegion: (region: SurfaceRegion) => void;
  onApplyPoint: (region: SurfaceRegion, radialDelta: number) => void;
}) {
  const meshData = useMemo(
    () => generateVaseMesh(design, { quality: "preview" }),
    [design],
  );
  const dragState = useRef<DragState | null>(null);
  const geometry = useMemo(() => {
    const next = new BufferGeometry();
    next.setAttribute(
      "position",
      new Float32BufferAttribute(meshData.positions, 3),
    );
    next.setAttribute(
      "normal",
      new Float32BufferAttribute(meshData.normals, 3),
    );
    next.setIndex(meshData.indices);
    next.computeBoundingSphere();
    return next;
  }, [meshData]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const selectedHeight = design.rings[selectedRing].normalizedHeight;
  const highlightPoints = useMemo(
    () =>
      getCrossSectionPoints(design, selectedHeight, 128).map(
        (point) => [point.x, point.y, point.z] as [number, number, number],
      ),
    [design, selectedHeight],
  );
  const regionPoint = useMemo(() => {
    const points = getCrossSectionPoints(
      design,
      selectedHeight,
      LOCAL_SECTOR_COUNT,
    );
    const point = points[selectedSector] ?? points[0];
    return [point.x, point.y, point.z] as [number, number, number];
  }, [design, selectedHeight, selectedSector]);

  const regionFromEvent = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const localPoint = (event.object as Mesh).worldToLocal(event.point.clone());
    return nearestRegion(design, localPoint);
  };

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    if (shapeTool !== "point") return;
    event.stopPropagation();
    const region = regionFromEvent(event);
    onSelectRing(region.ringIndex);
    if (localEditing) onSelectRegion(region);
  };

  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!localEditing) return;
    event.stopPropagation();
    const region = regionFromEvent(event);
    onSelectRegion(region);
  };

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (shapeTool !== "point") return;
    event.stopPropagation();
    const region = regionFromEvent(event);
    onSelectRegion(region);
    const element = event.nativeEvent.target as HTMLElement;
    const bounds = element.getBoundingClientRect();
    dragState.current = {
      ...region,
      startClientX: event.nativeEvent.clientX,
      outwardSign:
        event.nativeEvent.clientX >= bounds.left + bounds.width / 2 ? 1 : -1,
    };
    const target = event.target as unknown as {
      setPointerCapture?: (pointerId: number) => void;
    };
    target.setPointerCapture?.(event.pointerId);
  };

  const handlePointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!dragState.current) return;
    event.stopPropagation();
    const drag = dragState.current;
    dragState.current = null;
    const radialDelta = Math.max(
      -6,
      Math.min(
        6,
        (event.nativeEvent.clientX - drag.startClientX) *
          drag.outwardSign *
          0.12,
      ),
    );
    if (Math.abs(radialDelta) >= 0.25) onApplyPoint(drag, radialDelta);
  };

  return (
    <group position={[0, -design.height * 0.005, 0]} scale={0.01}>
      <mesh
        castShadow
        data-testid="vase-mesh"
        geometry={geometry}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        receiveShadow
      >
        <meshPhysicalMaterial
          attenuationColor={FILAMENT_COLORS[design.color]}
          attenuationDistance={2.4}
          clearcoat={0.22}
          clearcoatRoughness={0.55}
          color={FILAMENT_COLORS[design.color]}
          flatShading={design.geometryStyle !== "smooth"}
          ior={1.42}
          metalness={0.02}
          opacity={0.88}
          roughness={0.43}
          thickness={0.8}
          transmission={0.18}
          transparent
          onBeforeCompile={(shader) => {
            shader.vertexShader =
              `varying float vHandformedLayerY;\n${shader.vertexShader}`.replace(
                "#include <begin_vertex>",
                "#include <begin_vertex>\nvHandformedLayerY = position.y;",
              );
            shader.fragmentShader =
              `varying float vHandformedLayerY;\n${shader.fragmentShader}`.replace(
                "#include <dithering_fragment>",
                "float handformedLayer = 0.985 + 0.015 * sin(vHandformedLayerY * 5.23599);\ngl_FragColor.rgb *= handformedLayer;\n#include <dithering_fragment>",
              );
          }}
        />
      </mesh>
      {shapeTool === "point" ? (
        <Line
          color="#f4b56f"
          depthTest={false}
          lineWidth={2.6}
          points={highlightPoints}
          renderOrder={10}
        />
      ) : null}
      {localEditing ? (
        <mesh position={regionPoint} renderOrder={12}>
          <sphereGeometry args={[2.4, 16, 16]} />
          <meshBasicMaterial color="#fff1bd" depthTest={false} />
        </mesh>
      ) : null}
    </group>
  );
}

export function VaseViewport({
  design,
  selectedRing,
  selectedSector,
  shapeTool,
  localEditing,
  reviewMode,
  onSelectRing,
  onSelectRegion,
  onApplyPoint,
  selectedProfilePointId,
  onSelectProfilePoint,
  onPreview,
  onCommit,
}: {
  design: VaseDesign;
  selectedRing: number;
  selectedSector: number;
  shapeTool: ShapeTool;
  localEditing: boolean;
  reviewMode: boolean;
  onSelectRing: (ringIndex: number) => void;
  onSelectRegion: (region: SurfaceRegion) => void;
  onApplyPoint: (region: SurfaceRegion, radialDelta: number) => void;
  selectedProfilePointId: string | null;
  onSelectProfilePoint: (pointId: string | null) => void;
  onPreview: (command: DesignCommand | null) => void;
  onCommit: (command: DesignCommand) => void;
}) {
  const floor = -design.height * 0.005;
  const orbitEnabled = shapeTool === "orbit" || reviewMode;
  const instruction = reviewMode
    ? "360° preview · drag to inspect"
    : shapeTool === "point"
      ? "Hover a region · drag outward or inward"
      : shapeTool === "profile"
        ? "Pull the outline · click between points to add"
        : "Drag to orbit · scroll to zoom";

  return (
    <div
      className={`viewport-shell tool-${shapeTool}`}
      data-testid="vase-viewport"
    >
      <Canvas
        camera={{ position: [3.5, 1.4, 4.5], fov: 34, near: 0.1, far: 100 }}
        dpr={[1, 1.75]}
        gl={{ antialias: true, outputColorSpace: SRGBColorSpace }}
        shadows="basic"
      >
        <color attach="background" args={["#e7ecec"]} />
        <fog attach="fog" args={["#e7ecec", 7, 13]} />
        <hemisphereLight
          color="#ffffff"
          groundColor="#6f7a7d"
          intensity={1.85}
        />
        <directionalLight
          castShadow
          color="#f7fbff"
          intensity={3.5}
          position={[-3, 5, 4]}
          shadow-bias={-0.0001}
          shadow-mapSize-height={1024}
          shadow-mapSize-width={1024}
        />
        <directionalLight
          color="#a9d7ed"
          intensity={1.65}
          position={[4, 1, -3]}
        />
        <pointLight color="#d8cfff" intensity={0.75} position={[0, 3, 4]} />
        {shapeTool === "profile" ? (
          <OrthographicCamera
            far={100}
            makeDefault
            near={0.1}
            position={[0, 0, 4]}
            zoom={174}
          />
        ) : null}
        <VaseModel
          design={design}
          localEditing={localEditing}
          onApplyPoint={onApplyPoint}
          onSelectRegion={onSelectRegion}
          onSelectRing={onSelectRing}
          selectedRing={selectedRing}
          selectedSector={selectedSector}
          shapeTool={shapeTool}
        />
        <ContactShadows
          blur={2.8}
          far={5}
          opacity={0.24}
          position={[0, floor + 0.002, 0]}
          resolution={512}
          scale={7}
        />
        <Grid
          cellColor="#b7c1c2"
          cellSize={0.25}
          cellThickness={0.4}
          fadeDistance={6}
          fadeStrength={1.5}
          infiniteGrid
          position={[0, floor, 0]}
          sectionColor="#9da9ab"
          sectionSize={1}
          sectionThickness={0.6}
        />
        <OrbitControls
          autoRotate={reviewMode}
          autoRotateSpeed={0.7}
          enablePan={false}
          enabled={orbitEnabled}
          makeDefault
          maxDistance={8}
          maxPolarAngle={Math.PI / 2.04}
          minDistance={3}
          minPolarAngle={Math.PI / 5}
          target={[0, 0, 0]}
        />
      </Canvas>
      {shapeTool === "profile" ? (
        <BodyProfileOverlay
          design={design}
          onCommit={onCommit}
          onPreview={onPreview}
          onSelectPoint={onSelectProfilePoint}
          selectedPointId={selectedProfilePointId}
        />
      ) : null}
      <div className="viewport-badge top-left">
        <span className="h-1.5 w-1.5 rounded-full bg-[#6c9bad]" /> Live
        printable geometry
      </div>
      <div className="viewport-badge bottom-center">{instruction}</div>
      <div className="viewport-scale" aria-hidden="true">
        <span>{design.height / 10} cm</span>
        <div />
        <span>0</span>
      </div>
    </div>
  );
}

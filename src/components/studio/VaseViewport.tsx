"use client";

import type { VaseDesign } from "@/domain/vase-design";
import { generateVaseMesh, getCrossSectionPoints } from "@/geometry/vase-mesh";
import { Line, OrbitControls, ContactShadows, Grid } from "@react-three/drei";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  SRGBColorSpace,
} from "three";

function VaseModel({
  design,
  selectedRing,
  onSelectRing,
}: {
  design: VaseDesign;
  selectedRing: number;
  onSelectRing: (ringIndex: number) => void;
}) {
  const meshData = useMemo(() => generateVaseMesh(design), [design]);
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

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    const localPoint = (event.object as Mesh).worldToLocal(event.point.clone());
    const normalizedHeight = Math.min(
      1,
      Math.max(0, localPoint.y / design.height),
    );
    let nearest = 0;
    let distance = Infinity;
    design.rings.forEach((ring, index) => {
      const nextDistance = Math.abs(ring.normalizedHeight - normalizedHeight);
      if (nextDistance < distance) {
        distance = nextDistance;
        nearest = index;
      }
    });
    onSelectRing(nearest);
  };

  return (
    <group position={[0, -design.height * 0.005, 0]} scale={0.01}>
      <mesh
        castShadow
        data-testid="vase-mesh"
        geometry={geometry}
        onClick={handleClick}
        receiveShadow
      >
        <meshStandardMaterial
          color={new Color(design.color)}
          metalness={0}
          roughness={design.material === "glazedCeramic" ? 0.28 : 0.76}
        />
      </mesh>
      <Line
        color="#f6d2a8"
        depthTest={false}
        lineWidth={2.2}
        points={highlightPoints}
        renderOrder={10}
      />
    </group>
  );
}

export function VaseViewport({
  design,
  selectedRing,
  onSelectRing,
}: {
  design: VaseDesign;
  selectedRing: number;
  onSelectRing: (ringIndex: number) => void;
}) {
  const floor = -design.height * 0.005;

  return (
    <div className="viewport-shell" data-testid="vase-viewport">
      <Canvas
        camera={{ position: [3.5, 1.4, 4.5], fov: 34, near: 0.1, far: 100 }}
        dpr={[1, 1.75]}
        gl={{ antialias: true, outputColorSpace: SRGBColorSpace }}
        shadows
      >
        <color attach="background" args={["#ebe8df"]} />
        <fog attach="fog" args={["#ebe8df", 7, 13]} />
        <hemisphereLight
          color="#fffaf0"
          groundColor="#77746d"
          intensity={1.7}
        />
        <directionalLight
          castShadow
          color="#fff6e7"
          intensity={3.3}
          position={[-3, 5, 4]}
          shadow-bias={-0.0001}
          shadow-mapSize-height={1024}
          shadow-mapSize-width={1024}
        />
        <directionalLight
          color="#c7d4d0"
          intensity={1.2}
          position={[4, 1, -3]}
        />
        <VaseModel
          design={design}
          onSelectRing={onSelectRing}
          selectedRing={selectedRing}
        />
        <ContactShadows
          blur={2.4}
          far={5}
          opacity={0.35}
          position={[0, floor + 0.002, 0]}
          resolution={512}
          scale={7}
        />
        <Grid
          cellColor="#b9b5aa"
          cellSize={0.25}
          cellThickness={0.45}
          fadeDistance={6}
          fadeStrength={1.5}
          infiniteGrid
          position={[0, floor, 0]}
          sectionColor="#aaa69b"
          sectionSize={1}
          sectionThickness={0.65}
        />
        <OrbitControls
          enablePan={false}
          makeDefault
          maxDistance={8}
          maxPolarAngle={Math.PI / 2.04}
          minDistance={3}
          minPolarAngle={Math.PI / 5}
          target={[0, 0, 0]}
        />
      </Canvas>
      <div className="viewport-badge top-left">
        <span className="h-1.5 w-1.5 rounded-full bg-[#6b8b76]" /> Live geometry
      </div>
      <div className="viewport-badge bottom-center">
        Click the vase to choose a height <span>·</span> Drag to orbit
      </div>
      <div className="viewport-scale" aria-hidden="true">
        <span>{design.height / 10} cm</span>
        <div />
        <span>0</span>
      </div>
    </div>
  );
}

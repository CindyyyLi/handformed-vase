"use client";

import { createDefaultVaseDesign } from "@/domain/default-vase";
import {
  createAngularBodyProfiles,
  migrateSideProfilesToAngularField,
} from "@/domain/angular-profile";
import type { BodyProfilePoint, VaseDesign } from "@/domain/vase-design";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { LANDING_MORPH_COLORS } from "@/render/landing-morph-colors";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshPhysicalMaterial,
  SRGBColorSpace,
} from "three";

const FORM_SECONDS = 3.5;

function profile(scales: number[]): BodyProfilePoint[] {
  return scales.map((scale, index) => ({
    id: `landing-${index}`,
    normalizedHeight: index / (scales.length - 1),
    scale,
  }));
}

function preset(
  changes: Partial<VaseDesign> & {
    bodyProfile: BodyProfilePoint[];
  },
  independentProfiles?: {
    left: BodyProfilePoint[];
    right: BodyProfilePoint[];
  },
): VaseDesign {
  const base = createDefaultVaseDesign();
  const bodyProfile = changes.bodyProfile;
  return {
    ...base,
    mode: "freeform",
    ...changes,
    bodyProfile,
    angularBodyProfiles: independentProfiles
      ? migrateSideProfilesToAngularField(
          bodyProfile,
          independentProfiles.left,
          independentProfiles.right,
        )
      : createAngularBodyProfiles(bodyProfile),
  };
}

const LANDING_PRESETS: VaseDesign[] = [
  preset({
    height: 245,
    maxWidth: 70,
    bodyProfile: profile([31, 35, 32, 29, 27]),
  }),
  preset({
    height: 180,
    maxWidth: 138,
    bodyProfile: profile([48, 65, 70, 58, 39]),
  }),
  preset(
    {
      height: 215,
      maxWidth: 128,
      profileSymmetry: "independent",
      bodyProfile: profile([48, 50, 50, 48, 43]),
      lean: { amount: 9, direction: 0 },
    },
    {
      left: profile([46, 66, 50, 61, 39]),
      right: profile([50, 43, 68, 44, 47]),
    },
  ),
  preset({
    height: 205,
    maxWidth: 116,
    crossSection: "square",
    cornerRadius: 7,
    bodyProfile: profile([48, 57, 54, 58, 44]),
  }),
  preset({
    height: 225,
    maxWidth: 112,
    crossSection: "oval",
    bodyProfile: profile([46, 56, 43, 61, 42]),
    twist: { amount: 110, influence: "whole" },
    surface: {
      pattern: "waves",
      frequency: 7,
      depth: 1.3,
      direction: "spiral",
      intensity: "defined",
    },
  }),
];

function MorphingVase({ reducedMotion }: { reducedMotion: boolean }) {
  const mesh = useRef<Mesh>(null);
  const material = useRef<MeshPhysicalMaterial>(null);
  const mixedColor = useRef(new Color());
  const visible = useRef(true);
  const { invalidate } = useThree();
  const meshes = useMemo(
    () =>
      LANDING_PRESETS.map((design) =>
        generateVaseMesh(design, {
          quality: "preview",
          radialSegments: 64,
          heightSegments: 56,
        }),
      ),
    [],
  );
  const colors = useMemo(
    () => LANDING_MORPH_COLORS.map(({ rgb }) => new Color(...rgb)),
    [],
  );
  const geometry = useMemo(() => {
    const next = new BufferGeometry();
    next.setAttribute(
      "position",
      new Float32BufferAttribute(meshes[0].positions, 3),
    );
    next.setAttribute(
      "normal",
      new Float32BufferAttribute(meshes[0].normals, 3),
    );
    next.setIndex(meshes[0].indices);
    return next;
  }, [meshes]);

  useEffect(() => {
    const updateVisibility = () => {
      visible.current = !document.hidden;
      if (visible.current) invalidate();
    };
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      document.removeEventListener("visibilitychange", updateVisibility);
      geometry.dispose();
    };
  }, [geometry, invalidate]);

  useFrame(({ clock }) => {
    if (!mesh.current || !material.current || !visible.current || reducedMotion)
      return;
    const elapsed = clock.getElapsedTime() / FORM_SECONDS;
    const currentIndex = Math.floor(elapsed) % meshes.length;
    const nextIndex = (currentIndex + 1) % meshes.length;
    const raw = elapsed - Math.floor(elapsed);
    const amount = raw * raw * (3 - 2 * raw);
    const positions = geometry.getAttribute("position") as BufferAttribute;
    const normals = geometry.getAttribute("normal") as BufferAttribute;
    const from = meshes[currentIndex];
    const to = meshes[nextIndex];
    for (let index = 0; index < from.positions.length; index += 1) {
      positions.array[index] =
        from.positions[index] +
        (to.positions[index] - from.positions[index]) * amount;
      normals.array[index] =
        from.normals[index] +
        (to.normals[index] - from.normals[index]) * amount;
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
    mixedColor.current
      .copy(colors[currentIndex])
      .lerp(colors[nextIndex], amount);
    material.current.color.copy(mixedColor.current);
    material.current.attenuationColor.copy(mixedColor.current);
    mesh.current.rotation.y = elapsed * 0.24;
    invalidate();
  });

  return (
    <mesh geometry={geometry} position={[0, -1.08, 0]} ref={mesh} scale={0.009}>
      <meshPhysicalMaterial
        attenuationColor="#a8d6e5"
        attenuationDistance={1.8}
        clearcoat={0.55}
        clearcoatRoughness={0.25}
        color="#a8d6e5"
        ior={1.42}
        opacity={0.82}
        roughness={0.27}
        thickness={1.2}
        transmission={0.32}
        transparent
        ref={material}
      />
    </mesh>
  );
}

export function LandingVaseMorph() {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return (
    <div
      className="landing-morph"
      data-motion={reducedMotion ? "reduced" : "full"}
      data-testid="landing-vase-morph"
    >
      <Canvas
        camera={{ position: [3.5, 1.1, 5.3], fov: 33 }}
        dpr={[1, 1.5]}
        frameloop="demand"
        gl={{ antialias: true, outputColorSpace: SRGBColorSpace }}
      >
        <ambientLight intensity={1.5} />
        <directionalLight color="#ffffff" intensity={4} position={[-3, 5, 4]} />
        <pointLight color="#8fcce1" intensity={2.2} position={[4, 1, 3]} />
        <pointLight color="#c7b6ee" intensity={1.3} position={[-3, 2, -2]} />
        <MorphingVase reducedMotion={reducedMotion} />
      </Canvas>
    </div>
  );
}

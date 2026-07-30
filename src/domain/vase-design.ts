import { z } from "zod";
import {
  ANGULAR_BODY_PROFILE_COUNT,
  createAngularBodyProfiles,
  migrateSideProfilesToAngularField,
} from "./angular-profile";

export const SCHEMA_VERSION = 7 as const;
export const LOCAL_SECTOR_COUNT = 16;
export const BODY_PROFILE_MIN_POINTS = 2;
export const BODY_PROFILE_MAX_POINTS = 16;
export const CUSTOM_CROSS_SECTION_MIN_POINTS = 5;
export const CUSTOM_CROSS_SECTION_MAX_POINTS = 16;

export const FILAMENT_COLORS = {
  frostClear: "#dce8ea",
  white: "#f5f3eb",
  black: "#171b1d",
  iceBlue: "#8dc7df",
  smoke: "#69747c",
  lavender: "#b6a3cf",
  sage: "#9db49f",
  amber: "#d89a4e",
  neonLime: "#a9e34b",
} as const;

export const MATERIAL_LABELS = {
  translucentPLA: "Translucent PLA",
  mattePLA: "Matte PLA",
  silkPLA: "Silk PLA",
} as const;

export const GRADIENT_LABELS = {
  none: "Solid color",
  iceLavender: "Ice Blue → Lavender",
  amberRose: "Amber → Rose",
  limeBlue: "Lime → Blue",
  smokeClear: "Smoke → Clear",
  rainbow: "Rainbow",
} as const;

const stableIdSchema = z.string().min(1).max(48);

export const bodyProfilePointSchema = z.object({
  id: stableIdSchema,
  normalizedHeight: z.number().finite().min(0).max(1),
  scale: z.number().finite().min(8).max(125),
});

export const angularBodyProfileSchema = z.object({
  angle: z
    .number()
    .finite()
    .min(0)
    .max(Math.PI * 2),
  profile: z
    .array(bodyProfilePointSchema)
    .min(BODY_PROFILE_MIN_POINTS)
    .max(BODY_PROFILE_MAX_POINTS),
});

export const customCrossSectionPointSchema = z.object({
  id: stableIdSchema,
  angle: z
    .number()
    .finite()
    .min(0)
    .max(Math.PI * 2),
  radiusScale: z.number().finite().min(0.35).max(1.6),
});

export const localOffsetSchema = z.object({
  angle: z
    .number()
    .finite()
    .min(0)
    .max(Math.PI * 2),
  radialOffset: z.number().finite().min(-12).max(12),
});

export const rimSculptPointSchema = z.object({
  id: stableIdSchema,
  angle: z
    .number()
    .finite()
    .min(0)
    .max(Math.PI * 2),
  offset: z.object({
    x: z.number().finite().min(-24).max(24),
    y: z.number().finite().min(-24).max(24),
    z: z.number().finite().min(-24).max(24),
  }),
  angularFalloff: z.number().finite().min(0.12).max(Math.PI),
  verticalFalloff: z.number().finite().min(0.08).max(1),
});

export const rimTransformSchema = z.object({
  version: z.literal(1),
  offset: z.object({
    x: z.number().finite().min(-65).max(65),
    y: z.number().finite().min(-35).max(35),
    z: z.number().finite().min(-65).max(65),
  }),
  tilt: z.object({
    x: z.number().finite().min(-42).max(42),
    z: z.number().finite().min(-42).max(42),
  }),
  scale: z.object({
    x: z.number().finite().min(0.4).max(1.8),
    z: z.number().finite().min(0.4).max(1.8),
  }),
  influence: z.enum(["neck", "upperBody", "wholeBody"]),
  sculptPoints: z.array(rimSculptPointSchema).max(LOCAL_SECTOR_COUNT),
  compatibility: z.enum(["none", "legacyLean"]),
});

export const baseTransformSchema = z.object({
  version: z.literal(1),
  scale: z.object({
    x: z.number().finite().min(0.55).max(1.6),
    z: z.number().finite().min(0.55).max(1.6),
  }),
  rotation: z.number().finite().min(-180).max(180),
});

export const vaseRingSchema = z.object({
  normalizedHeight: z.number().finite().min(0).max(1),
  radiusX: z.number().finite().positive(),
  radiusY: z.number().finite().positive(),
  centerX: z.number().finite(),
  centerY: z.number().finite(),
  rotation: z.number().finite(),
  localOffsets: z.array(localOffsetSchema).length(LOCAL_SECTOR_COUNT),
});

const phaseFiveDesignSchema = z
  .object({
    schemaVersion: z.literal(5),
    mode: z.enum(["wheel", "freeform"]),
    height: z.number().finite().min(80).max(300),
    maxWidth: z.number().finite().min(30).max(300),
    wallThickness: z.number().finite().min(0.8).max(12),
    baseThickness: z.number().finite().min(1).max(20),
    crossSection: z.enum(["round", "oval", "square", "custom"]),
    cornerRadius: z.number().finite().min(3).max(24),
    bodyProfile: z
      .array(bodyProfilePointSchema)
      .min(BODY_PROFILE_MIN_POINTS)
      .max(BODY_PROFILE_MAX_POINTS),
    profileSymmetry: z.enum(["symmetric", "independent"]),
    angularBodyProfiles: z
      .array(angularBodyProfileSchema)
      .length(ANGULAR_BODY_PROFILE_COUNT),
    customCrossSection: z
      .array(customCrossSectionPointSchema)
      .min(CUSTOM_CROSS_SECTION_MIN_POINTS)
      .max(CUSTOM_CROSS_SECTION_MAX_POINTS),
    // Phase 2's ring lattice remains the source for optional ring-local
    // Freeform detail. It is no longer the body-silhouette editing model.
    rings: z.array(vaseRingSchema).min(3).max(64),
    twist: z.object({
      amount: z.number().finite().min(-180).max(180),
      influence: z.enum(["whole", "top", "middle"]),
    }),
    lean: z.object({
      amount: z.number().finite().min(0).max(45),
      direction: z.number().finite().min(-180).max(180),
    }),
    taper: z.object({
      amount: z.number().finite().min(-0.45).max(0.45),
    }),
    geometryStyle: z.enum(["smooth", "faceted", "lowPoly"]),
    surface: z.object({
      pattern: z.enum(["none", "wideRibs", "fineRibs", "waves"]),
      frequency: z.number().int().min(2).max(32),
      depth: z.number().finite().min(0).max(4),
      direction: z.enum(["vertical", "horizontal", "spiral"]),
      intensity: z.enum(["subtle", "defined", "bold"]),
    }),
    rimStyle: z.enum(["straight", "flared", "wavy", "folded"]),
    baseStyle: z.enum(["flat", "rounded", "footed"]),
    color: z.enum([
      "frostClear",
      "white",
      "black",
      "iceBlue",
      "smoke",
      "lavender",
      "sage",
      "amber",
      "neonLime",
    ]),
    material: z.enum(["translucentPLA", "mattePLA", "silkPLA"]),
    gradient: z.enum([
      "none",
      "iceLavender",
      "amberRose",
      "limeBlue",
      "smokeClear",
      "rainbow",
    ]),
  })
  .superRefine((design, context) => {
    for (let index = 1; index < design.rings.length; index += 1) {
      if (
        design.rings[index].normalizedHeight <=
        design.rings[index - 1].normalizedHeight
      ) {
        context.addIssue({
          code: "custom",
          path: ["rings", index, "normalizedHeight"],
          message: "Rings must be ordered from bottom to top.",
        });
      }
    }

    if (design.rings[0].normalizedHeight !== 0) {
      context.addIssue({
        code: "custom",
        path: ["rings", 0, "normalizedHeight"],
        message: "The first ring must be at the base.",
      });
    }

    if (design.rings.at(-1)?.normalizedHeight !== 1) {
      context.addIssue({
        code: "custom",
        path: ["rings", design.rings.length - 1, "normalizedHeight"],
        message: "The last ring must be at the rim.",
      });
    }

    const validateProfile = (
      profile: BodyProfilePoint[],
      path: Array<string | number>,
    ) => {
      const profileIds = new Set<string>();
      profile.forEach((point, index) => {
        if (profileIds.has(point.id)) {
          context.addIssue({
            code: "custom",
            path: [...path, index, "id"],
            message: "Body Profile point IDs must be unique on each side.",
          });
        }
        profileIds.add(point.id);
        if (
          index > 0 &&
          point.normalizedHeight <= profile[index - 1].normalizedHeight
        ) {
          context.addIssue({
            code: "custom",
            path: [...path, index, "normalizedHeight"],
            message: "Body Profile points must be ordered from bottom to top.",
          });
        }
      });
      if (profile[0].normalizedHeight !== 0) {
        context.addIssue({
          code: "custom",
          path: [...path, 0, "normalizedHeight"],
          message: "The Body Profile must begin at the base.",
        });
      }
      if (profile.at(-1)?.normalizedHeight !== 1) {
        context.addIssue({
          code: "custom",
          path: [...path, profile.length - 1],
          message: "The Body Profile must end at the rim.",
        });
      }
    };
    validateProfile(design.bodyProfile, ["bodyProfile"]);
    design.angularBodyProfiles.forEach((angularProfile, index) => {
      validateProfile(angularProfile.profile, [
        "angularBodyProfiles",
        index,
        "profile",
      ]);
      const expectedAngle = (index / ANGULAR_BODY_PROFILE_COUNT) * Math.PI * 2;
      if (Math.abs(angularProfile.angle - expectedAngle) > 0.000001) {
        context.addIssue({
          code: "custom",
          path: ["angularBodyProfiles", index, "angle"],
          message: "Angular Body Profiles must use the fixed periodic lattice.",
        });
      }
      const reference = design.angularBodyProfiles[0]?.profile ?? [];
      if (
        angularProfile.profile.length !== reference.length ||
        angularProfile.profile.some(
          (point, pointIndex) =>
            point.id !== reference[pointIndex]?.id ||
            point.normalizedHeight !== reference[pointIndex]?.normalizedHeight,
        )
      ) {
        context.addIssue({
          code: "custom",
          path: ["angularBodyProfiles", index, "profile"],
          message:
            "Angular Body Profiles must share the same vertical control lattice.",
        });
      }
    });

    const sectionIds = new Set<string>();
    design.customCrossSection.forEach((point, index) => {
      if (sectionIds.has(point.id)) {
        context.addIssue({
          code: "custom",
          path: ["customCrossSection", index, "id"],
          message: "Cross Section point IDs must be unique.",
        });
      }
      sectionIds.add(point.id);
      if (
        index > 0 &&
        point.angle <= design.customCrossSection[index - 1].angle
      ) {
        context.addIssue({
          code: "custom",
          path: ["customCrossSection", index, "angle"],
          message: "Cross Section points must stay in angular order.",
        });
      }
    });

    if (design.mode === "wheel") {
      if (
        design.crossSection !== "round" ||
        design.twist.amount !== 0 ||
        design.profileSymmetry !== "symmetric"
      ) {
        context.addIssue({
          code: "custom",
          path: ["mode"],
          message: "Wheel designs must use an untwisted round cross-section.",
        });
      }
      design.rings.forEach((ring, index) => {
        if (
          Math.abs(ring.radiusX - ring.radiusY) > 0.0001 ||
          Math.abs(ring.centerX) > 0.0001 ||
          Math.abs(ring.centerY) > 0.0001 ||
          ring.localOffsets.some(
            (offset) => Math.abs(offset.radialOffset) > 0.0001,
          )
        ) {
          context.addIssue({
            code: "custom",
            path: ["rings", index],
            message: "Wheel rings must remain rotationally symmetrical.",
          });
        }
      });
    }
  });

const phaseSixDesignSchema = z
  .object({
    ...phaseFiveDesignSchema.shape,
    schemaVersion: z.literal(6),
    rim: rimTransformSchema,
  })
  .superRefine((design, context) => {
    const legacyCheck = phaseFiveDesignSchema.safeParse({
      ...design,
      schemaVersion: 5,
    });
    if (!legacyCheck.success) {
      legacyCheck.error.issues.forEach((issue) =>
        context.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        }),
      );
    }

    const horizontalOffset = Math.hypot(
      design.rim.offset.x,
      design.rim.offset.z,
    );
    const leanDirection =
      horizontalOffset < 0.000001
        ? 0
        : (Math.atan2(design.rim.offset.z, design.rim.offset.x) * 180) /
          Math.PI;
    if (
      Math.abs(design.lean.amount - horizontalOffset) > 0.0001 ||
      (horizontalOffset > 0.000001 &&
        Math.abs(design.lean.direction - leanDirection) > 0.0001)
    ) {
      context.addIssue({
        code: "custom",
        path: ["lean"],
        message: "Lean must remain synchronized with the rim center offset.",
      });
    }

    const pointIds = new Set<string>();
    design.rim.sculptPoints.forEach((point, index) => {
      if (pointIds.has(point.id)) {
        context.addIssue({
          code: "custom",
          path: ["rim", "sculptPoints", index, "id"],
          message: "Rim Sculpt point IDs must be unique.",
        });
      }
      pointIds.add(point.id);
    });

    if (
      design.mode === "wheel" &&
      (Math.abs(design.rim.scale.x - design.rim.scale.z) > 0.0001 ||
        design.rim.sculptPoints.length > 0)
    ) {
      context.addIssue({
        code: "custom",
        path: ["rim"],
        message:
          "Wheel rim edits must preserve linked scale and rotational symmetry.",
      });
    }

    if (
      design.rim.compatibility === "legacyLean" &&
      (Math.abs(design.rim.offset.y) > 0.0001 ||
        Math.abs(design.rim.tilt.x) > 0.0001 ||
        Math.abs(design.rim.tilt.z) > 0.0001 ||
        design.rim.influence !== "wholeBody" ||
        design.rim.scale.x !== 1 ||
        design.rim.scale.z !== 1 ||
        design.rim.sculptPoints.length > 0)
    ) {
      context.addIssue({
        code: "custom",
        path: ["rim", "compatibility"],
        message:
          "Legacy Lean compatibility may only represent the migrated lean.",
      });
    }
  });

export const vaseDesignSchema = z
  .object({
    ...phaseFiveDesignSchema.shape,
    schemaVersion: z.literal(SCHEMA_VERSION),
    crossSection: z.enum(["round", "oval", "square", "triangle", "custom"]),
    rim: rimTransformSchema,
    baseTransform: baseTransformSchema,
  })
  .superRefine((design, context) => {
    const prior = phaseSixDesignSchema.safeParse({
      ...design,
      schemaVersion: 6,
      crossSection:
        design.crossSection === "triangle" ? "round" : design.crossSection,
    });
    if (!prior.success) {
      prior.error.issues.forEach((issue) =>
        context.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        }),
      );
    }
    if (
      design.mode === "wheel" &&
      (design.baseTransform.scale.x !== 1 ||
        design.baseTransform.scale.z !== 1 ||
        design.baseTransform.rotation !== 0)
    ) {
      context.addIssue({
        code: "custom",
        path: ["baseTransform"],
        message: "Wheel designs must preserve a neutral Base transform.",
      });
    }
  });

const phaseTwoDesignSchema = z.object({
  schemaVersion: z.literal(2),
  mode: z.enum(["wheel", "freeform"]),
  height: z.number().finite(),
  maxWidth: z.number().finite(),
  wallThickness: z.number().finite(),
  baseThickness: z.number().finite(),
  crossSection: z.enum(["round", "oval", "square"]),
  cornerRadius: z.number().finite(),
  rings: z.array(vaseRingSchema).min(3).max(64),
  twist: z.object({
    amount: z.number().finite(),
    influence: z.enum(["whole", "top", "middle"]),
  }),
  lean: z.object({
    amount: z.number().finite(),
    direction: z.number().finite(),
  }),
  taper: z.object({ amount: z.number().finite() }),
  geometryStyle: z.enum(["smooth", "faceted", "lowPoly"]),
  surface: z.object({
    pattern: z.enum(["none", "wideRibs", "fineRibs", "waves"]),
    frequency: z.number().int(),
    depth: z.number().finite(),
    direction: z.enum(["vertical", "horizontal", "spiral"]),
  }),
  rimStyle: z.enum(["straight", "flared", "wavy", "folded"]),
  baseStyle: z.enum(["flat", "rounded", "footed"]),
  color: z.enum([
    "frostClear",
    "iceBlue",
    "smoke",
    "softLavender",
    "amber",
    "neonLime",
  ]),
  material: z.literal("translucentPLA"),
});

const phaseThreeDesignSchema = phaseTwoDesignSchema.extend({
  schemaVersion: z.literal(3),
  crossSection: z.enum(["round", "oval", "square", "custom"]),
  bodyProfile: z
    .array(bodyProfilePointSchema)
    .min(BODY_PROFILE_MIN_POINTS)
    .max(BODY_PROFILE_MAX_POINTS),
  customCrossSection: z
    .array(customCrossSectionPointSchema)
    .min(CUSTOM_CROSS_SECTION_MIN_POINTS)
    .max(CUSTOM_CROSS_SECTION_MAX_POINTS),
});

const phaseFourDesignSchema = z.object({
  ...phaseFiveDesignSchema.shape,
  schemaVersion: z.literal(4),
  angularBodyProfiles: z.never().optional(),
  leftBodyProfile: z
    .array(bodyProfilePointSchema)
    .min(BODY_PROFILE_MIN_POINTS)
    .max(BODY_PROFILE_MAX_POINTS),
  rightBodyProfile: z
    .array(bodyProfilePointSchema)
    .min(BODY_PROFILE_MIN_POINTS)
    .max(BODY_PROFILE_MAX_POINTS),
});

const phaseOneRingSchema = z.object({
  normalizedHeight: z.number().finite().min(0).max(1),
  radiusX: z.number().finite().positive(),
  radiusY: z.number().finite().positive(),
  centerX: z.number().finite(),
  centerY: z.number().finite(),
  rotation: z.number().finite(),
  localOffsets: z
    .array(
      z.object({
        angle: z.number().finite(),
        radialOffset: z.number().finite(),
      }),
    )
    .optional(),
});

const phaseOneDesignSchema = z.object({
  schemaVersion: z.literal(1),
  mode: z.enum(["wheel", "freeform"]),
  height: z.number().finite(),
  maxWidth: z.number().finite(),
  wallThickness: z.number().finite(),
  baseThickness: z.number().finite(),
  crossSection: z.enum(["round", "oval", "roundedSquare"]),
  crossSectionRoundness: z.number().finite(),
  rings: z.array(phaseOneRingSchema).min(3).max(64),
  twist: z.number().finite(),
  lean: z.object({ x: z.number().finite(), y: z.number().finite() }),
  taper: z.number().finite(),
  geometryStyle: z.literal("smooth"),
  surfacePattern: z.literal("none"),
  rimType: z.enum(["soft", "flat"]),
  baseType: z.enum(["flat", "soft"]),
  color: z.string(),
  material: z.enum(["matteCeramic", "glazedCeramic", "stoneware"]),
});

export type VaseDesign = z.infer<typeof vaseDesignSchema>;
export type VaseRing = z.infer<typeof vaseRingSchema>;
export type BodyProfilePoint = z.infer<typeof bodyProfilePointSchema>;
export type AngularBodyProfile = z.infer<typeof angularBodyProfileSchema>;
export type BodyProfileSide = "shared" | "left" | "right";
export type ProfileSymmetry = VaseDesign["profileSymmetry"];
export type CustomCrossSectionPoint = z.infer<
  typeof customCrossSectionPointSchema
>;
export type CrossSection = VaseDesign["crossSection"];
export type LocalOffset = VaseRing["localOffsets"][number];
export type RimSculptPoint = z.infer<typeof rimSculptPointSchema>;
export type RimTransform = z.infer<typeof rimTransformSchema>;
export type RimInfluence = RimTransform["influence"];
export type BaseTransform = z.infer<typeof baseTransformSchema>;

export function createLocalOffsets(
  source: Array<{ angle: number; radialOffset: number }> = [],
): LocalOffset[] {
  return Array.from({ length: LOCAL_SECTOR_COUNT }, (_, index) => {
    const angle = (index / LOCAL_SECTOR_COUNT) * Math.PI * 2;
    if (source.length === 0) return { angle, radialOffset: 0 };
    const nearest = source.reduce((best, candidate) => {
      const wrapped = Math.abs(
        Math.atan2(
          Math.sin(candidate.angle - angle),
          Math.cos(candidate.angle - angle),
        ),
      );
      const bestWrapped = Math.abs(
        Math.atan2(Math.sin(best.angle - angle), Math.cos(best.angle - angle)),
      );
      return wrapped < bestWrapped ? candidate : best;
    });
    return {
      angle,
      radialOffset: Math.min(12, Math.max(-12, nearest.radialOffset)),
    };
  });
}

export function createCircularCrossSectionPoints(
  count = 8,
): CustomCrossSectionPoint[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `cross-${index + 1}`,
    angle: (index / count) * Math.PI * 2,
    radiusScale: 1,
  }));
}

function phaseOneToPhaseTwo(
  value: unknown,
): z.infer<typeof phaseTwoDesignSchema> {
  const legacy = phaseOneDesignSchema.parse(value);
  const leanAmount = Math.hypot(legacy.lean.x, legacy.lean.y);
  return phaseTwoDesignSchema.parse({
    schemaVersion: 2,
    mode: legacy.mode,
    height: legacy.height,
    maxWidth: legacy.maxWidth,
    wallThickness: legacy.wallThickness,
    baseThickness: legacy.baseThickness,
    crossSection:
      legacy.mode === "wheel"
        ? "round"
        : legacy.crossSection === "roundedSquare"
          ? "square"
          : legacy.crossSection,
    cornerRadius: Math.min(
      24,
      Math.max(3, 3 + legacy.crossSectionRoundness * 15),
    ),
    rings: legacy.rings.map((ring) => {
      const radius = (ring.radiusX + ring.radiusY) / 2;
      return {
        ...ring,
        radiusX: legacy.mode === "wheel" ? radius : ring.radiusX,
        radiusY: legacy.mode === "wheel" ? radius : ring.radiusY,
        centerX: legacy.mode === "wheel" ? 0 : ring.centerX,
        centerY: legacy.mode === "wheel" ? 0 : ring.centerY,
        localOffsets:
          legacy.mode === "wheel"
            ? createLocalOffsets()
            : createLocalOffsets(ring.localOffsets),
      };
    }),
    twist: {
      amount:
        legacy.mode === "wheel"
          ? 0
          : Math.min(180, Math.max(-180, legacy.twist)),
      influence: "whole",
    },
    lean: {
      amount: Math.min(45, leanAmount),
      direction:
        leanAmount === 0
          ? 0
          : (Math.atan2(legacy.lean.y, legacy.lean.x) * 180) / Math.PI,
    },
    taper: {
      amount: Math.min(0.45, Math.max(-0.45, -legacy.taper)),
    },
    geometryStyle: "smooth",
    surface: {
      pattern: "none",
      frequency: 8,
      depth: 0,
      direction: "vertical",
    },
    rimStyle: "straight",
    baseStyle: legacy.baseType === "soft" ? "rounded" : "flat",
    color: "frostClear",
    material: "translucentPLA",
  });
}

function phaseTwoToPhaseThree(
  value: unknown,
): z.infer<typeof phaseThreeDesignSchema> {
  const legacy = phaseTwoDesignSchema.parse(value);
  const bodyProfile = legacy.rings.map((ring, index) => {
    const scale =
      legacy.crossSection === "oval"
        ? ring.radiusX
        : (ring.radiusX + ring.radiusY) / 2;
    return {
      id: `profile-migrated-${index + 1}`,
      normalizedHeight: ring.normalizedHeight,
      scale: Math.min(125, Math.max(8, scale)),
    };
  });
  return phaseThreeDesignSchema.parse({
    ...legacy,
    schemaVersion: 3,
    bodyProfile,
    customCrossSection: createCircularCrossSectionPoints(),
  });
}

function phaseThreeToPhaseFour(
  value: unknown,
): z.infer<typeof phaseFourDesignSchema> {
  const legacy = phaseThreeDesignSchema.parse(value);
  const bodyProfile = structuredClone(legacy.bodyProfile);
  return phaseFourDesignSchema.parse({
    ...legacy,
    schemaVersion: 4,
    profileSymmetry: "symmetric",
    bodyProfile,
    leftBodyProfile: structuredClone(bodyProfile),
    rightBodyProfile: structuredClone(bodyProfile),
    surface: { ...legacy.surface, intensity: "defined" },
    color: legacy.color === "softLavender" ? "lavender" : legacy.color,
    material: "translucentPLA",
    gradient: "none",
  });
}

function phaseFourToPhaseFive(
  value: unknown,
): z.infer<typeof phaseFiveDesignSchema> {
  const legacy = phaseFourDesignSchema.parse(value);
  const angularBodyProfiles =
    legacy.profileSymmetry === "independent"
      ? migrateSideProfilesToAngularField(
          legacy.bodyProfile,
          legacy.leftBodyProfile,
          legacy.rightBodyProfile,
        )
      : createAngularBodyProfiles(legacy.bodyProfile);
  return phaseFiveDesignSchema.parse({
    ...legacy,
    schemaVersion: 5,
    angularBodyProfiles,
  });
}

function phaseFiveToPhaseSix(
  value: unknown,
): z.infer<typeof phaseSixDesignSchema> {
  const legacy = phaseFiveDesignSchema.parse(value);
  const offset = {
    x: Math.cos((legacy.lean.direction * Math.PI) / 180) * legacy.lean.amount,
    y: 0,
    z: Math.sin((legacy.lean.direction * Math.PI) / 180) * legacy.lean.amount,
  };
  return phaseSixDesignSchema.parse({
    ...legacy,
    schemaVersion: 6,
    rim: {
      version: 1,
      offset,
      tilt: { x: 0, z: 0 },
      scale: { x: 1, z: 1 },
      influence: legacy.lean.amount > 0 ? "wholeBody" : "upperBody",
      sculptPoints: [],
      compatibility: legacy.lean.amount > 0 ? "legacyLean" : "none",
    },
  });
}

function phaseSixToPhaseSeven(value: unknown): VaseDesign {
  const legacy = phaseSixDesignSchema.parse(value);
  return vaseDesignSchema.parse({
    ...legacy,
    schemaVersion: SCHEMA_VERSION,
    baseTransform: {
      version: 1,
      scale: { x: 1, z: 1 },
      rotation: 0,
    },
  });
}

export function migrateVaseDesign(value: unknown): VaseDesign {
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    value.schemaVersion === 1
  ) {
    return phaseSixToPhaseSeven(
      phaseFiveToPhaseSix(
        phaseFourToPhaseFive(
          phaseThreeToPhaseFour(
            phaseTwoToPhaseThree(phaseOneToPhaseTwo(value)),
          ),
        ),
      ),
    );
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    value.schemaVersion === 2
  ) {
    return phaseSixToPhaseSeven(
      phaseFiveToPhaseSix(
        phaseFourToPhaseFive(
          phaseThreeToPhaseFour(phaseTwoToPhaseThree(value)),
        ),
      ),
    );
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    value.schemaVersion === 3
  ) {
    return phaseSixToPhaseSeven(
      phaseFiveToPhaseSix(phaseFourToPhaseFive(phaseThreeToPhaseFour(value))),
    );
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    value.schemaVersion === 4
  ) {
    return phaseSixToPhaseSeven(
      phaseFiveToPhaseSix(phaseFourToPhaseFive(value)),
    );
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    value.schemaVersion === 6
  ) {
    return phaseSixToPhaseSeven(value);
  }
  return phaseSixToPhaseSeven(phaseFiveToPhaseSix(value));
}

export function parseVaseDesign(value: unknown): VaseDesign {
  if (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    (value.schemaVersion === 1 ||
      value.schemaVersion === 2 ||
      value.schemaVersion === 3 ||
      value.schemaVersion === 4 ||
      value.schemaVersion === 5 ||
      value.schemaVersion === 6)
  ) {
    return migrateVaseDesign(value);
  }
  return vaseDesignSchema.parse(value);
}

export function cloneDesign(design: VaseDesign): VaseDesign {
  return structuredClone(design);
}

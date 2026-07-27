export const LANDING_MORPH_COLORS = [
  { name: "Frost Blue", rgb: [0.66, 0.84, 0.9] },
  { name: "Lavender", rgb: [0.72, 0.65, 0.84] },
  { name: "Amber", rgb: [0.84, 0.63, 0.36] },
  { name: "Neon Lime", rgb: [0.62, 0.8, 0.34] },
  { name: "Rose", rgb: [0.83, 0.58, 0.68] },
] as const;

function smoothstep(value: number): number {
  const amount = Math.min(1, Math.max(0, value));
  return amount * amount * (3 - 2 * amount);
}

export function sampleLandingMorphColor(
  formProgress: number,
): [number, number, number] {
  const wrapped =
    ((formProgress % LANDING_MORPH_COLORS.length) +
      LANDING_MORPH_COLORS.length) %
    LANDING_MORPH_COLORS.length;
  const currentIndex = Math.floor(wrapped);
  const nextIndex = (currentIndex + 1) % LANDING_MORPH_COLORS.length;
  const amount = smoothstep(wrapped - currentIndex);
  const from = LANDING_MORPH_COLORS[currentIndex].rgb;
  const to = LANDING_MORPH_COLORS[nextIndex].rgb;
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ];
}

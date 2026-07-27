import {
  LANDING_MORPH_COLORS,
  sampleLandingMorphColor,
} from "@/render/landing-morph-colors";
import { describe, expect, it } from "vitest";

function distance(first: number[], second: number[]): number {
  return Math.hypot(...first.map((value, index) => value - second[index]));
}

describe("landing vase morph colors", () => {
  it("uses five visibly distinct preset colors", () => {
    expect(LANDING_MORPH_COLORS.map((color) => color.name)).toEqual([
      "Frost Blue",
      "Lavender",
      "Amber",
      "Neon Lime",
      "Rose",
    ]);
    for (let first = 0; first < LANDING_MORPH_COLORS.length; first += 1) {
      for (
        let second = first + 1;
        second < LANDING_MORPH_COLORS.length;
        second += 1
      ) {
        expect(
          distance(
            [...LANDING_MORPH_COLORS[first].rgb],
            [...LANDING_MORPH_COLORS[second].rgb],
          ),
        ).toBeGreaterThan(0.12);
      }
    }
  });

  it("interpolates continuously through the final-to-first transition", () => {
    const beforeWrap = sampleLandingMorphColor(4.9999);
    const atWrap = sampleLandingMorphColor(5);
    const afterWrap = sampleLandingMorphColor(5.0001);
    expect(distance(beforeWrap, atWrap)).toBeLessThan(0.001);
    expect(distance(atWrap, afterWrap)).toBeLessThan(0.001);
    expect(sampleLandingMorphColor(4.5)).not.toEqual(
      LANDING_MORPH_COLORS[4].rgb,
    );
  });
});

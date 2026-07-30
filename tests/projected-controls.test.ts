import { describe, expect, it } from "vitest";
import { hitTestProjectedControls } from "../src/input/projected-controls";

describe("projected viewport controls", () => {
  it("returns the same visible target coordinates used for snapping", () => {
    const hit = hitTestProjectedControls(
      [
        {
          target: "profile-middle",
          clientX: 120,
          clientY: 80,
          hitRadius: 30,
        },
      ],
      128,
      86,
    );
    expect(hit).toMatchObject({
      target: "profile-middle",
      snapClientX: 120,
      snapClientY: 80,
    });
  });

  it("prefers an existing point over an overlapping add marker", () => {
    const hit = hitTestProjectedControls(
      [
        {
          target: "add",
          clientX: 100,
          clientY: 100,
          hitRadius: 30,
        },
        {
          target: "point",
          clientX: 112,
          clientY: 100,
          hitRadius: 30,
          priority: 1,
        },
      ],
      100,
      100,
    );
    expect(hit?.target).toBe("point");
  });

  it("ignores controls outside their explicit hit radius", () => {
    expect(
      hitTestProjectedControls(
        [{ target: "point", clientX: 0, clientY: 0, hitRadius: 10 }],
        11,
        0,
      ),
    ).toBeNull();
  });
});

import { expect, test } from "@playwright/test";

async function openFreshStudio(page: import("@playwright/test").Page) {
  await page.goto("/studio");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("studio-app")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.getByTestId("print-status")).toContainText("Print Ready");
}

async function savedDesign(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const saved = localStorage.getItem("handformed:vase-design:v3");
    return saved ? JSON.parse(saved) : null;
  });
}

test("new Wheel and Freeform presets are uniform and mode-safe", async ({
  page,
}) => {
  await openFreshStudio(page);

  await expect(page.getByTestId("vase-viewport")).toBeVisible();
  await expect(page.getByTestId("mode-wheel")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("cross-section-round")).toHaveCount(0);
  expect(await savedDesign(page)).toBeNull();

  await page.getByTestId("mode-freeform").click();
  for (const preset of ["round", "oval", "square", "custom"]) {
    await expect(page.getByTestId(`cross-section-${preset}`)).toBeVisible();
  }
  let design = await savedDesign(page);
  expect(
    new Set(design.bodyProfile.map((point: { scale: number }) => point.scale))
      .size,
  ).toBe(1);

  for (const preset of ["round", "oval", "square"]) {
    await page.getByTestId(`cross-section-${preset}`).click();
    await expect(page.getByTestId(`cross-section-${preset}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    design = await savedDesign(page);
    expect(
      new Set(design.bodyProfile.map((point: { scale: number }) => point.scale))
        .size,
    ).toBe(1);
  }

  await expect(page.getByTestId("corner-radius")).toBeVisible();
  await page.getByTestId("corner-radius").fill("15");
  await expect(page.getByTestId("corner-radius")).toHaveValue("15");

  await page.getByTestId("mode-wheel").click();
  await expect(page.getByTestId("cross-section-round")).toHaveCount(0);
  design = await savedDesign(page);
  expect(design.crossSection).toBe("round");
  expect(
    design.rings.every(
      (ring: { radiusX: number; radiusY: number }) =>
        ring.radiusX === ring.radiusY,
    ),
  ).toBe(true);
});

test("Draw Custom adds and drags points with Undo and Redo", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-custom").click();
  await expect(page.getByTestId("custom-cross-section-editor")).toBeVisible();
  await expect(
    page.locator('[data-testid^="cross-section-point-"]'),
  ).toHaveCount(8);

  await page.getByTestId("add-cross-section-point").click();
  await expect(
    page.locator('[data-testid^="cross-section-point-"]'),
  ).toHaveCount(9);

  const point = page.getByTestId("cross-section-point-cross-1");
  const pointBox = await point.boundingBox();
  expect(pointBox).not.toBeNull();
  await page.mouse.move(
    pointBox!.x + pointBox!.width / 2,
    pointBox!.y + pointBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    pointBox!.x - 22,
    pointBox!.y + pointBox!.height / 2 + 8,
    { steps: 6 },
  );
  await page.mouse.up();

  const moved = await savedDesign(page);
  const movedPoint = moved.customCrossSection.find(
    (entry: { id: string }) => entry.id === "cross-1",
  );
  expect(movedPoint.radiusScale).not.toBe(1);
  await expect(page.getByTestId("vase-mesh")).toHaveCount(0);
  await expect(page.locator("canvas")).toBeVisible();

  await page.getByTestId("undo-button").click();
  const undone = await savedDesign(page);
  expect(
    undone.customCrossSection.find(
      (entry: { id: string }) => entry.id === "cross-1",
    ).radiusScale,
  ).toBe(1);
  await page.getByTestId("redo-button").click();
  const redone = await savedDesign(page);
  expect(
    redone.customCrossSection.find(
      (entry: { id: string }) => entry.id === "cross-1",
    ).radiusScale,
  ).toBe(movedPoint.radiusScale);
});

test("Body Profile supports arbitrary add and two-axis drag", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("next-step").click();
  await expect(page.getByTestId("body-profile-overlay")).toBeVisible();
  await expect(page.getByTestId("shape-tool-profile")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.locator('[data-testid^="body-profile-point-"]'),
  ).toHaveCount(3);

  const overlayBox = await page
    .getByTestId("body-profile-overlay")
    .boundingBox();
  expect(overlayBox).not.toBeNull();
  const insertedHeight = 0.31;
  await page.getByTestId("body-profile-curve").dispatchEvent("click", {
    clientX: overlayBox!.x + overlayBox!.width * 0.6225,
    clientY:
      overlayBox!.y +
      overlayBox!.height * ((548 - insertedHeight * (548 - 52)) / 600),
  });
  await expect(
    page.locator('[data-testid^="body-profile-point-"]'),
  ).toHaveCount(4);
  const before = await savedDesign(page);
  const addedBefore = before.bodyProfile.find(
    (entry: { id: string }) => entry.id === "profile-1",
  );
  expect(addedBefore.normalizedHeight).toBeCloseTo(insertedHeight, 2);

  const handle = page
    .getByTestId("body-profile-point-profile-1")
    .locator("circle");
  const handleBox = await handle.boundingBox();
  expect(handleBox).not.toBeNull();
  await page.mouse.move(
    handleBox!.x + handleBox!.width / 2,
    handleBox!.y + handleBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    handleBox!.x + handleBox!.width / 2 + 48,
    handleBox!.y + handleBox!.height / 2 - 36,
    { steps: 8 },
  );
  await page.mouse.up();

  const after = await savedDesign(page);
  const addedAfter = after.bodyProfile.find(
    (entry: { id: string }) => entry.id === "profile-1",
  );
  expect(addedAfter.scale).toBeGreaterThan(addedBefore.scale);
  expect(addedAfter.normalizedHeight).toBeGreaterThan(
    addedBefore.normalizedHeight,
  );
  await expect(page.getByTestId("print-status")).not.toContainText(
    "Cannot Apply",
  );

  await page.getByTestId("undo-button").click();
  const undone = await savedDesign(page);
  const addedUndone = undone.bodyProfile.find(
    (entry: { id: string }) => entry.id === "profile-1",
  );
  expect(addedUndone.scale).toBe(addedBefore.scale);
  expect(addedUndone.normalizedHeight).toBe(addedBefore.normalizedHeight);
  await page.getByTestId("redo-button").click();
  const redone = await savedDesign(page);
  expect(
    redone.bodyProfile.find((entry: { id: string }) => entry.id === "profile-1")
      .scale,
  ).toBe(addedAfter.scale);
});

test("Phase 2 saves migrate and invalid saves show a friendly fallback", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-oval").click();
  await page.evaluate(() => {
    const current = JSON.parse(
      localStorage.getItem("handformed:vase-design:v3")!,
    );
    const legacy = { ...current };
    delete legacy.bodyProfile;
    delete legacy.customCrossSection;
    legacy.schemaVersion = 2;
    localStorage.setItem("handformed:vase-design:v2", JSON.stringify(legacy));
    localStorage.removeItem("handformed:vase-design:v3");
  });
  await page.reload();
  await expect(page.getByTestId("persistence-notice")).toContainText(
    "upgraded",
  );
  expect((await savedDesign(page)).schemaVersion).toBe(3);
  expect((await savedDesign(page)).crossSection).toBe("oval");

  await page.evaluate(() => {
    localStorage.setItem(
      "handformed:vase-design:v3",
      JSON.stringify({ schemaVersion: 3, bodyProfile: "invalid" }),
    );
  });
  await page.reload();
  await expect(page.getByTestId("persistence-notice")).toContainText(
    "could not open",
  );
  await expect(page.getByTestId("mode-wheel")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Transform, Surface, Finish, Review, and STL export remain functional", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-custom").click();
  await page.locator("canvas").evaluate((canvas) => {
    canvas.dataset.phaseThreeCamera = "preserved";
  });

  await page.getByTestId("step-transform").click();
  await expect(page.locator("canvas")).toHaveAttribute(
    "data-phase-three-camera",
    "preserved",
  );
  await page.getByTestId("twist-amount").fill("55");
  await page.getByTestId("twist-influence-top").click();
  await page.getByTestId("lean-amount").fill("14");
  await page.getByTestId("lean-direction").fill("45");
  await page.getByTestId("taper-amount").fill("0.18");

  await page.getByTestId("step-surface").click();
  await page.getByTestId("geometry-style-faceted").click();
  await page.getByTestId("surface-pattern-wideRibs").click();
  await page.getByTestId("pattern-frequency").fill("10");
  await page.getByTestId("pattern-depth").fill("1.6");
  await page.getByTestId("pattern-direction-spiral").click();
  await expect(page.getByTestId("pattern-controls")).toBeVisible();

  await page.getByTestId("step-finish").click();
  await page.getByTestId("rim-style-flared").click();
  await page.getByTestId("base-style-footed").click();
  await page.getByTestId("color-iceBlue").click();
  await expect(page.getByTestId("material-translucentPLA")).toContainText(
    "Translucent PLA",
  );

  await page.getByTestId("step-review").click();
  await expect(page.getByTestId("panel-review")).toContainText(
    "Your finished form",
  );
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("review-export").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/handformed-20cm-custom\.stl/);
  expect((await savedDesign(page)).schemaVersion).toBe(3);
});

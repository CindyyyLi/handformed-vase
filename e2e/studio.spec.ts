import { expect, test } from "@playwright/test";

test("completes the Phase 2 vase workflow", async ({ page }) => {
  await page.goto("/studio");

  await expect(page.getByTestId("studio-app")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.getByTestId("vase-viewport")).toBeVisible();
  await expect(page.getByTestId("print-status")).toContainText("Print Ready");

  // Wheel hides Freeform-only cross-section and corner controls.
  await expect(page.getByTestId("mode-wheel")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("cross-section-round")).toHaveCount(0);
  await expect(page.getByTestId("corner-radius")).toHaveCount(0);

  // Switch both ways, then continue in Freeform.
  await page.getByTestId("mode-freeform").click();
  await expect(page.getByTestId("cross-section-round")).toBeVisible();
  await page.getByTestId("mode-wheel").click();
  await expect(page.getByTestId("cross-section-round")).toHaveCount(0);
  await page.getByTestId("mode-freeform").click();

  // Square exposes a live Corner Radius control.
  await page.getByTestId("cross-section-square").click();
  await expect(page.getByTestId("cross-section-square")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByTestId("corner-radius").fill("15");
  await expect(page.getByTestId("corner-radius")).toHaveValue("15");

  // The mounted canvas survives step changes.
  await page.locator("canvas").evaluate((canvas) => {
    canvas.dataset.phaseTwoCamera = "preserved";
  });

  // Band edit.
  await page.getByTestId("next-step").click();
  await expect(page.locator("canvas")).toHaveAttribute(
    "data-phase-two-camera",
    "preserved",
  );
  const radiusX = page.getByTestId("ring-radius-x");
  await radiusX.fill("62");
  await expect(radiusX).toHaveValue("62");

  // Local Point deformation through the same sector-offset command used by dragging.
  await page.getByTestId("shape-tool-point").click();
  await page.getByTestId("point-depth").fill("4");
  await expect(page.getByTestId("point-depth")).toHaveValue("4");

  // Twist, Lean, and Taper.
  await page.getByTestId("step-transform").click();
  await page.getByTestId("twist-amount").fill("55");
  await page.getByTestId("twist-influence-top").click();
  await page.getByTestId("lean-amount").fill("14");
  await page.getByTestId("lean-direction").fill("45");
  await page.getByTestId("taper-amount").fill("0.18");
  await expect(page.getByTestId("twist-amount")).toHaveValue("55");
  await expect(page.getByTestId("lean-amount")).toHaveValue("14");
  await expect(page.getByTestId("taper-amount")).toHaveValue("0.18");

  // Printable surface style and pattern.
  await page.getByTestId("step-surface").click();
  await page.getByTestId("geometry-style-faceted").click();
  await page.getByTestId("surface-pattern-wideRibs").click();
  await page.getByTestId("pattern-frequency").fill("10");
  await page.getByTestId("pattern-depth").fill("1.6");
  await page.getByTestId("pattern-direction-spiral").click();
  await expect(page.getByTestId("pattern-controls")).toBeVisible();

  // Finish choices and the only supported physical material.
  await page.getByTestId("step-finish").click();
  await page.getByTestId("rim-style-flared").click();
  await page.getByTestId("base-style-footed").click();
  await page.getByTestId("color-iceBlue").click();
  await expect(page.getByTestId("material-translucentPLA")).toContainText(
    "Translucent PLA",
  );
  await expect(page.getByTestId("color-iceBlue")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Review, Undo/Redo, and STL export.
  await page.getByTestId("step-review").click();
  await expect(page.getByTestId("panel-review")).toContainText(
    "Your finished form",
  );
  await page.getByTestId("review-save").click();
  await page.getByTestId("review-back-to-edit").click();
  await expect(page.getByTestId("panel-finish")).toBeVisible();
  await page.getByTestId("step-review").click();
  await page.getByTestId("undo-button").click();
  await expect(page.getByTestId("redo-button")).toBeEnabled();
  await page.getByTestId("redo-button").click();
  await expect(page.getByTestId("color-iceBlue")).toHaveCount(0);

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("review-export").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/handformed-20cm-square\.stl/);

  const savedVersion = await page.evaluate(() => {
    const saved = localStorage.getItem("handformed:vase-design:v2");
    return saved ? JSON.parse(saved).schemaVersion : null;
  });
  expect(savedVersion).toBe(2);
});

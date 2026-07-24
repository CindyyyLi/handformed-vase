import { expect, test } from "@playwright/test";

test("edits a vase and undoes the change", async ({ page }) => {
  await page.goto("/studio");

  await expect(page.getByTestId("studio-app")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.getByTestId("vase-viewport")).toBeVisible();
  await expect(page.getByTestId("print-status")).toContainText("Print Ready");

  const ovalButton = page.getByTestId("cross-section-oval");
  await ovalButton.click();
  await expect(ovalButton).toHaveAttribute("aria-pressed", "true");

  const radius = page.getByTestId("ring-radius-x");
  const originalRadius = await radius.inputValue();
  await radius.fill("60");
  await expect(radius).toHaveValue("60");

  await page.getByTestId("undo-button").click();
  await expect(radius).toHaveValue(originalRadius);
  await expect(page.getByTestId("print-status")).toBeVisible();
});

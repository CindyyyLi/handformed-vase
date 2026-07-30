import { expect, test } from "@playwright/test";

async function openFreshStudio(page: import("@playwright/test").Page) {
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("studio-app")).toHaveAttribute(
    "data-ready",
    "true",
  );
  const pointerChoice = page.getByTestId("welcome-continue-pointer");
  if ((await pointerChoice.count()) === 1) await pointerChoice.click();
  await expect(page.getByTestId("print-status")).toContainText("Print Ready");
}

async function savedDesign(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const saved =
      localStorage.getItem("handformed:vase-design:v7") ??
      localStorage.getItem("handformed:vase-design:v6");
    return saved ? JSON.parse(saved) : null;
  });
}

test("first Studio entry offers a local input choice and remembers it", async ({
  page,
}) => {
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("studio-app")).toHaveAttribute(
    "data-ready",
    "true",
  );
  const welcome = page.getByRole("dialog", { name: "Shape in your hands" });
  await expect(welcome).toContainText("runs locally in this browser");
  await expect(welcome).toContainText("never recorded, uploaded, or saved");
  await page.getByTestId("welcome-continue-pointer").click();
  await expect(welcome).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(welcome).toHaveCount(0);
  await page.getByTestId("open-gesture-tutorial").click();
  await expect(page.getByTestId("gesture-tutorial")).toContainText(
    "Replay a section tip",
  );
  await expect(page.getByTestId("gesture-tutorial")).toContainText(
    "Replay this section tutorial",
  );
});

test("first-entry prompt stays focused on input choice and privacy", async ({
  page,
}) => {
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded" });
  const welcome = page.getByRole("dialog", { name: "Shape in your hands" });
  await expect(welcome).toContainText("Try Hand Shaping");
  await expect(welcome).toContainText("Continue with Mouse");
  await expect(welcome).not.toContainText("Preview the gesture tutorial");
});

test("resetting gesture tutorials preserves saved vase and input choice", async ({
  page,
}) => {
  await openFreshStudio(page);
  const before = await savedDesign(page);
  const choice = await page.evaluate(() =>
    localStorage.getItem("handformed:studio-input-choice:v1"),
  );
  await page.getByTestId("open-gesture-tutorial").click();
  await page.getByRole("button", { name: "Reset all gesture tips" }).click();
  await expect(page.getByRole("status")).toContainText(
    "vase data was not changed",
  );
  expect(await savedDesign(page)).toEqual(before);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("handformed:studio-input-choice:v1"),
    ),
  ).toBe(choice);
});

test("gesture welcome defers camera permission until explicit consent", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as typeof window & { __cameraRequests?: number }).__cameraRequests =
      0;
    navigator.mediaDevices.getUserMedia = async () => {
      (
        window as typeof window & { __cameraRequests?: number }
      ).__cameraRequests! += 1;
      throw new DOMException("Permission denied for test", "NotAllowedError");
    };
  });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("welcome-try-gestures").click();
  await expect(
    page.getByRole("dialog", { name: "Shape with your hands" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as typeof window & { __cameraRequests?: number })
          .__cameraRequests ?? 0,
    ),
  ).toBe(0);
});

test("Hand Shaping explains privacy before permission and preserves pointer fallback", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("gesture-mode-toggle").click();
  const privacy = page.getByRole("dialog", {
    name: "Shape with your hands",
  });
  await expect(privacy).toContainText(
    "Camera frames are processed locally in this browser",
  );
  await expect(privacy).toContainText("not recorded, uploaded, or saved");
  await expect(page.getByTestId("gesture-preview")).toHaveCount(0);
  await privacy.getByRole("button", { name: "Not now" }).click();

  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Permission denied for test", "NotAllowedError");
    };
  });
  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Continue to camera" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Camera Error",
  );
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Pointer and touch editing are still available",
  );
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Retry Camera",
  );
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Choose Camera",
  );
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Continue Without Camera",
  );

  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("next-step").click();
  await page.getByTestId("body-profile-scale").fill("66");
  expect((await savedDesign(page)).bodyProfile[1].scale).toBe(66);
  await page.getByTestId("gesture-mode-toggle").click();
  await expect(page.getByTestId("gesture-preview")).toHaveCount(0);
});

test("development landmark replay drives explicit Open Palm Orbit without history", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("next-step").click();
  const before = await savedDesign(page);
  await page.getByTestId("view-orbit").click();
  const beforeAzimuth = await page
    .getByTestId("vase-viewport")
    .getAttribute("data-camera-azimuth");

  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Open palm" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toContainText("Ready");
  await expect(page.locator(".gesture-cursor.orbiting")).toBeVisible({
    timeout: 8_000,
  });
  await expect
    .poll(() =>
      page.getByTestId("vase-viewport").getAttribute("data-camera-azimuth"),
    )
    .not.toBe(beforeAzimuth);
  expect(await savedDesign(page)).toEqual(before);
  await page.getByTestId("gesture-mode-toggle").click();
  await expect(page.getByTestId("gesture-preview")).toHaveCount(0);
});

test("development two-hand Base replay stays responsive and creates one undoable edit", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.evaluate(() =>
    localStorage.setItem("handformed:hand-shaping-tutorial:v3", "done"),
  );
  const before = await savedDesign(page);
  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Two-hand Base" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toContainText("Ready");
  await page.locator("details.gesture-debug").evaluate((element) => {
    (element as HTMLDetailsElement).open = true;
  });
  const metrics = page.getByTestId("latency-metrics");
  await page.waitForTimeout(3_400);
  await expect(metrics).toContainText("Inference / render / preview");
  await expect(metrics).not.toContainText("0 / 0 / 0 fps");
  await expect
    .poll(
      async () => {
        const scale = (await savedDesign(page))?.baseTransform.scale;
        return scale ? Math.min(scale.x, scale.z) : 1;
      },
      { timeout: 9_000 },
    )
    .toBeLessThan(1);
  const changed = await savedDesign(page);
  expect(
    Math.min(changed.baseTransform.scale.x, changed.baseTransform.scale.z),
  ).toBeLessThan(1);
  await page.getByTestId("undo-button").click();
  expect(await savedDesign(page)).toEqual(before);
  await page.getByTestId("gesture-mode-toggle").click();
});

test("development Open Palm replay arms and commits one Palm Lean", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("step-transform").click();
  await page.getByTestId("transform-tool-lean").click();

  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Open palm" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "PALM LEAN READY",
    { timeout: 8_000 },
  );
  await expect
    .poll(async () => (await savedDesign(page))?.lean.amount ?? 0, {
      timeout: 8_000,
    })
    .not.toBe(0);
  await page.getByTestId("undo-button").click();
  expect((await savedDesign(page)).lean.amount).toBe(0);
  await page.getByTestId("gesture-mode-toggle").click();
});

test("local MediaPipe fallback initializes and camera shutdown stops every track", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    canvas.style.display = "none";
    document.body.appendChild(canvas);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#20292b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(15);
    (
      window as typeof window & { __gestureTestStream?: MediaStream }
    ).__gestureTestStream = stream;
    navigator.mediaDevices.getUserMedia = async () => stream;
    navigator.mediaDevices.enumerateDevices = async () => [];
  });
  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Continue to camera" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Calibrating",
    { timeout: 20_000 },
  );
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "No hand detected",
  );
  await page
    .getByRole("dialog", { name: "Camera and framing" })
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as typeof window & { __gestureTestStream?: MediaStream }
        ).__gestureTestStream
          ?.getTracks()
          .every((track) => track.readyState === "ended"),
      ),
    )
    .toBe(true);
});

test("rapid Gesture off and retry ignores stale camera sessions", async ({
  page,
}) => {
  test.setTimeout(45_000);
  await openFreshStudio(page);
  await page.evaluate(() => {
    (
      window as typeof window & { __gestureStreams?: MediaStream[] }
    ).__gestureStreams = [];
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      canvas.style.display = "none";
      document.body.appendChild(canvas);
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#20292b";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const stream = canvas.captureStream(15);
      (
        window as typeof window & { __gestureStreams?: MediaStream[] }
      ).__gestureStreams!.push(stream);
      return stream;
    };
    navigator.mediaDevices.enumerateDevices = async () => [];
  });
  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Continue to camera" })
    .click();
  await page.getByTestId("gesture-mode-toggle").click();
  await page.getByTestId("gesture-mode-toggle").click();
  await page
    .getByRole("dialog", { name: "Shape with your hands" })
    .getByRole("button", { name: "Continue to camera" })
    .click();
  await expect(page.getByTestId("gesture-preview")).toContainText(
    "Calibrating",
    { timeout: 20_000 },
  );
  await page
    .getByRole("dialog", { name: "Camera and framing" })
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as typeof window & { __gestureStreams?: MediaStream[] }
        ).__gestureStreams?.every((stream) =>
          stream.getTracks().every((track) => track.readyState === "ended"),
        ),
      ),
    )
    .toBe(true);
});

test("Rim Sculpt modes edit through commands and keep Orbit separate", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("next-step").click();
  await page.getByTestId("shape-tool-rim").click();
  await expect(page.getByTestId("rim-sculpt-editor")).toBeVisible();
  for (const mode of ["move", "tilt", "resize", "sculpt"]) {
    await expect(page.getByTestId(`rim-mode-${mode}`)).toBeVisible();
  }

  await page.locator("details.rim-advanced summary").click();
  await page.getByLabel("Rim X").fill("22");
  let design = await savedDesign(page);
  expect(design.rim.offset.x).toBe(22);
  expect(design.lean.amount).toBe(22);

  await page.getByTestId("rim-mode-tilt").click();
  await page.getByLabel("Tilt X").fill("24");
  design = await savedDesign(page);
  expect(design.rim.tilt.x).toBe(24);

  await page.getByTestId("rim-mode-resize").click();
  await page.getByLabel("Opening scale").fill("1.25");
  design = await savedDesign(page);
  expect(design.rim.scale).toEqual({ x: 1.25, z: 1.25 });

  await page.getByTestId("rim-influence-neck").click();
  design = await savedDesign(page);
  expect(design.rim.influence).toBe("neck");
  const beforeOrbit = JSON.stringify(design);
  await page.getByTestId("view-orbit").click();
  await expect(page.getByTestId("orbit-edit-overlay")).toBeVisible();
  expect(JSON.stringify(await savedDesign(page))).toBe(beforeOrbit);
  await page.getByTestId("edit-this-view").click();
  await expect(page.getByTestId("orbit-edit-overlay")).toHaveCount(0);

  await page.getByTestId("undo-button").click();
  expect((await savedDesign(page)).rim.influence).toBe("upperBody");
  await page.getByTestId("redo-button").click();
  expect((await savedDesign(page)).rim.influence).toBe("neck");
});

test("Wheel asymmetric rim tools require confirmed Freeform conversion", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("next-step").click();
  await page.getByTestId("shape-tool-rim").click();
  await page.getByTestId("rim-mode-sculpt").click();
  await expect(
    page.getByRole("dialog", { name: "Convert Wheel vase to Freeform" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await savedDesign(page)).toBeNull();

  await page.getByTestId("rim-mode-sculpt").click();
  await page.getByRole("button", { name: "Convert to Freeform" }).click();
  let design = await savedDesign(page);
  expect(design.mode).toBe("freeform");
  await expect(page.getByTestId("rim-mode-sculpt")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.getByTestId("undo-button").click();
  design = await savedDesign(page);
  expect(design.mode).toBe("wheel");
  await expect(page.getByTestId("rim-mode-move")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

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
  for (const preset of ["round", "square", "triangle", "custom"]) {
    await expect(page.getByTestId(`cross-section-${preset}`)).toBeVisible();
  }
  let design = await savedDesign(page);
  expect(
    new Set(design.bodyProfile.map((point: { scale: number }) => point.scale))
      .size,
  ).toBe(1);

  for (const preset of ["round", "square", "triangle"]) {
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

test("Hand Shaping utilities, previews, settings, and responsive docking stay separate", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();

  const rail = page.getByTestId("base-utility-rail");
  await expect(rail).toBeVisible();
  await expect
    .poll(async () => {
      const outline = await page.locator(".base-contour-path").boundingBox();
      const stage = await page
        .getByTestId("viewport-edit-surface")
        .boundingBox();
      if (!outline || !stage) return 0;
      return (
        Math.max(outline.width, outline.height) /
        Math.min(stage.width, stage.height)
      );
    })
    .toBeLessThanOrEqual(0.72);
  const outline = await page.locator(".base-contour-path").boundingBox();
  const stage = await page.getByTestId("viewport-edit-surface").boundingBox();
  expect(
    Math.max(outline!.width, outline!.height) /
      Math.min(stage!.width, stage!.height),
  ).toBeGreaterThanOrEqual(0.68);
  expect(
    await rail
      .locator(":scope > [data-dock-slot]")
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("data-dock-slot")),
      ),
  ).toEqual(["view-controls", "previews", "status", "camera", "debug"]);
  await expect(page.getByTestId("hand-shaping-status")).toContainText(
    "HAND SHAPING · OFF",
  );
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("hand-shaping-settings")).toBeVisible();
  for (const [testId, label] of [
    ["virtual-hand-full", "Full Hand"],
    ["virtual-hand-fingertips", "Fingertips"],
    ["virtual-hand-hidden", "Hidden"],
  ] as const) {
    await expect(page.getByTestId(testId)).toContainText(label);
  }
  await expect(page.getByTestId("virtual-hand-cursor")).toHaveCount(0);
  for (const [testId, label] of [
    ["clay-response-soft", "Soft"],
    ["clay-response-balanced", "Balanced"],
    ["clay-response-firm", "Firm"],
    ["touch-hold-time-fast", "Fast"],
    ["touch-hold-time-normal", "Normal"],
    ["touch-hold-time-deliberate", "Deliberate"],
  ] as const) {
    await expect(page.getByTestId(testId)).toContainText(label);
  }
  await expect(page.getByTestId("hand-shaping-settings")).toContainText(
    "How long your finger rests before touching the clay.",
  );
  await page.getByTestId("clay-response-firm").click();
  await page.getByTestId("virtual-hand-fingertips").click();
  await page.getByTestId("touch-hold-time-deliberate").click();
  expect(
    await page.evaluate(() =>
      JSON.parse(
        localStorage.getItem("handformed:hand-shaping-preferences:v1") ?? "{}",
      ),
    ),
  ).toEqual({
    clayResponse: "firm",
    touchHoldTime: "deliberate",
    virtualHandMode: "fingertips",
  });

  await expect(page.locator('[data-testid^="base-proportion-"]')).toHaveCount(
    4,
  );
  const previews = page.getByTestId("base-mini-previews");
  await expect(previews.getByText("FRONT", { exact: true })).toBeVisible();
  await expect(previews.getByText("SIDE", { exact: true })).toBeVisible();
  await expect(previews.locator("svg")).toHaveCount(2);
  expect(
    await previews.evaluate(
      (element) => getComputedStyle(element).pointerEvents,
    ),
  ).toBe("none");
  const roundToken = await previews.getAttribute("data-preview-design");
  await page.getByTestId("cross-section-triangle").click();
  await expect(previews).not.toHaveAttribute(
    "data-preview-design",
    roundToken ?? "",
  );

  await page
    .getByTestId("hand-shaping-status")
    .getByRole("button", { name: "Tutorial", exact: true })
    .click();
  await expect(page.getByTestId("base-clay-tutorial")).toContainText(
    "Hold one finger near the clay to touch it.",
  );
  await expect(page.getByTestId("base-clay-tutorial-modal")).toBeVisible();
  await expect(previews).toHaveCount(1);
  await page
    .getByTestId("base-clay-tutorial")
    .getByRole("button", { name: "Close Hand Shaping tutorial" })
    .click();
  await expect(page.getByTestId("base-clay-tutorial-modal")).toHaveCount(0);
  await expect(previews).toBeVisible();

  const overlaps = async () =>
    rail.locator("[data-dock-slot]").evaluateAll((elements) => {
      const rects = elements
        .filter((element) => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return style.display !== "none" && rect.width > 0 && rect.height > 0;
        })
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            slot: element.getAttribute("data-dock-slot"),
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
          };
        });
      return rects.flatMap((first, index) =>
        rects
          .slice(index + 1)
          .flatMap((second) =>
            first.left < second.right &&
            first.right > second.left &&
            first.top < second.bottom &&
            first.bottom > second.top
              ? [`${first.slot}/${second.slot}`]
              : [],
          ),
      );
    });
  expect(await overlaps()).toEqual([]);

  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-dock-mode",
    "tray",
  );
  expect(await overlaps()).toEqual([]);
  const editSurface = await page
    .getByTestId("viewport-edit-surface")
    .boundingBox();
  expect(editSurface?.width).toBeGreaterThanOrEqual(390);
  expect(editSurface?.height).toBeGreaterThanOrEqual(320);
});

test("Draw Custom adds and drags points with Undo and Redo", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-custom").click();
  await expect(page.getByTestId("base-contour-layer")).toBeVisible();
  await page.locator("details.base-precision-panel summary").click();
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
  await expect(
    page.getByTestId("main-vase-canvas").locator("canvas"),
  ).toBeVisible();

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

test("projected Base points and add markers commit one undo step", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-custom").click();
  await expect(page.getByTestId("base-contour-layer")).toBeVisible();
  await expect
    .poll(async () =>
      Number(
        await page
          .getByTestId("vase-viewport")
          .getAttribute("data-camera-elevation"),
      ),
    )
    .toBeGreaterThan(1.4);

  const before = await savedDesign(page);
  const point = page
    .getByTestId("base-projected-point-cross-1")
    .locator("circle");
  const pointBox = await point.boundingBox();
  expect(pointBox).not.toBeNull();
  await page.mouse.move(
    pointBox!.x + pointBox!.width / 2,
    pointBox!.y + pointBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(pointBox!.x + pointBox!.width / 2 + 28, pointBox!.y, {
    steps: 7,
  });
  await page.mouse.up();
  const moved = await savedDesign(page);
  expect(moved.customCrossSection).not.toEqual(before.customCrossSection);
  await page.getByTestId("undo-button").click();
  expect((await savedDesign(page)).customCrossSection).toEqual(
    before.customCrossSection,
  );
  await page.getByTestId("redo-button").click();
  expect((await savedDesign(page)).customCrossSection).toEqual(
    moved.customCrossSection,
  );

  const add = page.getByTestId("base-add-0").locator("circle");
  const addBox = await add.boundingBox();
  expect(addBox).not.toBeNull();
  await page.mouse.move(
    addBox!.x + addBox!.width / 2,
    addBox!.y + addBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    addBox!.x + addBox!.width / 2 + 16,
    addBox!.y + addBox!.height / 2,
    { steps: 5 },
  );
  await page.mouse.up();
  expect((await savedDesign(page)).customCrossSection).toHaveLength(9);
  await page.getByTestId("undo-button").click();
  expect((await savedDesign(page)).customCrossSection).toHaveLength(8);
});

test("View Cube changes camera views without design history", async ({
  page,
}) => {
  await openFreshStudio(page);
  expect(await savedDesign(page)).toBeNull();
  await page.getByRole("button", { name: "Back View" }).click();
  await expect
    .poll(async () =>
      Number(
        await page
          .getByTestId("vase-viewport")
          .getAttribute("data-camera-azimuth"),
      ),
    )
    .toBeLessThan(-1.4);
  await page.getByRole("button", { name: "Right View" }).click();
  await expect
    .poll(async () =>
      Math.abs(
        Number(
          await page
            .getByTestId("vase-viewport")
            .getAttribute("data-camera-azimuth"),
        ),
      ),
    )
    .toBeLessThan(0.1);
  expect(await savedDesign(page)).toBeNull();
});

test("selected Transform handles drag directly and remain undoable", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("step-transform").click();
  await expect(page.getByTestId("transform-twist")).toBeVisible();
  await expect(page.getByTestId("transform-lean")).toHaveCount(0);
  await expect
    .poll(async () =>
      Math.abs(
        Number(
          await page
            .getByTestId("vase-viewport")
            .getAttribute("data-camera-elevation"),
        ),
      ),
    )
    .toBeLessThan(0.2);
  const handleBox = await page
    .getByTestId("transform-twist")
    .locator("circle")
    .boundingBox();
  expect(handleBox).not.toBeNull();
  await page.mouse.move(
    handleBox!.x + handleBox!.width / 2,
    handleBox!.y + handleBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    handleBox!.x + handleBox!.width / 2 + 45,
    handleBox!.y + handleBox!.height / 2,
    { steps: 8 },
  );
  await page.mouse.up();
  expect((await savedDesign(page)).twist.amount).not.toBe(0);
  await page.getByTestId("undo-button").click();
  expect((await savedDesign(page)).twist.amount).toBe(0);
  await page.getByTestId("transform-tool-lean").click();
  await expect(page.getByTestId("transform-lean")).toBeVisible();
  await expect(page.getByTestId("transform-twist")).toHaveCount(0);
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
    .getByTestId("vase-profile-right-profile-1")
    .locator(".projected-profile-hit");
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

test("Shape plus markers create and drag as one command", async ({ page }) => {
  await openFreshStudio(page);
  await page.getByTestId("next-step").click();
  const segments = page.locator(".projected-profile-segment-hit");
  await expect.poll(() => segments.count()).toBeGreaterThan(4);
  const segmentCount = await segments.count();
  expect(segmentCount).toBeGreaterThan(4);
  const insertIndex = await segments.evaluateAll(
    (lines) =>
      lines.reduce(
        (best, line, index) => {
          const height = Number(
            (line as SVGLineElement).dataset.profileHeight ?? 0,
          );
          const distance = Math.abs(height - 0.38);
          return distance < best.distance ? { distance, index } : best;
        },
        { distance: Number.POSITIVE_INFINITY, index: 0 },
      ).index,
  );
  const add = segments.nth(insertIndex);
  const segmentPoint = await add.evaluate((line) => ({
    x: (Number(line.getAttribute("x1")) + Number(line.getAttribute("x2"))) / 2,
    y: (Number(line.getAttribute("y1")) + Number(line.getAttribute("y2"))) / 2,
  }));
  const overlayBounds = await page
    .getByTestId("projected-profile-overlay")
    .boundingBox();
  expect(overlayBounds).not.toBeNull();
  const startX = overlayBounds!.x + segmentPoint.x;
  const startY = overlayBounds!.y + segmentPoint.y;
  await page.mouse.move(startX, startY);
  await expect(page.getByTestId("projected-profile-add-cursor")).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(startX + 30, startY - 24, { steps: 6 });
  await page.mouse.up();
  expect((await savedDesign(page)).bodyProfile).toHaveLength(4);
  await page.getByTestId("undo-button").click();
  expect((await savedDesign(page)).bodyProfile).toHaveLength(3);
});

test("Phase 2 saves migrate and invalid saves show a friendly fallback", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-round").click();
  await page.evaluate(() => {
    const current = JSON.parse(
      localStorage.getItem("handformed:vase-design:v7")!,
    );
    const legacy = { ...current, crossSection: "oval" };
    delete legacy.bodyProfile;
    delete legacy.customCrossSection;
    delete legacy.baseTransform;
    legacy.schemaVersion = 2;
    localStorage.setItem("handformed:vase-design:v2", JSON.stringify(legacy));
    localStorage.removeItem("handformed:vase-design:v7");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("persistence-notice")).toContainText(
    "upgraded",
  );
  expect((await savedDesign(page)).schemaVersion).toBe(7);
  expect((await savedDesign(page)).crossSection).toBe("oval");

  await page.evaluate(() => {
    localStorage.setItem(
      "handformed:vase-design:v7",
      JSON.stringify({ schemaVersion: 7, bodyProfile: "invalid" }),
    );
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("persistence-notice")).toContainText(
    "could not open",
  );
  await expect(page.getByTestId("mode-wheel")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Transform, Surface, Finish, and protected Review purchasing remain functional", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("cross-section-custom").click();
  await page
    .getByTestId("main-vase-canvas")
    .locator("canvas")
    .evaluate((canvas) => {
      canvas.dataset.phaseThreeCamera = "preserved";
    });

  await page.getByTestId("step-transform").click();
  await expect(
    page.getByTestId("main-vase-canvas").locator("canvas"),
  ).toHaveAttribute("data-phase-three-camera", "preserved");
  await page.getByTestId("twist-amount").fill("55");
  await page.getByTestId("twist-influence-top").click();
  await page.getByTestId("transform-tool-lean").click();
  await page.getByTestId("lean-amount").fill("14");
  await page.getByTestId("lean-direction").fill("45");
  await page.getByTestId("transform-tool-taper").click();
  await page.getByTestId("taper-amount").fill("0.18");

  await page.getByTestId("step-surface").click();
  await page.getByTestId("geometry-style-faceted").click();
  await page.getByTestId("surface-pattern-wideRibs").click();
  await page.getByTestId("pattern-frequency").fill("10");
  await page.getByTestId("pattern-intensity-bold").click();
  await page.getByTestId("pattern-direction-spiral").click();
  await expect(page.getByTestId("pattern-controls")).toBeVisible();

  await page.getByTestId("step-finish").click();
  await page.getByTestId("rim-style-flared").click();
  await page.getByTestId("base-style-footed").click();
  await page.getByTestId("color-iceBlue").click();
  await page.getByTestId("material-silkPLA").click();
  await expect(page.getByTestId("material-translucentPLA")).toContainText(
    "Translucent PLA",
  );

  await page.getByTestId("step-review").click();
  await expect(page.getByTestId("panel-review")).toContainText(
    "Your finished form",
  );
  await expect(page.getByTestId("buy-stl")).toBeEnabled();
  await expect(page.getByTestId("commerce-setup")).toBeVisible();
  await page.getByRole("button", { name: "Order a Physical Vase" }).click();
  await expect(page.getByLabel("Customer name")).toBeVisible();
  await expect(page.getByText("Setup required").first()).toBeVisible();
  await page.getByTestId("buy-stl").click();
  await expect(page.getByLabel("Delivery email")).toBeVisible();
  await expect(page.getByText(/Missing:/).last()).toBeVisible();
  expect((await savedDesign(page)).schemaVersion).toBe(7);
});

test("Independent Sides and the separate View toolbar preserve modeling state", async ({
  page,
}) => {
  await openFreshStudio(page);
  await expect(page.getByTestId("view-orbit")).toBeVisible();
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("next-step").click();
  await page.getByTestId("profile-symmetry-independent").click();
  await page.getByTestId("profile-side-left").click();
  await page.getByTestId("body-profile-scale").fill("70");
  const independent = await savedDesign(page);
  expect(independent.angularBodyProfiles[16].profile[1].scale).toBe(70);
  expect(independent.angularBodyProfiles[0].profile[1].scale).toBe(50);

  await page.getByTestId("view-orbit").click();
  await expect(page.getByTestId("view-orbit")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("body-profile-overlay")).toHaveCount(0);
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-interaction-mode",
    "orbit",
  );
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-orbit-controls-enabled",
    "true",
  );
  const orbitOverlay = page.getByTestId("orbit-edit-overlay");
  await expect(orbitOverlay).toContainText("ORBIT MODE");
  const canvas = page.getByTestId("main-vase-canvas").locator("canvas");
  const bounds = await canvas.boundingBox();
  const overlayBounds = await orbitOverlay.boundingBox();
  expect(bounds).not.toBeNull();
  expect(overlayBounds).not.toBeNull();
  const beforeOrbitAzimuth = await page
    .getByTestId("vase-viewport")
    .getAttribute("data-camera-azimuth");
  await page.mouse.move(overlayBounds!.x + 20, overlayBounds!.y + 20);
  await page.mouse.down();
  await page.mouse.move(overlayBounds!.x + 110, overlayBounds!.y + 20, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(() =>
      page.getByTestId("vase-viewport").getAttribute("data-camera-azimuth"),
    )
    .not.toBe(beforeOrbitAzimuth);
  const beforeZoom = await page
    .getByTestId("vase-viewport")
    .getAttribute("data-camera-zoom");
  await page.mouse.move(bounds!.x + 24, bounds!.y + bounds!.height - 24);
  await page.mouse.wheel(0, -220);
  await expect
    .poll(() =>
      page.getByTestId("vase-viewport").getAttribute("data-camera-zoom"),
    )
    .not.toBe(beforeZoom);
  expect(await savedDesign(page)).toEqual(independent);
  const orbitedAzimuth = await page
    .getByTestId("vase-viewport")
    .getAttribute("data-camera-azimuth");
  await page.getByTestId("edit-this-view").click();
  await expect(page.getByTestId("body-profile-overlay")).toBeVisible();
  await expect(page.getByTestId("orbit-edit-overlay")).toHaveCount(0);
  await expect(page.getByTestId("shape-tool-profile")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-interaction-mode",
    "edit",
  );
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-orbit-controls-enabled",
    "false",
  );
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-profile-azimuth",
    orbitedAzimuth!,
  );

  await page.getByTestId("view-orbit").click();
  await page.getByRole("button", { name: "Front & Edit" }).click();
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-profile-azimuth",
    "1.5708",
  );

  await page.getByTestId("view-orbit").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("body-profile-overlay")).toBeVisible();

  await page.keyboard.down("Space");
  await expect(page.getByTestId("body-profile-overlay")).toHaveCount(0);
  await expect(page.getByTestId("orbit-edit-overlay")).toBeVisible();
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-orbit-controls-enabled",
    "true",
  );
  await page.keyboard.up("Space");
  await expect(page.getByTestId("body-profile-overlay")).toBeVisible();
  await expect(page.getByTestId("orbit-edit-overlay")).toHaveCount(0);

  for (let cycle = 0; cycle < 2; cycle += 1) {
    await page.getByTestId("view-orbit").click();
    await expect(page.getByTestId("orbit-edit-overlay")).toBeVisible();
    await page.getByTestId("edit-this-view").click();
    await expect(page.getByTestId("body-profile-overlay")).toBeVisible();
  }

  await page.getByTestId("body-profile-scale").focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-interaction-mode",
    "edit",
  );

  await page.getByRole("button", { name: "Top View", exact: true }).click();
  await expect(page.getByTestId("body-profile-unavailable")).toContainText(
    "Body Profile is unavailable from Top or Bottom View",
  );
  await page.getByRole("button", { name: "Return to Side View" }).click();
  await expect(page.getByTestId("body-profile-overlay")).toBeVisible();
});

test("Local Detail direct dragging commits a stronger protected deformation", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("mode-freeform").click();
  await page.getByTestId("next-step").click();
  await page.getByTestId("shape-tool-point").click();
  await page.getByTestId("detail-response-strong").click();
  const canvas = page.getByTestId("main-vase-canvas").locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const beforeOrbit = await savedDesign(page);
  await page.getByTestId("view-orbit").click();
  await expect(page.getByTestId("orbit-edit-overlay")).toBeVisible();
  await expect(page.getByTestId("vase-viewport")).toHaveAttribute(
    "data-orbit-controls-enabled",
    "true",
  );
  expect(await savedDesign(page)).toEqual(beforeOrbit);
  await page.getByTestId("edit-this-view").click();
  await expect(page.getByTestId("shape-tool-point")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("orbit-edit-overlay")).toHaveCount(0);
  await page.mouse.move(
    bounds!.x + bounds!.width * 0.57,
    bounds!.y + bounds!.height * 0.48,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds!.x + bounds!.width * 0.63,
    bounds!.y + bounds!.height * 0.48,
    { steps: 8 },
  );
  await page.mouse.up();
  const design = await savedDesign(page);
  expect(
    design.rings.some((ring: { localOffsets: { radialOffset: number }[] }) =>
      ring.localOffsets.some((offset) => Math.abs(offset.radialOffset) > 0.5),
    ),
  ).toBe(true);
  await expect(page.getByTestId("print-status")).not.toContainText(
    "Cannot Apply",
  );
});

test("touch Orbit rotates the camera and restores Body Profile", async ({
  page,
}) => {
  await openFreshStudio(page);
  await page.getByTestId("next-step").click();
  await page.getByTestId("view-orbit").click();
  const viewport = page.getByTestId("vase-viewport");
  const canvas = page.getByTestId("main-vase-canvas").locator("canvas");
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  const beforeAzimuth = await viewport.getAttribute("data-camera-azimuth");
  const startX = bounds!.x + bounds!.width * 0.24;
  const startY = bounds!.y + bounds!.height * 0.7;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: startX, y: startY, id: 17 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: startX + 100, y: startY, id: 17 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
  await expect
    .poll(() => viewport.getAttribute("data-camera-azimuth"))
    .not.toBe(beforeAzimuth);
  await page.getByTestId("edit-this-view").click();
  await expect(page.getByTestId("body-profile-overlay")).toBeVisible();
});

test("landing morph becomes static for reduced motion and mobile layout does not overflow", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByTestId("landing-vase-morph")).toHaveAttribute(
    "data-motion",
    "reduced",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.goto("/studio");
  await expect(page.getByTestId("studio-app")).toHaveAttribute(
    "data-ready",
    "true",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
});

test("Review exposes separate physical-request and STL checkout forms", async ({
  page,
}) => {
  await page.route("**/api/commerce/config", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        environment: "development",
        physical: { ready: true, emailReady: true, missingRequired: [] },
        digital: {
          checkoutReady: true,
          fulfillmentReady: true,
          emailReady: true,
          missingCheckout: [],
          missingFulfillment: [],
        },
        services: {
          supabase: true,
          stripeTestMode: true,
          stripePrice: true,
          stripeWebhook: true,
          applicationBaseUrl: true,
          resend: true,
        },
      }),
    });
  });
  await openFreshStudio(page);
  await page.getByTestId("step-review").click();
  await page.getByRole("button", { name: "Order a Physical Vase" }).click();
  await expect(page.getByLabel("Customer name")).toBeVisible();
  await expect(page.getByLabel("ZIP or postal code")).toBeVisible();
  await page.getByRole("button", { name: "Order a Physical Vase" }).click();
  await page.getByTestId("buy-stl").click();
  await expect(page.getByLabel("Delivery email")).toBeVisible();
  await expect(
    page.getByText("Stripe-hosted test checkout · fixed price $9.99 USD."),
  ).toBeVisible();
});

test("Review explains the physical-only configuration state", async ({
  page,
}) => {
  await page.route("**/api/commerce/config", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        environment: "development",
        physical: { ready: true, emailReady: false, missingRequired: [] },
        digital: {
          checkoutReady: false,
          fulfillmentReady: false,
          emailReady: false,
          missingCheckout: [
            "STRIPE_SECRET_KEY",
            "STRIPE_STL_PRICE_ID",
            "APP_BASE_URL",
          ],
          missingFulfillment: ["STRIPE_WEBHOOK_SECRET"],
        },
        services: {
          supabase: true,
          stripeTestMode: false,
          stripePrice: false,
          stripeWebhook: false,
          applicationBaseUrl: false,
          resend: false,
        },
      }),
    });
  });
  await openFreshStudio(page);
  await page.getByTestId("step-review").click();
  await page.getByRole("button", { name: "Order a Physical Vase" }).click();
  await expect(
    page.getByText(
      "The request will be saved, but confirmation email delivery is currently unavailable.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Submit quote request" }),
  ).toBeEnabled();
  await page.getByTestId("buy-stl").click();
  await expect(
    page.getByText(
      "Missing: STRIPE_SECRET_KEY, STRIPE_STL_PRICE_ID, APP_BASE_URL.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue to Stripe" }),
  ).toBeDisabled();
});

test("Review explains checkout without fulfillment configuration", async ({
  page,
}) => {
  await page.route("**/api/commerce/config", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        environment: "development",
        physical: { ready: true, emailReady: false, missingRequired: [] },
        digital: {
          checkoutReady: true,
          fulfillmentReady: false,
          emailReady: false,
          missingCheckout: [],
          missingFulfillment: ["STRIPE_WEBHOOK_SECRET"],
        },
        services: {
          supabase: true,
          stripeTestMode: true,
          stripePrice: true,
          stripeWebhook: false,
          applicationBaseUrl: true,
          resend: false,
        },
      }),
    });
  });
  await openFreshStudio(page);
  await page.getByTestId("step-review").click();
  await page.getByTestId("buy-stl").click();
  await expect(
    page.getByText(
      "Checkout is configured, but verified webhook fulfillment still requires setup before testing a purchase.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue to Stripe" }),
  ).toBeEnabled();
});

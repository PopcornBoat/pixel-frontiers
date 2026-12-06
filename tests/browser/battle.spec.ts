import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const boardSize = 24;

async function tileColor(page: Page, x: number, y: number): Promise<number[]> {
  return page.locator("#map").evaluate(
    (canvas: HTMLCanvasElement, cell) => {
      const size = canvas.width / 24;
      return Array.from(
        canvas
          .getContext("2d")!
          .getImageData(cell.x * size + 1, cell.y * size + 2, 1, 1).data,
      );
    },
    { x, y },
  );
}

async function pick(
  page: Page,
  x: number,
  y: number,
  touch: boolean,
): Promise<void> {
  const canvas = page.locator("#map");
  const bounds = (await canvas.boundingBox())!;
  const position = {
    x: ((x + 0.5) * bounds.width) / boardSize,
    y: ((y + 0.5) * bounds.height) / boardSize,
  };
  if (touch) await canvas.tap({ position });
  else await canvas.click({ position });
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Pixel Frontiers" }),
  ).toBeVisible();
});

for (const team of ["Blue", "Red"] as const) {
  test(`${team} starts at the bottom and can build two extra barracks during automatic training`, async ({
    page,
    hasTouch,
  }) => {
    const side = team.toLowerCase();
    const enemy = team === "Blue" ? "Red" : "Blue";
    const time = page.getByLabel("Battle time");
    const pause = page.getByRole("button", { name: "Pause", exact: true });
    const hold = page.getByRole("button", { name: "Hold ground", exact: true });
    const build = page.getByRole("button", { name: "Build barracks" });
    const buildings = page.locator(`#${side}-barracks`);
    await expect(pause).toBeDisabled();
    await page.clock.runFor(2_000);
    await expect(time).toHaveText("00:00");
    await page.getByRole("button", { name: `Play ${team}` }).click();
    await expect(page.locator("#current-order")).toHaveText(
      `Attacking ${enemy} HQ`,
    );
    await expect(page.locator(`#${side}-player`)).toBeVisible();
    await expect(hold).toHaveAccessibleDescription("Defend nearby land");
    await expect(build).toHaveAccessibleDescription(
      "30 Supply · Train troops here",
    );
    await page.clock.runFor(100);
    const [topRed, topGreen] = await tileColor(page, 4, 4);
    const [bottomRed, bottomGreen] = await tileColor(page, 4, 19);
    expect(topRed > topGreen).toBe(enemy === "Red");
    expect(bottomRed > bottomGreen).toBe(team === "Red");

    await hold.click();
    await build.click();
    await pick(page, 12, 15, Boolean(hasTouch));
    await expect(buildings).toHaveText("2/3");
    await expect(page.locator("#training-cost")).toHaveText(
      "Training −20/unit",
    );

    await build.click();
    await pick(page, 12, 14, Boolean(hasTouch));
    await expect(page.getByRole("status")).toContainText(/Build ready in \d+s/);
    await page.clock.runFor(11_000);
    await pick(page, 12, 14, Boolean(hasTouch));
    await expect(buildings).toHaveText("3/3");
    await expect(page.getByRole("status")).toHaveText("Barracks built at M15.");
  });
}

test("pauses, previews illegal builds and applies queued commands on resume", async ({
  page,
  hasTouch,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("button", { name: "Play Blue" }).click();
  const time = page.getByLabel("Battle time");
  const feedback = page.getByRole("status");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const stoppedAt = await time.textContent();
  await page.clock.runFor(2_500);
  await expect(time).toHaveText(stoppedAt!);
  await expect(page.locator("#blue-barracks")).toHaveText("1/3");
  await page.getByRole("button", { name: "Build barracks" }).click();
  await pick(page, 12, 7, Boolean(hasTouch));
  await expect(feedback).toContainText("Enemy territory");
  await pick(page, 12, 13, Boolean(hasTouch));
  await expect(feedback).toHaveText("Order queued for resume.");
  await page.getByRole("button", { name: "Hold ground", exact: true }).click();
  await page.clock.runFor(1_000);
  await expect(page.locator("#blue-barracks")).toHaveText("1/3");
  await page.getByRole("button", { name: "Resume" }).click();
  await page.clock.runFor(600);
  await expect(page.locator("#blue-barracks")).toHaveText("2/3");
  await expect(page.locator("#current-order")).toHaveText("Holding ground");
  await page.getByRole("button", { name: "Attack HQ" }).click();
  await expect(page.locator("#current-order")).toHaveText("Attacking Red HQ");
  expect(errors).toEqual([]);
});

test("captures a neutral tile, shows its new income and builds there", async ({
  page,
  hasTouch,
}) => {
  await page.getByRole("button", { name: "Play Blue" }).click();
  const color = () => tileColor(page, 4, 12);
  await page.clock.runFor(200);
  const neutral = await color();
  await expect(page.locator("#territory-income")).toHaveText("Land +0/s");
  const build = page.getByRole("button", { name: "Build barracks" });
  await build.click();
  await pick(page, 12, 15, Boolean(hasTouch));
  await expect(page.locator("#blue-barracks")).toHaveText("2/3");
  const capture = page.getByRole("button", { name: "Capture land" });
  await expect(capture).toHaveAccessibleDescription(
    "Send troops to claim a tile",
  );
  await capture.click();
  await expect(page.getByRole("status")).toContainText(
    "Select a neutral or enemy tile touching land you own",
  );
  await pick(page, 4, 12, Boolean(hasTouch));
  await expect(page.locator("#current-order")).toHaveText("Attacking E13");
  await page.clock.runFor(23_000);
  expect(
    Number(await page.locator("#blue-tiles").textContent()),
  ).toBeGreaterThan(263);
  expect(await color()).not.toEqual(neutral);
  await expect(page.locator("#territory-income")).toHaveText(/Land \+[1-4]\/s/);
  await build.click();
  await pick(page, 4, 12, Boolean(hasTouch));
  await expect(page.getByRole("status")).toHaveText("Barracks built at E13.");
  await expect(page.locator("#blue-barracks")).toHaveText("3/3");
});

test("stops in the background and resumes without catch-up", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Play Blue" }).click();
  const time = page.getByLabel("Battle time");
  await page.clock.runFor(1_100);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const before = (await time.textContent())!;
  await page.clock.runFor(12_000);
  await expect(time).toHaveText(before);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(1_150);
  const seconds = (value: string) =>
    value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  const elapsed = seconds((await time.textContent())!) - seconds(before);
  expect(elapsed).toBeGreaterThanOrEqual(1);
  expect(elapsed).toBeLessThanOrEqual(3);
});

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const boardSize = 24;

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

test("pauses, previews illegal builds and applies queued commands on resume", async ({
  page,
  hasTouch,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const time = page.getByLabel("Battle time");
  const feedback = page.getByRole("status");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const stoppedAt = await time.textContent();
  await page.clock.runFor(2_500);
  await expect(time).toHaveText(stoppedAt!);
  await expect(page.locator("#blue-barracks")).toHaveText("1/3");
  await page.getByRole("button", { name: "Build barracks" }).click();
  await pick(page, 16, 12, Boolean(hasTouch));
  await expect(feedback).toContainText("Enemy territory");
  await pick(page, 10, 12, Boolean(hasTouch));
  await expect(feedback).toHaveText("Order queued for resume.");
  await page.getByRole("button", { name: "Hold", exact: true }).click();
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

test("advances on a targeted neutral tile, redraws the new owner and builds there", async ({
  page,
  hasTouch,
}) => {
  const canvas = page.locator("#map");
  const color = () =>
    canvas.evaluate((element: HTMLCanvasElement) => {
      const tile = element.width / 24;
      return Array.from(
        element
          .getContext("2d")!
          .getImageData(11 * tile + 1, 4 * tile + 2, 1, 1).data,
      );
    });
  await page.clock.runFor(200);
  const neutral = await color();
  await page.getByRole("button", { name: "Target tile" }).click();
  await pick(page, 11, 4, Boolean(hasTouch));
  await expect(page.locator("#current-order")).toHaveText("Attacking L5");
  await page.clock.runFor(35_000);
  expect(
    Number(await page.locator("#blue-tiles").textContent()),
  ).toBeGreaterThan(263);
  expect(await color()).not.toEqual(neutral);
  await page.getByRole("button", { name: "Build barracks" }).click();
  await pick(page, 11, 4, Boolean(hasTouch));
  await expect(page.getByRole("status")).toHaveText("Barracks built at L5.");
  await expect(page.locator("#blue-barracks")).toHaveText("2/3");
});

test("stops in the background and resumes without catch-up", async ({
  page,
}) => {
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

import { expect, test } from "@playwright/test";

// The instant demo page. The API is stubbed; nothing is created.
test("nothing is created until the visitor asks, and a refusal is explained", async ({ page }) => {
  let starts = 0;
  await page.route("**/api/v1/demo/start", (route) => {
    if (route.request().method() === "POST") starts += 1;
    return route.fulfill({
      status: 403,
      headers: { "access-control-allow-origin": "*" },
      json: { error: "Instant demos are switched off right now." },
    });
  });
  await page.goto("/demo");
  const open = page.getByRole("button", { name: "Open demo clinic" });
  await expect(open).toBeVisible();
  expect(starts).toBe(0);
  await open.click();
  await expect(page.getByRole("alert")).toContainText("switched off");
  await expect(open).toBeEnabled();
});

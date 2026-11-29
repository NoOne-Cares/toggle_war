import { expect, test, type Page } from "@playwright/test";

// The public charting challenge needs no backend. The flag service is stubbed
// here so each variant can be forced and the events it receives inspected.
const GATEWAY = "http://flags.challenge.test";

interface SentEvent {
  event: string;
  value: string | null;
  identifier: string;
}

async function stubFlags(page: Page, variant: "control" | "three_d") {
  const events: SentEvent[] = [];
  await page.route("**/flagsmith-config.json", (route) =>
    route.fulfill({ json: { gatewayUrl: GATEWAY, environmentKey: "test-key" } }),
  );
  await page.route(`${GATEWAY}/**`, async (route) => {
    const request = route.request();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.url().includes("/v1/events")) {
      events.push(...(request.postDataJSON() as { events: SentEvent[] }).events);
      return route.fulfill({ status: 202, headers, json: { accepted: 1, rejected: [] } });
    }
    return route.fulfill({
      headers,
      json: {
        traits: [],
        flags: [
          {
            feature: { id: 1, name: "tooth_chart_style" },
            enabled: true,
            feature_state_value: variant === "three_d" ? "3d" : "2d",
            variant,
            metadata: { experiment: { id: 7, name: "chart", in_experiment: true } },
          },
        ],
      },
    });
  });
  return events;
}

const names = (events: SentEvent[]) => events.map((e) => e.event);

test("a full game on the flat chart records one measured run", async ({ page }) => {
  const events = await stubFlags(page, "control");
  await page.goto("/challenge");

  const start = page.getByRole("button", { name: "Start" });
  await expect(start).toBeEnabled();
  // Loading the page alone is not an exposure.
  expect(events).toHaveLength(0);
  await start.click();

  await page.getByRole("button", { name: /^Tooth 35,/ }).click();
  await expect(page.getByRole("status")).toContainText("That was tooth 35");
  for (const [tooth, surface] of [
    [36, "Occlusal"],
    [11, "Mesial"],
    [47, "Distal"],
  ] as const) {
    await page.getByRole("button", { name: new RegExp(`^Tooth ${tooth},`) }).click();
    await page.getByRole("button", { name: surface, exact: true }).click();
  }
  await expect(page.getByRole("button", { name: "Challenge a friend" })).toBeVisible();

  await expect.poll(() => names(events)).toContain("task_ms");
  expect(names(events)).toEqual(["$flag_exposure", "wrong_tooth", "challenge_completed", "task_ms"]);
  expect(events[0].value).toBe("control");
  expect(new Set(events.map((e) => e.identifier)).size).toBe(1);

  // A replay is practice: nothing more is recorded.
  await page.getByRole("button", { name: "Play again (practice)" }).click();
  await page.getByRole("button", { name: "Give up" }).click();
  await page.waitForTimeout(3500);
  expect(events).toHaveLength(4);
});

test("giving up on the 3D chart records exposure and abandonment", async ({ page }) => {
  const events = await stubFlags(page, "three_d");
  await page.goto("/challenge");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Tooth 36,/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Give up" }).click();
  await expect.poll(() => names(events)).toContain("challenge_abandoned");
  expect(names(events)).toEqual(["$flag_exposure", "challenge_abandoned"]);
  expect(events[0].value).toBe("three_d");
});

test("the game still works when the flag service is down", async ({ page }) => {
  await page.route("**/flagsmith-config.json", (route) =>
    route.fulfill({ json: { gatewayUrl: GATEWAY, environmentKey: "test-key" } }),
  );
  await page.route(`${GATEWAY}/**`, (route) => route.abort());
  await page.goto("/challenge");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("button", { name: /^Tooth 36,/ })).toBeVisible();
});

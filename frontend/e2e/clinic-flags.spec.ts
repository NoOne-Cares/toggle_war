import { expect, test, type Page } from "@playwright/test";

// The Flagsmith-gated beta tab. The API and the flag service are stubbed, so no
// backend is needed.
const GATEWAY = "http://flags.clinic.test";

async function open(page: Page, flagOn: boolean) {
  const identities: { identifier: string; traits: { trait_key: string; trait_value: unknown }[] }[] = [];
  await page.context().addCookies(
    ["predent_auth_token", "predent_refresh_token"].map((name) => ({ name, value: "stub", url: "http://localhost:5199" })),
  );
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, "");
    const data: Record<string, unknown> = {
      "/auth/me": {
        id: "u1",
        firstName: "Asha",
        lastName: "Rao",
        displayName: "Asha Rao",
        roles: ["Org Admin"],
        email: "asha@example.test",
        phone: null,
        status: "active",
      },
      "/organization": { id: "org-42", name: "Test Clinic", slug: "test", status: "active", contactNumbers: [] },
      "/subscription/entitlements": { accessState: "full", planCode: "pro_plus", features: ["analytics"] },
    };
    return path in data
      ? route.fulfill({ json: { data: data[path] } })
      : route.fulfill({ status: 404, json: { error: "not stubbed" } });
  });
  await page.route("**/flagsmith-config.json", (route) =>
    route.fulfill({ json: { gatewayUrl: GATEWAY, environmentKey: "test-key" } }),
  );
  await page.route(`${GATEWAY}/**`, (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    identities.push(route.request().postDataJSON());
    return route.fulfill({
      headers,
      json: {
        traits: [],
        flags: [{ feature: { id: 1, name: "analytics_v2_beta" }, enabled: flagOn, feature_state_value: null }],
      },
    });
  });
  await page.goto("/admin/analytics");
  return identities;
}

test("a clinic with the flag sees the beta tab", async ({ page }) => {
  const identities = await open(page, true);
  await expect(page.getByRole("tab", { name: "Highlights (beta)" })).toBeVisible();
  // The clinic is the identity; only its plan is sent.
  expect(identities[0].identifier).toBe("org:org-42");
  expect(identities[0].traits).toEqual([expect.objectContaining({ trait_key: "plan", trait_value: "pro_plus" })]);
  expect(JSON.stringify(identities)).not.toContain("asha");
});

test("a clinic without the flag does not", async ({ page }) => {
  const identities = await open(page, false);
  await expect.poll(() => identities.length).toBeGreaterThan(0);
  await expect(page.getByRole("tab", { name: "Summary" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Highlights (beta)" })).toHaveCount(0);
});

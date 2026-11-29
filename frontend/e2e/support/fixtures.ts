import { test as base, expect, type Page } from "@playwright/test";

import { createClinic, type Clinic } from "./api.ts";

// Cookie names the app keeps its session in (src/lib/axios.ts).
export const AUTH_COOKIE = "predent_auth_token";
export const REFRESH_COOKIE = "predent_refresh_token";

type Fixtures = {
  /** A freshly registered, verified clinic whose owner is Org Admin + Doctor. */
  clinic: Clinic;
  /** `page`, already signed in as the clinic owner. */
  signedIn: Page;
  /** Console errors and uncaught exceptions; every test fails if any appear. */
  consoleErrors: string[];
};

// A failed request is logged by the browser itself as a console error; those are
// asserted on by the tests that provoke them, so only app-level errors count here.
const IGNORED = [/Failed to load resource/i, /\[vite\]/i, /Download the React DevTools/i];

export const test = base.extend<Fixtures>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() !== "error" && msg.type() !== "warning") return;
        const text = msg.text();
        if (msg.type() === "warning" && !/React|Warning:/.test(text)) return;
        if (!IGNORED.some((re) => re.test(text))) errors.push(text);
      });
      page.on("pageerror", (error) => errors.push(`Uncaught: ${error.message}`));
      await use(errors);
      expect(errors, "console errors / uncaught exceptions").toEqual([]);
    },
    { auto: true },
  ],

  // Playwright reads a fixture's dependencies from this destructuring; it has none.
  // eslint-disable-next-line no-empty-pattern
  clinic: async ({}, use) => {
    await use(await createClinic());
  },

  signedIn: async ({ page, clinic, baseURL }, use) => {
    // The same cookies a sign-in leaves behind, so each test starts inside the app.
    await page.context().addCookies([
      { name: AUTH_COOKIE, value: clinic.accessToken, url: baseURL! },
      { name: REFRESH_COOKIE, value: clinic.refreshToken, url: baseURL! },
    ]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin/);
    await use(page);
  },
});

export { expect };

/** Signs in through the login form, the way a person does. */
export async function signIn(
  page: Page,
  clinic: Pick<Clinic, "slug" | "email" | "password">,
  { remember = false }: { remember?: boolean } = {},
) {
  await page.goto("/auth/login");
  await page.getByLabel("Clinic ID").fill(clinic.slug);
  await page.getByLabel("Email").fill(clinic.email);
  await page.getByLabel("Password", { exact: true }).fill(clinic.password);
  if (remember) await page.getByLabel("Remember me").check();
  await page.getByRole("button", { name: "Sign in" }).click();
}

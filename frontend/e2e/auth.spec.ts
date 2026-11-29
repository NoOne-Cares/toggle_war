import {
  PASSWORD,
  PLACEHOLDER_OTP,
  call,
  createClinic,
  uniqueId,
} from "./support/api.ts";
import {
  AUTH_COOKIE,
  REFRESH_COOKIE,
  expect,
  signIn,
  test,
} from "./support/fixtures.ts";

test.describe("registration", () => {
  test("a dentist-owner registers a clinic, verifies by OTP and lands in the admin area", async ({
    page,
  }) => {
    const id = uniqueId();
    const slug = `e2e-${id}`;
    const email = `new-${id}@e2e.predent.test`;
    const clinicName = `Smile Studio ${id}`;

    await page.goto("/auth/register");
    await expect(page.getByText("Step 1 of 3")).toBeVisible();

    // Step 1: validation stops an empty form from advancing.
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("First name is required")).toBeVisible();

    await page.getByLabel("First name").fill("Meera");
    await page.getByLabel("Last name").fill("Rao");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);

    // "Are you a dentist?" collects the dentist details in a dialog.
    await page.getByLabel("Are you a dentist?").click();
    const dialog = page.getByRole("dialog", { name: "Your dentist details" });
    await dialog.getByRole("button", { name: "Save details" }).click();
    await expect(
      dialog.locator("p", { hasText: "Select a department" }),
    ).toBeVisible();
    await dialog.getByLabel("Dental department").click();
    await page.getByRole("option", { name: "Orthodontics" }).click();
    await dialog.getByLabel("Registration number").fill(`DCI-${id}`);
    await dialog.getByRole("button", { name: "Save details" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`Orthodontics · DCI-${id}`)).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();

    // Step 2: the clinic.
    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    await page.getByLabel("Clinic name").fill(clinicName);
    await page.getByLabel("Clinic ID").fill(slug);
    await page.getByLabel("Registration number").fill(`REG-${id}`);
    await page.getByLabel("Clinic contact number").fill("98765 43210");
    await page.getByRole("button", { name: "Next" }).click();

    // Step 3: the address.
    await expect(page.getByText("Step 3 of 3")).toBeVisible();
    await page.getByLabel("Address line 1").fill("4 Residency Road");
    await page.getByLabel("City").fill("Bengaluru");
    await page.getByLabel("State").fill("Karnataka");
    await page.getByLabel("Postal code").fill("560025");
    await page.getByRole("button", { name: "Create account" }).click();

    // Verification: a wrong code is refused, the right one signs in.
    await expect(page).toHaveURL(/\/auth\/verify-email$/);
    await expect(page.getByText(email)).toBeVisible();
    await page.getByRole("textbox").fill("000000");
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.getByText("Invalid or expired OTP")).toBeVisible();
    await page.getByRole("textbox").clear();
    await page.getByRole("textbox").fill(PLACEHOLDER_OTP);
    await page.getByRole("button", { name: "Verify email" }).click();

    // Org Admin + Doctor lands in the admin area, with the clinic's own name in the sidebar.
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByText(clinicName)).toBeVisible();
  });

  test("a taken Clinic ID is reported on that field, back on its step", async ({
    page,
  }) => {
    const taken = await createClinic({ dentist: false });
    const id = uniqueId();

    await page.goto("/auth/register");
    await page.getByLabel("First name").fill("Kiran");
    await page.getByLabel("Last name").fill("Das");
    await page.getByLabel("Email").fill(`dup-${id}@e2e.predent.test`);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Clinic name").fill("Duplicate Dental");
    await page.getByLabel("Clinic ID").fill(taken.slug);
    await page.getByLabel("Registration number").fill(`REG-${id}`);
    await page.getByLabel("Clinic contact number").fill("98765 43210");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Address line 1").fill("1 Test Street");
    await page.getByLabel("City").fill("Pune");
    await page.getByLabel("State").fill("Maharashtra");
    await page.getByLabel("Postal code").fill("411001");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    await expect(
      page.getByText("Organization slug is already taken"),
    ).toBeVisible();
    await expect(page.getByLabel("Clinic ID")).toBeFocused();
  });

  test("the server's own validation messages reach the form fields", async ({
    page,
  }) => {
    const id = uniqueId();
    await page.goto("/auth/register");
    await page.getByLabel("First name").fill("Anil");
    await page.getByLabel("Last name").fill("Kumar");
    await page.getByLabel("Email").fill(`val-${id}@e2e.predent.test`);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Clinic name").fill("Validation Dental");
    await page.getByLabel("Clinic ID").fill(`e2e-${id}`);
    await page.getByLabel("Registration number").fill(`REG-${id}`);
    await page.getByLabel("Clinic contact number").fill("98765 43210");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Address line 1").fill("1 Test Street");
    await page.getByLabel("City").fill("Pune");
    await page.getByLabel("State").fill("Maharashtra");
    // The form has no length limit here; the API allows at most 20 characters.
    await page.getByLabel("Postal code").fill("4".repeat(25));
    await page.getByRole("button", { name: "Create account" }).click();

    // The API's message lands on the field. Before the fix the details were
    // never read and the page showed only "Validation failed".
    await expect(page.getByText(/at most 20 character/i)).toBeVisible();
    await expect(page.getByText("Validation failed")).toBeHidden();
    await expect(page.getByLabel("Postal code")).toBeFocused();
  });
});

test.describe("sign-in", () => {
  test("wrong password is refused with the API's message", async ({
    page,
    clinic,
  }) => {
    await signIn(page, { ...clinic, password: "not-the-password" });
    await expect(page.getByText("Invalid credentials")).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login$/);
  });

  test("the form validates before calling the API", async ({ page }) => {
    await page.goto("/auth/login");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Clinic ID is required")).toBeVisible();
    await expect(page.getByText("Email is required")).toBeVisible();
    await expect(page.getByText("Password is required")).toBeVisible();
  });

  test("an unverified account is sent to verification, then signed in", async ({
    page,
  }) => {
    const id = uniqueId();
    const slug = `e2e-${id}`;
    const email = `unverified-${id}@e2e.predent.test`;
    await call("POST", "/auth/register", {
      body: {
        organizationName: `Pending Dental ${id}`,
        organizationSlug: slug,
        clinicRegistrationNumber: `REG-${id}`,
        contactNumbers: ["+919876543210"],
        addressLine1: "1 Test Street",
        city: "Pune",
        state: "Maharashtra",
        postalCode: "411001",
        firstName: "Neha",
        lastName: "Iyer",
        email,
        password: PASSWORD,
      },
    });

    await signIn(page, { slug, email, password: PASSWORD });
    await expect(page).toHaveURL(/\/auth\/verify-email$/);
    await page.getByRole("textbox").fill(PLACEHOLDER_OTP);
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("sign in, survive a reload, sign out", async ({ page, clinic }) => {
    await signIn(page, clinic);
    await expect(page).toHaveURL(/\/admin$/);
    // The sidebar names the clinic (it used to fall back to "Workspace").
    await expect(page.getByText(clinic.name)).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByText(clinic.name)).toBeVisible();

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/auth\/login$/);

    // The session is gone: protected pages send back to sign-in.
    await page.goto("/admin/patients");
    await expect(page).toHaveURL(/\/auth\/login$/);
  });

  test("returns to the page that asked for sign-in", async ({
    page,
    clinic,
  }) => {
    await page.goto("/admin/appointments?tab=calendar&view=week");
    await expect(page).toHaveURL(/\/auth\/login$/);
    await signIn(page, clinic);
    // Used to land on /admin: the guest guard redirected before the login page could.
    await expect(page).toHaveURL(
      /\/admin\/appointments\?tab=calendar&view=week$/,
    );
  });

  test("'Remember me' keeps the session in persistent cookies", async ({
    page,
    clinic,
  }) => {
    await signIn(page, clinic, { remember: true });
    await expect(page).toHaveURL(/\/admin$/);
    const cookies = await page.context().cookies();
    const refresh = cookies.find((c) => c.name === REFRESH_COOKIE);
    // A session cookie has expires -1; a remembered one lasts about 30 days.
    expect(refresh?.expires ?? -1).toBeGreaterThan(Date.now() / 1000 + 86_400);
  });

  test("a signed-in user is kept out of the sign-in pages", async ({
    signedIn,
  }) => {
    await signedIn.goto("/auth/login");
    await expect(signedIn).toHaveURL(/\/admin$/);
    await signedIn.goto("/auth/register");
    await expect(signedIn).toHaveURL(/\/admin$/);
  });
});

test.describe("session", () => {
  test("an expired access token is refreshed silently", async ({
    signedIn,
    clinic,
  }) => {
    const page = signedIn;
    // Replace the access token with a bad one: the API answers 401, the app
    // refreshes with the refresh token and retries, and the user never notices.
    await page.context().addCookies([
      { name: AUTH_COOKIE, value: "expired.token.value", url: page.url() },
    ]);
    const refreshed = page.waitForResponse(
      (res) => res.url().endsWith("/auth/refresh") && res.status() === 200,
    );
    await page.goto("/admin/patients");
    await refreshed;
    await expect(page.getByRole("heading", { name: "Patients" })).toBeVisible();
    await expect(page.getByText(clinic.name)).toBeVisible();

    const token = (await page.context().cookies()).find(
      (c) => c.name === AUTH_COOKIE,
    );
    expect(token?.value).not.toBe("expired.token.value");
  });

  test("a revoked session sends the user back to sign-in", async ({
    signedIn,
    clinic,
  }) => {
    // Sign the session out on the server, then spoil the access token.
    await call("POST", "/auth/logout", {
      body: { refreshToken: clinic.refreshToken },
    });
    await signedIn.context().addCookies([
      { name: AUTH_COOKIE, value: "expired.token.value", url: signedIn.url() },
    ]);
    await signedIn.goto("/admin/patients");
    await expect(signedIn).toHaveURL(/\/auth\/login$/);
    const names = (await signedIn.context().cookies()).map((c) => c.name);
    expect(names).not.toContain(REFRESH_COOKIE);
  });

  test("the API being unreachable keeps the session and offers a retry", async ({
    signedIn,
  }) => {
    const page = signedIn;
    // Before the fix a single failed /auth/me on startup signed the user out.
    await page.route("**/auth/me", (route) => route.abort("connectionrefused"));
    await page.reload();
    await expect(page.getByText("Can't reach Predent")).toBeVisible();

    await page.unroute("**/auth/me");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(
      page.getByRole("button", { name: "Account menu" }),
    ).toBeVisible();
  });
});

test.describe("links and unsupported flows", () => {
  test("the emailed invite link opens the accept-invite form with its token", async ({
    page,
  }) => {
    await page.goto("/invites/accept?token=not-a-real-invite-token");
    await expect(page).toHaveURL(
      /\/auth\/accept-invite\?token=not-a-real-invite-token$/,
    );
    await expect(
      page.getByRole("heading", { name: "Accept invitation" }),
    ).toBeVisible();

    // A bad token is refused by the API, and the reason is shown.
    await page.getByLabel("First name").fill("Test");
    await page.getByLabel("Last name").fill("Invitee");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Join clinic" }).click();
    await expect(page.getByText(/invalid/i)).toBeVisible();
  });

  test("forgot password explains the process without calling a missing endpoint", async ({
    page,
  }) => {
    const calls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/")) calls.push(req.url());
    });
    await page.goto("/auth/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/auth\/forgot-password$/);
    await expect(
      page.getByText(/ask your clinic's administrator/i),
    ).toBeVisible();
    await page.goto("/auth/reset-password?token=abc");
    await expect(page).toHaveURL(/\/auth\/forgot-password$/);
    expect(calls.filter((u) => /forgot|reset|google/.test(u))).toEqual([]);
  });

  test("an unknown address falls back to sign-in instead of a crash page", async ({
    page,
  }) => {
    await page.goto("/definitely/not/a/page");
    await expect(page).toHaveURL(/\/auth\/login$/);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  });
});

import { call, uniqueId } from "./support/api.ts";
import { expect, test } from "./support/fixtures.ts";

test.describe("users", () => {
  test("invites a receptionist, lists the invite, then cancels it", async ({
    signedIn: page,
  }) => {
    const email = `reception-${uniqueId()}@e2e.predent.test`;
    await page.goto("/admin/users");

    await page.getByRole("button", { name: "Invite user" }).click();
    const dialog = page.getByRole("dialog", { name: "Invite user" });
    // No email yet, nothing to send.
    await expect(dialog.getByRole("button", { name: "Send invite" })).toBeDisabled();
    await dialog.getByLabel("Email").fill(email);
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: "Receptionist" }).click();
    await dialog.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByText(`Invitation sent to ${email}`)).toBeVisible();

    const row = page.getByRole("row").filter({ hasText: email });
    await expect(row).toContainText("Receptionist");
    await expect(row).toContainText("Invited");

    await row.getByRole("button", { name: `Actions for ${email}` }).click();
    await page.getByRole("menuitem", { name: "Cancel invitation" }).click();
    await page
      .getByRole("alertdialog", { name: "Cancel this invitation?" })
      .getByRole("button", { name: "Cancel invitation" })
      .click();
    await expect(page.getByText("Invitation cancelled")).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test("a dentist invite needs the dentist's details", async ({
    signedIn: page,
  }) => {
    await page.goto("/admin/users");
    // Opened straight away, possibly before the team has loaded: the default
    // calendar colour must still skip the owner's (it used to pick it: a 409).
    await page.getByRole("button", { name: "Invite user" }).click();
    const dialog = page.getByRole("dialog", { name: "Invite user" });
    await dialog.getByLabel("Email").fill(`dentist-${uniqueId()}@e2e.predent.test`);
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: "Dentist" }).click();
    await expect(dialog.getByRole("button", { name: "Send invite" })).toBeDisabled();

    await dialog.getByText("Select a department").click();
    await page.getByRole("option", { name: "Endodontics" }).click();
    await dialog.getByLabel("Registration number").fill(`DCI-${uniqueId()}`);
    await expect(dialog.getByRole("radio", { name: "#0A84FF (already in use)" })).toBeDisabled();
    await expect(dialog.getByRole("radio", { checked: true })).not.toHaveAccessibleName(
      "#0A84FF",
    );
    await dialog.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByText(/Invitation sent to/)).toBeVisible();
  });

  test("inviting someone already on the team explains why it can't", async ({
    signedIn: page,
    clinic,
  }) => {
    await page.goto("/admin/users");
    await page.getByRole("button", { name: "Invite user" }).click();
    const dialog = page.getByRole("dialog", { name: "Invite user" });
    await dialog.getByLabel("Email").fill(clinic.email);
    await dialog.getByRole("button", { name: "Send invite" }).click();
    await expect(
      dialog.getByText("A user with this email already belongs to your organization"),
    ).toBeVisible();
  });

  test("the owner's own row: no silent role loss, no self-removal", async ({
    signedIn: page,
    clinic,
  }) => {
    await page.goto("/admin/users");
    const row = page.getByRole("row").filter({ hasText: clinic.email });
    await expect(row).toContainText("Admin, Dentist");

    // "Remove from clinic" is never offered on your own account.
    const actions = row.getByRole("button", { name: /^Actions for/ });
    await actions.click();
    await expect(page.getByRole("menuitem", { name: "Remove from clinic" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Change role" }).click();

    // Saving the same role used to send PATCH /users/{id}/role, which replaced
    // Admin + Dentist with Admin alone. Now there is nothing to save.
    const dialog = page.getByRole("dialog", { name: "Change role" });
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    const users = await call<{ id: string; roles: string[] }[]>("GET", "/users", {
      token: clinic.accessToken,
    });
    expect(users.find((u) => u.id === clinic.userId)?.roles.sort()).toEqual([
      "Doctor",
      "Org Admin",
    ]);
  });
});

test.describe("profile", () => {
  test("a name change saves for someone without a phone number", async ({
    signedIn: page,
    clinic,
  }) => {
    // The owner registered without a phone. The form used to send phone: null,
    // which the API rejects, so no profile change could ever be saved.
    await page.goto("/me");
    await page.getByRole("button", { name: "Edit profile" }).click();
    await page.getByLabel("Last name").fill("Renamed");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Profile updated")).toBeVisible();
    await expect(page.getByText("Renamed").first()).toBeVisible();

    const me = await call<{ lastName: string }>("GET", "/auth/me", {
      token: clinic.accessToken,
    });
    expect(me.lastName).toBe("Renamed");
  });

  test("a phone number can be changed but not removed", async ({
    signedIn: page,
  }) => {
    await page.goto("/me");
    await page.getByRole("button", { name: "Edit profile" }).click();
    await page.getByLabel("Phone", { exact: true }).fill("98860 11223");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Profile updated")).toBeVisible();

    await page.getByRole("button", { name: "Edit profile" }).click();
    await page.getByLabel("Phone", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText("A phone number can be changed, but not removed"),
    ).toBeVisible();
  });
});

test.describe("organization settings", () => {
  test("renaming the clinic updates the sidebar at once", async ({
    signedIn: page,
    clinic,
  }) => {
    await expect(page.getByText(clinic.name)).toBeVisible();
    await page.goto("/me/organization");
    await page.getByRole("button", { name: "Edit organization" }).click();
    const newName = `Renamed Dental ${uniqueId()}`;
    await page.getByLabel("Clinic name").fill(newName);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Organization updated")).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByText(newName)).toBeVisible();
  });

  test("an empty clinic name is refused before saving", async ({
    signedIn: page,
  }) => {
    await page.goto("/me/organization");
    await page.getByRole("button", { name: "Edit organization" }).click();
    await page.getByLabel("Clinic name").fill("");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Clinic name is required")).toBeVisible();
  });
});

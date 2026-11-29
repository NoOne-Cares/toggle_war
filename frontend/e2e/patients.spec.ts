import { call, createPatient } from "./support/api.ts";
import { expect, test } from "./support/fixtures.ts";

test.describe("patient list", () => {
  test("a new clinic has no patients yet", async ({ signedIn: page }) => {
    await page.goto("/admin/patients");
    await expect(page.getByText("No patients yet")).toBeVisible();
  });

  test("pages through more patients than one API page holds", async ({
    signedIn: page,
    clinic,
  }) => {
    // GET /patients answers 20 at a time. The list used to show those 20 and
    // claim "20 patients registered" however many there were.
    for (let i = 0; i < 25; i++) {
      await createPatient(clinic, { firstName: `Paged${String(i).padStart(2, "0")}` });
    }

    await page.goto("/admin/patients");
    await expect(page.getByText("25 patients registered at your clinic")).toBeVisible();
    const rows = page.getByRole("button", { name: /^Paged\d\d / });
    await expect(rows).toHaveCount(20);
    await expect(page.getByText("Page 1 of 2")).toBeVisible();
    await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(rows).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();

    // Newest first: the first ones registered are on the last page.
    await expect(page.getByRole("button", { name: /^Paged00 / })).toBeVisible();
  });

  test("searches by name and by phone", async ({ signedIn: page, clinic }) => {
    const zara = await createPatient(clinic, { firstName: "Zara" });
    await createPatient(clinic, { firstName: "Omar" });

    await page.goto("/admin/patients");
    const search = page.getByLabel("Search patients", { exact: true });
    await search.fill("zara");
    await expect(page.getByText("1 patient found")).toBeVisible();
    await expect(page.getByRole("button", { name: `Zara ${zara.lastName}` })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Omar / })).toHaveCount(0);

    await search.fill(zara.phone.slice(-6));
    await expect(page.getByRole("button", { name: `Zara ${zara.lastName}` })).toBeVisible();

    await search.fill("nobody-has-this-name");
    await expect(page.getByText("No matching patients")).toBeVisible();
  });
});

test.describe("patient record", () => {
  test("opens from the list, edits details, and keeps the tab across reloads", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Edit", age: 40 });

    await page.goto("/admin/patients");
    await page.getByRole("button", { name: `Edit ${patient.lastName}` }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/patients/${patient.id}$`));
    await expect(
      page.getByRole("heading", { name: `Edit ${patient.lastName}` }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit patient" });
    await expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await dialog.getByLabel("First name").fill("Edited");
    await dialog.getByLabel("Age").fill("41");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Patient details saved")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: `Edited ${patient.lastName}` }),
    ).toBeVisible();

    const saved = await call<{ firstName: string; age: number }>(
      "GET",
      `/patients/${patient.id}`,
      { token: clinic.accessToken },
    );
    expect(saved).toMatchObject({ firstName: "Edited", age: 41 });

    await page.getByRole("tab", { name: "Payments" }).click();
    await expect(page).toHaveURL(/tab=payments/);
    await page.reload();
    await expect(page.getByRole("tab", { name: "Payments" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("records a payment and a refund; the balance follows", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Payer" });
    await page.goto(`/admin/patients/${patient.id}?tab=payments`);
    await expect(page.getByText("No payments yet")).toBeVisible();

    // Zero is refused before anything is sent.
    await page.getByRole("button", { name: "Record payment" }).click();
    let dialog = page.getByRole("dialog", { name: "Record a payment" });
    await dialog.getByRole("button", { name: "Record payment" }).click();
    await expect(dialog.getByText("Enter an amount greater than zero.")).toBeVisible();

    await dialog.getByLabel("Amount (₹)").fill("1500");
    await dialog.getByLabel("Method").click();
    await page.getByRole("option", { name: "Upi" }).click();
    await dialog.getByLabel("Notes (optional)").fill("Advance");
    await dialog.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByText("Payment recorded")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Advance" })).toBeVisible();

    await page.getByRole("button", { name: "Record payment" }).click();
    dialog = page.getByRole("dialog", { name: "Record a payment" });
    await dialog.getByLabel("Type").click();
    await page.getByRole("option", { name: "Refund" }).click();
    dialog = page.getByRole("dialog", { name: "Record a refund" });
    await dialog.getByLabel("Amount (₹)").fill("500");
    await dialog.getByRole("button", { name: "Record refund" }).click();
    await expect(page.getByText("Refund recorded")).toBeVisible();

    // No treatment charged: paid 1500, refunded 500, so 1000 in credit.
    const balance = await call<{
      totalPaid: number;
      totalRefunded: number;
      balanceDue: number;
    }>("GET", `/patients/${patient.id}/balance`, { token: clinic.accessToken });
    expect(balance).toMatchObject({ totalPaid: 1500, totalRefunded: 500 });
    const stat = (label: string) =>
      page.getByText(label, { exact: true }).locator("..");
    await expect(stat("Paid")).toContainText("₹1,500");
    await expect(stat("Refunded")).toContainText("₹500");
    await expect(stat("Balance due")).toContainText("-₹1,000");
  });

  test("one patient's payments never show on another's record", async ({
    signedIn: page,
    clinic,
  }) => {
    // The billing routes lost :patientId (no mergeParams), so every patient's
    // ledger listed the whole clinic's payments and recording one failed.
    const payer = await createPatient(clinic, { firstName: "Ledger" });
    const other = await createPatient(clinic, { firstName: "Clean" });
    await call("POST", `/patients/${payer.id}/payments`, {
      token: clinic.accessToken,
      body: { amount: 750, method: "card", notes: "Only for Ledger" },
    });

    await page.goto(`/admin/patients/${other.id}?tab=payments`);
    await expect(page.getByText("No payments yet")).toBeVisible();

    await page.goto(`/admin/patients/${payer.id}?tab=payments`);
    await expect(page.getByRole("cell", { name: "Only for Ledger" })).toBeVisible();
  });

  test("an unknown patient id shows an error with a way back", async ({
    signedIn: page,
  }) => {
    await page.goto("/admin/patients/00000000-0000-4000-8000-000000000000");
    await expect(page.getByText("Couldn't load this patient")).toBeVisible();
    await page.getByRole("button", { name: "Back to patients" }).click();
    await expect(page).toHaveURL(/\/admin\/patients$/);
  });
});

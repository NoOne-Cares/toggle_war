import { bookAppointment, clinicDate, createPatient } from "./support/api.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Runs on a phone-sized viewport (the "mobile" project in playwright.config.ts).

test("signs in and navigates with the drawer on a phone", async ({ page, clinic }) => {
  await signIn(page, clinic);
  await expect(page).toHaveURL(/\/admin$/);

  // The sidebar is a drawer on a phone: closed until asked for.
  const patientsLink = page.getByRole("link", { name: "Patients" });
  await expect(patientsLink).not.toBeInViewport();
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await expect(patientsLink).toBeInViewport();
  await patientsLink.click();
  await expect(page).toHaveURL(/\/admin\/patients$/);
  await expect(page.getByRole("heading", { name: "Patients" })).toBeVisible();
});

test("the queue and calendar fit the screen", async ({ signedIn: page, clinic }) => {
  const patient = await createPatient(clinic, { firstName: "Mobile" });
  await bookAppointment(clinic, patient, { date: clinicDate(), startTime: "08:00" });

  await page.goto("/admin/appointments");
  await expect(
    page.getByRole("button", { name: `Mobile ${patient.lastName}`, exact: true }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Calendar" }).click();
  await expect(page.getByRole("tab", { name: "Day" })).toHaveAttribute("aria-selected", "true");

  // Nothing pushes the page sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

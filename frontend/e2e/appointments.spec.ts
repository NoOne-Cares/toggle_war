import {
  bookAppointment,
  call,
  clinicDate,
  createPatient,
  type SeededAppointment,
} from "./support/api.ts";
import { expect, test } from "./support/fixtures.ts";

test.describe("today's queue", () => {
  test("a new clinic shows an empty queue, then a walk-in booked from it", async ({
    signedIn: page,
    clinic,
  }) => {
    await page.goto("/admin/appointments");
    await expect(page.getByText("No appointments today")).toBeVisible();

    await page
      .getByRole("button", { name: "New appointment" })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "New appointment" });

    // Nothing chosen yet: the form says what is missing instead of calling the API.
    await dialog.getByRole("button", { name: "Book appointment" }).click();
    await expect(
      dialog.getByText("Choose a patient, or register a new one."),
    ).toBeVisible();

    await dialog.getByRole("tab", { name: "New patient" }).click();
    await dialog.getByLabel("First name").fill("Walk");
    await dialog.getByLabel("Last name").fill("InPatient");
    await dialog.getByLabel("Phone").fill("98450 12345");
    // The clinic's only dentist is picked already.
    await expect(
      dialog.getByRole("combobox").filter({ hasText: `Dr. ${clinic.firstName}` }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Book appointment" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Booked Walk InPatient for/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Walk InPatient", exact: true }),
    ).toBeVisible();

    // The booking registered the patient too.
    await page.goto("/admin/patients");
    await expect(page.getByText("Walk InPatient")).toBeVisible();
  });

  test("the front desk checks a patient in, then cancels another", async ({
    signedIn: page,
    clinic,
  }) => {
    const first = await createPatient(clinic, { firstName: "Queue" });
    const second = await createPatient(clinic, { firstName: "Cancel" });
    await bookAppointment(clinic, first, { date: clinicDate(), startTime: "08:00" });
    const toCancel = await bookAppointment(clinic, second, {
      date: clinicDate(),
      startTime: "08:30",
    });

    await page.goto("/admin/appointments");
    const firstRow = page
      .getByRole("listitem")
      .filter({ hasText: `Queue ${first.lastName}` });
    await firstRow
      .getByRole("button", { name: `Change status for Queue ${first.lastName}` })
      .click();
    await page.getByRole("menuitem", { name: "Checked in" }).click();
    await expect(firstRow.getByText("Checked in")).toBeVisible();

    const secondRow = page
      .getByRole("listitem")
      .filter({ hasText: `Cancel ${second.lastName}` });
    await secondRow
      .getByRole("button", { name: `Change status for Cancel ${second.lastName}` })
      .click();
    await page.getByRole("menuitem", { name: "Cancelled" }).click();
    const confirm = page.getByRole("alertdialog", {
      name: "Cancel this appointment?",
    });
    // Cancelling is DELETE /appointments/{id}; the row updates before it answers.
    const cancelled = page.waitForResponse(
      (res) =>
        res.request().method() === "DELETE" &&
        res.url().endsWith(`/appointments/${toCancel.id}`),
    );
    await confirm.getByRole("button", { name: "Cancel appointment" }).click();
    expect((await cancelled).status()).toBe(204);
    await expect(secondRow.getByText("Cancelled")).toBeVisible();

    // The server agrees, and a terminal appointment offers no more status changes.
    const saved = await call<SeededAppointment>(
      "GET",
      `/appointments/${toCancel.id}`,
      { token: clinic.accessToken },
    );
    expect(saved.status).toBe("cancelled");
    await expect(
      secondRow.getByRole("button", { name: /Change status/ }),
    ).toHaveCount(0);
  });

  test("a clash with the dentist's schedule is explained, not swallowed", async ({
    signedIn: page,
    clinic,
  }) => {
    const booked = await createPatient(clinic, { firstName: "Booked" });
    const other = await createPatient(clinic, { firstName: "Clash" });
    const date = clinicDate(1);
    await bookAppointment(clinic, booked, {
      date,
      startTime: "08:00",
      durationMinutes: 30,
    });

    // The tomorrow calendar, New appointment: it defaults to the opening time, 08:00.
    // Clicked straight away, before the dentist list has necessarily loaded: the
    // only dentist must still be picked (it used to stay "Choose a dentist").
    await page.goto(`/admin/appointments?tab=calendar&view=day&date=${date}`);
    await page.getByRole("button", { name: "New appointment" }).click();
    const dialog = page.getByRole("dialog", { name: "New appointment" });
    await dialog.getByLabel("Search patients").fill(other.lastName);
    await dialog.getByRole("option").getByText(`Clash ${other.lastName}`).click();
    await dialog.getByRole("button", { name: "Book appointment" }).click();

    await expect(dialog.getByText("Time not available")).toBeVisible();
    await expect(
      dialog.getByText(/already has an appointment overlapping/),
    ).toBeVisible();
    await expect(dialog).toBeVisible();
  });
});

test("the time wheel scrolls, and any hour can be booked", async ({
  signedIn: page,
  clinic,
}) => {
  const patient = await createPatient(clinic, { firstName: "Late" });
  const date = clinicDate(1);
  await page.goto(`/admin/appointments?tab=calendar&view=day&date=${date}`);
  await page.getByRole("button", { name: "New appointment" }).click();
  const dialog = page.getByRole("dialog", { name: "New appointment" });
  await dialog.getByLabel("Search patients").fill(patient.lastName);
  await dialog.getByRole("option").getByText(`Late ${patient.lastName}`).click();

  await dialog.getByRole("button", { name: /AM|PM|Select time/ }).click();
  // Inside the dialog the wheels used to ignore the mouse wheel entirely.
  const hours = page.getByRole("listbox", { name: "Hour" });
  const before = await hours.evaluate((el) => el.scrollTop);
  await hours.hover();
  await page.mouse.wheel(0, 120);
  await expect.poll(() => hours.evaluate((el) => el.scrollTop)).not.toBe(before);

  // Nothing is dimmed outside clinic hours (08:00–20:00): 10 PM can be picked.
  const ten = hours.getByRole("option", { name: "10", exact: true });
  await expect(ten).not.toHaveAttribute("aria-disabled", "true");
  await ten.click();
  await page.getByRole("listbox", { name: "AM or PM" }).getByRole("option", { name: "PM" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "10:00 PM" })).toBeVisible();

  await dialog.getByRole("button", { name: "Book appointment" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Booked Late .* 10:00 PM/)).toBeVisible();
});

test.describe("calendar", () => {
  test("opens on the Day view for today", async ({ signedIn: page }) => {
    await page.goto("/admin/appointments");
    await page.getByRole("tab", { name: "Calendar" }).click();
    await expect(page.getByRole("tab", { name: "Day" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const today = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    })
      .format(new Date())
      .replace(/,/g, "");
    await expect(
      page.getByRole("button", { name: /Jump to a date/ }),
    ).toContainText(today.split(" ")[0]);
  });

  test("shows every appointment in the window, past the API's first page", async ({
    signedIn: page,
    clinic,
  }) => {
    // GET /appointments returns 20 per page by default. A day with 25 bookings
    // used to show only the first 20 on the calendar.
    const date = clinicDate(1);
    const patients = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        createPatient(clinic, { firstName: `Busy${String(i).padStart(2, "0")}` }),
      ),
    );
    for (const patient of patients) {
      // No start time: the API queues each right after the previous one.
      await bookAppointment(clinic, patient, { date, durationMinutes: 15 });
    }

    const cards = page.getByRole("button", { name: /^Busy\d\d .*, Consultation with/ });

    await page.goto(`/admin/appointments?tab=calendar&view=day&date=${date}`);
    await expect(cards).toHaveCount(25);

    await page.getByRole("tab", { name: "Week" }).click();
    await expect(page).toHaveURL(/view=week/);
    await expect(cards).toHaveCount(25);
  });

  test("the view and date survive a reload", async ({ signedIn: page }) => {
    const date = clinicDate(7);
    await page.goto(`/admin/appointments?tab=calendar&view=month&date=${date}`);
    await expect(page.getByRole("tab", { name: "Month" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.reload();
    await expect(page.getByRole("tab", { name: "Month" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page).toHaveURL(new RegExp(`date=${date}`));
  });

  test("an appointment is rescheduled from its details", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Move" });
    const date = clinicDate(1);
    const appointment = await bookAppointment(clinic, patient, {
      date,
      startTime: "10:00",
    });

    await page.goto(`/admin/appointments?tab=calendar&view=day&date=${date}`);
    // A click in the middle of a 15-minute block lands on its stretch handle,
    // which used to swallow the click so the appointment never opened.
    await page
      .getByRole("button", { name: new RegExp(`^Move ${patient.lastName},`) })
      .click();
    await page.getByRole("button", { name: "Reschedule" }).click();
    const dialog = page.getByRole("dialog", { name: "Reschedule" });
    // Nothing changed yet: nothing to save.
    await expect(
      dialog.getByRole("button", { name: "Save changes" }),
    ).toBeDisabled();
    await dialog.getByLabel("Notes").fill("Moved to the afternoon");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(`Updated Move ${patient.lastName}'s appointment`)).toBeVisible();

    const saved = await call<SeededAppointment & { notes: string }>(
      "GET",
      `/appointments/${appointment.id}`,
      { token: clinic.accessToken },
    );
    expect(saved.notes).toBe("Moved to the afternoon");
    expect(saved.startsAt).toBe(appointment.startsAt);
  });
});

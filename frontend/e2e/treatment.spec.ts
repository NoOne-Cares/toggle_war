import type { Page } from "@playwright/test";

import {
  bookAppointment,
  call,
  clinicDate,
  createPatient,
  setAppointmentStatus,
  type Clinic,
  type SeededAppointment,
  type SeededPatient,
} from "./support/api.ts";
import { expect, test } from "./support/fixtures.ts";

type PlanItem = {
  id: string;
  encounterId: string | null;
  toothNumber: string | null;
  customProcedureLabel: string | null;
  procedureId: string | null;
  agreedPrice: string;
  priceOverrideReason: string | null;
  status: string;
  notes: string | null;
  scope?: string;
  coveredTeeth?: string[];
};

/**
 * Types a value that isn't in the catalog into one of the pickers. `target` picks a cell
 * of the Teeth grid ("tooth 14", "all teeth"); without it, the single picker.
 */
async function addCustom(
  page: Page,
  kind: "Finding" | "Diagnosis" | "Treatment",
  text: string,
  target?: string,
) {
  const name = target ? `${kind} for ${target}:` : `${kind}:`;
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByPlaceholder(`Search or type a ${kind.toLowerCase()}…`).fill(text);
  await page.getByRole("option", { name: `Add “${text}”` }).click();
}

/** Picks an entry that is already offered (built in, or in the clinic's catalog). */
async function pick(page: Page, kind: "Finding" | "Diagnosis" | "Treatment", name: string) {
  await page.getByRole("button", { name: new RegExp(`^${kind}:`) }).click();
  await page.getByPlaceholder(`Search or type a ${kind.toLowerCase()}…`).fill(name);
  // A catalog row also shows its fee, so match on the text rather than the whole name.
  await page.getByRole("option").filter({ hasText: name }).first().click();
}

/** Opens the Teeth tab and chooses what the work is for: "Teeth", "Quadrant", "Full mouth"… */
async function chooseScope(page: Page, scope: string) {
  await page.getByRole("tab", { name: "Teeth", exact: true }).click();
  await page.getByRole("combobox", { name: "Record for" }).click();
  await page.getByRole("option", { name: scope, exact: true }).click();
}

/** Books and checks in a patient for today, and opens their chart. */
async function openChart(page: Page, clinic: Clinic, patient: SeededPatient, startTime: string) {
  const appointment = await bookAppointment(clinic, patient, { date: clinicDate(), startTime });
  await setAppointmentStatus(clinic, appointment.id, "checked_in");
  await page.goto(`/admin/current/${appointment.id}`);
  await expect(page.getByText("Visit in progress")).toBeVisible({ timeout: 30_000 });
  return appointment;
}

/** The patient's one in-progress encounter, and every item on their plans. */
async function serverState(clinic: Clinic, patient: SeededPatient) {
  const token = { token: clinic.accessToken };
  const encounters = await call<{ id: string; status: string; appointmentId: string }[]>(
    "GET",
    `/encounters?patientId=${patient.id}`,
    token,
  );
  const plans = await call<{ id: string }[]>("GET", `/treatment-plans?patientId=${patient.id}`, token);
  const items = (
    await Promise.all(
      plans.map((p) => call<{ items: PlanItem[] }>("GET", `/treatment-plans/${p.id}`, token)),
    )
  ).flatMap((p) => p.items);
  return { encounters, plans, items };
}

test.describe("today's appointments and the chart", () => {
  test("opening a checked-in patient's chart starts the consultation", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Chart" });
    const appointment = await bookAppointment(clinic, patient, {
      date: clinicDate(),
      startTime: "08:00",
    });
    await setAppointmentStatus(clinic, appointment.id, "checked_in");

    await page.goto("/admin/current");
    const card = page.getByRole("button", {
      name: new RegExp(`Chart ${patient.lastName}`),
    });
    await expect(card).toBeEnabled();
    await card.click();
    await expect(page).toHaveURL(new RegExp(`/admin/current/${appointment.id}$`));

    // Starting the encounter is what moves the appointment into the consultation.
    await expect
      .poll(
        async () =>
          (
            await call<SeededAppointment>("GET", `/appointments/${appointment.id}`, {
              token: clinic.accessToken,
            })
          ).status,
      )
      .toBe("in_consultation");
    const encounters = await call<{ appointmentId: string; status: string }[]>(
      "GET",
      `/encounters?patientId=${patient.id}`,
      { token: clinic.accessToken },
    );
    expect(encounters).toEqual([
      expect.objectContaining({ appointmentId: appointment.id, status: "in_progress" }),
    ]);
  });

  test("a patient who isn't checked in can't be opened, and a direct link says why", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Waiting" });
    const appointment = await bookAppointment(clinic, patient, {
      date: clinicDate(),
      startTime: "09:00",
    });

    await page.goto("/admin/current");
    await expect(
      page.getByRole("button", { name: new RegExp(`Waiting ${patient.lastName}`) }),
    ).toBeDisabled();

    // It used to claim the appointment "isn't in today's queue".
    await page.goto(`/admin/current/${appointment.id}`);
    await expect(
      page.getByText(`Waiting ${patient.lastName} hasn't been checked in yet`),
    ).toBeVisible();
    // Nothing was started behind the scenes.
    const encounters = await call<unknown[]>("GET", `/encounters?patientId=${patient.id}`, {
      token: clinic.accessToken,
    });
    expect(encounters).toEqual([]);
  });

  test("a returning patient keeps a tooth's earlier work, and today's goes under the new visit", async ({
    signedIn: page,
    clinic,
  }) => {
    test.setTimeout(120_000);
    const patient = await createPatient(clinic, { firstName: "Return" });
    const token = { token: clinic.accessToken };
    const workflow = page.getByRole("complementary", { name: "Clinical workflow" });
    const history = workflow.getByRole("region", { name: "Previous history", exact: true });
    // On the tooth, its records from today; on Records, every tooth's.
    const thisVisit = workflow.getByRole("region", { name: "This visit", exact: true });

    /** Opens the chart for a checked-in appointment and zooms into tooth 16. */
    const openTooth16 = async (startTime: string) => {
      const appointment = await bookAppointment(clinic, patient, {
        date: clinicDate(),
        startTime,
      });
      await setAppointmentStatus(clinic, appointment.id, "checked_in");
      await page.goto(`/admin/current/${appointment.id}`);
      await expect(page.getByText("Visit in progress")).toBeVisible({ timeout: 30_000 });
      await page.getByRole("button", { name: "Tooth 16", exact: true }).click();
      await expect(workflow.getByText("Tooth 16", { exact: true })).toBeVisible();
      return appointment;
    };

    const add = (kind: "Finding" | "Diagnosis" | "Treatment", text: string) =>
      addCustom(page, kind, text);

    // --- First visit: nothing on record yet --------------------------------------------
    const first = await openTooth16("10:00");
    await expect(history).toContainText("No earlier records");

    await add("Finding", "E2E dental caries");
    await add("Diagnosis", "E2E caries diagnosis");
    await add("Treatment", "E2E occlusal filling");
    // Prices aren't asked for while charting, and everything charted is done today.
    await expect(page.getByLabel("Fee")).toHaveCount(0);
    await expect(page.getByRole("switch", { name: /Done today/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Save to tooth 16" }).click();

    // Saving goes back to Records, where today's work is listed by tooth.
    await expect(workflow.getByRole("tab", { name: "Records" })).toHaveAttribute("aria-selected", "true");
    await expect(thisVisit).toContainText("E2E dental caries");
    await expect(thisVisit).toContainText("E2E caries diagnosis");
    await expect(thisVisit).toContainText("E2E occlusal filling");
    await expect(thisVisit).toContainText("Done today");

    // The front desk closes the first visit.
    const [firstEncounter] = await call<{ id: string }[]>(
      "GET",
      `/encounters?patientId=${patient.id}`,
      token,
    );
    await call("PATCH", `/encounters/${firstEncounter.id}/complete`, token);
    await setAppointmentStatus(clinic, first.id, "completed");

    // --- Second visit: the filling is history, the crown is new ----------------------------
    await openTooth16("11:00");
    await expect(history).toContainText("Completed treatments");
    await expect(history).toContainText("E2E occlusal filling");
    await expect(history).toContainText("E2E dental caries");
    await expect(history).toContainText("E2E caries diagnosis");
    await expect(thisVisit).toContainText("Nothing recorded on this tooth yet");

    await add("Finding", "E2E recurrent caries");
    await add("Treatment", "E2E crown");
    await page.getByRole("button", { name: "Save to tooth 16" }).click();

    await expect(thisVisit).toContainText("E2E recurrent caries");
    await expect(thisVisit).toContainText("E2E crown");

    // On Records, the first visit is listed under its date, open, with its records.
    const previous = workflow.getByRole("region", { name: "Previous visits" });
    await expect(previous).toContainText(
      new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(
        new Date(),
      ),
    );
    await expect(previous).toContainText("E2E occlusal filling");
    await expect(previous).toContainText("E2E dental caries");
    await expect(previous).not.toContainText("E2E crown");

    // On the server: two encounters, and each record sits under the visit it was made in.
    const encounters = await call<{ id: string; appointmentId: string }[]>(
      "GET",
      `/encounters?patientId=${patient.id}`,
      token,
    );
    expect(encounters).toHaveLength(2);
    const second = encounters.find((e) => e.id !== firstEncounter.id)!;
    const plans = await call<{ id: string }[]>(
      "GET",
      `/treatment-plans?patientId=${patient.id}`,
      token,
    );
    const items = (
      await Promise.all(
        plans.map((p) =>
          call<{ items: { customProcedureLabel: string; status: string; encounterId: string }[] }>(
            "GET",
            `/treatment-plans/${p.id}`,
            token,
          ),
        ),
      )
    ).flatMap((p) => p.items);
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          customProcedureLabel: "E2E occlusal filling",
          status: "completed",
          encounterId: firstEncounter.id,
        }),
        expect.objectContaining({
          customProcedureLabel: "E2E crown",
          status: "completed",
          encounterId: second.id,
        }),
      ]),
    );
  });

  test("an appointment from another day is not in today's queue", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Later" });
    const appointment = await bookAppointment(clinic, patient, {
      date: clinicDate(1),
      startTime: "09:00",
    });
    await page.goto(`/admin/current/${appointment.id}`);
    await expect(page.getByText("This appointment isn't in today's queue")).toBeVisible();
    await page.getByRole("button", { name: "Today's appointments" }).click();
    await expect(page).toHaveURL(/\/admin\/current$/);
  });

  test("a filling on three teeth creates one plan item per tooth under today's encounter", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Multi" });
    await openChart(page, clinic, patient, "12:00");

    // Teeth: taps on the chart toggle teeth instead of opening one.
    await chooseScope(page, "Teeth");
    for (const tooth of ["14", "15", "16"]) {
      await page.getByRole("button", { name: `Tooth ${tooth}`, exact: true }).click();
    }
    const workflow = page.getByRole("complementary", { name: "Clinical workflow" });
    await expect(workflow.getByText("3 teeth · 14, 15, 16")).toBeVisible();
    // Surfaces only apply to a single tooth.
    await expect(workflow.getByRole("group", { name: "Surfaces" })).toHaveCount(0);

    // The first row of the grid fills a column for every tooth.
    await addCustom(page, "Treatment", "E2E multi filling", "all teeth");
    for (const tooth of ["14", "15", "16"]) {
      await expect(
        workflow.getByRole("button", { name: `Treatment for tooth ${tooth}: E2E multi filling` }),
      ).toBeVisible();
    }
    await page.getByRole("button", { name: "Save to 3 teeth" }).click();
    await expect(page.getByText("Saved to 3 teeth")).toBeVisible();

    const { encounters, items } = await serverState(clinic, patient);
    expect(encounters).toHaveLength(1);
    const fillings = items.filter((i) => i.customProcedureLabel === "E2E multi filling");
    expect(fillings.map((i) => i.toothNumber).sort()).toEqual(["14", "15", "16"]);
    for (const item of fillings) {
      expect(item).toMatchObject({ encounterId: encounters[0].id, status: "completed" });
    }
  });

  test("each selected tooth can have its own finding, diagnosis and treatment", async ({
    signedIn: page,
    clinic,
  }) => {
    const patient = await createPatient(clinic, { firstName: "Grid" });
    await openChart(page, clinic, patient, "12:30");

    await chooseScope(page, "Teeth");
    for (const tooth of ["36", "37", "46"]) {
      await page.getByRole("button", { name: `Tooth ${tooth}`, exact: true }).click();
    }
    // 36: caries and a filling. 37: pulpitis and a root canal. 46: a finding only.
    await addCustom(page, "Finding", "E2E occlusal caries", "tooth 36");
    await addCustom(page, "Treatment", "E2E composite", "tooth 36");
    await addCustom(page, "Diagnosis", "E2E irreversible pulpitis", "tooth 37");
    await addCustom(page, "Treatment", "E2E root canal", "tooth 37");
    await addCustom(page, "Finding", "E2E stain", "tooth 46");
    await page.getByRole("button", { name: "Save to 3 teeth" }).click();
    await expect(page.getByText("Saved to 3 teeth")).toBeVisible();

    const token = { token: clinic.accessToken };
    const { encounters, items } = await serverState(clinic, patient);
    const encounterId = encounters[0].id;
    const findings = await call<{ toothNumber: string; finding: string }[]>(
      "GET",
      `/encounters/${encounterId}/findings`,
      token,
    );
    const diagnoses = await call<{ toothNumber: string; customDiagnosis: string }[]>(
      "GET",
      `/encounters/${encounterId}/diagnoses`,
      token,
    );
    expect(findings.map((f) => [f.toothNumber, f.finding]).sort()).toEqual([
      ["36", "E2E occlusal caries"],
      ["46", "E2E stain"],
    ]);
    expect(diagnoses.map((d) => [d.toothNumber, d.customDiagnosis])).toEqual([
      ["37", "E2E irreversible pulpitis"],
    ]);
    expect(items.map((i) => [i.toothNumber, i.customProcedureLabel, i.status]).sort()).toEqual([
      ["36", "E2E composite", "completed"],
      ["37", "E2E root canal", "completed"],
    ]);
  });

  test("full-mouth scaling is one plan item with no tooth", async ({ signedIn: page, clinic }) => {
    const patient = await createPatient(clinic, { firstName: "Scale" });
    await openChart(page, clinic, patient, "13:00");

    await chooseScope(page, "Full mouth");
    await pick(page, "Treatment", "Scaling & polishing");
    await page.getByRole("button", { name: "Save to full mouth" }).click();
    await expect(page.getByText("Saved to full mouth")).toBeVisible();

    const { encounters, items } = await serverState(clinic, patient);
    const scaling = items.filter((i) => i.customProcedureLabel === "Scaling & polishing");
    expect(scaling).toEqual([
      expect.objectContaining({
        scope: "mouth",
        toothNumber: null,
        encounterId: encounters[0].id,
      }),
    ]);
    expect(scaling[0].coveredTeeth?.length).toBe(32);

    // Saving goes back to Records; the chart lists it, and so does Records.
    await expect(page.getByRole("list", { name: "Whole-mouth work" })).toContainText(
      "Scaling & polishing",
    );
    await expect(
      page.getByRole("region", { name: "Groups, quadrants, arches and whole mouth" }),
    ).toContainText("Scaling & polishing");
  });

  test("completing the visit saves an edited price with its reason, takes payment and checks out", async ({
    signedIn: page,
    clinic,
  }) => {
    test.setTimeout(90_000);
    const token = { token: clinic.accessToken };
    // A priced catalog procedure that needs no tooth: a different price needs a reason.
    await call("POST", "/procedures/catalog", {
      ...token,
      body: {
        categoryName: "E2E",
        name: "E2E prophylaxis",
        requiresTooth: false,
        defaultPrice: 1200,
      },
    });
    const patient = await createPatient(clinic, { firstName: "Pay" });
    const appointment = await openChart(page, clinic, patient, "14:00");

    await chooseScope(page, "Full mouth");
    await pick(page, "Treatment", "E2E prophylaxis");
    await page.getByRole("button", { name: "Save to full mouth" }).click();
    await expect(page.getByText("Saved to full mouth")).toBeVisible();

    await page.getByRole("button", { name: "Complete visit" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Complete visit" });
    const price = sheet.getByRole("textbox", { name: "E2E prophylaxis" });
    await expect(price).toHaveValue("1200");
    await expect(sheet.getByLabel("Total today")).toHaveText(/1,200/);

    await price.fill("1000");
    await expect(sheet.getByLabel("Total today")).toHaveText(/1,000/);
    // The amount collected follows the total until it's typed over.
    await expect(sheet.getByLabel("Amount collected")).toHaveValue("1000");
    await sheet.getByLabel(/^Reason/).fill("E2E loyalty discount");
    await sheet.getByRole("radio", { name: "UPI" }).click();
    await sheet.getByLabel(/^Reference/).fill("UTR-E2E-1");

    // A follow-up on the 15th of next month: always ahead, whatever day the test runs.
    const next = new Date();
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    next.setDate(15);
    const followUpDay = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-15`;
    await sheet.getByRole("switch", { name: /Book a follow-up/ }).click();
    await sheet.getByRole("button", { name: "Date", exact: true }).click();
    await page.getByRole("button", { name: /next month/i }).click();
    await page
      .getByRole("button", {
        name: new RegExp(
          next.toLocaleDateString("en-US", { month: "long" }) + " 15(th)?, " + next.getFullYear(),
        ),
      })
      .click();
    await sheet.getByRole("button", { name: "Complete visit" }).click();

    await expect(page).toHaveURL(/\/admin\/current$/);

    const { encounters, plans, items } = await serverState(clinic, patient);
    expect(encounters).toEqual([
      expect.objectContaining({ appointmentId: appointment.id, status: "completed" }),
    ]);
    const done = items.find((i) => i.toothNumber === null && i.status === "completed");
    expect(done?.priceOverrideReason).toBe("E2E loyalty discount");
    expect(Number(done?.agreedPrice)).toBe(1000);
    const payments = await call<{ amount: string; method: string; treatmentPlanId: string }[]>(
      "GET",
      `/patients/${patient.id}/payments`,
      token,
    );
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ method: "upi", treatmentPlanId: plans[0].id });
    expect(Number(payments[0].amount)).toBe(1000);
    const checkedOut = await call<SeededAppointment>("GET", `/appointments/${appointment.id}`, token);
    expect(checkedOut.status).toBe("completed");

    // The follow-up is a real booking with the same dentist, on the day picked.
    const all = await call<(SeededAppointment & { appointmentType: string })[]>(
      "GET",
      `/appointments?patientId=${patient.id}`,
      token,
    );
    const followUps = all.filter((a) => a.appointmentType === "follow_up");
    expect(followUps).toHaveLength(1);
    expect(followUps[0].doctorId).toBe(clinic.userId);
    expect(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
        new Date(followUps[0].startsAt),
      ),
    ).toBe(followUpDay);
  });
});

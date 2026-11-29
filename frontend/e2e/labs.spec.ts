import type { Page } from "@playwright/test";

import {
  bookAppointment,
  call,
  clinicDate,
  createPatient,
  setAppointmentStatus,
  type Clinic,
  type SeededPatient,
} from "./support/api.ts";
import { expect, test } from "./support/fixtures.ts";

type LabCase = {
  id: string;
  caseNumber: string;
  status: string;
  toothNumbers: string[];
  patientCharge: string;
  labCost: string | null;
  labId: string | null;
  specifications: Record<string, unknown>;
};

/** Books and checks in a patient for today, and opens their chart. */
async function openChart(page: Page, clinic: Clinic, patient: SeededPatient, startTime: string) {
  const appointment = await bookAppointment(clinic, patient, { date: clinicDate(), startTime });
  await setAppointmentStatus(clinic, appointment.id, "checked_in");
  await page.goto(`/admin/current/${appointment.id}`);
  await expect(page.getByText("Visit in progress")).toBeVisible({ timeout: 30_000 });
  return appointment;
}

/** Orders a monolithic zirconia crown on 16 through the lab order form, for ₹5000. */
async function orderCrown(page: Page) {
  const order = page.getByRole("dialog", { name: "New lab order" });
  // The dialog opens on the list of lab items.
  await page.getByPlaceholder("Search lab items…").fill("Monolithic zirconia crown");
  await page.getByRole("option", { name: /Monolithic zirconia crown/ }).click();

  // The crown's own form, from the server: tooth, material, shade and margin are required.
  await order.getByRole("group", { name: "Tooth" }).getByRole("button", { name: "Tooth 16" }).click();
  await order.getByRole("combobox", { name: "Material", exact: true }).click();
  await page.getByRole("option", { name: "Monolithic zirconia", exact: true }).click();
  await order.getByRole("radiogroup", { name: "Shade system" }).getByRole("radio", { name: "VITA Classic" }).click();
  await order.getByRole("radiogroup", { name: "Shade", exact: true }).getByRole("radio", { name: "A2" }).click();
  await order.getByRole("combobox", { name: "Margin design" }).click();
  await page.getByRole("option", { name: "Chamfer", exact: true }).click();

  await order.getByLabel("Patient pays").fill("5000");
  await order.getByRole("button", { name: "Place order" }).click();
  await expect(order).toBeHidden();
}

test.describe("lab work", () => {
  test("lab items are ordered from the chart, in their own dialog, and placed straight away", async ({
    signedIn: page,
    clinic,
  }) => {
    test.setTimeout(120_000);
    const token = { token: clinic.accessToken };
    const patient = await createPatient(clinic, { firstName: "Lab" });
    await openChart(page, clinic, patient, "08:30");

    // Beside Complete visit, on the chart's panel.
    await page.getByRole("button", { name: "Add lab items" }).click();
    await orderCrown(page);
    await expect(page.getByText("Monolithic zirconia crown ordered")).toBeVisible();

    const cases = await call<LabCase[]>("GET", `/patients/${patient.id}/lab-cases`, token);
    expect(cases).toEqual([expect.objectContaining({ status: "ordered", toothNumbers: ["16"] })]);
    expect(Number(cases[0].patientCharge)).toBe(5000);
    expect(cases[0].specifications).toMatchObject({
      material: "monolithic_zirconia",
      shade: { system: "vita_classic", shade: "A2" },
      marginDesign: "chamfer",
    });
    // Charged to the patient, not to the treatment plan.
    const balance = await call<{ labCharged: number }>("GET", `/patients/${patient.id}/balance`, token);
    expect(balance.labCharged).toBe(5000);

    // Complete visit shows what the lab item costs, as text: nothing there to edit, and
    // it isn't added to today's total.
    await page.getByRole("button", { name: "Complete visit" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Complete visit" });
    const lab = sheet.getByRole("region", { name: "Lab work" });
    await expect(lab).toContainText("Monolithic zirconia crown");
    await expect(lab).toContainText("5,000");
    await expect(lab.getByRole("textbox")).toHaveCount(0);
    await expect(sheet.getByLabel("Total today")).toHaveText(/₹0.00/);
  });

  test("the Labs page takes a case from ordered to delivered", async ({ signedIn: page, clinic }) => {
    test.setTimeout(120_000);
    const token = { token: clinic.accessToken };
    const patient = await createPatient(clinic, { firstName: "Case" });
    const [item] = await call<{ id: string }[]>(
      "GET",
      "/lab/items?treatmentType=night_guard",
      token,
    );
    type Field = {
      key: string;
      type: string;
      required: boolean;
      options?: { value: string }[];
      suggestions?: number[];
      min?: number;
    };
    const schema = await call<{ fields: Field[] }>(
      "GET",
      "/lab/form-schema?treatmentType=night_guard",
      token,
    );
    // Whatever the night guard form requires: its first option, first suggestion, or a yes.
    const fill = (f: Field) =>
      f.type === "select"
        ? f.options![0].value
        : f.type === "multiselect"
          ? [f.options![0].value]
          : f.type === "number"
            ? (f.suggestions?.[0] ?? f.min ?? 1)
            : f.type === "boolean"
              ? true
              : "E2E";
    const specifications = Object.fromEntries(
      schema.fields.filter((f) => f.required).map((f) => [f.key, fill(f)]),
    );
    const created = await call<LabCase>("POST", "/lab/cases", {
      ...token,
      body: { patientId: patient.id, labItemId: item.id, specifications, patientCharge: 4000, submit: true },
    });

    // The admin adds a lab.
    await page.goto("/admin/labs?tab=labs");
    await page.getByRole("button", { name: "Add lab" }).click();
    const form = page.getByRole("dialog", { name: "New lab" });
    await form.getByLabel("Name", { exact: true }).fill("E2E Smile Lab");
    await form.getByLabel("Phone", { exact: true }).fill("+919800000000");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("E2E Smile Lab")).toBeVisible();

    // The case waits in "Needs a lab".
    await page.getByRole("tab", { name: "Cases" }).click();
    await page.getByRole("radio", { name: "Needs a lab" }).click();
    await page.getByRole("button", { name: created.caseNumber, exact: true }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toContainText(created.caseNumber);

    await sheet.getByRole("button", { name: "Assign lab" }).click();
    await sheet.getByRole("combobox", { name: "Lab" }).click();
    await page.getByRole("option", { name: "E2E Smile Lab" }).click();
    await sheet.getByLabel("Lab charges").fill("2500");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet.getByText("E2E Smile Lab")).toBeVisible();

    // Each move is done once its button is gone (the next one takes its place).
    for (const button of ["Send to lab", "Mark received", "Mark delivered"]) {
      await sheet.getByRole("button", { name: button }).click();
      await expect(sheet.getByRole("button", { name: button })).toHaveCount(0);
    }
    await expect(sheet.getByRole("region", { name: "History" })).toContainText("Delivered");
    // Delivered is final: nothing left to do.
    await expect(sheet.getByRole("button", { name: /^Mark / })).toHaveCount(0);

    const done = await call<LabCase & { marginAmount: number }>("GET", `/lab/cases/${created.id}`, token);
    expect(done.status).toBe("delivered");
    expect(Number(done.labCost)).toBe(2500);
    expect(done.marginAmount).toBe(1500);
  });

  test("the patient page lists their lab work, and each case moves on from its status menu", async ({
    signedIn: page,
    clinic,
  }) => {
    test.setTimeout(120_000);
    const token = { token: clinic.accessToken };
    const patient = await createPatient(clinic, { firstName: "Tab" });
    const [item] = await call<{ id: string; name: string }[]>("GET", "/lab/items?treatmentType=crown", token);
    const specifications = {
      material: "monolithic_zirconia",
      shade: { system: "vita_classic", shade: "A2" },
      marginDesign: "chamfer",
    };
    const order = (tooth: string) =>
      call<LabCase>("POST", "/lab/cases", {
        ...token,
        body: { patientId: patient.id, labItemId: item.id, toothNumbers: [tooth], specifications, patientCharge: 5000, submit: true },
      });
    const crown = await order("16");
    const spare = await order("26");
    const lab = await call<{ id: string }>("POST", "/lab/labs", { ...token, body: { name: "E2E Tab Lab" } });
    await call("POST", `/lab/cases/${crown.id}/assign`, { ...token, body: { labId: lab.id, labCost: 3000 } });

    await page.goto(`/admin/patients/${patient.id}?tab=labs`);
    const row = (caseNumber: string) => page.getByRole("row").filter({ hasText: caseNumber });
    await expect(row(crown.caseNumber)).toContainText(item.name);
    await expect(row(crown.caseNumber)).toContainText("Teeth 16");

    // Ordered → sent → received → delivered, all from the row.
    for (const [move, now] of [
      ["Send to lab", "Sent to lab"],
      ["Mark received", "Received"],
      ["Mark delivered", "Delivered"],
    ] as const) {
      await row(crown.caseNumber).getByRole("button", { name: /^Actions for / }).click();
      await page.getByRole("menuitem", { name: move }).click();
      await expect(row(crown.caseNumber)).toContainText(now);
    }
    // Delivered is final: the ⋯ only opens the case now.
    await row(crown.caseNumber).getByRole("button", { name: /^Actions for / }).click();
    await expect(page.getByRole("menuitem", { name: "Open case" })).toBeVisible();
    await expect(page.getByRole("menuitem")).toHaveCount(1);
    await page.keyboard.press("Escape");

    // Cancelling asks why.
    await row(spare.caseNumber).getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Cancel case…" }).click();
    const confirm = page.getByRole("dialog", { name: `Cancel ${spare.caseNumber}?` });
    await confirm.getByLabel("Why it's cancelled").fill("E2E patient changed their mind");
    await confirm.getByRole("button", { name: "Cancel case" }).click();
    await expect(row(spare.caseNumber)).toContainText("Cancelled");

    const [a, b] = await Promise.all([
      call<LabCase & { cancelReason: string }>("GET", `/lab/cases/${crown.id}`, token),
      call<LabCase & { cancelReason: string }>("GET", `/lab/cases/${spare.id}`, token),
    ]);
    expect(a.status).toBe("delivered");
    expect(b).toMatchObject({ status: "cancelled", cancelReason: "E2E patient changed their mind" });
  });
});

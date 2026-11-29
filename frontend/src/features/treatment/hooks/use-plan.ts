import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";

import { appointmentsApi } from "@/features/appointments/api/appointments-api";
import { appointmentKeys } from "@/features/appointments/hooks/use-appointments";
import { parseApiError } from "@/features/appointments/lib/api-error";
import {
  isApiSurface,
  treatmentApi,
  type AddPlanItemPayload,
  type ApiPlanDetail,
  type ApiSurface,
  type Encounter,
  type PaymentMethodApi,
  type UpdatePlanItemPayload,
} from "@/features/treatment/api/treatment-api";
import { BUILT_IN_OPTIONS, builtInUnit, type Option } from "@/features/treatment/lib/catalog";
import { toothLabel, type Dentition } from "@/features/treatment/lib/dentition";
import {
  emptyLocalVisit,
  type History,
  type ItemKind,
  type LocalVisit,
  type Payment,
  type TreatmentPlan,
} from "@/features/treatment/lib/types";
import {
  buildPlan,
  historyLines,
  pastWork,
  recordItems,
  visitWork,
  type NameLookup,
} from "@/features/treatment/lib/visit";
import type { WorkProgress, WorkStep } from "@/features/treatment/lib/work";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { treatmentActions as a } from "@/store/slices/treatment-slice";

export const treatmentKeys = {
  all: ["treatment"] as const,
  catalog: (name: "findings" | "diagnoses" | "procedures") =>
    ["treatment", "catalog", name] as const,
  encounter: (appointmentId: string) => ["treatment", "encounter", appointmentId] as const,
  plan: (patientId: string) => ["treatment", "plan", patientId] as const,
  findings: (encounterId: string) => ["treatment", "findings", encounterId] as const,
  diagnoses: (encounterId: string) => ["treatment", "diagnoses", encounterId] as const,
  history: (patientId: string, tooth: number) =>
    ["treatment", "history", patientId, tooth] as const,
  work: (patientId: string) => ["treatment", "work", patientId] as const,
  visits: (patientId: string) => ["treatment", "visits", patientId] as const,
  teeth: ["treatment", "teeth"] as const,
  balance: ["treatment", "balance"] as const,
};

const CATALOG_STALE = 5 * 60_000;

// --- Catalogs ----------------------------------------------------------------------------

/** The three catalogs, as lookups by id — recorded rows only carry the id. */
export function useCatalogNames() {
  const findings = useQuery({
    queryKey: treatmentKeys.catalog("findings"),
    queryFn: treatmentApi.findingsCatalog,
    staleTime: CATALOG_STALE,
  });
  const diagnoses = useQuery({
    queryKey: treatmentKeys.catalog("diagnoses"),
    queryFn: treatmentApi.diagnosesCatalog,
    staleTime: CATALOG_STALE,
  });
  const procedures = useQuery({
    queryKey: treatmentKeys.catalog("procedures"),
    queryFn: treatmentApi.proceduresCatalog,
    staleTime: CATALOG_STALE,
  });

  const names = useMemo<NameLookup>(
    () => ({
      diagnoses: new Map((diagnoses.data ?? []).map((d) => [d.id, d.name])),
      procedures: new Map((procedures.data ?? []).map((p) => [p.id, p.name])),
    }),
    [diagnoses.data, procedures.data],
  );
  return { names, findings, diagnoses, procedures };
}

/** The picks for one kind of entry: findings and diagnoses from their catalogs, work from the procedures. */
export function useCatalogOptions(kind: ItemKind) {
  const { findings, diagnoses, procedures } = useCatalogNames();
  const source = kind === "finding" ? findings : kind === "diagnosis" ? diagnoses : procedures;

  const options = useMemo<Option[]>(() => {
    const fromCatalog: Option[] =
      kind === "finding" || kind === "diagnosis"
        ? (source.data ?? [])
            .filter((c) => c.isActive)
            .map((c) => ({
              id: c.id,
              label: c.name,
              scope: "surface",
              unit: builtInUnit(kind, c.name),
            }))
        : (procedures.data ?? [])
            .filter((pr) => pr.isActive)
            .map((pr) => ({
              id: pr.id,
              label: pr.name,
              scope: pr.requiresSurface ? "surface" : "whole",
              doneNow: kind === "procedure",
              defaultPrice: pr.defaultPrice === null ? null : Number(pr.defaultPrice),
              // What the catalog price is for decides the unit. A per-tooth price
              // still defers to the built-in list for a span (bridges, splinting),
              // and a toothless procedure with no unit set is whole-mouth work.
              unit:
                pr.pricingUnit && pr.pricingUnit !== "tooth"
                  ? pr.pricingUnit
                  : (builtInUnit(kind, pr.name) ?? (pr.requiresTooth ? "tooth" : "mouth")),
              requiresTooth: pr.requiresTooth,
            }));
    const have = new Set(fromCatalog.map((o) => o.label.toLowerCase()));
    const builtIn: Option[] = BUILT_IN_OPTIONS[kind]
      .filter((o) => !have.has(o.label.toLowerCase()))
      .map((o) => ({
        id: "built-in:" + kind + ":" + o.label,
        label: o.label,
        scope: o.scope,
        custom: true,
        doneNow: kind === "procedure",
        defaultPrice: null,
        unit: o.unit,
      }));
    return [...builtIn, ...fromCatalog];
  }, [kind, source.data, procedures.data]);

  return { options, isLoading: source.isLoading, isError: source.isError, refetch: source.refetch };
}

// --- The visit ---------------------------------------------------------------------------------

const EMPTY_LOCAL = emptyLocalVisit();

const METHOD: Record<NonNullable<Payment["method"]>, PaymentMethodApi> = {
  Cash: "cash",
  Card: "card",
  UPI: "upi",
  "Bank transfer": "bank_transfer",
  Insurance: "insurance",
  Other: "other",
};

/** What `recordWork` managed to save, in order, and where and why it stopped if it did. */
export type RecordResult = { saved: WorkStep[]; failed?: WorkStep; error?: string };

/** The steps of closing a visit, in the order they run. */
export type CompleteStep = "prices" | "encounter" | "payment" | "followUp" | "appointment";

export const COMPLETE_STEPS: CompleteStep[] = [
  "prices",
  "encounter",
  "payment",
  "followUp",
  "appointment",
];

export const COMPLETE_STEP_LABEL: Record<CompleteStep, string> = {
  prices: "Updating today's prices",
  encounter: "Completing the visit",
  payment: "Recording the payment",
  followUp: "Booking the follow-up",
  appointment: "Checking the patient out",
};

/** A new price for one line of today's work: every item on it gets the same price. */
export type PriceChange = { ids: string[]; agreedPrice: number; reason?: string };

export type CompleteInput = {
  prices: PriceChange[];
  payment: Payment;
  /** The appointment is already checked out, so that step has nothing to do. */
  appointmentDone: boolean;
  /** A follow-up visit to book with the same dentist. Left out, none is booked. */
  followUp?: FollowUp;
};

/** What booking a follow-up needs: the day, the dentist, and the patient as the booking API takes them. */
export type FollowUp = {
  /** yyyy-MM-dd, in the clinic's timezone. */
  date: string;
  doctorId: string;
  patient: { firstName: string; lastName: string; phone: string };
};

export type CompleteResult = { failed?: CompleteStep; error?: string };

type VisitArgs = {
  appointmentId: string;
  patientId?: string;
  doctorId?: string;
  /** The appointment is in the chair, so a missing encounter may be started. */
  startable: boolean;
};

const newest = <T extends { createdAt?: string; startedAt?: string }>(a: T, b: T) =>
  (b.startedAt ?? b.createdAt ?? "").localeCompare(a.startedAt ?? a.createdAt ?? "");

/**
 * One visit, from the server: the appointment's encounter (started on first open),
 * the patient's treatment plan (created on first use), and what has been charted.
 * Local-only data (prescriptions, images, checklists) is folded in.
 */
export function useVisit({ appointmentId, patientId, doctorId, startable }: VisitArgs) {
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const local: LocalVisit = useAppSelector((s) => s.treatment.visits[appointmentId]) ?? EMPTY_LOCAL;
  const { names } = useCatalogNames();

  const encounterQuery = useQuery({
    queryKey: treatmentKeys.encounter(appointmentId),
    enabled: Boolean(patientId && doctorId),
    staleTime: Infinity,
    queryFn: async (): Promise<Encounter | null> => {
      const list = await treatmentApi.encounters(patientId as string);
      const existing = list
        .filter((e) => e.appointmentId === appointmentId && e.status !== "cancelled")
        .sort(newest)[0];
      if (existing) return existing;
      if (!startable) return null;
      const started = await treatmentApi.startEncounter({
        patientId: patientId as string,
        doctorId: doctorId as string,
        appointmentId,
      });
      // Starting the encounter moved the appointment into the consultation.
      queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
      return started;
    },
  });
  const encounter = encounterQuery.data ?? undefined;

  const planQuery = useQuery({
    queryKey: treatmentKeys.plan(patientId ?? ""),
    enabled: Boolean(patientId && encounter),
    staleTime: 30_000,
    queryFn: async (): Promise<ApiPlanDetail> => {
      const plans = await treatmentApi.plans(patientId as string);
      const open =
        plans
          .filter((p) => p.status === "proposed" || p.status === "active")
          .sort(newest)[0] ??
        (await treatmentApi.createPlan({ patientId: patientId as string, estimatedVisits: 1 }));
      return treatmentApi.plan(open.id);
    },
  });

  const findingsQuery = useQuery({
    queryKey: treatmentKeys.findings(encounter?.id ?? ""),
    enabled: Boolean(encounter),
    queryFn: () => treatmentApi.findings((encounter as Encounter).id),
  });
  const diagnosesQuery = useQuery({
    queryKey: treatmentKeys.diagnoses(encounter?.id ?? ""),
    enabled: Boolean(encounter),
    queryFn: () => treatmentApi.diagnoses((encounter as Encounter).id),
  });

  const plan = useMemo(
    () =>
      encounter && planQuery.data && findingsQuery.data && diagnosesQuery.data
        ? buildPlan({
            appointmentId,
            encounter,
            plan: planQuery.data,
            findings: findingsQuery.data,
            diagnoses: diagnosesQuery.data,
            names,
            local,
          })
        : undefined,
    [appointmentId, encounter, planQuery.data, findingsQuery.data, diagnosesQuery.data, names, local],
  );

  const queries = [encounterQuery, planQuery, findingsQuery, diagnosesQuery];
  const isLoading =
    encounterQuery.isLoading ||
    (Boolean(encounter) && (planQuery.isLoading || findingsQuery.isLoading || diagnosesQuery.isLoading));
  const error = queries.find((q) => q.isError)?.error ?? null;

  // The actions below are created once, so they read the latest data from here.
  const latest = useRef({ plan, raw: planQuery.data, encounter, patientId });
  useEffect(() => {
    latest.current = { plan, raw: planQuery.data, encounter, patientId };
  });

  const [pending, setPending] = useState(0);

  const actions = useMemo(() => {
    const t = { appointmentId };

    // The patient page reads the same plan, bill and payments under its own keys.
    const patientPageKeys = (): QueryKey[] => {
      const id = latest.current.patientId ?? "";
      return [
        ["patients", "plan"],
        ["patients", "plans", id],
        ["patients", "balance", id],
        ["patients", "payments", id],
      ];
    };
    const planKeys = (): QueryKey[] => [
      treatmentKeys.plan(latest.current.patientId ?? ""),
      treatmentKeys.balance,
      ...patientPageKeys(),
    ];

    // Every save changes some tooth's history, and possibly the work drawn from past plans.
    const recordKeys = (): QueryKey[] => [
      ["treatment", "history"],
      treatmentKeys.work(latest.current.patientId ?? ""),
      ["patients", "tooth-history"],
    ];

    /** Runs a save, tells the doctor if it fails, and refetches so the chart matches the server. */
    const save = async (work: () => Promise<unknown>, refresh: QueryKey[]) => {
      setPending((n) => n + 1);
      try {
        await work();
      } catch (e) {
        toast.error(parseApiError(e, "Couldn't save that. Try again.").message);
      } finally {
        await Promise.all(
          [...refresh, ...recordKeys()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        setPending((n) => n - 1);
      }
    };

    const keysFor = (current: TreatmentPlan, kind: ItemKind): QueryKey[] =>
      kind === "finding"
        ? [treatmentKeys.findings(current.encounterId)]
        : kind === "diagnosis"
          ? [treatmentKeys.diagnoses(current.encounterId)]
          : planKeys();

    /**
     * Sends one step to the endpoint its kind belongs to. Throws if the API refuses it.
     * A plan item created before a failure is remembered in `progress`, so a retry only
     * finishes it (marks it done) instead of adding it again.
     */
    const send = async (
      current: TreatmentPlan,
      { key, kind, tooth, surfaces, option, note, scope, region, covers }: WorkStep,
      phaseId: string,
      progress: WorkProgress,
    ) => {
      const picked = surfaces.filter((s): s is ApiSurface => isApiSurface(s));
      const apiSurfaces: ApiSurface[] = picked.length ? picked : ["whole"];
      // The API needs a tooth on findings and diagnoses; `planWork` always gives one.
      if (tooth === null && (kind === "finding" || kind === "diagnosis")) {
        throw new Error(`A ${kind} needs a tooth.`);
      }
      const toothNumber = String(tooth);

      if (kind === "finding") {
        await treatmentApi.addFinding(current.encounterId, {
          toothNumber,
          surfaces: apiSurfaces,
          finding: option.label,
          ...(option.custom
            ? option.saveToCatalog
              ? { saveToCatalog: true }
              : {}
            : { findingId: option.id }),
        });
        return;
      }
      if (kind === "diagnosis") {
        await treatmentApi.addDiagnosis(current.encounterId, {
          toothNumber,
          surfaces: apiSurfaces,
          ...(option.custom
            ? {
                customDiagnosis: option.label,
                ...(option.saveToCatalog ? { saveToCatalog: true } : {}),
              }
            : { diagnosisId: option.id }),
        });
        return;
      }

      let id = progress.created.get(key);
      // A retry can't tell whether the note stuck, so it sends it again (it's idempotent).
      let noted = !note;
      if (!id) {
        const body: AddPlanItemPayload = {
          encounterId: current.encounterId,
          // One item, one price: a tooth, or every tooth of a group, quadrant, arch or
          // mouth. The API suggests the catalog fee × teeth for a per-tooth procedure.
          ...(scope === "tooth"
            ? { toothNumber, surfaces: apiSurfaces }
            : {
                scope,
                ...(region ? { region } : {}),
                teeth: covers.map(String),
              }),
          phase: Number(phaseId) || 1,
          ...(option.custom
            ? {
                customProcedureLabel: option.label,
                ...(option.saveToCatalog ? { saveToCatalog: true } : {}),
              }
            : { procedureId: option.id }),
          // Prices are set when the visit is completed. The API fills in the catalog's
          // fee by itself, but refuses an item with no fee to fall back on.
          ...(option.defaultPrice == null ? { agreedPrice: 0 } : {}),
          ...(note ? { notes: note } : {}),
        };
        const item = await treatmentApi.addPlanItem(current.planId, body);
        id = item.id;
        progress.created.set(key, id);
        noted = !note || item.notes === note;
      }
      // The API documents `notes` on a new item but doesn't keep it yet; the update does.
      // A procedure is work already carried out; the API adds every item as planned.
      const patch: UpdatePlanItemPayload = {
        ...(noted ? {} : { notes: note }),
        ...(kind === "procedure" ? { status: "completed" as const } : {}),
      };
      if (Object.keys(patch).length) await treatmentApi.updatePlanItem(id, patch);
    };

    const itemById = (id: string) => latest.current.plan?.items.find((i) => i.id === id);
    const patchItems = (ids: string[], body: Parameters<typeof treatmentApi.updatePlanItem>[1]) =>
      Promise.all(ids.map((id) => treatmentApi.updatePlanItem(id, body)));

    return {
      seedFromPatient: (allergies: string[], medications: string[]) =>
        dispatch(a.seedFromPatient({ ...t, allergies, medications })),
      setDentition: (dentition: Dentition) => dispatch(a.setDentition({ ...t, dentition })),
      toggleComplaint: (value: string) => dispatch(a.toggleComplaint({ ...t, value })),
      setDuration: (value: string) => dispatch(a.setComplaintDuration({ ...t, value })),
      setSeverity: (value: number) => dispatch(a.setComplaintSeverity({ ...t, value })),
      toggleHistory: (key: keyof History, value: string) =>
        dispatch(a.toggleHistory({ ...t, key, value })),
      toggleExam: (value: string) => dispatch(a.toggleExam({ ...t, value })),

      /**
       * This visit's entry for a tooth, several teeth, a region or the whole mouth —
       * findings, then diagnoses, then treatments — each to its own endpoint, all under
       * the open encounter. Steps already in `progress` are skipped, so a retry never
       * records anything twice. Stops at the first failure and says where.
       */
      recordWork: async (
        steps: WorkStep[],
        phaseId: string,
        progress: WorkProgress,
      ): Promise<RecordResult> => {
        const { plan: current } = latest.current;
        if (!current) return { saved: [], error: "The visit hasn't loaded yet." };
        const saved: WorkStep[] = [];
        let failed: WorkStep | undefined;
        let error: string | undefined;
        setPending((n) => n + 1);
        try {
          for (const step of steps) {
            if (progress.done.has(step.key)) continue;
            failed = step;
            await send(current, step, phaseId, progress);
            progress.done.add(step.key);
            progress.created.delete(step.key);
            saved.push(step);
          }
          failed = undefined;
        } catch (e) {
          error = parseApiError(e, "Couldn't save that. Try again.").message;
        } finally {
          const kinds = [...new Set(steps.map((step) => step.kind))];
          const refresh = kinds.flatMap((kind) => keysFor(current, kind));
          await Promise.all(
            [...refresh, ...recordKeys()].map((queryKey) =>
              queryClient.invalidateQueries({ queryKey }),
            ),
          );
          setPending((n) => n - 1);
        }
        return { saved, failed, error };
      },

      /** Findings and diagnoses are a permanent record; only planned work can be cancelled. */
      removeItem: (id: string) => {
        if (itemById(id)?.source !== "plan_item") return Promise.resolve();
        return save(() => treatmentApi.updatePlanItem(id, { status: "cancelled" }), planKeys());
      },
      toggleItemDone: (id: string) => {
        const item = itemById(id);
        if (item?.source !== "plan_item") return Promise.resolve();
        return save(
          () =>
            treatmentApi.updatePlanItem(id, {
              status: item.status === "done" ? "proposed" : "completed",
            }),
          planKeys(),
        );
      },
      moveItem: (id: string, phaseId: string) =>
        save(() => treatmentApi.updatePlanItem(id, { phase: Number(phaseId) }), planKeys()),

      addPhase: () => {
        const phases = latest.current.plan?.phases ?? [];
        const number = Math.max(0, ...phases.map((p) => Number(p.id))) + 1;
        dispatch(a.addPhase({ ...t, number }));
        // A phase is one visit of the plan, so the plan has to expect that many.
        const { raw } = latest.current;
        if (raw && number > (raw.estimatedVisits ?? 0)) {
          return save(() => treatmentApi.updatePlan(raw.id, { estimatedVisits: number }), planKeys());
        }
        return Promise.resolve();
      },
      removePhase: (id: string) => {
        const { plan: current } = latest.current;
        if (!current || current.phases.length < 2) return Promise.resolve();
        const index = current.phases.findIndex((p) => p.id === id);
        if (index < 0) return Promise.resolve();
        // Its treatments slide into the neighbouring phase, never into the void.
        const heir = current.phases[index === 0 ? 1 : index - 1];
        const moving = current.items
          .filter((i) => i.source === "plan_item" && i.phaseId === id)
          .map((i) => i.id);
        dispatch(a.removePhase({ ...t, number: Number(id) }));
        if (current.activePhaseId === id) dispatch(a.setActivePhase({ ...t, number: Number(heir.id) }));
        return save(() => patchItems(moving, { phase: Number(heir.id) }), planKeys());
      },
      setActivePhase: (id: string) => dispatch(a.setActivePhase({ ...t, number: Number(id) })),
      /** Marks a sitting done: everything planned in it. Undoing puts it all back to planned. */
      togglePhaseComplete: (id: string) => {
        const { plan: current } = latest.current;
        const phase = current?.phases.find((p) => p.id === id);
        if (!current || !phase) return Promise.resolve();
        const inPhase = current.items.filter((i) => i.source === "plan_item" && i.phaseId === id);
        const ids = inPhase
          .filter((i) => (phase.completed ? i.status === "done" : i.status !== "done"))
          .map((i) => i.id);
        return save(
          () => patchItems(ids, { status: phase.completed ? "proposed" : "completed" }),
          planKeys(),
        );
      },

      addPrescription: (rx: Parameters<typeof a.addPrescription>[1]) =>
        dispatch(a.addPrescription(appointmentId, rx)),
      updatePrescription: (
        id: string,
        patch: Parameters<typeof a.updatePrescription>[0]["patch"],
      ) => dispatch(a.updatePrescription({ ...t, id, patch })),
      removePrescription: (id: string) => dispatch(a.removePrescription({ ...t, id })),

      addNote: (text: string, tooth?: number) => dispatch(a.addNote(appointmentId, text, tooth)),
      removeNote: (id: string) => dispatch(a.removeNote({ ...t, id })),
      addImage: (image: Parameters<typeof a.addImage>[1]) =>
        dispatch(a.addImage(appointmentId, image)),
      removeImage: (id: string) => dispatch(a.removeImage({ ...t, id })),

      /**
       * Closes the visit: today's prices, then the clinical record, then the payment,
       * then the appointment. A step that succeeds is added to `done` and skipped on a
       * retry, and each is safe to run again anyway: a completed encounter and a recorded
       * payment are recognised and left alone.
       */
      completeVisit: async (
        { prices, payment, appointmentDone, followUp }: CompleteInput,
        done: Set<CompleteStep>,
        /** Told as each step starts, so the sheet can show where it has got to. */
        onStep?: (step: CompleteStep) => void,
      ): Promise<CompleteResult> => {
        const { plan: current } = latest.current;
        if (!current) return { failed: "prices", error: "The visit hasn't loaded yet." };

        const run: Record<CompleteStep, () => Promise<unknown>> = {
          prices: async () => {
            for (const change of prices) {
              for (const id of change.ids) {
                await treatmentApi.updatePlanItem(id, {
                  agreedPrice: change.agreedPrice,
                  ...(change.reason ? { priceOverrideReason: change.reason } : {}),
                });
              }
            }
          },
          encounter: async () => {
            if (current.status !== "open") return;
            const complaint = [
              current.chiefComplaints.join(", "),
              current.complaintDuration ? `for ${current.complaintDuration.toLowerCase()}` : "",
            ]
              .filter(Boolean)
              .join(" ");
            const notes = [...current.notes]
              .reverse()
              .map((n) => (n.tooth ? `Tooth ${toothLabel(n.tooth)}: ${n.text}` : n.text))
              .join("\n");
            if (complaint || notes) {
              await treatmentApi.updateEncounter(current.encounterId, {
                ...(complaint ? { chiefComplaint: complaint } : {}),
                ...(notes ? { notes } : {}),
              });
            }
            const closed = await treatmentApi.completeEncounter(current.encounterId);
            queryClient.setQueryData(treatmentKeys.encounter(appointmentId), closed);
          },
          payment: async () => {
            const amount = Number(payment.amount);
            const paid = amount > 0;
            if (paid && !latest.current.plan?.payment?.paid) {
              await treatmentApi.recordPayment(current.patientId, {
                treatmentPlanId: current.planId,
                method: METHOD[payment.method ?? "Cash"],
                amount,
                notes: payment.reference || undefined,
              });
            }
            // Remembered straight away, so a failure further on can't charge twice.
            dispatch(a.setPayment({ ...t, payment: { ...payment, paid } }));
          },
          followUp: async () => {
            if (!followUp) return;
            // The one shared booking path; no time given, so it goes after the
            // dentist's last appointment that day.
            await appointmentsApi.book({
              patientId: current.patientId,
              ...followUp.patient,
              doctorId: followUp.doctorId,
              appointmentType: "follow_up",
              date: followUp.date,
              notes: "Follow-up",
            });
          },
          appointment: async () => {
            if (!appointmentDone) await appointmentsApi.updateStatus(appointmentId, "completed");
          },
        };

        setPending((n) => n + 1);
        let step: CompleteStep = "prices";
        try {
          for (step of COMPLETE_STEPS) {
            if (done.has(step)) continue;
            onStep?.(step);
            await run[step]();
            done.add(step);
          }
          return {};
        } catch (e) {
          return {
            failed: step,
            error: parseApiError(e, "Something went wrong. Try again.").message,
          };
        } finally {
          await Promise.all(
            [...planKeys(), ...recordKeys(), appointmentKeys.all].map((queryKey) =>
              queryClient.invalidateQueries({ queryKey }),
            ),
          );
          setPending((n) => n - 1);
        }
      },

      /** A payment taken after the visit closed, e.g. for work added while editing it. */
      recordPayment: (payment: Payment) => {
        const { plan: current } = latest.current;
        const amount = Number(payment.amount);
        if (!current || !payment.paid || !(amount > 0)) return Promise.resolve();
        return save(async () => {
          await treatmentApi.recordPayment(current.patientId, {
            treatmentPlanId: current.planId,
            method: METHOD[payment.method ?? "Cash"],
            amount,
            notes: payment.reference,
          });
          toast.success("Payment recorded");
        }, [treatmentKeys.balance, ...patientPageKeys()]);
      },
    };
  }, [appointmentId, dispatch, queryClient]);

  return {
    plan,
    /** The appointment has no encounter and can't start one (it isn't checked in). */
    missing: encounterQuery.isSuccess && !encounter,
    isLoading,
    error,
    saving: pending > 0,
    retry: () => queries.forEach((q) => q.isError && q.refetch()),
    actions,
  };
}

export type PlanActions = ReturnType<typeof useVisit>["actions"];

// --- Reading a tooth's past, and the bill ---------------------------------------------------------

/** Everything recorded on one tooth across the patient's visits (GET …/dental-chart/history/{tooth}). */
export function useToothHistory(patientId: string | undefined, tooth: number | null) {
  const { names } = useCatalogNames();
  const query = useQuery({
    queryKey: treatmentKeys.history(patientId ?? "", tooth ?? 0),
    enabled: Boolean(patientId && tooth),
    staleTime: 30_000,
    queryFn: () => treatmentApi.toothHistory(patientId as string, String(tooth)),
  });
  const lines = useMemo(() => historyLines(query.data ?? [], names), [query.data, names]);
  return { lines, isLoading: query.isLoading };
}

/**
 * Work finished at earlier visits, from every plan the patient has had — so a tooth
 * treated under a plan that has since been closed still shows as treated.
 */
export function usePastWork(patientId: string | undefined, encounterId: string | undefined) {
  const { names } = useCatalogNames();
  const query = usePatientPlanItems(patientId);
  return useMemo(
    () => (query.data && encounterId ? pastWork(query.data, encounterId, names) : []),
    [query.data, encounterId, names],
  );
}

/** Every item on every plan the patient has had (cancelled plans left out). */
function usePatientPlanItems(patientId: string | undefined) {
  return useQuery({
    queryKey: treatmentKeys.work(patientId ?? ""),
    enabled: Boolean(patientId),
    staleTime: 30_000,
    queryFn: async () => {
      const plans = await treatmentApi.plans(patientId as string);
      const details = await Promise.all(
        plans.filter((p) => p.status !== "cancelled").map((p) => treatmentApi.plan(p.id)),
      );
      return details.flatMap((d) => d.items);
    },
  });
}

/**
 * The patient's earlier visits, newest first, each with the work planned or done in it.
 * Findings and diagnoses are fetched per visit, only when one is opened (`useVisitRecords`).
 */
export function usePreviousVisits(patientId: string, encounterId: string) {
  const { names } = useCatalogNames();
  const encounters = useQuery({
    queryKey: treatmentKeys.visits(patientId),
    staleTime: 60_000,
    queryFn: () => treatmentApi.encounters(patientId),
  });
  const items = usePatientPlanItems(patientId);
  const visits = useMemo(
    () =>
      (encounters.data ?? [])
        .filter((e) => e.id !== encounterId && e.status !== "cancelled")
        .sort(newest)
        .map((encounter) => ({
          encounter,
          work: visitWork(items.data ?? [], encounter.id, names),
        })),
    [encounters.data, items.data, encounterId, names],
  );
  return { visits, isLoading: encounters.isLoading || items.isLoading };
}

/** What was seen and diagnosed at one earlier visit, fetched once its card is opened. */
export function useVisitRecords(encounterId: string, enabled: boolean) {
  const { names } = useCatalogNames();
  const findings = useQuery({
    queryKey: treatmentKeys.findings(encounterId),
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => treatmentApi.findings(encounterId),
  });
  const diagnoses = useQuery({
    queryKey: treatmentKeys.diagnoses(encounterId),
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => treatmentApi.diagnoses(encounterId),
  });
  const items = useMemo(
    () => recordItems(findings.data ?? [], diagnoses.data ?? [], names),
    [findings.data, diagnoses.data, names],
  );
  return { items, isLoading: findings.isLoading || diagnoses.isLoading };
}

/** GET /teeth/reference as a lookup by FDI code. It never changes, so it's fetched once. */
export function useToothReference() {
  const query = useQuery({
    queryKey: treatmentKeys.teeth,
    queryFn: treatmentApi.teethReference,
    staleTime: Infinity,
  });
  return useMemo(
    () => new Map((query.data ?? []).map((t) => [Number(t.code), t])),
    [query.data],
  );
}

/** What the patient has been charged and has paid so far on this plan. */
export function useBalance(patientId: string, planId: string) {
  return useQuery({
    queryKey: [...treatmentKeys.balance, patientId, planId],
    queryFn: () => treatmentApi.balance(patientId, planId),
    staleTime: 10_000,
  });
}

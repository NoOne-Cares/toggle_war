import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

import type { Dentition } from "@/features/treatment/lib/dentition";
import {
  emptyLocalVisit,
  type ClinicalNote,
  type History,
  type LocalVisit,
  type Payment,
  type Prescription,
  type VisitImage,
} from "@/features/treatment/lib/types";

// The encounter, findings, diagnoses, treatment plan and payments live on the server.
// What the API has no endpoint for yet — the history and exam checklists, complaint
// detail, prescriptions, notes and images — is kept here, per appointment, in the
// browser. Everything is plain data, so it moves to a server as is.

const STORAGE_KEY = "predent.visit.v1";

type State = { visits: Record<string, LocalVisit> };

export const loadTreatmentState = (): State => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {
    // Unavailable or corrupt storage: start clean.
  }
  return { visits: {} };
};

export const saveTreatmentState = (state: State) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota or private mode: the visit still works for this session.
  }
};

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const toggleIn = (list: string[], value: string) => {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1);
  else list.push(value);
};

/** A visit's local data, created the first time anything is written to it. */
const visitOf = (state: State, appointmentId: string) =>
  (state.visits[appointmentId] ??= emptyLocalVisit());

type Target = { appointmentId: string };

const slice = createSlice({
  name: "treatment",
  initialState: loadTreatmentState,
  reducers: {
    /** Brings the allergies and medications on file into a new visit, once. */
    seedFromPatient: (
      state,
      {
        payload,
      }: PayloadAction<Target & { allergies: string[]; medications: string[] }>,
    ) => {
      const visit = visitOf(state, payload.appointmentId);
      if (visit.seeded) return;
      for (const v of payload.allergies) {
        if (!visit.history.allergies.includes(v)) visit.history.allergies.push(v);
      }
      for (const v of payload.medications) {
        if (!visit.history.medications.includes(v)) visit.history.medications.push(v);
      }
      visit.seeded = true;
    },

    /** Switches which odontogram is showing. Saved data for both stays untouched. */
    setDentition: (state, { payload }: PayloadAction<Target & { dentition: Dentition }>) => {
      visitOf(state, payload.appointmentId).dentition = payload.dentition;
    },

    toggleComplaint: (state, { payload }: PayloadAction<Target & { value: string }>) => {
      toggleIn(visitOf(state, payload.appointmentId).chiefComplaints, payload.value);
    },
    setComplaintDuration: (
      state,
      { payload }: PayloadAction<Target & { value?: string }>,
    ) => {
      const visit = visitOf(state, payload.appointmentId);
      visit.complaintDuration =
        visit.complaintDuration === payload.value ? undefined : payload.value;
    },
    setComplaintSeverity: (
      state,
      { payload }: PayloadAction<Target & { value: number }>,
    ) => {
      const visit = visitOf(state, payload.appointmentId);
      visit.complaintSeverity =
        visit.complaintSeverity === payload.value ? undefined : payload.value;
    },
    toggleHistory: (
      state,
      { payload }: PayloadAction<Target & { key: keyof History; value: string }>,
    ) => {
      toggleIn(visitOf(state, payload.appointmentId).history[payload.key], payload.value);
    },
    toggleExam: (state, { payload }: PayloadAction<Target & { value: string }>) => {
      toggleIn(visitOf(state, payload.appointmentId).examination, payload.value);
    },

    /** Phases are numbers on the server; these are the ones added before anything is planned in them. */
    addPhase: (state, { payload }: PayloadAction<Target & { number: number }>) => {
      const visit = visitOf(state, payload.appointmentId);
      if (!visit.phases.includes(payload.number)) visit.phases.push(payload.number);
      visit.activePhase = payload.number;
    },
    removePhase: (state, { payload }: PayloadAction<Target & { number: number }>) => {
      const visit = visitOf(state, payload.appointmentId);
      visit.phases = visit.phases.filter((n) => n !== payload.number);
    },
    setActivePhase: (state, { payload }: PayloadAction<Target & { number: number }>) => {
      visitOf(state, payload.appointmentId).activePhase = payload.number;
    },

    addPrescription: {
      reducer: (
        state,
        { payload }: PayloadAction<Target & { rx: Prescription }>,
      ) => {
        visitOf(state, payload.appointmentId).prescriptions.push(payload.rx);
      },
      prepare: (appointmentId: string, rx: Omit<Prescription, "id">) => ({
        payload: { appointmentId, rx: { ...rx, id: uid() } },
      }),
    },
    updatePrescription: (
      state,
      {
        payload,
      }: PayloadAction<
        Target & { id: string; patch: Partial<Omit<Prescription, "id">> }
      >,
    ) => {
      const rx = visitOf(state, payload.appointmentId).prescriptions.find(
        (r) => r.id === payload.id,
      );
      if (rx) Object.assign(rx, payload.patch);
    },
    removePrescription: (
      state,
      { payload }: PayloadAction<Target & { id: string }>,
    ) => {
      const visit = visitOf(state, payload.appointmentId);
      visit.prescriptions = visit.prescriptions.filter((r) => r.id !== payload.id);
    },

    addNote: {
      reducer: (state, { payload }: PayloadAction<Target & { note: ClinicalNote }>) => {
        visitOf(state, payload.appointmentId).notes.unshift(payload.note);
      },
      prepare: (appointmentId: string, text: string, tooth?: number) => ({
        payload: {
          appointmentId,
          note: { id: uid(), text, tooth, createdAt: new Date().toISOString() },
        },
      }),
    },
    removeNote: (state, { payload }: PayloadAction<Target & { id: string }>) => {
      const visit = visitOf(state, payload.appointmentId);
      visit.notes = visit.notes.filter((n) => n.id !== payload.id);
    },

    addImage: {
      reducer: (state, { payload }: PayloadAction<Target & { image: VisitImage }>) => {
        visitOf(state, payload.appointmentId).images.push(payload.image);
      },
      prepare: (appointmentId: string, image: Omit<VisitImage, "id">) => ({
        payload: { appointmentId, image: { ...image, id: uid() } },
      }),
    },
    removeImage: (state, { payload }: PayloadAction<Target & { id: string }>) => {
      const visit = visitOf(state, payload.appointmentId);
      visit.images = visit.images.filter((i) => i.id !== payload.id);
    },

    /** Remembers what was charged when the visit closed, so a retry doesn't charge twice. */
    setPayment: (state, { payload }: PayloadAction<Target & { payment: Payment }>) => {
      visitOf(state, payload.appointmentId).payment = payload.payment;
    },
  },
});

export const treatmentActions = slice.actions;
export default slice.reducer;

import { api } from "@/lib/axios";
import type { Page } from "@/lib/pagination";

/** The parts of the Patient schema the scheduler needs. */
export type Patient = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  age: number | null;
  gender: string | null;
  preferredChannel?: PreferredChannel;
  allergies?: string[];
  medications?: string[];
  address?: Record<string, unknown> | null;
  emergencyContact?: Record<string, unknown> | null;
  medicalHistory?: Record<string, unknown> | null;
  insuranceInfo?: Record<string, unknown> | null;
  tags?: string[];
  source?: string | null;
  referredByPatientId?: string | null;
  registeredById?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export const PREFERRED_CHANNELS = ["whatsapp", "sms", "email"] as const;
export type PreferredChannel = (typeof PREFERRED_CHANNELS)[number];

/** PATCH /patients/{id}: any subset, at least one field. */
export type PatientPatch = Partial<{
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  age: number;
  gender: string;
  preferredChannel: PreferredChannel;
  allergies: string[];
  medications: string[];
}>;

/**
 * GET /patients: one page, newest registrations first, with `q` as a search
 * over first name, last name and phone.
 */
const listPatients = ({
  q,
  page = 1,
  limit,
}: {
  q?: string;
  page?: number;
  limit?: number;
}) =>
  api
    .get<Page<Patient>>("/patients", {
      params: { ...(q ? { q } : {}), page, ...(limit ? { limit } : {}) },
    })
    .then((res) => res.data);

export const patientsApi = {
  list: listPatients,

  /** The first page of matches for `q`, for pickers that only need the best hits. */
  search: (q?: string, limit?: number) =>
    listPatients({ q, limit }).then((page) => page.data),

  update: (id: string, patch: PatientPatch) =>
    api
      .patch<{ data: Patient }>(`/patients/${id}`, patch)
      .then((res) => res.data.data),

  get: (id: string) =>
    api.get<{ data: Patient }>(`/patients/${id}`).then((res) => res.data.data),
};

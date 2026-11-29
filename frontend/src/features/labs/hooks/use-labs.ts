import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";

import { isOrgAdmin } from "@/features/auth/lib/session";
import {
  labsApi,
  type LabCaseFilters,
  type LabTreatmentType,
} from "@/features/labs/api/labs-api";
import type { Viewer } from "@/features/labs/lib/labs";
import { useAppSelector } from "@/store/hooks";

export const labKeys = {
  all: ["lab"] as const,
  items: (includeInactive = false) => ["lab", "items", includeInactive] as const,
  labs: (includeInactive = false) => ["lab", "labs", includeInactive] as const,
  schema: (type: LabTreatmentType) => ["lab", "schema", type] as const,
  cases: (filters: LabCaseFilters) => ["lab", "cases", filters] as const,
  patientCases: (patientId: string) => ["lab", "patient-cases", patientId] as const,
  case: (id: string) => ["lab", "case", id] as const,
  payments: (id: string) => ["lab", "payments", id] as const,
  defaults: (patientId: string, labItemId: string) =>
    ["lab", "defaults", patientId, labItemId] as const,
};

/** Who is looking: an Org Admin may do everything, a dentist what their own cases allow. */
export function useLabViewer(): Viewer {
  const user = useAppSelector((s) => s.auth.user);
  return { userId: user?.id, isAdmin: isOrgAdmin(user) };
}

/** The lab item catalog. It changes rarely, so it's kept for a while. */
export function useLabItems(includeInactive = false) {
  return useQuery({
    queryKey: labKeys.items(includeInactive),
    queryFn: () => labsApi.items({ includeInactive }),
    staleTime: 5 * 60_000,
  });
}

export function useLabDirectory(includeInactive = false) {
  return useQuery({
    queryKey: labKeys.labs(includeInactive),
    queryFn: () => labsApi.labs({ includeInactive }),
    staleTime: 5 * 60_000,
  });
}

/** The specification form for a treatment type. The server's definitions never change at runtime. */
export function useLabFormSchema(type: LabTreatmentType | undefined) {
  return useQuery({
    queryKey: labKeys.schema(type ?? "other"),
    enabled: Boolean(type),
    staleTime: Infinity,
    queryFn: () => labsApi.formSchema(type as LabTreatmentType),
  });
}

export function useLabCases(filters: LabCaseFilters) {
  return useQuery({
    queryKey: labKeys.cases(filters),
    queryFn: () => labsApi.cases(filters),
    placeholderData: keepPreviousData,
  });
}

/** Every lab case of one patient, newest first (one page is plenty for a single patient). */
export function usePatientLabCases(patientId: string | undefined) {
  return useQuery({
    queryKey: labKeys.patientCases(patientId ?? ""),
    enabled: Boolean(patientId),
    queryFn: () => labsApi.patientCases(patientId as string, { limit: 100 }).then((p) => p.data),
  });
}

export function useLabCase(id: string | null) {
  return useQuery({
    queryKey: labKeys.case(id ?? ""),
    enabled: Boolean(id),
    queryFn: () => labsApi.case(id as string),
  });
}

export function useLabPayments(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: labKeys.payments(id ?? ""),
    enabled: Boolean(id) && enabled,
    queryFn: () => labsApi.labPayments(id as string),
  });
}

/** Pre-fill for a new case: the patient's last shade, the doctor's last choices for this item. */
export function useLabDefaults(patientId: string, labItemId: string | undefined) {
  return useQuery({
    queryKey: labKeys.defaults(patientId, labItemId ?? ""),
    enabled: Boolean(labItemId),
    staleTime: 60_000,
    queryFn: () => labsApi.defaults(patientId, labItemId),
  });
}

/**
 * After any change to a case: every lab list and the case itself, plus the patient's
 * balance, which counts lab charges.
 */
export function useRefreshLabs() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: labKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["treatment", "balance"] }),
      queryClient.invalidateQueries({ queryKey: ["patients", "balance"] }),
    ]);
}

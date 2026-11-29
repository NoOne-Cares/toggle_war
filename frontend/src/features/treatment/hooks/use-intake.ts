import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { appointmentKeys } from "@/features/appointments/hooks/use-appointments";
import { patientsApi, type Patient, type PatientPatch } from "@/features/patients/api/patients-api";
import {
  treatmentApi,
  type Encounter,
  type EncounterVitalsInput,
} from "@/features/treatment/api/treatment-api";
import { treatmentKeys } from "@/features/treatment/hooks/use-plan";

export type IntakeTarget = {
  appointmentId: string;
  patientId: string;
  doctorId: string;
};

const intakeKey = (appointmentId: string) => ["treatment", "intake", appointmentId] as const;
const patientKey = (patientId: string) => ["patients", "detail", patientId] as const;

const newest = (a: Encounter, b: Encounter) => b.startedAt.localeCompare(a.startedAt);

/**
 * What's already on file for this visit: the patient's medications and allergies,
 * and this appointment's encounter (with any vitals taken), if one was started.
 * Unlike the chart, this never starts an encounter just by looking.
 */
export function useIntake(target: IntakeTarget | null) {
  const patient = useQuery({
    queryKey: patientKey(target?.patientId ?? ""),
    queryFn: () => patientsApi.get(target!.patientId),
    enabled: Boolean(target),
    // Someone else may have updated the record since the list loaded.
    staleTime: 0,
  });
  const encounter = useQuery({
    queryKey: intakeKey(target?.appointmentId ?? ""),
    enabled: Boolean(target),
    staleTime: 0,
    queryFn: async (): Promise<Encounter | null> => {
      const list = await treatmentApi.encounters(target!.patientId);
      return (
        list
          .filter((e) => e.appointmentId === target!.appointmentId && e.status !== "cancelled")
          .sort(newest)[0] ?? null
      );
    },
  });
  return { patient, encounter };
}

type SaveArgs = {
  target: IntakeTarget;
  encounter: Encounter | null;
  vitals: EncounterVitalsInput;
  patientPatch: PatientPatch | null;
};

/**
 * Saves the intake through the existing contracts: vitals on the encounter
 * (PATCH while it's in progress, or POST to start it with them), medications and
 * allergies on the patient (PATCH /patients/{id}). Only what changed is sent.
 */
export function useSaveIntake() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ target, encounter, vitals, patientPatch }: SaveArgs) => {
      let saved: Encounter | null = encounter;
      const hasVitals = Object.keys(vitals).length > 0;
      if (hasVitals) {
        saved = encounter
          ? await treatmentApi.updateEncounter(encounter.id, vitals)
          : await treatmentApi.startEncounter({
              patientId: target.patientId,
              doctorId: target.doctorId,
              appointmentId: target.appointmentId,
              ...vitals,
            });
        // Cache it straight away, so a retry after a later failure updates this
        // encounter instead of starting a second one, and the chart picks it up.
        queryClient.setQueryData(intakeKey(target.appointmentId), saved);
        queryClient.setQueryData(treatmentKeys.encounter(target.appointmentId), saved);
        if (!encounter) queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
        // The visit records show each visit's vitals.
        queryClient.invalidateQueries({ queryKey: treatmentKeys.visits(target.patientId) });
      }
      let patient: Patient | null = null;
      if (patientPatch) {
        patient = await patientsApi.update(target.patientId, patientPatch);
        queryClient.setQueryData(patientKey(target.patientId), patient);
      }
      return { encounter: saved, patient };
    },
    onSuccess: ({ patient }) => {
      if (patient) {
        // Allergy warnings on the appointment cards come from the patient list.
        queryClient.invalidateQueries({ queryKey: ["patients"], refetchType: "active" });
        queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
      }
    },
  });
}

/**
 * One visit's vitals, from the patient's encounter list (the same request the
 * previous-visits records make, so it's shared).
 */
export function useVisitVitals(patientId: string, encounterId: string) {
  return useQuery({
    queryKey: treatmentKeys.visits(patientId),
    enabled: Boolean(patientId && encounterId),
    staleTime: 60_000,
    queryFn: () => treatmentApi.encounters(patientId),
    select: (list) => list.find((e) => e.id === encounterId) ?? null,
  });
}

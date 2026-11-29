import { useMutation, useQueryClient } from "@tanstack/react-query";

import { appointmentKeys } from "@/features/appointments/hooks/use-appointments";
import {
  patientsApi,
  type PatientPatch,
} from "@/features/patients/api/patients-api";

/** PATCH /patients/{id}. Names on the calendar come from the patient list, so it is refreshed too. */
export function useUpdatePatient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PatientPatch }) =>
      patientsApi.update(id, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
    },
  });
}

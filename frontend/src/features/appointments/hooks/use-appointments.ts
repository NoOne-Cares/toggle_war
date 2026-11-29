import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { addMinutes } from "date-fns";

import {
  appointmentsApi,
  type Appointment,
  type AppointmentStatus,
  type BookAppointmentPayload,
  type ReschedulePatch,
} from "@/features/appointments/api/appointments-api";
import { toDateKey, type View } from "@/features/appointments/lib/appointments";
import { toApi } from "@/features/appointments/lib/timezone";
import { patientsApi, type Patient } from "@/features/patients/api/patients-api";
import { usersApi } from "@/features/users/api/users-api";
import { MAX_PAGE_SIZE } from "@/lib/pagination";

export const appointmentKeys = {
  all: ["appointments"] as const,
  range: (view: View, dateKey: string, timeZone?: string) =>
    ["appointments", "range", view, dateKey, timeZone] as const,
  today: ["appointments", "today"] as const,
};

/**
 * GET /appointments for the visible window. The previous window stays on screen
 * while the next loads. Waits for the clinic's timezone, which decides the window.
 */
export function useAppointments(view: View, date: Date, timeZone?: string) {
  return useQuery({
    queryKey: appointmentKeys.range(view, toDateKey(date), timeZone),
    // The API reads `date` as a calendar day in the clinic's zone, so it gets the day itself.
    queryFn: () => appointmentsApi.list({ range: view, date: toDateKey(date) }),
    enabled: Boolean(timeZone),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  });
}

/** GET /appointments/today, refreshed in the background so the front desk stays current. */
export function useTodayAppointments(enabled = true) {
  return useQuery({
    queryKey: appointmentKeys.today,
    queryFn: appointmentsApi.today,
    enabled,
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
}

/** GET /users/doctors, the source of each dentist's calendar colour. */
export function useDoctors() {
  return useQuery({
    queryKey: ["users", "doctors"],
    queryFn: usersApi.doctors,
    staleTime: 60_000,
  });
}

/**
 * Appointments carry only a patientId, so names come from the most recently
 * registered patients (one full page), with a per-id lookup for anyone else.
 */
export function usePatientLookup(ids: string[]) {
  const list = useQuery({
    queryKey: ["patients", "recent"],
    queryFn: () => patientsApi.search(undefined, MAX_PAGE_SIZE),
    staleTime: 60_000,
  });

  const known = new Map<string, Patient>(
    (list.data ?? []).map((p) => [p.id, p]),
  );
  const missing = list.isSuccess
    ? [...new Set(ids)].filter((id) => !known.has(id))
    : [];

  const extra = useQueries({
    queries: missing.map((id) => ({
      queryKey: ["patients", "detail", id],
      queryFn: () => patientsApi.get(id),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });
  for (const q of extra) if (q.data) known.set(q.data.id, q.data);

  return (id: string) => known.get(id);
}

/** Patient search for the booking form (GET /patients?q=). */
export function usePatientSearch(q: string) {
  return useQuery({
    queryKey: ["patients", "search", q],
    queryFn: () => patientsApi.search(q),
    enabled: q.length > 0,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

export function useBookAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BookAppointmentPayload) =>
      appointmentsApi.book(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
      // A booking can register a new patient too.
      queryClient.invalidateQueries({ queryKey: ["patients"] });
    },
  });
}

type Snapshot = [readonly unknown[], Appointment[] | undefined][];

export type RescheduleVars = {
  id: string;
  patch: ReschedulePatch;
  /** The new start (clinic wall-clock) and length, so the calendar can show the result at once. */
  start: Date;
  minutes: number;
};

/** PATCH /appointments/{id}, shown instantly and rolled back if the API refuses (409, 403, 404…). */
export function useReschedule(timeZone: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: RescheduleVars) =>
      appointmentsApi.reschedule(id, patch),
    onMutate: async ({ id, patch, start, minutes }) => {
      await queryClient.cancelQueries({ queryKey: appointmentKeys.all });
      const snapshot: Snapshot = queryClient.getQueriesData<Appointment[]>({
        queryKey: appointmentKeys.all,
      });
      if (timeZone) {
        queryClient.setQueriesData<Appointment[]>(
          { queryKey: appointmentKeys.all },
          (old) =>
            old?.map((a) =>
              a.id === id
                ? {
                    ...a,
                    doctorId: patch.doctorId ?? a.doctorId,
                    appointmentType: patch.appointmentType ?? a.appointmentType,
                    notes: patch.notes ?? a.notes,
                    startsAt: toApi(start, timeZone),
                    endsAt: toApi(addMinutes(start, minutes), timeZone),
                  }
                : a,
            ),
        );
      }
      return { snapshot };
    },
    onError: (_error, _vars, context) => {
      for (const [key, data] of context?.snapshot ?? []) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: appointmentKeys.all }),
  });
}

/**
 * A status change, shown instantly and rolled back if the API refuses.
 * Cancelling goes through DELETE /appointments/{id}; everything else through
 * PATCH /appointments/{id}/status. Completing, no-show and cancelling also move
 * the dentist's later appointments, so the whole calendar is refetched after.
 */
export function useUpdateStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: AppointmentStatus }) =>
      status === "cancelled"
        ? appointmentsApi.cancel(id)
        : appointmentsApi.updateStatus(id, status),
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: appointmentKeys.all });
      const snapshot: Snapshot = queryClient.getQueriesData<Appointment[]>({
        queryKey: appointmentKeys.all,
      });
      queryClient.setQueriesData<Appointment[]>(
        { queryKey: appointmentKeys.all },
        (old) => old?.map((a) => (a.id === id ? { ...a, status } : a)),
      );
      return { snapshot };
    },
    onError: (_error, _vars, context) => {
      for (const [key, data] of context?.snapshot ?? []) {
        queryClient.setQueryData(key, data);
      }
    },
    // Whatever happened, the server is the source of truth (a 404 means it is gone).
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: appointmentKeys.all }),
  });
}

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { format, startOfDay } from "date-fns";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";

import { AppointmentDialog } from "@/features/appointments/components/appointment-dialog";
import {
  CalendarToolbar,
  NewAppointmentButton,
  PageTabs,
} from "@/features/appointments/components/calendar-toolbar";
import { ErrorState } from "@/features/appointments/components/error-state";
import { MonthGrid } from "@/features/appointments/components/month-grid";
import {
  NewAppointmentDialog,
  type NewAppointmentInitial,
} from "@/features/appointments/components/new-appointment-dialog";
import { RescheduleDialog } from "@/features/appointments/components/reschedule-dialog";
import {
  TimeGrid,
  type GridDoctor,
} from "@/features/appointments/components/time-grid";
import { TodaysQueue } from "@/features/appointments/components/todays-queue";
import {
  useAppointments,
  useDoctors,
  useReschedule,
  useTodayAppointments,
} from "@/features/appointments/hooks/use-appointments";
import { useCalendarEvents } from "@/features/appointments/hooks/use-calendar-events";
import type { ReschedulePatch } from "@/features/appointments/api/appointments-api";
import { parseApiError } from "@/features/appointments/lib/api-error";
import {
  appointmentMinutes,
  doctorColorOf,
  formatDuration,
  shiftDate,
  toDateKey,
  visibleDays,
  type CalendarEvent,
  type View,
} from "@/features/appointments/lib/appointments";
import { browserTimeZone, useNow } from "@/features/appointments/lib/timezone";
import { EditPatientDialog } from "@/features/patients/components/edit-patient-dialog";
import { useOrganization } from "@/features/organization/hooks/use-organization";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import { parseDate } from "@/lib/time";
import { cn } from "@/utils/cn";

const DEFAULT_OPEN = 8 * 60;
const DEFAULT_CLOSE = 20 * 60;

const isView = (v: string | null): v is View =>
  v === "day" || v === "week" || v === "month";

// "HH:MM" from the organization, as minutes from midnight.
function toMinutes(value: string | undefined, fallback: number) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value ?? "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const EMPTY_COPY: Record<View, string> = {
  day: "No appointments on this day",
  week: "No appointments this week",
  month: "No appointments this month",
};

export default function AppointmentsPage() {
  const [params, setParams] = useSearchParams();

  // The API stores real instants; the clinic reads them in its own timezone. That zone
  // also decides which window a range covers, so nothing is fetched or drawn until it is
  // known (or known to be unavailable, when the browser's zone stands in).
  const organization = useOrganization();
  const timeZone = organization.data
    ? (organization.data.timezone ?? browserTimeZone())
    : organization.isError
      ? browserTimeZone()
      : undefined;
  const zone = timeZone ?? browserTimeZone();
  const now = useNow(zone);

  // The front desk opens on today's queue; the calendar is one tab over.
  const tab = params.get("tab") === "calendar" ? "calendar" : "queue";
  // The calendar opens on the day view; week and month are one click away.
  const viewParam = params.get("view");
  const view: View = isView(viewParam) ? viewParam : "day";
  const date = parseDate(params.get("date") ?? undefined) ?? startOfDay(now);

  // The view, date and tab live in the URL, so a refresh or a shared link lands in the same place.
  const update = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  const setTab = (next: "calendar" | "queue") =>
    update({ tab: next === "calendar" ? "calendar" : null });
  const goTo = (next: Date) => update({ date: toDateKey(next) });

  const [selectedDoctors, setSelectedDoctors] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const toggleDoctor = (id: string) =>
    setSelectedDoctors((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const openMinutes = toMinutes(organization.data?.openingTime, DEFAULT_OPEN);
  const closeMinutes = toMinutes(organization.data?.closingTime, DEFAULT_CLOSE);

  const doctors = useDoctors();
  const appointments = useAppointments(view, date, timeZone);
  const today = useTodayAppointments(tab === "queue");

  const calendar = useCalendarEvents(appointments.data, doctors.data, zone);
  const queue = useCalendarEvents(today.data, doctors.data, zone);

  const visibleEvents =
    selectedDoctors.size === 0
      ? calendar.events
      : calendar.events.filter((e) => selectedDoctors.has(e.doctorId));

  const days = visibleDays(view, date);

  // Selection is kept by id, so a status change shows up in the open sheet at once.
  const [selection, setSelection] = useState<{ id: string; open: boolean }>({
    id: "",
    open: false,
  });
  const selected =
    [...calendar.events, ...queue.events].find((e) => e.id === selection.id) ??
    null;
  const selectedPatient = selected
    ? (calendar.patientOf(selected.patientId) ??
      queue.patientOf(selected.patientId))
    : undefined;
  const select = (id: string) => setSelection({ id, open: true });

  const [booking, setBooking] = useState<{
    open: boolean;
    initial: NewAppointmentInitial;
  }>({ open: false, initial: { date: toDateKey(date), time: "09:00" } });

  // The next quarter hour today (any hour can be booked); the opening time on any other day.
  const defaultTime = (day: Date) => {
    if (toDateKey(day) !== toDateKey(now)) return clock(openMinutes);
    const next =
      Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 15) * 15;
    return clock(Math.min(next, 24 * 60 - 15));
  };
  const singleDoctor =
    selectedDoctors.size === 1 ? [...selectedDoctors][0] : undefined;

  const openBooking = (day: Date, minutes?: number, doctorId?: string) =>
    setBooking({
      open: true,
      initial: {
        date: toDateKey(day),
        time: minutes === undefined ? defaultTime(day) : clock(minutes),
        doctorId: doctorId ?? singleDoctor,
      },
    });

  // ---- Drag to reschedule / resize (PATCH /appointments/{id}) ----------
  const reschedule = useReschedule(timeZone);
  const wallClock = (d: Date) => ({
    date: toDateKey(d),
    startTime: format(d, "HH:mm"),
  });

  // Forgiving: every drag can be undone from its toast.
  const change = (
    event: CalendarEvent,
    next: { start: Date; minutes: number },
    patch: ReschedulePatch,
    message: string,
  ) => {
    const before = { start: event.start, minutes: appointmentMinutes(event) };
    reschedule
      .mutateAsync({ id: event.id, patch, ...next })
      .then(() =>
        toast.success(message, {
          action: {
            label: "Undo",
            onClick: () =>
              reschedule
                .mutateAsync({
                  id: event.id,
                  patch: {
                    ...wallClock(before.start),
                    durationMinutes: before.minutes,
                    doctorId: event.doctorId,
                  },
                  ...before,
                })
                .catch((error) =>
                  toast.error(
                    parseApiError(error, "Couldn't undo that.").message,
                  ),
                ),
          },
        }),
      )
      .catch((error) =>
        toast.error(
          parseApiError(error, "Couldn't update the appointment.").message,
        ),
      );
  };

  // In the Day view a card can also be dropped into another dentist's column.
  const handleMove = (event: CalendarEvent, start: Date, doctorId?: string) => {
    const other =
      doctorId && doctorId !== event.doctorId ? doctorId : undefined;
    const name = other
      ? doctors.data?.find((d) => d.id === other)?.displayName
      : undefined;
    change(
      event,
      { start, minutes: appointmentMinutes(event) },
      { ...wallClock(start), ...(other ? { doctorId: other } : {}) },
      `${event.patient} moved to ${format(start, "EEE d MMM, h:mm a")}${name ? ` with ${name}` : ""}`,
    );
  };

  const handleResize = (event: CalendarEvent, minutes: number) =>
    change(
      event,
      { start: event.start, minutes },
      { durationMinutes: minutes },
      `${event.patient}'s appointment is now ${formatDuration(minutes)}`,
    );

  // Reschedule and patient editing open in place of the details dialog.
  const [panel, setPanel] = useState<"reschedule" | "patient" | null>(null);
  const openPanel = (kind: "reschedule" | "patient") => {
    setSelection((s) => ({ ...s, open: false }));
    setPanel(kind);
  };

  // Day and Week have a column per dentist: everyone, or just the ones picked in the filter.
  const dayDoctors: GridDoctor[] = (doctors.data ?? [])
    .filter((d) => selectedDoctors.size === 0 || selectedDoctors.has(d.id))
    .map((d) => ({
      id: d.id,
      name: d.displayName,
      department: d.department,
      color: doctorColorOf(d),
    }));

  const failure = appointments.isError
    ? parseApiError(appointments.error, "Couldn't load appointments.")
    : null;
  const queueFailure = today.isError
    ? parseApiError(today.error, "Couldn't load today's queue.")
    : null;

  const loading = appointments.isPending;
  const empty = !loading && !failure && visibleEvents.length === 0;

  return (
    // The calendar gets the whole visible area: no page title, one slim control row.
    <div className="flex h-[calc(100dvh-var(--toolbar-height)-1rem)] min-h-112 flex-col gap-2 animate-in fade-in-0 duration-300">
      {tab === "calendar" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <CalendarToolbar
            tab={tab}
            onTab={setTab}
            onNew={() => openBooking(date)}
            view={view}
            date={date}
            onView={(v) => update({ view: v })}
            onDate={goTo}
            onPrev={() => goTo(shiftDate(view, date, -1))}
            onNext={() => goTo(shiftDate(view, date, 1))}
            onToday={() => update({ date: null })}
            doctors={doctors.data ?? []}
            selected={selectedDoctors}
            onToggleDoctor={toggleDoctor}
            onClearDoctors={() => setSelectedDoctors(new Set())}
          />

          {failure ? (
            <ErrorState
              failure={failure}
              onRetry={() => appointments.refetch()}
            />
          ) : (
            <div
              aria-busy={appointments.isFetching}
              className="group-panel relative flex min-h-104 flex-1 flex-col overflow-hidden dark:bg-bg-light"
            >
              {appointments.isFetching && !loading ? (
                <div
                  aria-hidden
                  className="absolute inset-x-0 top-0 z-40 h-0.5 animate-pulse bg-primary/70"
                />
              ) : null}

              <div
                className={cn(
                  "flex min-h-0 flex-1 flex-col transition-opacity duration-200 ease-apple",
                  appointments.isPlaceholderData && "opacity-60",
                )}
              >
                {view === "month" ? (
                  <MonthGrid
                    days={days}
                    month={date}
                    now={now}
                    events={visibleEvents}
                    onMove={handleMove}
                    onSelect={(e) => select(e.id)}
                    onDayClick={(day) =>
                      update({ view: "day", date: toDateKey(day) })
                    }
                  />
                ) : (
                  <TimeGrid
                    days={days}
                    doctors={dayDoctors}
                    events={visibleEvents}
                    now={now}
                    openMinutes={openMinutes}
                    closeMinutes={closeMinutes}
                    onSelect={(e) => select(e.id)}
                    onSlot={openBooking}
                    onMove={handleMove}
                    onResize={handleResize}
                    onDayClick={(day) =>
                      update({ view: "day", date: toDateKey(day) })
                    }
                  />
                )}
              </div>

              {loading ? (
                <div className="absolute inset-0 z-40 grid place-items-center bg-bg-light/60">
                  <div className="flex flex-col items-center gap-2">
                    <ActivityIndicator
                      className="size-6"
                      label="Loading appointments"
                    />
                    <p className="text-sm text-contrast-medium">
                      Loading appointments…
                    </p>
                  </div>
                </div>
              ) : null}

              {empty ? (
                <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-4">
                  <div className="material-thick pointer-events-auto flex max-w-xs flex-col items-center gap-2 rounded-xl px-6 py-5 text-center">
                    <p className="text-sm font-semibold text-contrast-higher">
                      {selectedDoctors.size > 0 && calendar.events.length > 0
                        ? "Nothing for the selected dentists"
                        : EMPTY_COPY[view]}
                    </p>
                    <p className="text-xs text-contrast-medium">
                      Click an empty time slot, or use New appointment.
                    </p>
                    <Button
                      size="sm"
                      className="mt-1"
                      onClick={() => openBooking(date)}
                    >
                      <CalendarPlus />
                      Book on {format(date, "d MMM")}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <PageTabs value={tab} onChange={setTab} />
            <p className="min-w-0 flex-1 truncate px-1 text-sm font-semibold tracking-[-0.011em] text-contrast-higher">
              Today
              <span className="font-normal text-contrast-medium">
                {" "}
                · {format(now, "EEEE, d MMMM yyyy")}
              </span>
            </p>
            <NewAppointmentButton onClick={() => openBooking(now)} />
          </div>
          <TodaysQueue
            events={queue.events}
            loading={today.isPending}
            failure={queueFailure}
            onRetry={() => today.refetch()}
            onSelect={(e) => select(e.id)}
            onReschedule={(e) => {
              setSelection({ id: e.id, open: false });
              setPanel("reschedule");
            }}
            onNew={() => openBooking(now)}
          />
        </div>
      )}

      <AppointmentDialog
        open={selection.open}
        onOpenChange={(open) => setSelection((s) => ({ ...s, open }))}
        event={selected}
        patient={selectedPatient}
        onReschedule={() => openPanel("reschedule")}
        onEditPatient={() => openPanel("patient")}
      />

      <RescheduleDialog
        open={panel === "reschedule"}
        onOpenChange={(open) => !open && setPanel(null)}
        event={selected}
        doctors={doctors.data ?? []}
        timeZone={zone}
      />

      <EditPatientDialog
        open={panel === "patient"}
        onOpenChange={(open) => !open && setPanel(null)}
        patient={selectedPatient ?? null}
      />

      <NewAppointmentDialog
        open={booking.open}
        onOpenChange={(open) => setBooking((b) => ({ ...b, open }))}
        initial={booking.initial}
        doctors={doctors.data ?? []}
        timeZone={zone}
        onBooked={(booked) => {
          // Jump to what was just booked, in whichever tab is showing.
          if (tab === "calendar") goTo(booked);
        }}
      />
    </div>
  );
}

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, TriangleAlert } from "lucide-react";

import {
  DENTAL_EMPTY_MEDIA,
  DentistChairIcon,
} from "@/components/dental-icons";

import { ErrorState } from "@/features/appointments/components/error-state";
import { StatusBadge } from "@/features/appointments/components/status-badge";
import {
  useDoctors,
  useTodayAppointments,
} from "@/features/appointments/hooks/use-appointments";
import { useCalendarEvents } from "@/features/appointments/hooks/use-calendar-events";
import { parseApiError } from "@/features/appointments/lib/api-error";
import {
  TYPE_LABELS,
  doctorColorOf,
  formatClock,
  type CalendarEvent,
} from "@/features/appointments/lib/appointments";
import { browserTimeZone } from "@/features/appointments/lib/timezone";
import { Page } from "@/features/dashboard/components/page";
import { useOrganization } from "@/features/organization/hooks/use-organization";
import { warmTeethModel } from "@/features/treatment/lib/model-url";
import { isDoctorOnly } from "@/features/auth/lib/session";
import { useAppSelector } from "@/store/hooks";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/utils/cn";

/** A chart can be opened once the patient is in, and reviewed after the visit is done. */
const OPENABLE = new Set(["checked_in", "in_consultation", "completed"]);
const ALL_DENTISTS = "all";

/** Same column rhythm as the front desk's queue; the dentist column drops out for a doctor's own list. */
const ROW_WITH_DENTIST =
  "grid items-center gap-x-4 px-4 md:grid-cols-[5.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.8fr)_9.5rem_auto]";
const ROW_OWN =
  "grid items-center gap-x-4 px-4 md:grid-cols-[5.5rem_minmax(0,1.8fr)_minmax(0,0.8fr)_9.5rem_auto]";

export default function CurrentAppointmentPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const organization = useOrganization();
  const zone = organization.data?.timezone ?? browserTimeZone();
  const today = useTodayAppointments();
  const doctors = useDoctors();
  // A doctor sees only their own patients, with no dentist filter to change it.
  const user = useAppSelector((s) => s.auth.user);
  const mine = user && isDoctorOnly(user) ? user.id : null;
  const [picked, setDentist] = useState(ALL_DENTISTS);
  const dentist = mine ?? picked;
  const { events, patientOf } = useCalendarEvents(
    today.data,
    doctors.data,
    zone,
  );

  // The chart is a big download. Start it now, so it is ready by the time someone is picked.
  useEffect(warmTeethModel, []);

  const everyone = [...events].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
  const waiting =
    dentist === ALL_DENTISTS
      ? everyone
      : everyone.filter((e) => e.doctorId === dentist);

  const row = mine ? ROW_OWN : ROW_WITH_DENTIST;

  const base = pathname.replace(/\/$/, "");
  const open = (e: CalendarEvent) => navigate(`${base}/${e.id}`);
  // Patient records live next to this page, except for roles that have no patients area.
  const patientsBase = base.replace(/\/current$/, "");
  const canViewPatients = !patientsBase.startsWith("/assistant");

  return (
    <Page
      // The same tight rhythm as the appointments queue: title, filter and table read as one block.
      className="gap-2"
      title="Today's Appointments"
      description={
        mine
          ? "Your patients today. Open a checked-in patient's chart."
          : "Everyone booked today. Open a checked-in patient's chart."
      }
    >
      <div className="sm:flex items-center gap-2">
        {mine ? null : (
          <Select value={dentist} onValueChange={setDentist}>
            <SelectTrigger aria-label="Dentist" className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_DENTISTS}>All dentists</SelectItem>
              {(doctors.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: doctorColorOf(d) }}
                    />
                    {d.displayName}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <span className="text-sm text-contrast-medium tabular-nums">
          {waiting.length}{" "}
          {waiting.length === 1 ? "appointment" : "appointments"}
        </span>
      </div>

      {today.isError && waiting.length === 0 ? (
        <ErrorState
          failure={parseApiError(today.error, "Couldn't load today's queue")}
          onRetry={() => today.refetch()}
        />
      ) : today.isLoading ? (
        <div
          className="grid min-h-56 flex-1 place-items-center"
          aria-busy="true"
        >
          <ActivityIndicator className="size-6" label="Loading patients" />
        </div>
      ) : waiting.length === 0 ? (
        <Empty className="group-panel min-h-72 flex-1 dark:bg-bg-light">
          <EmptyHeader>
            <EmptyMedia variant="icon" className={DENTAL_EMPTY_MEDIA}>
              <DentistChairIcon className="size-8" />
            </EmptyMedia>
            <EmptyTitle>No appointments today</EmptyTitle>
            <EmptyDescription>
              {mine
                ? "You have nothing booked for today."
                : dentist === ALL_DENTISTS
                  ? "Nothing is booked for today."
                  : "This dentist has nothing booked for today."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="group-panel flex min-h-72 flex-1 flex-col overflow-hidden dark:bg-bg-light">
          <div
            className={cn(
              row,
              "hidden shrink-0 py-2 text-xs font-medium text-contrast-medium shadow-[0_0.0625rem_0_var(--color-border)] md:grid",
            )}
          >
            <span>Time</span>
            <span>Patient</span>
            {mine ? null : <span>Dentist</span>}
            <span>Type</span>
            <span>Status</span>
            <span className="md:w-44" />
          </div>

          <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
            {waiting.map((e) => {
              const patient = patientOf(e.patientId);
              const inChair = e.status === "in_consultation";
              const openable = OPENABLE.has(e.status);
              const details = [
                patient?.age != null ? `${patient.age} y` : null,
                patient?.gender
                  ? patient.gender[0].toUpperCase() + patient.gender.slice(1)
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <li
                  key={e.id}
                  onPointerEnter={openable ? warmTeethModel : undefined}
                  className={cn(
                    row,
                    "group relative gap-y-2 py-3 transition-colors duration-150",
                    openable
                      ? "hover:bg-contrast-higher/3 active:bg-contrast-higher/6 active:duration-0"
                      : "text-contrast-medium",
                  )}
                >
                  <span
                    className={cn(
                      "text-sm font-medium tabular-nums",
                      openable
                        ? "text-contrast-higher"
                        : "text-contrast-medium",
                    )}
                  >
                    {formatClock(e.start)}
                  </span>

                  <div className="min-w-0">
                    {/* The name is the row's hit target: its overlay stretches across the whole row. */}
                    <button
                      type="button"
                      disabled={!openable}
                      onClick={() => open(e)}
                      className={cn(
                        "block max-w-full truncate text-left text-sm font-medium tracking-[-0.006em] outline-none after:absolute after:inset-0",
                        openable
                          ? "text-contrast-higher focus-visible:after:shadow-[inset_0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.5)]"
                          : "cursor-default text-contrast-medium",
                      )}
                    >
                      {e.patient}
                    </button>
                    {details || patient?.allergies?.length ? (
                      <p className="flex min-w-0 items-center gap-2 text-xs text-contrast-medium">
                        {details ? (
                          <span className="shrink-0">{details}</span>
                        ) : null}
                        {patient?.allergies?.length ? (
                          <span className="flex min-w-0 items-center gap-1 font-medium text-error-dark dark:text-error">
                            <TriangleAlert className="size-3 shrink-0" />
                            <span className="truncate">
                              {patient.allergies.slice(0, 2).join(", ")}
                            </span>
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>

                  {mine ? null : (
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: e.color }}
                      />
                      <span
                        className={cn(
                          "truncate",
                          openable && "text-contrast-higher",
                        )}
                      >
                        {e.doctor}
                      </span>
                    </span>
                  )}

                  <span className="truncate text-sm text-contrast-medium">
                    {TYPE_LABELS[e.appointmentType]}
                  </span>

                  <StatusBadge status={e.status} className="w-fit" />

                  <div className="relative z-1 flex items-center justify-start gap-1 md:w-44 md:justify-end">
                    {canViewPatients ? (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`${patientsBase}/patients/${e.patientId}`)
                        }
                        className="rounded-md px-2 py-1 text-xs font-medium text-primary outline-none transition-[background-color,transform] duration-100 hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/50 active:scale-95 active:bg-primary/15"
                      >
                        View patient
                      </button>
                    ) : null}
                    {openable ? (
                      <span
                        aria-hidden
                        className="pointer-events-none flex items-center gap-1 px-1 text-xs font-medium text-contrast-medium transition-colors duration-200 ease-apple group-hover:text-contrast-higher"
                      >
                        {inChair ? "Resume" : "Open"}
                        <ArrowRight
                          className="size-3.5 transition-transform duration-200 ease-apple group-hover:translate-x-0.5"
                          strokeWidth={2}
                        />
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Page>
  );
}

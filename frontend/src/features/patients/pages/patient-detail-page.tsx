import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Pencil, TriangleAlert } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  initials,
  patientName,
} from "@/features/appointments/lib/appointments";
import { patientsApi } from "@/features/patients/api/patients-api";
import { EditPatientDialog } from "@/features/patients/components/edit-patient-dialog";
import { LabsTab } from "@/features/patients/components/labs-tab";
import { PaymentsTab } from "@/features/patients/components/payments-tab";
import { ProfileTab } from "@/features/patients/components/profile-tab";
import { TreatmentTab } from "@/features/patients/components/treatment-tab";
import { shortId } from "@/features/patients/lib/format";
import { getPrimaryRole, isDoctorOnly } from "@/features/auth/lib/session";
import { useAppSelector } from "@/store/hooks";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  { value: "profile", label: "Profile" },
  { value: "treatment", label: "Treatment done" },
  { value: "payments", label: "Payments" },
  { value: "labs", label: "Labs" },
] as const;
type TabValue = (typeof TABS)[number]["value"];

export default function PatientDetailPage() {
  const { patientId = "" } = useParams();
  const navigate = useNavigate();
  // The selected tab lives in the URL, so reloads and shared links keep it.
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);

  // A doctor sees the clinical side (profile, treatment done, labs); the front desk
  // sees the profile and payments. Everyone else sees every tab.
  const user = useAppSelector((s) => s.auth.user);
  const allowed: readonly TabValue[] | null = isDoctorOnly(user)
    ? ["profile", "treatment", "labs"]
    : user && getPrimaryRole(user) === "receptionist"
      ? ["profile", "payments"]
      : null;
  const tabs = allowed ? TABS.filter((t) => allowed.includes(t.value)) : TABS;

  const tabParam = params.get("tab");
  const tab: TabValue = tabs.find((t) => t.value === tabParam)?.value ?? "profile";

  const patient = useQuery({
    queryKey: ["patients", "detail", patientId],
    queryFn: () => patientsApi.get(patientId),
    enabled: Boolean(patientId),
  });

  // Up one path segment: /<role>/patients/:id -> /<role>/patients.
  const back = () => navigate("..", { relative: "path" });

  const p = patient.data;
  const name = patientName(p);
  const facts = [
    p ? `ID ${shortId(p.id)}` : null,
    p?.age != null ? `${p.age} y` : null,
    p?.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : null,
    p?.phone,
    p?.email,
  ].filter(Boolean);

  return (
    <div className="flex h-[calc(100dvh-var(--toolbar-height)-1rem)] min-h-112 flex-col gap-3 animate-in fade-in-0 slide-in-from-right-2 duration-300 [animation-timing-function:var(--ease-apple)]">
      <div className="shrink-0">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 gap-0.5 pr-2 pl-1 text-primary"
          onClick={back}
        >
          <ChevronLeft className="size-5" strokeWidth={2} />
          Patients
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {p ? (
          <>
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/12 text-sm font-semibold text-primary"
            >
              {initials(name)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-title leading-tight tracking-tight">
                {name}
              </h1>
              <p className="truncate text-sm text-contrast-medium">
                {facts.join(" · ")}
              </p>
              {p.tags?.length ? (
                <p className="mt-1 flex flex-wrap gap-1">
                  {p.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-md bg-contrast-higher/6 px-1.5 py-0.5 text-xs text-contrast-higher"
                    >
                      {t}
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
            {p.allergies?.length ? (
              <span
                title={`Allergies: ${p.allergies.join(", ")}`}
                className="hidden shrink-0 items-center gap-1 rounded-md bg-error/12 px-2 py-1 text-xs font-medium text-error-dark sm:flex dark:text-error"
              >
                <TriangleAlert className="size-3.5" />
                {p.allergies.length > 2
                  ? `${p.allergies.length} allergies`
                  : p.allergies.join(", ")}
              </span>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => setEditing(true)}
            >
              <Pencil />
              Edit
            </Button>
          </>
        ) : null}
      </div>

      {patient.isPending ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2">
          <ActivityIndicator className="size-6" label="Loading patient" />
          <p className="text-sm text-contrast-medium">Loading patient…</p>
        </div>
      ) : patient.isError || !p ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <p className="text-sm font-semibold text-contrast-higher">
            Couldn&apos;t load this patient
          </p>
          <p className="text-sm text-contrast-medium">
            They may have been removed, or the connection dropped.
          </p>
          <div className="mt-1 flex gap-2">
            <Button variant="outline" size="sm" onClick={back}>
              Back to patients
            </Button>
            <Button size="sm" onClick={() => patient.refetch()}>
              Retry
            </Button>
          </div>
        </div>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(v) =>
            setParams(v === "profile" ? {} : { tab: v }, { replace: true })
          }
          className="min-h-0 flex-1 gap-3"
        >
          <TabsList className="w-full max-w-md shrink-0 sm:w-fit">
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* The padding and matching negative margin keep the panels' hairline edges from being clipped by the scroller. */}
          <div className="-mx-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain px-1 py-0.5">
            <TabsContent value="profile">
              <ProfileTab patient={p} />
            </TabsContent>
            {tabs.some((t) => t.value === "treatment") ? (
              <TabsContent value="treatment">
                <TreatmentTab patientId={p.id} />
              </TabsContent>
            ) : null}
            {tabs.some((t) => t.value === "payments") ? (
              <TabsContent value="payments">
                <PaymentsTab patientId={p.id} />
              </TabsContent>
            ) : null}
            {tabs.some((t) => t.value === "labs") ? (
              <TabsContent value="labs">
                <LabsTab patientId={p.id} />
              </TabsContent>
            ) : null}

          </div>
        </Tabs>
      )}

      <EditPatientDialog
        open={editing}
        onOpenChange={setEditing}
        patient={p ?? null}
      />
    </div>
  );
}

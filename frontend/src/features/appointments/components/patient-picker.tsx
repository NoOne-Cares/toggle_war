import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";

import { usePatientSearch } from "@/features/appointments/hooks/use-appointments";
import {
  initials,
  patientName,
} from "@/features/appointments/lib/appointments";
import type { Patient } from "@/features/patients/api/patients-api";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/cn";

interface PatientPickerProps {
  value: Patient | null;
  onChange: (patient: Patient | null) => void;
  /** Offered when a search finds nobody. */
  onRegisterNew: () => void;
  invalid?: boolean;
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary-dark dark:text-primary"
    >
      {initials(name)}
    </span>
  );
}

// Existing-patient lookup: GET /patients?q= as you type, then pick one.
export function PatientPicker({
  value,
  onChange,
  onRegisterNew,
  invalid,
}: PatientPickerProps) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");

  // A short pause keeps the request count sane without feeling laggy.
  useEffect(() => {
    const id = window.setTimeout(() => setQ(text.trim()), 200);
    return () => window.clearTimeout(id);
  }, [text]);

  const search = usePatientSearch(q);

  if (value) {
    const name = patientName(value);
    return (
      <div className="flex items-center gap-3 rounded-xl bg-contrast-higher/4 p-3">
        <Avatar name={name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-contrast-higher">
            {name}
          </p>
          <p className="truncate text-xs text-contrast-medium">
            {[value.phone, value.email].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }

  const results = search.data?.slice(0, 20) ?? [];
  const searching = q.length > 0 && (search.isFetching || text.trim() !== q);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-contrast-medium"
        />
        <Input
          autoFocus
          role="combobox"
          aria-expanded={q.length > 0}
          aria-invalid={invalid || undefined}
          aria-label="Search patients"
          autoComplete="off"
          placeholder="Search by name or phone"
          className="pl-9"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {text ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setText("")}
            className="absolute top-1/2 right-2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-contrast-higher/15 text-bg-light transition-colors hover:bg-contrast-higher/25"
          >
            <X className="size-3" />
          </button>
        ) : null}
      </div>

      {q.length === 0 ? (
        <p className="px-1 text-xs text-contrast-medium">
          Start typing to find a patient already in your clinic.
        </p>
      ) : results.length > 0 ? (
        <ul
          role="listbox"
          aria-label="Matching patients"
          className={cn(
            "max-h-48 overflow-y-auto rounded-xl bg-contrast-higher/4 p-1 transition-opacity duration-150",
            searching && "opacity-60",
          )}
        >
          {results.map((patient) => {
            const name = patientName(patient);
            return (
              <li key={patient.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => onChange(patient)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none transition-colors duration-150 hover:bg-contrast-higher/6 focus-visible:bg-contrast-higher/8 active:bg-contrast-higher/10"
                >
                  <Avatar name={name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-contrast-higher">
                      {name}
                    </span>
                    <span className="block truncate text-xs text-contrast-medium">
                      {patient.phone}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : searching ? (
        <div className="flex items-center gap-2 px-1 py-2 text-xs text-contrast-medium">
          <ActivityIndicator className="size-4" label="Searching" />
          Searching…
        </div>
      ) : search.isError ? (
        <p role="alert" className="px-1 text-xs text-error">
          Couldn&apos;t search patients. Try again in a moment.
        </p>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-contrast-higher/4 px-3 py-2.5">
          <p className="text-xs text-contrast-medium">
            No patient matches &ldquo;{q}&rdquo;.
          </p>
          <Button variant="outline" size="sm" onClick={onRegisterNew}>
            Register new patient
          </Button>
        </div>
      )}
    </div>
  );
}

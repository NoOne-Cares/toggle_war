import { AnimatePresence, motion } from "framer-motion";
import { HeartPulse, Pill, Plus, TriangleAlert, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";
import type { Patient, PatientPatch } from "@/features/patients/api/patients-api";
import type { Encounter } from "@/features/treatment/api/treatment-api";
import { useIntake, useSaveIntake, type IntakeTarget } from "@/features/treatment/hooks/use-intake";
import {
  COMMON_ALLERGIES,
  COMMON_MEDICATIONS,
  SUGAR_TYPES,
  cleanList,
  sameList,
  vitalsErrors,
  vitalsFormOf,
  vitalsPayload,
  type VitalsField,
  type VitalsForm,
} from "@/features/treatment/lib/intake";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils/cn";

const spring = { type: "spring", bounce: 0, duration: 0.3 } as const;
const isMac = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform);

interface IntakeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The visit the vitals belong to, and whose record the medications and allergies are on. */
  target: IntakeTarget;
  patientName: string;
  /** A line under the name, e.g. age, sex and the appointment. */
  subtitle?: string;
}

/**
 * Vitals for this visit and the patient's current medications and allergies.
 * Whatever is already on file is filled in, to review and update rather than retype.
 */
export function IntakeDialog({ open, onOpenChange, target, patientName, subtitle }: IntakeDialogProps) {
  const { patient, encounter } = useIntake(open ? target : null);
  const ready = patient.isSuccess && encounter.isSuccess;
  const failed = patient.isError || encounter.isError;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex flex-col gap-0 p-0 sm:max-w-[36rem]"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <header className="border-b border-border px-6 pt-6 pb-5 pr-14">
          <DialogTitle className="text-[1.0625rem] leading-tight">Vitals & medications</DialogTitle>
          <DialogDescription className="mt-1 truncate text-sm text-contrast-medium">
            {[patientName, subtitle].filter(Boolean).join(" · ")}
          </DialogDescription>
        </header>
        {failed ? (
          <LoadFailed
            error={patient.error ?? encounter.error}
            onRetry={() => {
              patient.refetch();
              encounter.refetch();
            }}
            onClose={() => onOpenChange(false)}
          />
        ) : ready ? (
          <IntakeForm
            // Seeded from what's on file each time it opens.
            key={`${target.appointmentId}:${encounter.data?.id ?? "new"}:${encounter.dataUpdatedAt}`}
            target={target}
            patient={patient.data}
            encounter={encounter.data}
            onDone={() => onOpenChange(false)}
          />
        ) : (
          <FormSkeleton />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---- The form -------------------------------------------------------------------

interface IntakeFormProps {
  target: IntakeTarget;
  patient: Patient;
  encounter: Encounter | null;
  onDone: () => void;
}

function IntakeForm({ target, patient, encounter, onDone }: IntakeFormProps) {
  const save = useSaveIntake();
  const initialVitals = vitalsFormOf(encounter);
  const initialMeds = cleanList(patient.medications ?? []);
  const initialAllergies = cleanList(patient.allergies ?? []);

  const [vitals, setVitals] = useState<VitalsForm>(initialVitals);
  const [meds, setMeds] = useState(initialMeds);
  const [allergies, setAllergies] = useState(initialAllergies);
  const [showErrors, setShowErrors] = useState(false);
  // Text typed into a list but not yet added; it's added on save so nothing is lost.
  const [medDraft, setMedDraft] = useState("");
  const [allergyDraft, setAllergyDraft] = useState("");

  // Vitals belong to this visit's encounter; once it's closed they can only be read.
  const vitalsLocked = Boolean(encounter && encounter.status !== "in_progress");
  const errors = vitalsLocked ? {} : vitalsErrors(vitals);
  const invalid = Object.keys(errors).length > 0;

  const finalMeds = () => cleanList([...meds, medDraft]);
  const finalAllergies = () => cleanList([...allergies, allergyDraft]);
  const vitalsChanged = !vitalsLocked && Object.keys(vitalsPayload(vitals, initialVitals, !encounter)).length > 0;
  const changes =
    (vitalsChanged ? 1 : 0) +
    (sameList(meds, initialMeds) ? 0 : 1) +
    (sameList(allergies, initialAllergies) ? 0 : 1);

  const submit = () => {
    if (save.isPending) return;
    if (invalid) {
      setShowErrors(true);
      return;
    }
    const nextMeds = finalMeds();
    const nextAllergies = finalAllergies();
    const patch: PatientPatch = {};
    if (!sameList(nextMeds, initialMeds)) patch.medications = nextMeds;
    if (!sameList(nextAllergies, initialAllergies)) patch.allergies = nextAllergies;
    const vitalsBody = vitalsLocked ? {} : vitalsPayload(vitals, initialVitals, !encounter);
    const patientPatch = Object.keys(patch).length ? patch : null;

    if (!patientPatch && Object.keys(vitalsBody).length === 0) {
      onDone();
      return;
    }
    save.mutate(
      {
        target,
        encounter,
        vitals: vitalsBody,
        patientPatch,
      },
      {
        onSuccess: () => {
          toast.success("Saved to the patient's record");
          onDone();
        },
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  };

  const failure = save.isError ? parseApiError(save.error, "Couldn't save. Nothing was lost; try again.") : null;

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={onKeyDown}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
        <div className="flex flex-col gap-7">
          {failure ? (
            <Alert variant="destructive">
              <AlertDescription>{failure.message}</AlertDescription>
            </Alert>
          ) : null}

          <Section
            icon={<HeartPulse className="size-4" strokeWidth={2} />}
            tone="bg-error/10 text-error-dark dark:text-error-light"
            title="Vitals"
            hint={vitalsLocked ? "This visit's record is closed" : encounter ? "Recorded this visit" : "For this visit"}
          >
            <VitalsFields
              form={vitals}
              onChange={(field, value) => setVitals((v) => ({ ...v, [field]: value }))}
              errors={showErrors ? errors : {}}
              disabled={vitalsLocked || save.isPending}
            />
          </Section>

          <Section
            icon={<Pill className="size-4" strokeWidth={2} />}
            tone="bg-primary/10 text-primary"
            title="Current medications"
            hint={initialMeds.length ? "On file · review and update" : "None on file"}
          >
            <TagField
              label="Current medications"
              items={meds}
              initial={initialMeds}
              onChange={setMeds}
              draft={medDraft}
              onDraftChange={setMedDraft}
              placeholder={meds.length ? "Add another…" : "Type a medication and press Enter"}
              suggestions={COMMON_MEDICATIONS}
              disabled={save.isPending}
            />
          </Section>

          <Section
            icon={<TriangleAlert className="size-4" strokeWidth={2} />}
            tone="bg-warning/14 text-warning-darker dark:text-warning"
            title="Allergies"
            hint={initialAllergies.length ? "On file · review and update" : "None on file"}
          >
            <TagField
              label="Allergies"
              items={allergies}
              initial={initialAllergies}
              onChange={setAllergies}
              draft={allergyDraft}
              onDraftChange={setAllergyDraft}
              placeholder={allergies.length ? "Add another…" : "Type an allergy and press Enter"}
              suggestions={COMMON_ALLERGIES}
              tone="alert"
              disabled={save.isPending}
            />
          </Section>
        </div>
      </div>

      <footer className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center">
        <p className="text-xs text-contrast-medium max-sm:text-center sm:mr-auto" aria-live="polite">
          {changes === 0 ? "Nothing changed" : changes === 1 ? "1 section changed" : `${changes} sections changed`}
        </p>
        <Button type="button" variant="ghost" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending} className="sm:min-w-28">
          {save.isPending ? <Spinner /> : null}
          {changes ? "Save" : "Done"}
          <Kbd className="ml-1 bg-white/20 text-white max-sm:hidden">{isMac ? "⌘" : "Ctrl"} ↵</Kbd>
        </Button>
      </footer>
    </form>
  );
}

function Section({
  icon,
  tone,
  title,
  hint,
  children,
}: {
  icon: ReactNode;
  tone: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-2.5">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", tone)} aria-hidden>
          {icon}
        </span>
        <h3 className="text-[0.9375rem] font-semibold tracking-[-0.012em] text-contrast-higher">{title}</h3>
        {hint ? <span className="ml-auto truncate text-xs text-contrast-medium">{hint}</span> : null}
      </header>
      {children}
    </section>
  );
}

// ---- Vitals -------------------------------------------------------------------------

const FIELD =
  "h-10 w-full min-w-0 rounded-lg bg-bg-light px-3 text-[0.9375rem] tabular-nums text-contrast-higher outline-none placeholder:text-contrast-low " +
  "shadow-[0_0_0_0.0625rem_var(--color-border)] transition-shadow duration-200 ease-apple dark:bg-bg-lighter " +
  "focus-visible:shadow-[0_0_0_0.0625rem_var(--color-primary),0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.28)] " +
  "aria-invalid:shadow-[0_0_0_0.0625rem_var(--color-error),0_0_0_0.21875rem_hsl(var(--color-error-h)_var(--color-error-s)_var(--color-error-l)/0.24)] " +
  "disabled:opacity-60";

/** Keeps a reading to digits (and one decimal point where allowed). */
const numeric = (value: string, decimal: boolean) => {
  const cleaned = value.replace(decimal ? /[^\d.]/g : /\D/g, "");
  if (!decimal) return cleaned.slice(0, 4);
  const [whole, ...rest] = cleaned.split(".");
  return (rest.length ? `${whole}.${rest.join("").slice(0, 1)}` : whole).slice(0, 6);
};

function VitalInput({
  id,
  value,
  onChange,
  unit,
  error,
  decimal,
  placeholder,
  disabled,
  inputRef,
  onKeyDown,
  label,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  unit?: string;
  error?: string;
  decimal?: boolean;
  placeholder?: string;
  disabled?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  label?: string;
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <input
        id={id}
        ref={inputRef}
        className={cn(FIELD, unit && "pr-14")}
        inputMode={decimal ? "decimal" : "numeric"}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={label}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(numeric(e.target.value, Boolean(decimal)))}
        onKeyDown={onKeyDown}
      />
      {unit ? (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-contrast-low">
          {unit}
        </span>
      ) : null}
    </div>
  );
}

function VitalBlock({
  label,
  htmlFor,
  error,
  errorId,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  errorId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-contrast-medium">
        {label}
      </label>
      {children}
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p
            id={errorId}
            className="text-xs text-error-dark dark:text-error-light"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring}
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function VitalsFields({
  form,
  onChange,
  errors,
  disabled,
}: {
  form: VitalsForm;
  onChange: (field: VitalsField, value: string) => void;
  errors: Partial<Record<VitalsField, string>>;
  disabled?: boolean;
}) {
  const diastolic = useRef<HTMLInputElement>(null);
  const bpError = errors.bpSystolic ?? errors.bpDiastolic;
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-6">
      <VitalBlock label="Blood pressure" htmlFor="vital-sys" error={bpError} errorId="vital-sys-error" className="col-span-2 sm:col-span-3">
        <div className="flex items-center gap-1.5">
          <VitalInput
            id="vital-sys"
            label="Systolic"
            placeholder="120"
            value={form.bpSystolic}
            error={errors.bpSystolic}
            disabled={disabled}
            onChange={(v) => {
              onChange("bpSystolic", v);
              // Three digits is a whole systolic reading: move on to diastolic.
              if (v.length === 3 && form.bpSystolic.length === 2) diastolic.current?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key === "/") {
                e.preventDefault();
                diastolic.current?.focus();
              }
            }}
          />
          <span className="text-lg font-light text-contrast-low" aria-hidden>
            /
          </span>
          <VitalInput
            id="vital-dia"
            label="Diastolic"
            placeholder="80"
            unit="mmHg"
            value={form.bpDiastolic}
            error={errors.bpDiastolic}
            disabled={disabled}
            inputRef={diastolic}
            onChange={(v) => onChange("bpDiastolic", v)}
          />
        </div>
      </VitalBlock>
      <VitalBlock label="Pulse" htmlFor="vital-pulse" error={errors.pulseRate} errorId="vital-pulse-error" className="sm:col-span-3">
        <VitalInput id="vital-pulse" placeholder="72" unit="bpm" value={form.pulseRate} error={errors.pulseRate} disabled={disabled} onChange={(v) => onChange("pulseRate", v)} />
      </VitalBlock>
      <VitalBlock label="Temperature" htmlFor="vital-temp" error={errors.temperature} errorId="vital-temp-error" className="sm:col-span-2">
        <VitalInput id="vital-temp" placeholder="98.6" unit="°F" decimal value={form.temperature} error={errors.temperature} disabled={disabled} onChange={(v) => onChange("temperature", v)} />
      </VitalBlock>
      <VitalBlock label="Respiration" htmlFor="vital-resp" error={errors.respiratoryRate} errorId="vital-resp-error" className="sm:col-span-2">
        <VitalInput id="vital-resp" placeholder="16" unit="/min" value={form.respiratoryRate} error={errors.respiratoryRate} disabled={disabled} onChange={(v) => onChange("respiratoryRate", v)} />
      </VitalBlock>
      <VitalBlock label="Blood sugar" htmlFor="vital-sugar" error={errors.bloodSugar} errorId="vital-sugar-error" className="col-span-2 sm:col-span-2">
        <VitalInput id="vital-sugar" placeholder="110" unit="mg/dL" decimal value={form.bloodSugar} error={errors.bloodSugar} disabled={disabled} onChange={(v) => onChange("bloodSugar", v)} />
      </VitalBlock>
      <div className="col-span-2 -mt-1 sm:col-span-6">
        <SugarType value={form.bloodSugarType} onChange={(v) => onChange("bloodSugarType", v)} disabled={disabled} />
      </div>
    </div>
  );
}

/** When the blood sugar was taken. Tapping the selected one again clears it. */
function SugarType({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-contrast-medium" id="sugar-type-label">
        Sugar taken
      </span>
      <div role="radiogroup" aria-labelledby="sugar-type-label" className="inline-flex rounded-lg bg-contrast-higher/[0.06] p-0.5">
        {SUGAR_TYPES.map((t) => {
          const selected = value === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(selected ? "" : t.value)}
              className={cn(
                "relative h-7 rounded-md px-2.5 text-xs font-medium outline-none transition-colors duration-150",
                selected ? "text-contrast-higher" : "text-contrast-medium hover:text-contrast-higher",
                "focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)] disabled:opacity-60",
              )}
            >
              {selected ? (
                <motion.span
                  layoutId="sugar-type"
                  className="absolute inset-0 rounded-md bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.125rem_hsl(0_0%_0%/0.08)] dark:bg-contrast-higher/[0.16] dark:shadow-none"
                  transition={spring}
                />
              ) : null}
              <span className="relative">{t.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---- Medications & allergies -----------------------------------------------------------

function TagField({
  label,
  items,
  initial,
  onChange,
  draft: text,
  onDraftChange: setDraft,
  placeholder,
  suggestions,
  tone = "neutral",
  disabled,
}: {
  label: string;
  items: string[];
  initial: string[];
  onChange: (items: string[]) => void;
  draft: string;
  onDraftChange: (value: string) => void;
  placeholder: string;
  suggestions: string[];
  tone?: "neutral" | "alert";
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const onFile = new Set(initial.map((i) => i.toLowerCase()));
  const have = new Set(items.map((i) => i.toLowerCase()));
  const offered = suggestions.filter((s) => !have.has(s.toLowerCase())).slice(0, 6);

  const add = (values: string[]) => {
    const next = cleanList([...items, ...values]);
    if (!sameList(next, items)) onChange(next);
  };
  const commit = () => {
    if (!text.trim()) return;
    add(text.split(/[,;\n]/));
    setDraft("");
  };
  const remove = (item: string) => {
    onChange(items.filter((i) => i !== item));
    input.current?.focus();
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={cn(
          "flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg bg-bg-light p-1.5 dark:bg-bg-lighter",
          "shadow-[0_0_0_0.0625rem_var(--color-border)] transition-shadow duration-200 ease-apple",
          "focus-within:shadow-[0_0_0_0.0625rem_var(--color-primary),0_0_0_0.21875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.28)]",
          disabled && "opacity-60",
        )}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            input.current?.focus();
          }
        }}
      >
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const fresh = !onFile.has(item.toLowerCase());
            return (
              <motion.span
                key={item.toLowerCase()}
                layout
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={spring}
                className={cn(
                  "inline-flex h-8 max-w-full items-center gap-1 rounded-full pr-1 pl-3 text-sm font-medium",
                  tone === "alert"
                    ? "bg-error/10 text-error-darker dark:text-error-light"
                    : "bg-contrast-higher/[0.06] text-contrast-higher",
                  fresh && "shadow-[inset_0_0_0_0.0625rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]",
                )}
                title={fresh ? "Added now" : "On file"}
              >
                <span className="truncate">{item}</span>
                <button
                  type="button"
                  onClick={() => remove(item)}
                  disabled={disabled}
                  aria-label={`Remove ${item}`}
                  className="grid size-6 shrink-0 place-items-center rounded-full opacity-60 outline-none transition-[opacity,background-color,transform] duration-150 hover:bg-contrast-higher/10 hover:opacity-100 active:scale-90 focus-visible:opacity-100 focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]"
                >
                  <X className="size-3.5" strokeWidth={2.2} />
                </button>
              </motion.span>
            );
          })}
        </AnimatePresence>
        <input
          ref={input}
          value={text}
          disabled={disabled}
          aria-label={`Add to ${label.toLowerCase()}`}
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="done"
          className="h-8 min-w-36 flex-1 bg-transparent px-1.5 text-sm text-contrast-higher outline-none placeholder:text-contrast-low"
          onChange={(e) => {
            const value = e.target.value;
            // A comma ends an entry, so a list can be typed or pasted in one go.
            if (/[,;\n]/.test(value)) {
              add(value.split(/[,;\n]/).slice(0, -1));
              setDraft(value.split(/[,;\n]/).pop() ?? "");
            } else setDraft(value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              commit();
            } else if (e.key === "Backspace" && !text && items.length) {
              remove(items[items.length - 1]);
            }
          }}
          onBlur={commit}
        />
      </div>

      {offered.length ? (
        <div className="flex flex-wrap gap-1.5" aria-label={`Common ${label.toLowerCase()}`}>
          {offered.map((s) => (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => add([s])}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-contrast-medium shadow-[inset_0_0_0_0.0625rem_var(--color-border)] outline-none transition-[background-color,color,transform] duration-150 hover:bg-contrast-higher/[0.04] hover:text-contrast-higher active:scale-95 focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)] disabled:opacity-60"
            >
              <Plus className="size-3" strokeWidth={2.4} />
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---- Loading & errors ---------------------------------------------------------------------

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-7 px-6 py-5" aria-busy="true" aria-label="Loading the patient's record">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <Skeleton className="size-7 rounded-lg" />
            <Skeleton className="h-4 w-32" />
          </div>
          {i === 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Array.from({ length: 5 }, (_, j) => (
                <Skeleton key={j} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : (
            <Skeleton className="h-11 rounded-lg" />
          )}
        </div>
      ))}
    </div>
  );
}

function LoadFailed({ error, onRetry, onClose }: { error: unknown; onRetry: () => void; onClose: () => void }) {
  const failure = parseApiError(error, "Couldn't load the patient's record.");
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center" role="alert">
      <div className="mb-1 grid size-12 place-items-center rounded-xl bg-contrast-higher/6 text-contrast-medium">
        <TriangleAlert className="size-6" strokeWidth={1.6} />
      </div>
      <p className="text-sm font-semibold text-contrast-higher">Couldn't load the record</p>
      <p className="max-w-sm text-sm text-contrast-medium">{failure.message}</p>
      <div className="mt-2 flex gap-2">
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

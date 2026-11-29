import { useState } from "react";
import { ChevronRight, Plus, X } from "lucide-react";

import type {
  ImplantPlanRow,
  LabFormField,
  LabFormSchema,
  LabShade,
  SpecValue,
  Specifications,
} from "@/features/labs/api/labs-api";
import { hasValue } from "@/features/labs/lib/labs";
import { GroupCaption, InsetGroup } from "@/features/treatment/components/inset-group";
import { rowsFor, type Dentition } from "@/features/treatment/lib/dentition";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/utils/cn";

// The lab's specification form, drawn from GET /lab/form-schema rather than kept
// here: the same definitions validate the case on the server. Required fields come
// first; the optional ones fold away under "More details" until they're wanted.

/** Short enough to show as a row of choices rather than a menu. */
const asChips = (field: LabFormField) =>
  (field.options?.length ?? 0) <= 4 &&
  (field.options ?? []).every((o) => o.label.length <= 22);

export function SpecForm({
  schema,
  value,
  onChange,
  errors,
  dentition,
  disabled,
}: {
  schema: LabFormSchema;
  value: Specifications;
  onChange: (next: Specifications) => void;
  /** Per-field messages, from the form's own checks or the server's. */
  errors: Record<string, string>;
  dentition: Dentition;
  disabled?: boolean;
}) {
  const required = schema.fields.filter((f) => f.required);
  const optional = schema.fields.filter((f) => !f.required);
  const filledOptional = optional.filter((f) => hasValue(f, value[f.key])).length;
  // Optional fields open by themselves when one is already filled (defaults) or wrong.
  const [more, setMore] = useState(
    filledOptional > 0 || optional.some((f) => errors[f.key]),
  );
  const set = (key: string, v: SpecValue | undefined) => {
    const next = { ...value };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onChange(next);
  };

  const rows = (fields: LabFormField[]) =>
    fields.map((field) => (
      <FieldRow
        key={field.key}
        field={field}
        schema={schema}
        specs={value}
        set={set}
        error={errors[field.key] ?? errors[`${field.key}Other`]}
        dentition={dentition}
        disabled={disabled}
      />
    ));

  return (
    <div className="space-y-5">
      {required.length ? (
        <div>
          <GroupCaption>{schema.label} details</GroupCaption>
          <InsetGroup>{rows(required)}</InsetGroup>
        </div>
      ) : null}
      {optional.length ? (
        <div>
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((v) => !v)}
            className="group flex w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-sm text-primary outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.04] focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <ChevronRight
              aria-hidden
              className={cn("size-4 transition-transform duration-200 ease-apple", more && "rotate-90")}
            />
            More details
            <span className="text-contrast-medium">
              {filledOptional ? `· ${filledOptional} set` : `· ${optional.length} optional`}
            </span>
          </button>
          {more ? (
            <InsetGroup className="mt-1.5 animate-in fade-in-0 slide-in-from-top-1 duration-200">
              {rows(optional)}
            </InsetGroup>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FieldRow({
  field,
  schema,
  specs,
  set,
  error,
  dentition,
  disabled,
}: {
  field: LabFormField;
  schema: LabFormSchema;
  specs: Specifications;
  set: (key: string, v: SpecValue | undefined) => void;
  error?: string;
  dentition: Dentition;
  disabled?: boolean;
}) {
  const value = specs[field.key];
  const id = `spec-${field.key}`;
  // Compact controls sit to the right of the label; groups of choices go underneath.
  const inline =
    field.type === "boolean" ||
    field.type === "text" ||
    (field.type === "select" && !asChips(field)) ||
    (field.type === "number" && !field.suggestions?.length);

  let control: React.ReactNode;
  switch (field.type) {
    case "select": {
      const options = [
        ...(field.options ?? []),
        ...(field.allowOther ? [{ value: "other", label: "Other…" }] : []),
      ];
      control = asChips(field) ? (
        <Chips
          label={field.label}
          options={options}
          selected={value ? [String(value)] : []}
          onToggle={(v) => set(field.key, value === v ? undefined : v)}
          disabled={disabled}
        />
      ) : (
        <Select
          value={value ? String(value) : ""}
          onValueChange={(v) => set(field.key, v)}
          disabled={disabled}
        >
          <SelectTrigger id={id} aria-label={field.label} className="h-8 w-48 max-w-full">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
      break;
    }
    case "multiselect": {
      const selected = (value as string[] | undefined) ?? [];
      control = (
        <Chips
          label={field.label}
          multiple
          options={field.options ?? []}
          selected={selected}
          onToggle={(v) =>
            set(
              field.key,
              selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v],
            )
          }
          disabled={disabled}
        />
      );
      break;
    }
    case "number":
      control = (
        <NumberField
          id={id}
          field={field}
          value={typeof value === "number" ? value : undefined}
          onChange={(v) => set(field.key, v)}
          disabled={disabled}
        />
      );
      break;
    case "text":
      control = (
        <Input
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => set(field.key, e.target.value || undefined)}
          disabled={disabled}
          className="h-8 w-56 max-w-full"
          aria-invalid={Boolean(error) || undefined}
        />
      );
      break;
    case "boolean":
      control = (
        <Switch
          id={id}
          checked={value === true}
          onCheckedChange={(v) => set(field.key, v)}
          disabled={disabled}
        />
      );
      break;
    case "shade":
      control = (
        <ShadeField
          schema={schema}
          value={value as LabShade | undefined}
          onChange={(v) => set(field.key, v)}
          disabled={disabled}
        />
      );
      break;
    case "teeth":
      control = (
        <ToothPicker
          label={field.label}
          value={(value as string[] | undefined) ?? []}
          onChange={(v) => set(field.key, v.length ? v : undefined)}
          dentition={dentition}
          disabled={disabled}
        />
      );
      break;
    case "implantPlan":
      control = (
        <ImplantPlanField
          value={(value as ImplantPlanRow[] | undefined) ?? []}
          onChange={(v) => set(field.key, v.length ? v : undefined)}
          disabled={disabled}
        />
      );
      break;
  }

  return (
    <li
      className={cn(
        "relative px-3 py-2.5",
        inline ? "flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5" : "space-y-2",
      )}
    >
      <label htmlFor={id} className={cn("text-sm", inline && "min-w-0 flex-1")}>
        {field.label}
        {field.help ? (
          <span className="block text-xs text-contrast-medium">{field.help}</span>
        ) : null}
      </label>
      {control}
      {field.type === "select" && value === "other" ? (
        <Input
          aria-label={`${field.label}: other`}
          placeholder="Describe"
          value={String(specs[`${field.key}Other`] ?? "")}
          onChange={(e) => set(`${field.key}Other`, e.target.value || undefined)}
          disabled={disabled}
          className="h-8 w-full"
        />
      ) : null}
      {error ? <p className="basis-full text-xs text-error">{error}</p> : null}
    </li>
  );
}

/** A row of choices, like a segmented control that wraps; one or several may be on. */
export function Chips({
  label,
  options,
  selected,
  onToggle,
  multiple,
  disabled,
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
  multiple?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      role={multiple ? "group" : "radiogroup"}
      aria-label={label}
      className="flex flex-wrap gap-1.5"
    >
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role={multiple ? undefined : "radio"}
            aria-checked={multiple ? undefined : on}
            aria-pressed={multiple ? on : undefined}
            disabled={disabled}
            onClick={() => onToggle(o.value)}
            className={cn(
              "h-8 rounded-full px-3 text-xs font-medium outline-none",
              "transition-[background-color,color,transform] duration-150 ease-apple active:scale-[0.94]",
              "focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50",
              on
                ? "bg-primary text-white"
                : "bg-contrast-higher/[0.06] text-contrast-high hover:bg-contrast-higher/[0.09]",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function NumberField({
  id,
  field,
  value,
  onChange,
  disabled,
}: {
  id: string;
  field: LabFormField;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  disabled?: boolean;
}) {
  const unit = field.unit === "degrees" ? "°" : field.unit;
  const input = (
    <div className="flex h-8 w-32 items-center gap-1 rounded-lg bg-contrast-higher/[0.05] px-2.5 text-sm focus-within:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]">
      <input
        id={id}
        inputMode="decimal"
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^\d.]/g, "");
          onChange(raw === "" ? undefined : Number(raw));
        }}
        className="w-full min-w-0 bg-transparent text-right tabular-nums outline-none"
      />
      {unit ? <span className="text-contrast-medium">{unit}</span> : null}
    </div>
  );
  if (!field.suggestions?.length) return input;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {input}
      {field.suggestions.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={value === s}
          disabled={disabled}
          onClick={() => onChange(s)}
          className={cn(
            "h-7 rounded-full px-2.5 text-xs tabular-nums outline-none transition-[background-color,color,transform] duration-150 ease-apple active:scale-[0.94] focus-visible:ring-2 focus-visible:ring-primary/50",
            value === s
              ? "bg-primary text-white"
              : "bg-contrast-higher/[0.06] text-contrast-high hover:bg-contrast-higher/[0.09]",
          )}
        >
          {s}
        </button>
      ))}
    </div>
  );
}

/** Shade: the system first, then the shade in it, and who took it. */
function ShadeField({
  schema,
  value,
  onChange,
  disabled,
}: {
  schema: LabFormSchema;
  value: LabShade | undefined;
  onChange: (v: LabShade | undefined) => void;
  disabled?: boolean;
}) {
  const system = value?.system;
  const shades =
    system === "vita_classic" ? schema.shade.vitaClassic : system === "bleach" ? schema.shade.bleach : null;
  const patch = (p: Partial<LabShade>) => onChange({ ...(value ?? { system: "vita_classic" }), ...p });
  return (
    <div className="space-y-2.5">
      <Chips
        label="Shade system"
        options={schema.shade.systems.map((s) => ({ ...s, label: s.label.replace(/ \(.*\)$/, "") }))}
        selected={system ? [system] : []}
        onToggle={(v) =>
          onChange(
            system === v
              ? undefined
              : { system: v as LabShade["system"], ...(value?.takenBy ? { takenBy: value.takenBy } : {}) },
          )
        }
        disabled={disabled}
      />
      {shades ? (
        <Chips
          label="Shade"
          options={shades.map((s) => ({ value: s, label: s }))}
          selected={value?.shade ? [value.shade] : []}
          onToggle={(v) => patch({ shade: value?.shade === v ? undefined : v })}
          disabled={disabled}
        />
      ) : system === "vita_3d_master" ? (
        <Input
          aria-label="Shade"
          placeholder="e.g. 2M2"
          value={value?.shade ?? ""}
          onChange={(e) => patch({ shade: e.target.value || undefined })}
          disabled={disabled}
          className="h-8 w-32"
        />
      ) : system === "custom" ? (
        <Input
          aria-label="Shade notes"
          placeholder="Describe the shade"
          value={value?.notes ?? ""}
          onChange={(e) => patch({ notes: e.target.value || undefined })}
          disabled={disabled}
          className="h-8 w-full"
        />
      ) : null}
      {system ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-contrast-medium">Taken by</span>
          <Chips
            label="Shade taken by"
            options={schema.shade.takenBy.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))}
            selected={value?.takenBy ? [value.takenBy] : []}
            onToggle={(v) =>
              patch({ takenBy: value?.takenBy === v ? undefined : (v as LabShade["takenBy"]) })
            }
            disabled={disabled}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Teeth as a small chart: upper row over lower, the patient's right on the left,
 * the way the odontogram reads. Tapping toggles a tooth.
 */
export function ToothPicker({
  label,
  value,
  onChange,
  dentition,
  disabled,
}: {
  label: string;
  value: string[];
  onChange: (teeth: string[]) => void;
  dentition: Dentition;
  disabled?: boolean;
}) {
  const [upper, lower] = rowsFor(dentition);
  const toggle = (t: string) =>
    onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t].sort());
  // Each row split at the midline: upper right, upper left, lower right, lower left.
  const halves = [upper, lower].flatMap((row) => [row.slice(0, row.length / 2), row.slice(row.length / 2)]);
  const quadrant = (teeth: number[]) => (
    <div
      className="grid gap-1"
      style={{ gridTemplateColumns: `repeat(${teeth.length}, minmax(0, 1fr))` }}
    >
      {teeth.map((n) => {
        const t = String(n);
        const on = value.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            aria-label={`Tooth ${t}`}
            disabled={disabled}
            onClick={() => toggle(t)}
            className={cn(
              "h-8 min-w-0 rounded-md text-xs font-semibold tabular-nums outline-none",
              "transition-[background-color,color,transform] duration-100 ease-apple active:scale-90",
              "focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50",
              on
                ? "bg-primary text-white"
                : "bg-contrast-higher/[0.05] text-contrast-high hover:bg-contrast-higher/[0.09]",
            )}
          >
            {t}
          </button>
        );
      })}
    </div>
  );
  // Wide: two rows, the halves side by side with the midline between them. Narrow (a
  // phone): one quadrant per row, so every tooth keeps a comfortable tap target.
  return (
    <div role="group" aria-label={label} className="@container">
      <div className="grid grid-cols-1 gap-x-3 gap-y-1 @min-[28rem]:grid-cols-2">
        {halves.map((teeth) => (
          <div key={teeth[0]}>{quadrant(teeth)}</div>
        ))}
      </div>
    </div>
  );
}

/** Implants: one line each, tooth, diameter and length. */
function ImplantPlanField({
  value,
  onChange,
  disabled,
}: {
  value: ImplantPlanRow[];
  onChange: (rows: ImplantPlanRow[]) => void;
  disabled?: boolean;
}) {
  const update = (i: number, p: Partial<ImplantPlanRow>) =>
    onChange(value.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const num = (s: string) => (s === "" ? 0 : Number(s.replace(/[^\d.]/g, "")));
  return (
    <div className="space-y-1.5">
      {value.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5 text-sm">
          <Input
            aria-label={`Implant ${i + 1} tooth`}
            placeholder="Tooth"
            value={r.toothNumber}
            onChange={(e) => update(i, { toothNumber: e.target.value.replace(/\D/g, "").slice(0, 2) })}
            disabled={disabled}
            className="h-8 w-16 tabular-nums"
          />
          <span className="text-contrast-medium">Ø</span>
          <Input
            aria-label={`Implant ${i + 1} diameter`}
            inputMode="decimal"
            value={r.diameterMm || ""}
            onChange={(e) => update(i, { diameterMm: num(e.target.value) })}
            disabled={disabled}
            className="h-8 w-16 tabular-nums"
          />
          <span className="text-contrast-medium">×</span>
          <Input
            aria-label={`Implant ${i + 1} length`}
            inputMode="decimal"
            value={r.lengthMm || ""}
            onChange={(e) => update(i, { lengthMm: num(e.target.value) })}
            disabled={disabled}
            className="h-8 w-16 tabular-nums"
          />
          <span className="text-contrast-medium">mm</span>
          <button
            type="button"
            aria-label={`Remove implant ${i + 1}`}
            disabled={disabled}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="ml-auto grid size-7 place-items-center rounded-full text-contrast-medium outline-none transition-[background-color,transform] duration-100 ease-apple hover:bg-contrast-higher/[0.06] active:scale-90"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange([...value, { toothNumber: "", diameterMm: 0, lengthMm: 0 }])}
        className="flex items-center gap-1 rounded-md px-1 py-1 text-sm text-primary outline-none transition-[background-color] duration-100 ease-apple hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <Plus className="size-4" /> Add implant
      </button>
    </div>
  );
}

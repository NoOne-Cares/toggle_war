import { useMemo, useState } from "react";
import { ChevronRight, Minus, Plus } from "lucide-react";

import { parseApiError } from "@/features/appointments/lib/api-error";
import { formatMoney } from "@/features/patients/lib/format";
import {
  labsApi,
  type LabCaseDetail,
  type LabCaseDefaults,
  type LabFormSchema,
  type LabItem,
  type LabPriority,
  type Specifications,
} from "@/features/labs/api/labs-api";
import { Chips, SpecForm, ToothPicker } from "@/features/labs/components/spec-form";
import {
  useLabDefaults,
  useLabFormSchema,
  useLabItems,
  useRefreshLabs,
} from "@/features/labs/hooks/use-labs";
import {
  cleanSpecs,
  hasValue,
  minimumCharge,
  specErrors,
  treatmentTypeLabel,
} from "@/features/labs/lib/labs";
import {
  GroupCaption,
  InsetGroup,
  LoadingState,
} from "@/features/treatment/components/inset-group";
import { MoneyInput } from "@/features/treatment/components/money-input";
import type { Dentition } from "@/features/treatment/lib/dentition";
import type { PlanItem } from "@/features/treatment/lib/types";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/utils/cn";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  patientName?: string;
  /** The visit's dentist: an Org Admin orders on their behalf; a dentist always orders as themselves. */
  doctorId: string;
  /** Which tooth chart to offer. */
  dentition: Dentition;
  /** Today's work, so a lab order can say which treatment it's for. */
  treatments: PlanItem[];
  /** Earliest expected return date (yyyy-MM-dd), tomorrow in the clinic's timezone. */
  earliest: string;
  /** Saved as a draft (placed when the visit is completed), or ordered straight away. */
  submit: boolean;
  onCreated: (created: LabCaseDetail) => void;
}

const PRIORITIES: { value: LabPriority; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "urgent", label: "Urgent" },
  { value: "same_day", label: "Same day" },
];

/**
 * A new lab order for this patient: the item first, then what the lab needs to make it
 * (teeth, the item's own specifications, what's being sent), then when it's due and
 * what the patient pays for it. The form pre-fills from the patient's last shade and
 * this dentist's last order of the same item.
 */
export function LabOrderDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 max-sm:px-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)] sm:max-w-[36rem]">
        {props.open ? <Order {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Order(props: Props) {
  const [item, setItem] = useState<LabItem | null>(null);
  const schema = useLabFormSchema(item?.treatmentType);
  const defaults = useLabDefaults(props.patientId, item?.id);
  const ready = item && schema.data && !defaults.isLoading;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DialogHeader className="px-5 pt-5 pb-4 text-left sm:px-6">
        <DialogTitle>New lab order</DialogTitle>
        <DialogDescription>
          {props.patientName ? `${props.patientName} · ` : ""}
          {!item
            ? "What should the lab make?"
            : props.submit
              ? "Placed with the lab as soon as it's saved."
              : "Placed when the visit is completed."}
        </DialogDescription>
      </DialogHeader>
      {!item ? (
        // The catalog is the first thing shown, right in the dialog: no menu to open.
        <ItemList onPick={setItem} />
      ) : (
        <>
          <div className="px-4 pb-4 sm:px-5">
            <GroupCaption>Lab item</GroupCaption>
            <ChosenItem item={item} onChange={() => setItem(null)} />
          </div>
          {!ready ? (
            <LoadingState label="Loading the form" className="pb-8" />
          ) : (
            // A new item is a new form: its specifications are different.
            <OrderForm
              key={item.id}
              {...props}
              item={item}
              schema={schema.data as LabFormSchema}
              defaults={defaults.data ?? null}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * The catalog, searchable, grouped by treatment type, each item with its base price.
 * It fills the dialog, so on a phone it's the whole screen and scrolls in place.
 */
function ItemList({ onPick }: { onPick: (item: LabItem) => void }) {
  const items = useLabItems();
  const groups = useMemo(() => {
    const map = new Map<string, LabItem[]>();
    for (const item of items.data ?? []) {
      if (!item.isActive) continue;
      const label = treatmentTypeLabel(item.treatmentType);
      map.set(label, [...(map.get(label) ?? []), item]);
    }
    return [...map];
  }, [items.data]);

  return (
    <Command
      aria-label="Lab items"
      // Edge to edge in the dialog, so square: a rounded corner would curve the top line.
      className="flex min-h-0 flex-1 flex-col rounded-none border-t border-border bg-transparent sm:h-[min(30rem,65dvh)] sm:flex-none"
    >
      <CommandInput autoFocus placeholder="Search lab items…" />
      <CommandList className="max-h-none min-h-0 flex-1 px-2 pb-3">
        {items.isLoading ? (
          <LoadingState label="Loading lab items" />
        ) : (
          <CommandEmpty>No lab item by that name.</CommandEmpty>
        )}
        {groups.map(([label, list]) => (
          <CommandGroup key={label} heading={label}>
            {list.map((item) => (
              <CommandItem
                key={item.id}
                value={`${item.name} ${label}`}
                onSelect={() => onPick(item)}
                className="min-h-11 gap-3 rounded-lg px-3"
              >
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item.basePrice != null ? (
                  <span className="text-xs tabular-nums text-contrast-medium">
                    {formatMoney(item.basePrice)}
                  </span>
                ) : null}
                <ChevronRight aria-hidden className="size-4 shrink-0 text-contrast-low" />
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );
}

/** The item being ordered, with the way back to the list. */
function ChosenItem({ item, onChange }: { item: LabItem; onChange: () => void }) {
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-xl bg-bg-light px-3 py-2 shadow-[0_0_0_0.0625rem_var(--color-border),var(--shadow-xs)] dark:bg-contrast-higher/[0.05] dark:shadow-none">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.name}</span>
        <span className="block text-xs text-contrast-medium">
          {treatmentTypeLabel(item.treatmentType)}
          {item.basePrice != null ? ` · from ${formatMoney(item.basePrice)}` : ""}
        </span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onChange}
        aria-label="Change lab item"
        className="shrink-0 text-primary hover:text-primary active:scale-95"
      >
        Change
      </Button>
    </div>
  );
}

/** The defaults, narrowed to what this item's form knows; the API rejects anything else. */
function initialSpecs(schema: LabFormSchema, defaults: LabCaseDefaults | null): Specifications {
  const specs: Specifications = {};
  const known = new Set(schema.fields.map((f) => f.key));
  for (const [key, value] of Object.entries(defaults?.lastSpecifications ?? {})) {
    if (known.has(key) || (key.endsWith("Other") && known.has(key.slice(0, -5)))) specs[key] = value;
  }
  // The patient's last recorded shade goes on any shade field still empty.
  if (defaults?.lastShade) {
    for (const f of schema.fields) if (f.type === "shade" && !specs[f.key]) specs[f.key] = defaults.lastShade;
  }
  return specs;
}

function OrderForm({
  item,
  schema,
  defaults,
  patientId,
  doctorId,
  dentition,
  treatments,
  earliest,
  submit,
  onCreated,
  onOpenChange,
}: Props & { item: LabItem; schema: LabFormSchema; defaults: LabCaseDefaults | null }) {
  const refresh = useRefreshLabs();
  const [linked, setLinked] = useState<string>("");
  const [teeth, setTeeth] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [specs, setSpecs] = useState<Specifications>(() => initialSpecs(schema, defaults));
  const [materials, setMaterials] = useState<string[]>(defaults?.lastMaterialsSent ?? []);
  const [impression, setImpression] = useState(defaults?.lastImpressionMaterial ?? "");
  const [disinfected, setDisinfected] = useState(true);
  const [priority, setPriority] = useState<LabPriority>("normal");
  const [tryIn, setTryIn] = useState(false);
  const [returnDate, setReturnDate] = useState("");
  const [notes, setNotes] = useState("");
  const [charge, setCharge] = useState("0");
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const minimum = minimumCharge(item.basePrice, quantity);
  const teethNeeded = schema.teeth.required ? Math.max(1, schema.teeth.min) : schema.teeth.min;

  // What the form can tell before asking the server.
  const errors: Record<string, string> = { ...serverErrors };
  if (submitted) {
    for (const f of schema.fields) {
      if (f.required && !hasValue(f, specs[f.key]) && !errors[f.key]) errors[f.key] = "Required";
    }
  }
  const teethError =
    teeth.length < teethNeeded
      ? teethNeeded === 1
        ? "Pick the tooth."
        : `Pick at least ${teethNeeded} teeth.`
      : null;
  const amount = Number(charge);
  const missing = schema.fields.some((f) => f.required && !hasValue(f, specs[f.key]));
  const invalid = Boolean(teethError || missing);

  // Linking a treatment fills in its tooth, the usual reason to link it.
  const linkTo = (id: string) => {
    setLinked(id);
    const tooth = treatments.find((t) => t.id === id)?.tooth;
    if (tooth != null && !teeth.includes(String(tooth))) setTeeth((t) => [...t, String(tooth)].sort());
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    // It opens over other forms (Complete visit); its submit is its own.
    e.stopPropagation();
    setSubmitted(true);
    if (invalid || saving) return;
    setSaving(true);
    setFailure(null);
    setServerErrors({});
    try {
      const created = await labsApi.createCase({
        patientId,
        doctorId,
        labItemId: item.id,
        ...(linked ? { treatmentPlanItemId: linked } : {}),
        ...(teeth.length ? { toothNumbers: teeth } : {}),
        quantity,
        specifications: cleanSpecs(schema, specs),
        ...(materials.length ? { materialsSent: materials } : {}),
        ...(impression ? { impressionMaterial: impression, impressionDisinfected: disinfected } : {}),
        priority,
        tryInRequired: tryIn,
        ...(returnDate ? { expectedReturnDate: returnDate } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        patientCharge: amount,
        submit,
      });
      await refresh();
      onCreated(created);
    } catch (error) {
      const fields = specErrors(error);
      setServerErrors(fields);
      setFailure(
        Object.keys(fields).length
          ? "Some details need another look."
          : parseApiError(error, "Couldn't save the lab order.").message,
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-5 sm:px-5">
        {/* What it's for. */}
        <section aria-label="Teeth" className="space-y-2">
          <GroupCaption>{schema.teeth.label}</GroupCaption>
          <InsetGroup>
            {treatments.length ? (
              <li className="relative flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
                <span className="flex-1 text-sm">For treatment</span>
                <Select value={linked} onValueChange={linkTo}>
                  <SelectTrigger aria-label="For treatment" className="h-8 w-56 max-w-full">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    {treatments.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.label}
                        {t.tooth != null ? ` · ${t.tooth}` : t.note ? ` · ${t.note}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            ) : null}
            <li className="relative space-y-2 px-3 py-2.5">
              <ToothPicker
                label={schema.teeth.label}
                value={teeth}
                onChange={setTeeth}
                dentition={dentition}
                disabled={saving}
              />
              {submitted && teethError ? <p className="text-xs text-error">{teethError}</p> : null}
            </li>
            <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
              <span className="flex-1 text-sm">Quantity</span>
              <Stepper value={quantity} onChange={setQuantity} min={1} max={100} disabled={saving} />
            </li>
          </InsetGroup>
        </section>

        {/* What the lab needs to know, from the item's own form. */}
        <SpecForm
          schema={schema}
          value={specs}
          onChange={(next) => {
            setSpecs(next);
            setServerErrors({});
          }}
          errors={errors}
          dentition={dentition}
          disabled={saving}
        />

        {/* What goes to the lab with it. */}
        <section aria-label="Sent to the lab" className="space-y-2">
          <GroupCaption>Sent to the lab</GroupCaption>
          <InsetGroup>
            <li className="relative space-y-2 px-3 py-2.5">
              <span className="text-sm">Materials</span>
              <Chips
                label="Materials sent"
                multiple
                options={schema.common.materialsSent}
                selected={materials}
                onToggle={(v) =>
                  setMaterials((m) => (m.includes(v) ? m.filter((x) => x !== v) : [...m, v]))
                }
                disabled={saving}
              />
            </li>
            <li className="relative flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
              <span className="flex-1 text-sm">Impression</span>
              <Select value={impression} onValueChange={setImpression} disabled={saving}>
                <SelectTrigger aria-label="Impression material" className="h-8 w-56 max-w-full">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  {schema.common.impressionMaterials.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </li>
            {impression ? (
              <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
                <label htmlFor="lab-disinfected" className="flex-1 text-sm">
                  Impression disinfected
                </label>
                <Switch
                  id="lab-disinfected"
                  checked={disinfected}
                  onCheckedChange={setDisinfected}
                  disabled={saving}
                />
              </li>
            ) : null}
          </InsetGroup>
        </section>

        {/* When it's needed. */}
        <section aria-label="Delivery" className="space-y-2">
          <GroupCaption>Delivery</GroupCaption>
          <InsetGroup>
            <li className="relative flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
              <span className="flex-1 text-sm">Priority</span>
              <Chips
                label="Priority"
                options={PRIORITIES}
                selected={[priority]}
                onToggle={(v) => setPriority(v as LabPriority)}
                disabled={saving}
              />
            </li>
            <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
              <span id="lab-return" className="flex-1 text-sm">
                Needed back by
              </span>
              <DatePicker
                aria-labelledby="lab-return"
                value={returnDate}
                onChange={setReturnDate}
                min={earliest}
                placeholder="Any time"
                disabled={saving}
                className="w-44"
              />
            </li>
            <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
              <label htmlFor="lab-tryin" className="flex-1 text-sm">
                Try-in first
                <span className="block text-xs text-contrast-medium">
                  The lab sends it for a fit check before finishing
                </span>
              </label>
              <Switch id="lab-tryin" checked={tryIn} onCheckedChange={setTryIn} disabled={saving} />
            </li>
            <li className="relative px-3 py-2.5">
              <Textarea
                aria-label="Notes for the lab"
                placeholder="Notes for the lab (optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={saving}
                rows={2}
                className="min-h-0 resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
              />
            </li>
          </InsetGroup>
        </section>

        {/* What the patient pays. */}
        <section aria-label="Charge" className="space-y-2">
          <GroupCaption>Charge</GroupCaption>
          <InsetGroup>
            <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
              <label htmlFor="lab-charge" className="flex-1 text-sm">
                Patient pays
              </label>
              <MoneyInput
                id="lab-charge"
                value={charge}
                onChange={setCharge}
                disabled={saving}
              />
            </li>
          </InsetGroup>
          <p className={cn("px-3 text-xs text-contrast-medium")}>
            {minimum !== null
              ? `The item's usual charge is ${formatMoney(minimum)}${quantity > 1 ? ` for ${quantity}` : ""}.`
              : "Added to today's bill."}
          </p>
        </section>

        {failure ? (
          <Alert variant="destructive">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        ) : null}
      </div>

      <DialogFooter className="material shrink-0 px-5 py-4 shadow-[0_-0.0625rem_0_var(--color-border)] [--material-base:var(--color-bg-light)] sm:px-6">
        <Button type="button" variant="secondary" disabled={saving} onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={saving || (submitted && invalid)}
          className="transition-[background-color,transform,opacity] duration-100 ease-apple active:scale-[0.97]"
        >
          {saving ? <Spinner className="text-white" /> : null}
          {saving ? "Saving…" : submit ? "Place order" : "Add lab order"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** − n + : quantities are small, so a stepper beats typing. */
function Stepper({
  value,
  onChange,
  min,
  max,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  disabled?: boolean;
}) {
  const button =
    "grid size-8 place-items-center rounded-full outline-none transition-[background-color,transform] duration-100 ease-apple hover:bg-contrast-higher/[0.08] active:scale-90 focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-40";
  return (
    <div className="flex items-center gap-1 rounded-full bg-contrast-higher/[0.05] p-0.5">
      <button
        type="button"
        aria-label="Fewer"
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
        className={button}
      >
        <Minus className="size-4" />
      </button>
      <span aria-live="polite" className="w-6 text-center text-sm font-medium tabular-nums">
        {value}
      </span>
      <button
        type="button"
        aria-label="More"
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
        className={button}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

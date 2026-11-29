import { useState } from "react";
import { FlaskConical, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { parseApiError } from "@/features/appointments/lib/api-error";
import { formatDate, formatMoney } from "@/features/patients/lib/format";
import {
  labsApi,
  type LabCaseDetail,
  type LabCaseStatus,
  type LabPaymentMethod,
} from "@/features/labs/api/labs-api";
import { Chips } from "@/features/labs/components/spec-form";
import {
  useLabCase,
  useLabDirectory,
  useLabFormSchema,
  useLabPayments,
  useLabViewer,
  useRefreshLabs,
} from "@/features/labs/hooks/use-labs";
import {
  MOVE_LABEL,
  STATUS_META,
  canAssign,
  movesFor,
  specText,
  treatmentTypeLabel,
  words,
} from "@/features/labs/lib/labs";
import {
  GroupCaption,
  InsetGroup,
  InsetRow,
  LoadingState,
  RowIcon,
} from "@/features/treatment/components/inset-group";
import { MoneyInput } from "@/features/treatment/components/money-input";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/utils/cn";

const person = (p?: { firstName: string; lastName: string }) =>
  p ? `${p.firstName} ${p.lastName}`.trim() : "—";

/** A status as a coloured dot and its name, the one way statuses are shown. */
export function LabStatus({ status, className }: { status: LabCaseStatus; className?: string }) {
  const meta = STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", className)}>
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: meta.color }} />
      {meta.label}
    </span>
  );
}

/**
 * One lab case, from the side: what was ordered, where it is, what it costs, and what
 * can happen next. Laid out to fit one screen: key figures up top, the order and the
 * lab side by side, and every action on one row at the bottom.
 */
export function LabCaseSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      {/* Wide enough for two columns, so a whole order reads without scrolling. */}
      <SheetContent className="w-full gap-0 p-0 sm:max-w-[min(60rem,calc(100vw-2rem))]">
        {id ? <CaseBody id={id} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function CaseBody({ id }: { id: string }) {
  const query = useLabCase(id);
  const c = query.data;
  if (query.isLoading || !c) {
    return (
      <>
        <SheetHeader className="sr-only">
          <SheetTitle>Lab case</SheetTitle>
          <SheetDescription>Loading</SheetDescription>
        </SheetHeader>
        {query.isError ? (
          <p className="p-6 text-sm text-contrast-medium">
            {parseApiError(query.error, "Couldn't load this lab case.").message}
          </p>
        ) : (
          <LoadingState label="Loading lab case" className="flex-1" />
        )}
      </>
    );
  }
  return <CaseDetail c={c} />;
}

function CaseDetail({ c }: { c: LabCaseDetail }) {
  const viewer = useLabViewer();
  const refresh = useRefreshLabs();
  const schema = useLabFormSchema(c.treatmentType);
  const [moving, setMoving] = useState<LabCaseStatus | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const moves = movesFor(c, viewer);
  const forward = moves.filter((m) => m !== "cancelled");

  const move = async (to: LabCaseStatus, note?: string) => {
    setMoving(to);
    try {
      await labsApi.changeStatus(c.id, to, note);
      toast.success(`${c.caseNumber}: ${STATUS_META[to].label}`);
      setCancelling(false);
      setReason("");
    } catch (e) {
      toast.error(parseApiError(e, "Couldn't change the status.").message);
    } finally {
      await refresh();
      setMoving(null);
    }
  };

  const specs = (schema.data?.fields ?? []).filter((f) => c.specifications[f.key] !== undefined);
  const materials = c.materialsSent.map(
    (m) => schema.data?.common.materialsSent.find((o) => o.value === m)?.label ?? words(m),
  );
  const impression = c.impressionMaterial
    ? (schema.data?.common.impressionMaterials.find((o) => o.value === c.impressionMaterial)?.label ??
      words(c.impressionMaterial))
    : null;

  const due = c.expectedReturnDate ? new Date(c.expectedReturnDate) : null;
  const overdue =
    due !== null && !["received", "delivered", "cancelled"].includes(c.status) && due < startOfToday();

  return (
    <>
      {/* Who and what at a glance, then the four figures an admin checks first. */}
      <SheetHeader className="gap-3 border-b border-border px-6 pt-4 pb-3.5 text-left">
        <div className="min-w-0 pr-10">
          <p className="text-xs font-medium tabular-nums text-contrast-medium">
            {c.caseNumber} · Ordered {formatDate(c.createdAt)}
          </p>
          <SheetTitle className="mt-0.5 truncate text-[1.25rem] leading-tight tracking-[-0.016em]">
            {c.labItem?.name ?? treatmentTypeLabel(c.treatmentType)}
          </SheetTitle>
          <SheetDescription className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <StatusPill status={c.status} />
            <span>{person(c.patient)}</span>
            <span className="text-contrast-low">·</span>
            <span>Dr. {person(c.doctor)}</span>
            {c.priority !== "normal" ? (
              <span className="rounded-full bg-error/10 px-2 py-0.5 text-xs font-semibold text-error-dark dark:text-error-light">
                {words(c.priority)}
              </span>
            ) : null}
          </SheetDescription>
        </div>
        <dl className="grid grid-cols-2 overflow-hidden rounded-xl bg-contrast-higher/[0.035] sm:grid-cols-4 sm:divide-x sm:divide-border">
          <Stat label="Patient pays" value={formatMoney(c.patientCharge)} strong />
          <Stat label="Lab charges" value={c.labCost != null ? formatMoney(c.labCost) : "Not set"} muted={c.labCost == null} />
          <Stat
            label="Margin"
            value={c.marginAmount != null ? formatMoney(c.marginAmount) : "—"}
            tone={c.marginAmount == null ? undefined : c.marginAmount <= 0 ? "error" : "success"}
          />
          <Stat
            label="Back by"
            value={due ? formatDate(c.expectedReturnDate) : "Any time"}
            tone={overdue ? "error" : undefined}
            hint={overdue ? "Overdue" : undefined}
          />
        </dl>
      </SheetHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3.5">
        {c.isBelowCost ? (
          <p className="mb-4 flex items-center gap-2 rounded-lg bg-error/10 px-3 py-2 text-sm text-error-dark dark:text-error">
            <TriangleAlert className="size-4 shrink-0" />
            The lab charges as much as the patient pays, or more.
          </p>
        ) : null}

        <div className="grid gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {/* What was ordered. */}
          <div className="min-w-0 space-y-4">
            <Block title="Order">
              <Facts
                items={[
                  { label: "Type", value: treatmentTypeLabel(c.treatmentType) },
                  { label: "Teeth", value: c.toothNumbers.length ? c.toothNumbers.join(", ") : "—" },
                  { label: "Quantity", value: String(c.quantity) },
                  { label: "Priority", value: words(c.priority) },
                  { label: "Try-in", value: c.tryInRequired ? "Before finishing" : "Not needed" },
                  {
                    label: "List price",
                    value: c.itemBasePrice != null ? formatMoney(c.itemBasePrice) : "—",
                  },
                  ...(c.notes ? [{ label: "Notes", value: c.notes, wide: true }] : []),
                  ...(c.cancelReason ? [{ label: "Cancelled because", value: c.cancelReason, wide: true }] : []),
                ]}
              />
            </Block>

            {specs.length ? (
              <Block title="Specifications">
                <Facts
                  items={specs.map((f) => ({
                    label: f.label,
                    value: specText(f, c.specifications[f.key], c.specifications, schema.data),
                  }))}
                />
              </Block>
            ) : null}

          </div>

          {/* Who's making it, what they were sent, paying them, and how it got here. */}
          <div className="min-w-0 space-y-4">
            <LabSection c={c} />
            {materials.length || impression ? (
              <Block title="Sent to the lab">
                <Facts
                  items={[
                    ...(impression
                      ? [{ label: "Impression", value: `${impression}${c.impressionDisinfected ? " · disinfected" : ""}`, wide: true }]
                      : []),
                    ...(materials.length ? [{ label: "Materials", value: materials.join(", "), wide: true }] : []),
                  ]}
                />
              </Block>
            ) : null}
            {c.statusHistory?.length ? (
              <Block title="History">
                <ol className="relative ml-1.5 space-y-2 border-l border-border pl-4">
                  {[...c.statusHistory].reverse().map((h) => (
                    <li key={h.id} className="relative">
                      <span
                        aria-hidden
                        className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full ring-2 ring-bg-light"
                        style={{ backgroundColor: STATUS_META[h.toStatus].color }}
                      />
                      <p className="text-sm leading-snug">
                        {h.fromStatus === h.toStatus ? "Lab updated" : STATUS_META[h.toStatus].label}
                      </p>
                      <p className="truncate text-xs text-contrast-medium">
                        {formatDate(h.changedAt)}
                        {h.changedBy ? ` · ${person(h.changedBy)}` : ""}
                        {h.note ? ` · ${h.note}` : ""}
                      </p>
                    </li>
                  ))}
                </ol>
              </Block>
            ) : null}
          </div>
        </div>
      </div>

      {moves.length ? (
        <div className="material shrink-0 px-6 py-3 shadow-[0_-0.0625rem_0_var(--color-border)] [--material-base:var(--color-bg-light)]">
          {cancelling ? (
            <div className="flex items-start gap-2 animate-in fade-in-0 duration-200">
              <Textarea
                autoFocus
                aria-label="Why it's cancelled"
                placeholder="Why is it cancelled?"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={1}
                className="min-h-9 flex-1 resize-none"
              />
              <Button variant="secondary" onClick={() => setCancelling(false)} disabled={moving !== null}>
                Keep it
              </Button>
              <Button
                variant="destructive"
                disabled={!reason.trim() || moving !== null}
                onClick={() => move("cancelled", reason.trim())}
              >
                {moving === "cancelled" ? <Spinner className="text-white" /> : null}
                Cancel case
              </Button>
            </div>
          ) : (
            // One row: cancelling on the far left, the usual next step last, on the right.
            <div className="flex flex-wrap items-center gap-2">
              {moves.includes("cancelled") ? (
                <Button
                  variant="ghost"
                  className="-ml-2 text-error hover:text-error"
                  onClick={() => setCancelling(true)}
                  disabled={moving !== null}
                >
                  Cancel case
                </Button>
              ) : null}
              <span className="flex-1" />
              {forward.slice(1).map((to) => (
                <Button
                  key={to}
                  variant="secondary"
                  disabled={moving !== null}
                  onClick={() => move(to)}
                  className="active:scale-[0.97]"
                >
                  {moving === to ? <Spinner /> : null}
                  {MOVE_LABEL[to]}
                </Button>
              ))}
              {forward[0] ? (
                <Button
                  className="min-w-36 active:scale-[0.97]"
                  disabled={moving !== null}
                  onClick={() => move(forward[0])}
                >
                  {moving === forward[0] ? <Spinner className="text-white" /> : null}
                  {MOVE_LABEL[forward[0]]}
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}

const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0));

/** The status as a tinted pill, so it reads first in the header. */
function StatusPill({ status }: { status: LabCaseStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold text-contrast-higher"
      style={{ backgroundColor: `color-mix(in srgb, ${meta.color} 16%, transparent)` }}
    >
      <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
      {meta.label}
    </span>
  );
}

/** One figure in the header strip: a small label over the value. */
function Stat({
  label,
  value,
  strong,
  muted,
  tone,
  hint,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
  tone?: "error" | "success";
  hint?: string;
}) {
  return (
    <div className="min-w-0 px-3.5 py-2">
      <dt className="truncate text-2xs font-medium text-contrast-medium">
        {label}
        {hint ? <span className="ml-1 font-semibold text-error-dark dark:text-error-light">· {hint}</span> : null}
      </dt>
      <dd
        className={cn(
          "truncate text-[0.9375rem] leading-snug font-semibold tabular-nums",
          muted ? "font-medium text-contrast-low" : "text-contrast-higher",
          strong && "text-base",
          tone === "error" && "text-error-dark dark:text-error-light",
          tone === "success" && "text-success-dark dark:text-success",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** A titled block of the sheet. */
function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <GroupCaption className="px-0.5 pb-1">{title}</GroupCaption>
      {children}
    </section>
  );
}

/**
 * Facts in a grid, label over value, like a Get Info window: several to a row
 * instead of one per row, so a whole order fits on one screen. Long ones take a row.
 */
function Facts({ items }: { items: { label: string; value: string; wide?: boolean }[] }) {
  if (!items.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-bg-light px-3 py-2.5 shadow-[0_0_0_0.0625rem_var(--color-border),var(--shadow-xs)] sm:grid-cols-3 dark:bg-contrast-higher/[0.05] dark:shadow-none">
      {items.map((item) => (
        <div key={item.label} className={cn("min-w-0", item.wide && "col-span-full")}>
          <dt className="truncate text-2xs font-medium text-contrast-medium">{item.label}</dt>
          <dd className="text-sm leading-snug break-words text-contrast-higher">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Which lab has it, what the lab charges, and (Org Admin) paying the lab. */
function LabSection({ c }: { c: LabCaseDetail }) {
  const viewer = useLabViewer();
  const [assigning, setAssigning] = useState(false);
  const payments = useLabPayments(c.id, viewer.isAdmin && Boolean(c.labCost));
  const assignable = viewer.isAdmin && canAssign(c.status);

  return (
    <section aria-label="Lab" className="space-y-2">
      <GroupCaption
        trailing={
          assignable && !assigning ? (
            <button
              type="button"
              onClick={() => setAssigning(true)}
              className="text-xs font-medium text-primary outline-none hover:underline focus-visible:underline"
            >
              {c.lab ? "Change" : "Assign lab"}
            </button>
          ) : null
        }
      >
        Lab
      </GroupCaption>
      {assigning ? (
        <AssignForm c={c} onDone={() => setAssigning(false)} />
      ) : (
        <InsetGroup>
          <InsetRow
            icon={
              <RowIcon color={c.lab ? "#5E5CE6" : "var(--color-contrast-medium)"}>
                <FlaskConical />
              </RowIcon>
            }
            title={c.lab?.name ?? "No lab assigned yet"}
            detail={
              c.lab
                ? [
                    c.lab.phone,
                    viewer.isAdmin && c.labPending != null
                      ? `${formatMoney(c.labPending)} owed · ${words(c.labPaymentStatus ?? "unpaid")}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || undefined
                : "An Org Admin chooses the lab and records its cost."
            }
            muted={!c.lab}
          />
        </InsetGroup>
      )}
      {viewer.isAdmin && c.labCost != null ? (
        <LabPayments c={c} payments={payments.data ?? []} loading={payments.isLoading} />
      ) : null}
    </section>
  );
}

function AssignForm({ c, onDone }: { c: LabCaseDetail; onDone: () => void }) {
  const labs = useLabDirectory();
  const refresh = useRefreshLabs();
  const [labId, setLabId] = useState(c.labId ?? "");
  const [cost, setCost] = useState(c.labCost ? String(Number(c.labCost)) : "");
  const [returnDate, setReturnDate] = useState(c.expectedReturnDate?.slice(0, 10) ?? "");
  const [saving, setSaving] = useState(false);
  const valid = labId && Number(cost) > 0;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      await labsApi.assign(c.id, {
        labId,
        labCost: Number(cost),
        ...(returnDate ? { expectedReturnDate: returnDate } : {}),
      });
      toast.success("Lab assigned");
      onDone();
    } catch (e) {
      toast.error(parseApiError(e, "Couldn't assign the lab.").message);
    } finally {
      await refresh();
      setSaving(false);
    }
  };

  const active = (labs.data ?? []).filter((l) => l.isActive);
  return (
    <div className="space-y-2 animate-in fade-in-0 duration-200">
      <InsetGroup>
        <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
          <span className="flex-1 text-sm">Lab</span>
          <Select value={labId} onValueChange={setLabId} disabled={saving}>
            <SelectTrigger aria-label="Lab" className="h-8 w-52 max-w-full">
              <SelectValue placeholder={active.length ? "Choose" : "No labs yet"} />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {active.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </li>
        <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
          <label htmlFor="assign-cost" className="flex-1 text-sm">
            Lab charges
          </label>
          <MoneyInput id="assign-cost" value={cost} onChange={setCost} disabled={saving} />
        </li>
        <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
          <span id="assign-return" className="flex-1 text-sm">
            Back by
          </span>
          <DatePicker
            aria-labelledby="assign-return"
            value={returnDate}
            onChange={setReturnDate}
            placeholder="Any time"
            disabled={saving}
            className="w-40"
          />
        </li>
      </InsetGroup>
      {Number(cost) >= Number(c.patientCharge) && Number(cost) > 0 ? (
        <p className="px-3 text-xs text-error">
          That's not less than the {formatMoney(c.patientCharge)} the patient pays.
        </p>
      ) : null}
      {!active.length && !labs.isLoading ? (
        <p className="px-3 text-xs text-contrast-medium">Add a lab in the Labs tab first.</p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button size="sm" onClick={save} disabled={!valid || saving}>
          {saving ? <Spinner className="text-white" /> : null}
          Save
        </Button>
      </div>
    </div>
  );
}

const LAB_METHODS: { value: LabPaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "other", label: "Other" },
];

function LabPayments({
  c,
  payments,
  loading,
}: {
  c: LabCaseDetail;
  payments: { id: string; type: string; method: string; amount: string; paidAt: string; reference: string | null }[];
  loading: boolean;
}) {
  const refresh = useRefreshLabs();
  const [adding, setAdding] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<LabPaymentMethod>("upi");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const owed = c.labPending ?? 0;

  const save = async () => {
    setSaving(true);
    try {
      await labsApi.recordLabPayment(c.id, {
        amount: Number(amount),
        method,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      });
      toast.success("Lab payment recorded");
      setAdding(false);
      setAmount("");
      setReference("");
    } catch (e) {
      toast.error(parseApiError(e, "Couldn't record the payment.").message);
    } finally {
      await refresh();
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      {loading ? null : payments.length ? (
        <InsetGroup>
          {payments.map((p) => (
            <InsetRow
              key={p.id}
              title={`${p.type === "refund" ? "Refund" : "Paid"} ${formatMoney(p.amount)}`}
              detail={[
                formatDate(p.paidAt),
                LAB_METHODS.find((m) => m.value === p.method)?.label ?? words(p.method),
                p.reference,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </InsetGroup>
      ) : null}
      {adding ? (
        <div className="space-y-2 animate-in fade-in-0 duration-200">
          <InsetGroup>
            <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
              <label htmlFor="lab-pay" className="flex-1 text-sm">
                Amount
              </label>
              <MoneyInput id="lab-pay" value={amount} onChange={setAmount} disabled={saving} />
            </li>
            <li className="relative space-y-2 px-3 py-2.5">
              <Chips
                label="Method"
                options={LAB_METHODS}
                selected={[method]}
                onToggle={(v) => setMethod(v as LabPaymentMethod)}
                disabled={saving}
              />
              <Input
                aria-label="Reference"
                placeholder="Reference (optional)"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                disabled={saving}
                className="h-8"
              />
            </li>
          </InsetGroup>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setAdding(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={save}
              disabled={saving || !(Number(amount) > 0) || Number(amount) > owed}
            >
              {saving ? <Spinner className="text-white" /> : null}
              Record
            </Button>
          </div>
        </div>
      ) : owed > 0 ? (
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => {
            setAmount(String(owed));
            setAdding(true);
          }}
        >
          Pay the lab · {formatMoney(owed)} owed
        </Button>
      ) : null}
    </div>
  );
}

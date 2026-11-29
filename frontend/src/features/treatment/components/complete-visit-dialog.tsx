import { useId, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FlaskConical,
  TriangleAlert,
} from "lucide-react";

import { usePatientLabCases } from "@/features/labs/hooks/use-labs";
import { STATUS_META } from "@/features/labs/lib/labs";
import { formatMoney } from "@/features/patients/lib/format";
import { GroupCaption, InsetGroup, RowIcon } from "@/features/treatment/components/inset-group";
import {
  COMPLETE_STEPS,
  COMPLETE_STEP_LABEL,
  type CompleteStep,
  type FollowUp,
  type PlanActions,
  type PriceChange,
} from "@/features/treatment/hooks/use-plan";
import { DONE_COLOR, KIND_META, priceNeedsReason } from "@/features/treatment/lib/catalog";
import type { PaymentMethod, TreatmentPlan } from "@/features/treatment/lib/types";
import { workRows, type WorkRow } from "@/features/treatment/lib/visit";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/utils/cn";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: TreatmentPlan;
  actions: PlanActions;
  patientName?: string;
  /** The appointment is already checked out, so that step is skipped. */
  appointmentDone: boolean;
  /**
   * Who a follow-up would be booked for and with, and the earliest day it can be
   * (yyyy-MM-dd). Missing when the patient's details haven't loaded, so none can be booked.
   */
  followUp?: Omit<FollowUp, "date"> & { doctorName: string; earliest: string };
  onCompleted: () => void;
}

const METHODS: PaymentMethod[] = ["Cash", "Card", "UPI", "Bank transfer", "Insurance", "Other"];

/**
 * Closing the visit: today's prices, the total, and what was collected. Confirming
 * saves changed prices, completes the encounter, records the payment and checks the
 * patient out, in that order. A failed step keeps the sheet open, and confirming again
 * picks up from that step.
 */
export function CompleteVisitDialog(props: Props) {
  // Kept across openings, so closing after a failure and trying again still resumes.
  const [done] = useState(() => new Set<CompleteStep>());
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 max-sm:px-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)] sm:max-w-[34rem]">
        {props.open ? <Sheet {...props} done={done} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Decimal strings from the API ("1500.00") as they're typed ("1500"). */
const typed = (value: string | undefined | null) =>
  value == null ? "" : String(Number(value));

const validAmount = (value: string) =>
  value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;

function Sheet({
  onOpenChange,
  plan,
  actions,
  patientName,
  appointmentDone,
  followUp,
  onCompleted,
  done,
}: Props & { done: Set<CompleteStep> }) {
  const id = useId();
  const work = plan.items.filter((i) => i.source === "plan_item");
  const today = useMemo(() => workRows(work.filter((i) => i.doneThisVisit)), [work]);
  const later = useMemo(() => workRows(work.filter((i) => i.status !== "done")), [work]);

  // What's typed, by row. A row nobody touched keeps the prices the items already have.
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>(plan.payment?.method ?? "Cash");
  const [reference, setReference] = useState("");
  const [running, setRunning] = useState<CompleteStep | null>(null);
  const [failure, setFailure] = useState<{ step: CompleteStep; message: string } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  // No follow-up unless the doctor asks for one.
  const [followUpOn, setFollowUpOn] = useState(false);
  const [followUpDate, setFollowUpDate] = useState("");

  const lines = today.map((row) => {
    const price = prices[row.id] ?? typed(row.items[0].price);
    // Every tooth of a span takes the typed price; only those that differ are sent.
    const changing = row.id in prices && validAmount(price)
      ? row.items.filter((i) => Number(i.price) !== Number(price))
      : [];
    const fee = row.items[0].defaultPrice == null ? null : Number(row.items[0].defaultPrice);
    const needsReason = changing.length > 0 && priceNeedsReason(fee, price);
    const reason = reasons[row.id] ?? row.items[0].priceReason ?? "";
    const subtotal =
      row.id in prices
        ? Number(price || 0) * row.items.length
        : row.items.reduce((sum, i) => sum + Number(i.price ?? 0), 0);
    return { row, price, changing, fee, needsReason, reason, subtotal };
  });

  // Lab items ordered since this visit began. Shown for reference: their charge is on
  // the patient's balance already, and nothing here changes it.
  const labCases = usePatientLabCases(plan.patientId);
  // Compared as instants: the two timestamps needn't be formatted alike.
  const visitStart = Date.parse(plan.startedAt);
  const labToday = (labCases.data ?? []).filter(
    (c) =>
      Date.parse(c.createdAt) >= visitStart && c.status !== "cancelled" && c.status !== "draft",
  );
  const labTotal = labToday.reduce((sum, c) => sum + Number(c.patientCharge), 0);

  const total = lines.reduce((sum, l) => sum + (Number.isFinite(l.subtotal) ? l.subtotal : 0), 0);
  // Collected defaults to the total and follows it, until someone types an amount.
  const collected = amount ?? String(total);

  const invalid =
    lines.some((l) => !validAmount(l.price) || (l.needsReason && !l.reason.trim())) ||
    !validAmount(collected) ||
    (followUpOn && !followUpDate);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (invalid || running) return;
    const changes: PriceChange[] = lines
      .filter((l) => l.changing.length)
      .map((l) => ({
        ids: l.changing.map((i) => i.id),
        agreedPrice: Number(l.price),
        ...(l.needsReason ? { reason: l.reason.trim() } : {}),
      }));
    setFailure(null);
    // Busy from the click, not from the first request, so a double click can't send twice.
    setRunning(COMPLETE_STEPS.find((s) => !done.has(s)) ?? "appointment");
    const result = await actions.completeVisit(
      {
        prices: changes,
        payment: {
          paid: Number(collected) > 0,
          method,
          amount: collected,
          reference: reference.trim() || undefined,
        },
        appointmentDone,
        ...(followUp && followUpOn && followUpDate
          ? {
              followUp: {
                date: followUpDate,
                doctorId: followUp.doctorId,
                patient: followUp.patient,
              },
            }
          : {}),
      },
      done,
      setRunning,
    );
    setRunning(null);
    if (result.failed) {
      setFailure({ step: result.failed, message: result.error ?? "Something went wrong." });
      return;
    }
    onCompleted();
  };

  const busy = running !== null;
  const due = total - Number(collected || 0);

  return (
    <form onSubmit={confirm} noValidate className="flex min-h-0 flex-1 flex-col">
      <DialogHeader className="px-5 pt-5 pb-4 text-left sm:px-6">
        <DialogTitle>Complete visit</DialogTitle>
        <DialogDescription>
          {patientName ? `${patientName} · ` : ""}Set today's prices and take payment.
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-5 sm:px-5">
        {/* 1. What was done today, priced. */}
        <section aria-label="Today's work">
          <GroupCaption>Today's work</GroupCaption>
          {today.length === 0 ? (
            <p className="rounded-xl bg-contrast-higher/[0.035] px-3 py-3 text-sm text-contrast-medium">
              Nothing was marked done this visit, so there's nothing to charge.
            </p>
          ) : (
            <InsetGroup>
              {lines.map((l) => (
                <PriceRow
                  key={l.row.id}
                  id={`${id}-${l.row.id}`}
                  row={l.row}
                  price={l.price}
                  onPrice={(v) => setPrices((p) => ({ ...p, [l.row.id]: v }))}
                  needsReason={l.needsReason}
                  fee={l.fee}
                  reason={l.reason}
                  onReason={(v) => setReasons((r) => ({ ...r, [l.row.id]: v }))}
                  showErrors={submitted}
                  disabled={busy || done.has("prices")}
                />
              ))}
            </InsetGroup>
          )}
        </section>

        {/* Lab items ordered this visit: read-only, for the doctor to see what they cost. */}
        {labToday.length ? (
          <section aria-label="Lab work">
            <GroupCaption
              trailing={
                <span className="text-xs font-medium tabular-nums text-contrast-medium">
                  {formatMoney(labTotal)}
                </span>
              }
            >
              Lab work
            </GroupCaption>
            <InsetGroup>
              {labToday.map((c) => (
                <li key={c.id} className="relative flex min-h-14 items-center gap-3 px-3 py-2">
                  <RowIcon color={STATUS_META[c.status].color}>
                    <FlaskConical />
                  </RowIcon>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{c.labItem?.name ?? "Lab item"}</p>
                    <p className="truncate text-xs text-contrast-medium">
                      {[
                        c.caseNumber,
                        c.toothNumbers.length ? `Teeth ${c.toothNumbers.join(", ")}` : null,
                        STATUS_META[c.status].label,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="text-sm font-medium tabular-nums">
                    {formatMoney(c.patientCharge)}
                  </span>
                </li>
              ))}
            </InsetGroup>
            <p className="px-3 pt-1.5 text-xs text-contrast-medium">
              On the patient&apos;s balance. Not part of today&apos;s total below.
            </p>
          </section>
        ) : null}

        {/* 2. The total, live. */}
        <div className="flex items-baseline justify-between rounded-xl bg-contrast-higher/[0.035] px-3 py-3">
          <span className="text-sm font-medium">Total today</span>
          <span
            aria-label="Total today"
            className="text-xl font-semibold tracking-[-0.02em] tabular-nums"
          >
            {formatMoney(total)}
          </span>
        </div>

        {/* 3. What was collected. */}
        <section aria-label="Payment">
          <GroupCaption>Payment</GroupCaption>
          <InsetGroup>
            <li className="relative flex min-h-12 items-center gap-3 px-3">
              <label htmlFor={`${id}-amount`} className="flex-1 text-sm">
                Amount collected
              </label>
              <MoneyInput
                id={`${id}-amount`}
                value={collected}
                onChange={setAmount}
                invalid={submitted && !validAmount(collected)}
                disabled={busy || done.has("payment")}
              />
            </li>
            <li className="relative px-3 py-2.5">
              <p id={`${id}-method`} className="pb-2 text-sm">
                Method
              </p>
              <div
                role="radiogroup"
                aria-labelledby={`${id}-method`}
                className="flex flex-wrap gap-1.5"
              >
                {METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={method === m}
                    disabled={busy || done.has("payment")}
                    onClick={() => setMethod(m)}
                    className={cn(
                      "h-8 rounded-full px-3.5 text-xs font-medium outline-none",
                      "transition-[background-color,color,transform] duration-150 ease-apple active:scale-[0.94]",
                      "focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50",
                      method === m
                        ? "bg-primary text-white"
                        : "bg-contrast-higher/[0.06] text-contrast-high hover:bg-contrast-higher/[0.09]",
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </li>
            <li className="relative flex min-h-12 flex-col justify-center gap-0.5 px-3 py-2">
              <label htmlFor={`${id}-reference`} className="text-xs text-contrast-medium">
                Reference (optional)
              </label>
              <input
                id={`${id}-reference`}
                value={reference}
                disabled={busy || done.has("payment")}
                placeholder="Transaction or receipt number"
                className="bg-transparent text-sm outline-none placeholder:text-contrast-low"
                onChange={(e) => setReference(e.target.value)}
              />
            </li>
          </InsetGroup>
          {/* Nothing is said when more than the total is collected. */}
          {due >= 0 ? (
            <p className="px-3 pt-1.5 text-xs text-contrast-medium">
              {Number(collected) === 0
                ? "No payment will be recorded today."
                : due > 0
                  ? `${formatMoney(due)} left to pay.`
                  : "Paid in full."}
            </p>
          ) : null}
        </section>

        {/* 4. When they come back, if at all. */}
        {followUp ? (
          <section aria-label="Follow-up">
            <GroupCaption>Follow-up</GroupCaption>
            <InsetGroup>
              <li className="relative flex min-h-12 items-center gap-3 px-3 py-2">
                <label htmlFor={`${id}-follow`} className="min-w-0 flex-1">
                  <span className="block text-sm">Book a follow-up</span>
                  <span className="block text-xs text-contrast-medium">
                    {followUpOn ? `With ${followUp.doctorName}` : "No follow-up for now"}
                  </span>
                </label>
                <Switch
                  id={`${id}-follow`}
                  checked={followUpOn}
                  disabled={busy || done.has("followUp")}
                  onCheckedChange={setFollowUpOn}
                />
              </li>
              {followUpOn ? (
                <li className="relative flex min-h-12 items-center gap-3 px-3 py-2 animate-in fade-in-0 duration-200">
                  <span id={`${id}-date`} className="flex-1 text-sm">
                    Date
                  </span>
                  <DatePicker
                    aria-labelledby={`${id}-date`}
                    value={followUpDate}
                    onChange={setFollowUpDate}
                    min={followUp.earliest}
                    placeholder="Pick a day"
                    disabled={busy || done.has("followUp")}
                    aria-invalid={(submitted && !followUpDate) || undefined}
                    className="w-44"
                  />
                </li>
              ) : null}
            </InsetGroup>
            {followUpOn ? (
              <p className="px-3 pt-1.5 text-xs text-contrast-medium">
                Booked after {followUp.doctorName}'s last appointment that day.
              </p>
            ) : null}
          </section>
        ) : null}

        {/* 5. Planned work isn't charged today. */}
        {later.length ? (
          <Collapsible>
            <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-sm text-contrast-medium outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.04] focus-visible:ring-2 focus-visible:ring-primary/50">
              <ChevronRight className="size-4 transition-transform duration-200 ease-apple group-data-[state=open]:rotate-90" />
              {later.length} {later.length === 1 ? "treatment" : "treatments"} planned for later
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1.5 data-[state=open]:animate-in data-[state=open]:fade-in-0">
              <InsetGroup>
                {later.map((row) => (
                  <li key={row.id} className="relative flex min-h-12 items-center gap-3 px-3 py-2">
                    <RowIcon color={KIND_META.treatment.color}>
                      <Clock3 />
                    </RowIcon>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{row.label}</p>
                      <p className="truncate text-xs text-contrast-medium">{row.where}</p>
                    </div>
                    <span className="text-xs tabular-nums text-contrast-medium">
                      {formatMoney(row.items.reduce((s, i) => s + Number(i.price ?? 0), 0))}
                    </span>
                  </li>
                ))}
              </InsetGroup>
            </CollapsibleContent>
          </Collapsible>
        ) : null}

        {busy || failure ? <StepList done={done} running={running} failed={failure?.step} /> : null}

        {failure ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>{COMPLETE_STEP_LABEL[failure.step]} failed</AlertTitle>
            <AlertDescription>
              {failure.message} Complete visit tries again from this step.
            </AlertDescription>
          </Alert>
        ) : null}
      </div>

      <DialogFooter className="material shrink-0 px-5 py-4 shadow-[0_-0.0625rem_0_var(--color-border)] [--material-base:var(--color-bg-light)] sm:px-6">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={busy || (submitted && invalid)}
          className="transition-[background-color,transform,opacity] duration-100 ease-apple active:scale-[0.97]"
        >
          {busy ? <Spinner className="text-white" /> : null}
          {running ? `${COMPLETE_STEP_LABEL[running]}…` : "Complete visit"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function PriceRow({
  id,
  row,
  price,
  onPrice,
  needsReason,
  fee,
  reason,
  onReason,
  showErrors,
  disabled,
}: {
  id: string;
  row: WorkRow;
  price: string;
  onPrice: (value: string) => void;
  needsReason: boolean;
  fee: number | null;
  reason: string;
  onReason: (value: string) => void;
  showErrors: boolean;
  disabled: boolean;
}) {
  const count = row.items.length;
  return (
    <>
      <li className="relative flex min-h-14 items-center gap-3 px-3 py-2">
        <RowIcon color={DONE_COLOR}>
          <CheckCircle2 />
        </RowIcon>
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block truncate text-sm">
            {row.label}
          </label>
          <p className="truncate text-xs text-contrast-medium">
            {row.where}
            {count > 1 ? ` · ${count} teeth` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <MoneyInput
            id={id}
            value={price}
            onChange={onPrice}
            invalid={showErrors && !validAmount(price)}
            disabled={disabled}
          />
          {count > 1 ? (
            <span className="text-xs tabular-nums text-contrast-medium">× {count}</span>
          ) : null}
        </div>
      </li>
      {needsReason ? (
        <li className="relative flex min-h-12 flex-col justify-center gap-0.5 py-2 pr-3 pl-13 animate-in fade-in-0 duration-200">
          <label htmlFor={`${id}-reason`} className="text-xs text-contrast-medium">
            Reason · usual fee {formatMoney(fee ?? 0)}
          </label>
          <input
            id={`${id}-reason`}
            value={reason}
            disabled={disabled}
            placeholder="e.g. Senior citizen discount"
            aria-invalid={(showErrors && !reason.trim()) || undefined}
            className="bg-transparent text-sm outline-none placeholder:text-contrast-low aria-invalid:placeholder:text-error"
            onChange={(e) => onReason(e.target.value)}
          />
        </li>
      ) : null}
    </>
  );
}

function MoneyInput({
  id,
  value,
  onChange,
  invalid,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex h-9 items-center gap-1 rounded-lg bg-contrast-higher/[0.05] px-2.5 text-sm transition-[box-shadow] duration-150 ease-apple focus-within:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]",
        invalid && "shadow-[0_0_0_0.0625rem_var(--color-error)]",
      )}
    >
      <span aria-hidden className="text-contrast-medium">
        ₹
      </span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className="w-20 bg-transparent text-right font-medium tabular-nums outline-none placeholder:text-contrast-low disabled:opacity-60"
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
      />
    </div>
  );
}

/** Where closing the visit has got to: each step, done, running, failed or still to come. */
function StepList({
  done,
  running,
  failed,
}: {
  done: Set<CompleteStep>;
  running: CompleteStep | null;
  failed?: CompleteStep;
}) {
  return (
    <ol aria-label="Progress" className="space-y-1.5 px-3">
      {COMPLETE_STEPS.map((step) => {
        const state = done.has(step)
          ? "done"
          : step === running
            ? "running"
            : step === failed
              ? "failed"
              : "waiting";
        return (
          <li
            key={step}
            className={cn(
              "flex items-center gap-2 text-sm",
              state === "waiting" ? "text-contrast-low" : "text-contrast-higher",
              state === "failed" && "text-error",
            )}
          >
            <span className="grid size-4 place-items-center">
              {state === "done" ? (
                <Check className="size-4 text-success" strokeWidth={2.5} />
              ) : state === "running" ? (
                <Spinner className="size-3.5" />
              ) : state === "failed" ? (
                <TriangleAlert className="size-3.5" />
              ) : (
                <span className="size-1.5 rounded-full bg-current" />
              )}
            </span>
            {COMPLETE_STEP_LABEL[step]}
          </li>
        );
      })}
    </ol>
  );
}

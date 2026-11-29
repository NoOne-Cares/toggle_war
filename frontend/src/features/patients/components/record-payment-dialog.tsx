import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Field } from "@/features/appointments/components/form-field";
import {
  parseApiError,
  type ApiFailure,
} from "@/features/appointments/lib/api-error";
import { formatDate, humanize } from "@/features/patients/lib/format";
import {
  treatmentApi,
  type ApiPlan,
  type PaymentMethodApi,
} from "@/features/treatment/api/treatment-api";
import { treatmentKeys } from "@/features/treatment/hooks/use-plan";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

const METHODS: PaymentMethodApi[] = [
  "cash",
  "card",
  "upi",
  "bank_transfer",
  "insurance",
  "other",
];
const GENERAL = "general";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  plans: ApiPlan[];
}

export function RecordPaymentDialog(props: Props) {
  // The form mounts only while open, so it always starts empty.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[34rem]">
        {props.open ? <Form {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Form({ onOpenChange, patientId, plans }: Props) {
  const queryClient = useQueryClient();
  const [type, setType] = useState<"payment" | "refund">("payment");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethodApi>("cash");
  const [planId, setPlanId] = useState(GENERAL);
  const [notes, setNotes] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);

  const record = useMutation({
    mutationFn: () =>
      treatmentApi.recordPayment(patientId, {
        type,
        method,
        amount: Number(amount),
        ...(planId !== GENERAL ? { treatmentPlanId: planId } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["patients", "payments", patientId],
      });
      queryClient.invalidateQueries({
        queryKey: ["patients", "balance", patientId],
      });
      queryClient.invalidateQueries({ queryKey: treatmentKeys.balance });
      toast.success(type === "refund" ? "Refund recorded" : "Payment recorded");
      onOpenChange(false);
    },
    onError: (error) => {
      const parsed = parseApiError(error, "Couldn't record the payment.");
      setFailure(parsed);
      if (Object.keys(parsed.fields).length === 0) toast.error(parsed.message);
    },
  });

  const amountError = !(Number(amount) > 0)
    ? "Enter an amount greater than zero."
    : undefined;
  const shown = (field: string) =>
    (submitted && field === "amount" ? amountError : undefined) ??
    failure?.fields[field];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (amountError) return;
    setFailure(null);
    record.mutate();
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>
          {type === "refund" ? "Record a refund" : "Record a payment"}
        </DialogTitle>
        <DialogDescription>
          Entries can&apos;t be edited later. A mistake is fixed with an
          offsetting entry.
        </DialogDescription>
      </DialogHeader>

      {failure && Object.keys(failure.fields).length === 0 ? (
        <Alert variant="destructive">
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type" htmlFor="rp-type">
          <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
            <SelectTrigger id="rp-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="payment">Payment</SelectItem>
              <SelectItem value="refund">Refund</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Amount (₹)" htmlFor="rp-amount" error={shown("amount")}>
          <Input
            id="rp-amount"
            inputMode="decimal"
            type="number"
            min="0"
            step="0.01"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={Boolean(shown("amount")) || undefined}
          />
        </Field>
        <Field label="Method" htmlFor="rp-method" error={shown("method")}>
          <Select
            value={method}
            onValueChange={(v) => setMethod(v as PaymentMethodApi)}
          >
            <SelectTrigger id="rp-method" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METHODS.map((m) => (
                <SelectItem key={m} value={m}>
                  {humanize(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Towards" htmlFor="rp-plan">
          <Select value={planId} onValueChange={setPlanId}>
            <SelectTrigger id="rp-plan" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={GENERAL}>General</SelectItem>
              {plans.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  Plan from {formatDate(p.createdAt)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field label="Notes (optional)" htmlFor="rp-notes" error={shown("notes")}>
        <Textarea
          id="rp-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>

      {type === "refund" ? (
        <p className="text-xs text-contrast-medium">
          A refund adds to the balance due and can&apos;t be deleted once saved.
        </p>
      ) : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={record.isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant={type === "refund" ? "destructive" : "default"}
          disabled={record.isPending}
        >
          {record.isPending ? <Spinner className="text-white" /> : null}
          {type === "refund" ? "Record refund" : "Record payment"}
        </Button>
      </DialogFooter>
    </form>
  );
}

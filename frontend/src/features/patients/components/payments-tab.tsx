import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { DENTAL_EMPTY_MEDIA, DentalCostIcon } from "@/components/dental-icons";

import { RecordPaymentDialog } from "@/features/patients/components/record-payment-dialog";
import {
  TabError,
  TablePanel,
  TabLoading,
} from "@/features/patients/components/tab-states";
import {
  formatDate,
  formatMoney,
  humanize,
  shortId,
} from "@/features/patients/lib/format";
import { treatmentApi } from "@/features/treatment/api/treatment-api";

import { Button } from "@/components/ui/button";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/utils/cn";

const ALL = "all";

function Stat({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: number;
  emphasis?: boolean;
}) {
  return (
    <div className="group-panel flex min-w-0 flex-col gap-0.5 px-4 py-3 dark:bg-bg-light">
      <span
        className={cn(
          "truncate text-lg font-semibold tracking-tight tabular-nums sm:text-xl",
          emphasis && value > 0
            ? "text-warning-darker dark:text-warning"
            : "text-contrast-higher",
        )}
      >
        {formatMoney(value)}
      </span>
      <span className="truncate text-xs text-contrast-medium">{label}</span>
    </div>
  );
}

export function PaymentsTab({ patientId }: { patientId: string }) {
  const [recording, setRecording] = useState(false);
  const [planId, setPlanId] = useState(ALL);
  const scope = planId === ALL ? undefined : planId;

  const plans = useQuery({
    queryKey: ["patients", "plans", patientId],
    queryFn: () => treatmentApi.plans(patientId),
  });
  // Both the totals and the ledger follow the plan filter.
  const balance = useQuery({
    queryKey: ["patients", "balance", patientId, scope ?? ALL],
    queryFn: () => treatmentApi.balance(patientId, scope),
    placeholderData: keepPreviousData,
  });
  const payments = useQuery({
    queryKey: ["patients", "payments", patientId, scope ?? ALL],
    queryFn: () => treatmentApi.payments(patientId, scope),
    placeholderData: keepPreviousData,
  });

  if (balance.isPending || payments.isPending) {
    return <TabLoading label="Loading payments" />;
  }
  if (balance.isError || payments.isError) {
    return (
      <TabError
        title="Couldn't load payments"
        onRetry={() => {
          balance.refetch();
          payments.refetch();
        }}
      />
    );
  }

  const b = balance.data;
  const planList = plans.data ?? [];
  const planLabel = (id: string | null) => {
    const plan = planList.find((p) => p.id === id);
    return plan ? `Plan from ${formatDate(plan.createdAt)}` : "General";
  };
  // Newest first.
  const ledger = [...payments.data].sort((x, y) =>
    y.recordedAt.localeCompare(x.recordedAt),
  );

  return (
    <div className="flex w-full flex-col gap-4 pb-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Stat label="Charged" value={b.totalCharged} />
        <Stat label="Paid" value={b.totalPaid} />
        <Stat label="Refunded" value={b.totalRefunded} />
        <Stat label="Balance due" value={b.balanceDue} emphasis />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="px-1 text-sm font-semibold tracking-[-0.006em] text-contrast-higher">
          History
        </h2>
        <div className="flex items-center gap-2">
          {planList.length > 0 ? (
            <Select value={planId} onValueChange={setPlanId}>
              <SelectTrigger size="sm" aria-label="Filter by plan" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All payments</SelectItem>
                {planList.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    Plan from {formatDate(p.createdAt)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button size="sm" onClick={() => setRecording(true)}>
            <Plus />
            Record payment
          </Button>
        </div>
      </div>

      {ledger.length === 0 ? (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon" className={DENTAL_EMPTY_MEDIA}>
              <DentalCostIcon className="size-8" />
            </EmptyMedia>
            <EmptyTitle>No payments yet</EmptyTitle>
            <EmptyDescription>
              Payments and refunds for this patient will be listed here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <TablePanel>
          <Table className="min-w-160" containerClassName="overflow-visible">
            <TableHeader className="[&_tr]:border-b">
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Date</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Towards</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead className="pr-4 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ledger.map((p) => {
                const refund = p.type === "refund";
                return (
                  <TableRow key={p.id}>
                    <TableCell className="pl-4 text-sm text-contrast-higher">
                      {formatDate(p.recordedAt)}
                      {refund ? (
                        <span className="block text-xs text-warning-darker dark:text-warning">
                          Refund
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-contrast-medium">
                      {shortId(p.id)}
                    </TableCell>
                    <TableCell className="text-sm text-contrast-higher">
                      {humanize(p.method)}
                    </TableCell>
                    <TableCell className="text-sm text-contrast-medium">
                      {planLabel(p.treatmentPlanId)}
                    </TableCell>
                    <TableCell className="max-w-56 truncate text-sm text-contrast-medium">
                      {p.notes ?? "—"}
                    </TableCell>
                    <TableCell className="pr-4 text-right text-sm font-medium tabular-nums text-contrast-higher">
                      {refund ? "−" : "+"}
                      {formatMoney(p.amount)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TablePanel>
      )}

      <RecordPaymentDialog
        open={recording}
        onOpenChange={setRecording}
        patientId={patientId}
        plans={planList}
      />
    </div>
  );
}

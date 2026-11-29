import { useState } from "react";
import { DENTAL_EMPTY_MEDIA, DentalCrownIcon } from "@/components/dental-icons";

import { LabCaseSheet, LabStatus } from "@/features/labs/components/lab-case-sheet";
import { LabCaseMenu } from "@/features/labs/components/lab-status-menu";
import { usePatientLabCases } from "@/features/labs/hooks/use-labs";
import { isOpenCase } from "@/features/labs/lib/labs";
import {
  TabError,
  TablePanel,
  TabLoading,
} from "@/features/patients/components/tab-states";
import { formatDate, formatMoney } from "@/features/patients/lib/format";
import { InsetGroup } from "@/features/treatment/components/inset-group";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/utils/cn";

/**
 * The patient's lab work, newest first: what was ordered, where it is, and what it
 * costs them. Each status can be moved on from here; a row opens the whole case.
 */
export function LabsTab({ patientId }: { patientId: string }) {
  const cases = usePatientLabCases(patientId);
  const [open, setOpen] = useState<string | null>(null);

  if (cases.isPending) return <TabLoading label="Loading lab work" />;
  if (cases.isError) {
    return <TabError title="Couldn't load lab work" onRetry={() => cases.refetch()} />;
  }

  const list = cases.data;
  if (list.length === 0) {
    return (
      <Empty className="group-panel min-h-72 dark:bg-bg-light">
        <EmptyHeader>
          <EmptyMedia variant="icon" className={DENTAL_EMPTY_MEDIA}>
            <DentalCrownIcon className="size-8" />
          </EmptyMedia>
          <EmptyTitle>No lab work yet</EmptyTitle>
          <EmptyDescription>
            Lab items ordered from this patient&apos;s chart show up here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const inProgress = list.filter((c) => isOpenCase(c.status)).length;
  const back = list.filter((c) => c.status === "received").length;
  const charged = list
    .filter((c) => c.status !== "draft" && c.status !== "cancelled")
    .reduce((sum, c) => sum + Number(c.patientCharge), 0);

  return (
    <div className="flex w-full flex-col gap-4 pb-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="In progress" value={String(inProgress)} />
        <Stat label="Returned" value={String(back)} emphasis={back > 0} />
        <Stat label="Lab charges" value={formatMoney(charged)} />
      </div>

      {/* Phones: one card per case, everything on it readable without scrolling sideways. */}
      <InsetGroup className="sm:hidden">
        {list.map((c) => (
          <li key={c.id} className="relative">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setOpen(c.id)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(c.id)}
              className="flex w-full flex-col gap-1.5 px-3 py-3 text-left outline-none transition-[background-color] duration-100 ease-apple focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
            >
              <div className="flex items-baseline gap-3">
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{c.labItem?.name ?? "Lab item"}</p>
                <span className="text-sm font-medium tabular-nums">{formatMoney(c.patientCharge)}</span>
              </div>
              <p className="truncate text-xs text-contrast-medium">
                {[
                  c.caseNumber,
                  c.toothNumbers.length ? `Teeth ${c.toothNumbers.join(", ")}` : null,
                  c.lab?.name ?? "No lab yet",
                  c.expectedReturnDate ? `due ${formatDate(c.expectedReturnDate)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="flex items-center justify-between gap-2">
                <LabStatus status={c.status} />
                <LabCaseMenu c={c} onOpenCase={() => setOpen(c.id)} />
              </div>
            </div>
          </li>
        ))}
      </InsetGroup>

      <TablePanel className="hidden sm:block">
        <Table className="min-w-[40rem]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Case</TableHead>
              <TableHead>Item</TableHead>
              <TableHead className="hidden md:table-cell">Lab</TableHead>
              <TableHead>Due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Charge</TableHead>
              <TableHead className="w-14 pr-4">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((c) => {
              const overdue =
                c.expectedReturnDate &&
                !["received", "delivered", "cancelled"].includes(c.status) &&
                new Date(c.expectedReturnDate) < new Date();
              return (
                <TableRow
                  key={c.id}
                  onClick={() => setOpen(c.id)}
                  data-state={open === c.id ? "selected" : undefined}
                  className="cursor-pointer transition-[background-color] duration-100 ease-out active:bg-contrast-higher/[0.06]"
                >
                  <TableCell className="pl-4">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(c.id);
                      }}
                      className="rounded-sm text-left text-sm font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      {c.caseNumber}
                    </button>
                    <p className="text-xs text-contrast-medium">{formatDate(c.createdAt)}</p>
                  </TableCell>
                  <TableCell className="max-w-56">
                    <p className="truncate text-sm">{c.labItem?.name ?? "—"}</p>
                    <p className="truncate text-xs text-contrast-medium">
                      {c.toothNumbers.length ? `Teeth ${c.toothNumbers.join(", ")}` : " "}
                    </p>
                  </TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {c.lab?.name ?? <span className="text-contrast-medium">Not assigned</span>}
                  </TableCell>
                  <TableCell
                    className={cn("text-sm tabular-nums", overdue ? "text-error" : "text-contrast-medium")}
                  >
                    {c.expectedReturnDate ? formatDate(c.expectedReturnDate) : "—"}
                  </TableCell>
                  <TableCell>
                    <LabStatus status={c.status} />
                  </TableCell>
                  <TableCell className="text-right text-sm font-medium tabular-nums">
                    {formatMoney(c.patientCharge)}
                  </TableCell>
                  <TableCell className="pr-2 text-right">
                    <LabCaseMenu c={c} onOpenCase={() => setOpen(c.id)} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TablePanel>

      <LabCaseSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Stat({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className="group-panel flex min-w-0 flex-col gap-0.5 px-4 py-3 dark:bg-bg-light">
      <span
        className={cn(
          "truncate text-base font-semibold tracking-tight tabular-nums sm:text-xl",
          emphasis ? "text-primary" : "text-contrast-higher",
        )}
      >
        {value}
      </span>
      <span className="truncate text-xs text-contrast-medium">{label}</span>
    </div>
  );
}

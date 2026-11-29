import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";

import { DENTAL_EMPTY_MEDIA, ToothDrillIcon } from "@/components/dental-icons";

import {
  TabError,
  TablePanel,
  TabLoading,
} from "@/features/patients/components/tab-states";
import { ToothHistorySheet } from "@/features/patients/components/tooth-history-sheet";
import { formatDate, formatMoney } from "@/features/patients/lib/format";
import {
  treatmentApi,
  type ApiPlan,
  type PlanItemStatus,
  type PlanStatus,
} from "@/features/treatment/api/treatment-api";
import { useCatalogNames } from "@/features/treatment/hooks/use-plan";
import { coverageLabel } from "@/features/treatment/lib/scope";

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

const PLAN_STATUS: Record<PlanStatus, { label: string; className: string }> = {
  proposed: { label: "Proposed", className: "text-contrast-medium" },
  active: { label: "Active", className: "text-primary" },
  completed: {
    label: "Completed",
    className: "text-success-dark dark:text-success",
  },
  cancelled: { label: "Cancelled", className: "text-contrast-medium" },
};

const ITEM_STATUS: Record<
  PlanItemStatus,
  { label: string; className: string }
> = {
  proposed: {
    label: "Proposed",
    className: "bg-contrast-higher/6 text-contrast-medium",
  },
  accepted: { label: "Accepted", className: "bg-primary/12 text-primary" },
  in_progress: {
    label: "In progress",
    className: "bg-warning/15 text-warning-darker dark:text-warning",
  },
  completed: {
    label: "Completed",
    className: "bg-success/15 text-success-dark dark:text-success",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-contrast-higher/6 text-contrast-medium line-through",
  },
};

const FILTERS: { value: "all" | PlanStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "proposed", label: "Proposed" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

// The items are loaded only when a plan is opened (GET /treatment-plans/{id}).
function PlanItems({
  planId,
  onTooth,
}: {
  planId: string;
  onTooth: (tooth: string) => void;
}) {
  const { names } = useCatalogNames();
  const plan = useQuery({
    queryKey: ["patients", "plan", planId],
    queryFn: () => treatmentApi.plan(planId),
  });

  if (plan.isPending) {
    return (
      <div className="py-8">
        <TabLoading label="Loading plan" />
      </div>
    );
  }
  if (plan.isError) {
    return (
      <TabError
        title="Couldn't load this plan"
        onRetry={() => plan.refetch()}
      />
    );
  }

  const items = [...plan.data.items].sort(
    (a, b) => a.phase - b.phase || a.priority - b.priority,
  );
  if (items.length === 0) {
    return (
      <p className="px-4 py-6 text-center text-sm text-contrast-medium">
        No procedures in this plan yet.
      </p>
    );
  }

  return (
    <TablePanel>
      <Table className="min-w-160" containerClassName="overflow-visible">
        <TableHeader className="[&_tr]:border-b">
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Procedure</TableHead>
            <TableHead>Tooth</TableHead>
            <TableHead>Visit</TableHead>
            <TableHead>Priority</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="pr-4 text-right">Price</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const status = ITEM_STATUS[item.status];
            const surfaces = item.surfaces.filter((s) => s !== "whole");
            const name =
              item.customProcedureLabel ||
              (item.procedureId
                ? names.procedures.get(item.procedureId)
                : "") ||
              "Procedure";
            return (
              <TableRow key={item.id}>
                <TableCell className="pl-4 whitespace-normal">
                  <p className="text-sm font-medium text-contrast-higher">
                    {name}
                  </p>
                  {item.notes ? (
                    <p className="text-xs text-contrast-medium">{item.notes}</p>
                  ) : null}
                  {item.priceOverrideReason ? (
                    <p className="text-xs text-contrast-medium">
                      Price changed: {item.priceOverrideReason}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  {item.toothNumber ? (
                    <button
                      type="button"
                      onClick={() => onTooth(item.toothNumber as string)}
                      title="View tooth history"
                      className="rounded-md px-1.5 py-0.5 text-sm font-medium tabular-nums text-primary outline-none transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/50 active:bg-primary/15"
                    >
                      {item.toothNumber}
                    </button>
                  ) : (
                    // One charge for a group, quadrant, arch or the whole mouth.
                    <span className="block px-1.5 text-sm text-contrast-medium">
                      {coverageLabel({
                        scope: item.scope,
                        region: item.region,
                        coveredTeeth: (item.coveredTeeth ?? []).map(Number),
                      }) || "—"}
                    </span>
                  )}
                  {surfaces.length ? (
                    <span className="block px-1.5 text-xs text-contrast-medium">
                      {surfaces.join(", ")}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-sm tabular-nums text-contrast-medium">
                  {item.phase}
                </TableCell>
                <TableCell className="text-sm tabular-nums text-contrast-medium">
                  {item.priority}
                </TableCell>
                <TableCell>
                  <span
                    className={cn(
                      "rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                      status.className,
                    )}
                  >
                    {status.label}
                  </span>
                </TableCell>
                <TableCell className="pr-4 text-right text-sm tabular-nums text-contrast-higher">
                  {formatMoney(item.agreedPrice)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

function PlanCard({
  plan,
  open,
  onToggle,
  onTooth,
}: {
  plan: ApiPlan;
  open: boolean;
  onToggle: () => void;
  onTooth: (tooth: string) => void;
}) {
  const status = PLAN_STATUS[plan.status];
  return (
    <section className="group-panel overflow-hidden dark:bg-bg-light">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors duration-100 hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.06]"
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-contrast-higher">
            Plan from {formatDate(plan.createdAt)}
          </p>
          <p className="truncate text-xs text-contrast-medium">
            <span className={cn("font-medium", status.className)}>
              {status.label}
            </span>
            {plan.estimatedVisits
              ? ` · ${plan.estimatedVisits} ${plan.estimatedVisits === 1 ? "visit" : "visits"} estimated`
              : ""}
            {plan.notes ? ` · ${plan.notes}` : ""}
          </p>
        </div>
        <ChevronRight
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-contrast-low transition-transform duration-300 ease-apple motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
      </button>
      {open ? (
        <div className="animate-in fade-in-0 slide-in-from-top-1 border-t border-border duration-200 motion-reduce:animate-none">
          <PlanItems planId={plan.id} onTooth={onTooth} />
        </div>
      ) : null}
    </section>
  );
}

export function TreatmentTab({ patientId }: { patientId: string }) {
  const [filter, setFilter] = useState<"all" | PlanStatus>("all");
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [tooth, setTooth] = useState<string | null>(null);

  const plans = useQuery({
    queryKey: ["patients", "plans", patientId],
    queryFn: () => treatmentApi.plans(patientId),
  });

  if (plans.isPending) return <TabLoading label="Loading treatments" />;
  if (plans.isError) {
    return (
      <TabError
        title="Couldn't load treatments"
        onRetry={() => plans.refetch()}
      />
    );
  }

  const all = [...plans.data].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  if (all.length === 0) {
    return (
      <Empty className="py-16">
        <EmptyHeader>
          <EmptyMedia variant="icon" className={DENTAL_EMPTY_MEDIA}>
            <ToothDrillIcon className="size-8" />
          </EmptyMedia>
          <EmptyTitle>No treatment yet</EmptyTitle>
          <EmptyDescription>
            Treatment plans appear here once one is created for this patient.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const visible =
    filter === "all" ? all : all.filter((p) => p.status === filter);
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="flex w-full flex-col gap-3 pb-4">
      <div
        role="group"
        aria-label="Filter plans by status"
        className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5"
      >
        {FILTERS.map((f) => {
          const count =
            f.value === "all"
              ? all.length
              : all.filter((p) => p.status === f.value).length;
          const active = filter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.value)}
              className={cn(
                "h-8 shrink-0 rounded-full px-3 text-sm font-medium outline-none transition-[color,background-color,transform] duration-150 ease-apple active:scale-95 focus-visible:ring-2 focus-visible:ring-primary/50",
                active
                  ? "bg-primary text-bg"
                  : "bg-primary/6 text-contrast-medium hover:text-contrast-higher",
              )}
            >
              {f.label}
              <span className="ml-1.5 tabular-nums opacity-60">{count}</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="group-panel px-4 py-10 text-center text-sm text-contrast-medium dark:bg-bg-light">
          No {filter} plans.
        </p>
      ) : (
        visible.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            open={openIds.has(plan.id)}
            onToggle={() => toggle(plan.id)}
            onTooth={setTooth}
          />
        ))
      )}

      <ToothHistorySheet
        patientId={patientId}
        tooth={tooth}
        onClose={() => setTooth(null)}
      />
    </div>
  );
}

import { ChevronLeft, ChevronRight, FlaskConical } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { Page } from "@/features/dashboard/components/page";
import { formatDate, formatMoney } from "@/features/patients/lib/format";
import type { LabCaseFilters, LabCaseStatus } from "@/features/labs/api/labs-api";
import { LabCatalog, LabDirectory } from "@/features/labs/components/lab-admin";
import { LabCaseSheet, LabStatus } from "@/features/labs/components/lab-case-sheet";
import { LabCaseMenu } from "@/features/labs/components/lab-status-menu";
import { useLabCases, useLabViewer } from "@/features/labs/hooks/use-labs";
import { STATUS_META } from "@/features/labs/lib/labs";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/utils/cn";

type Tab = "cases" | "catalog" | "labs";

/**
 * Where the Catalog and Labs tabs scroll. Grouped lists draw their border just outside
 * themselves, so a pixel of room (a little more below, for the shadow) keeps it inside the
 * clip; the negative margin keeps the lists lined up with the rest of the page.
 */
const TAB_SCROLL = "-mx-px min-h-0 flex-1 overflow-y-auto px-px pt-px pb-4";

/** The filters over the case list; the admin-only ones are the admin's work queues. */
const FILTERS: { value: string; label: string; admin?: boolean; filters: LabCaseFilters }[] = [
  { value: "all", label: "All", filters: {} },
  { value: "unassigned", label: "Needs a lab", admin: true, filters: { unassigned: true } },
  ...(["draft", "ordered", "sent_to_lab", "in_progress", "ready", "received", "delivered", "cancelled"] as const).map(
    (status: LabCaseStatus) => ({ value: status, label: STATUS_META[status].label, filters: { status } }),
  ),
  { value: "below_cost", label: "Below cost", admin: true, filters: { belowCost: true } },
];

// The header and the body are separate tables so only the body scrolls; both share these widths.
const columns = (
  <colgroup>
    <col className="w-32" />
    <col />
    <col className="w-[28%]" />
    <col className="hidden w-36 lg:table-column" />
    <col className="hidden w-28 md:table-column" />
    <col className="w-32" />
    <col className="w-28" />
    <col className="w-14" />
  </colgroup>
);

function StateRow({ children }: { children: React.ReactNode }) {
  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={8} className="h-72 whitespace-normal">
        <div className="sticky left-0 flex w-[100cqw] flex-col items-center justify-center gap-2 text-center">
          {children}
        </div>
      </TableCell>
    </TableRow>
  );
}

const person = (p?: { firstName: string; lastName: string }) =>
  p ? `${p.firstName} ${p.lastName}`.trim() : "—";

/**
 * Lab work across the clinic: every case with where it's got to, and for the Org
 * Admin the catalog of items and the labs they're sent to. A dentist sees their own cases.
 */
export default function LabsPage() {
  const viewer = useLabViewer();
  // Tab, filter, page and the open case live in the URL, so a reload or a link keeps them.
  const [params, setParams] = useSearchParams();
  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );
  const requested = (params.get("tab") as Tab | null) ?? "cases";
  const tab: Tab = viewer.isAdmin ? requested : "cases";

  return (
    <Page
      fill
      title="Labs"
      description={
        viewer.isAdmin
          ? "Lab work for every patient, the items doctors order, and the labs that make them."
          : "Your patients' lab work and where each case has got to."
      }
      actions={
        viewer.isAdmin ? (
          <Tabs value={tab} onValueChange={(v) => set({ tab: v === "cases" ? null : v, case: null })} className="gap-0">
            <TabsList aria-label="Labs section" className="h-9">
              <TabsTrigger value="cases">Cases</TabsTrigger>
              <TabsTrigger value="catalog">Catalog</TabsTrigger>
              <TabsTrigger value="labs">Labs</TabsTrigger>
            </TabsList>
          </Tabs>
        ) : null
      }
    >
      {tab === "catalog" ? (
        <div className={TAB_SCROLL}>
          <LabCatalog />
        </div>
      ) : tab === "labs" ? (
        <div className={TAB_SCROLL}>
          <LabDirectory />
        </div>
      ) : (
        <Cases params={params} set={set} isAdmin={viewer.isAdmin} />
      )}
    </Page>
  );
}

function Cases({
  params,
  set,
  isAdmin,
}: {
  params: URLSearchParams;
  set: (patch: Record<string, string | null>) => void;
  isAdmin: boolean;
}) {
  const filters = FILTERS.filter((f) => !f.admin || isAdmin);
  const filter = filters.find((f) => f.value === params.get("status")) ?? filters[0];
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const open = params.get("case");
  const cases = useLabCases({ ...filter.filters, page });
  const rows = cases.data?.data ?? [];
  const meta = cases.data?.meta;

  return (
    <>
      {/* Filters as a row of choices that scrolls sideways on a narrow screen. */}
      <div
        role="radiogroup"
        aria-label="Show"
        className="-mx-1 flex shrink-0 gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]"
      >
        {filters.map((f) => {
          const on = f.value === filter.value;
          return (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => set({ status: f.value === "all" ? null : f.value, page: null })}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap outline-none",
                "transition-[background-color,color,transform] duration-150 ease-apple active:scale-[0.95]",
                "focus-visible:ring-2 focus-visible:ring-primary/50",
                on
                  ? "bg-contrast-higher text-bg"
                  : "bg-contrast-higher/[0.06] text-contrast-high hover:bg-contrast-higher/[0.09]",
              )}
            >
              {f.filters.status ? (
                <span
                  aria-hidden
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: STATUS_META[f.filters.status].color }}
                />
              ) : null}
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="group-panel min-h-80 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain @container dark:bg-bg-light">
        <div className="flex h-full min-w-[40rem] flex-col md:min-w-192">
          <div className="shrink-0 overflow-y-hidden shadow-[inset_0_-0.0625rem_0_var(--color-border)]">
            <Table className="table-fixed" containerClassName="overflow-visible">
              {columns}
              <TableHeader className="[&_tr]:border-0">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Case</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead className="hidden lg:table-cell">Dentist · Lab</TableHead>
                  <TableHead className="hidden md:table-cell">Due</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Charge</TableHead>
                  <TableHead className="pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
            </Table>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
            <Table className="table-fixed" containerClassName="overflow-visible">
              {columns}
              <TableBody>
                {cases.isPending ? (
                  <StateRow>
                    <ActivityIndicator className="size-6" label="Loading lab cases" />
                    <p className="text-sm text-contrast-medium">Loading lab cases…</p>
                  </StateRow>
                ) : cases.isError ? (
                  <StateRow>
                    <p className="text-sm font-semibold text-contrast-higher">Couldn&apos;t load lab cases</p>
                    <p className="text-sm text-contrast-medium">Check your connection and try again.</p>
                    <Button variant="outline" size="sm" onClick={() => cases.refetch()}>
                      Retry
                    </Button>
                  </StateRow>
                ) : rows.length === 0 ? (
                  <StateRow>
                    <div className="grid size-12 place-items-center rounded-xl bg-contrast-higher/6 text-contrast-medium">
                      <FlaskConical className="size-6" strokeWidth={1.6} />
                    </div>
                    <p className="text-lead font-semibold tracking-[-0.011em] text-contrast-higher">
                      {filter.value === "all" ? "No lab work yet" : `Nothing under “${filter.label}”`}
                    </p>
                    <p className="text-sm text-contrast-medium">
                      {filter.value === "all"
                        ? "Lab orders are added when a visit is completed."
                        : "Try another filter."}
                    </p>
                  </StateRow>
                ) : (
                  rows.map((c) => {
                    const overdue =
                      c.expectedReturnDate &&
                      !["received", "delivered", "cancelled"].includes(c.status) &&
                      new Date(c.expectedReturnDate) < new Date();
                    return (
                      <TableRow
                        key={c.id}
                        onClick={() => set({ case: c.id })}
                        data-state={open === c.id ? "selected" : undefined}
                        className="cursor-pointer transition-[background-color] duration-100 ease-out active:bg-contrast-higher/[0.06]"
                      >
                        <TableCell className="pl-4">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              set({ case: c.id });
                            }}
                            className="rounded-sm text-left text-sm font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                          >
                            {c.caseNumber}
                          </button>
                          <p className="text-xs text-contrast-medium">{formatDate(c.createdAt)}</p>
                        </TableCell>
                        <TableCell className="truncate text-sm">{person(c.patient)}</TableCell>
                        <TableCell>
                          <p className="truncate text-sm">{c.labItem?.name ?? "—"}</p>
                          <p className="truncate text-xs text-contrast-medium">
                            {[c.toothNumbers.join(", "), c.priority !== "normal" ? STATUS_PRIORITY[c.priority] : null]
                              .filter(Boolean)
                              .join(" · ") || " "}
                          </p>
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          <p className="truncate text-sm">{person(c.doctor)}</p>
                          <p className="truncate text-xs text-contrast-medium">{c.lab?.name ?? "No lab yet"}</p>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "hidden text-sm tabular-nums md:table-cell",
                            overdue ? "text-error" : "text-contrast-medium",
                          )}
                        >
                          {c.expectedReturnDate ? formatDate(c.expectedReturnDate) : "—"}
                        </TableCell>
                        <TableCell>
                          <LabStatus status={c.status} />
                        </TableCell>
                        <TableCell className="text-right text-sm font-medium tabular-nums">
                          {formatMoney(c.patientCharge)}
                          {c.isBelowCost ? (
                            <p className="text-xs font-normal text-error">Below cost</p>
                          ) : null}
                        </TableCell>
                        <TableCell className="pr-2 text-right">
                          <LabCaseMenu c={c} onOpenCase={() => set({ case: c.id })} />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {meta && meta.totalPages > 1 ? (
            <nav
              aria-label="Lab case pages"
              className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 shadow-[inset_0_0.0625rem_0_var(--color-border)]"
            >
              <p className="text-xs tabular-nums text-contrast-medium">
                Page {meta.page} of {meta.totalPages}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={meta.page <= 1 || cases.isFetching}
                  onClick={() => set({ page: meta.page - 1 > 1 ? String(meta.page - 1) : null })}
                >
                  <ChevronLeft />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={meta.page >= meta.totalPages || cases.isFetching}
                  onClick={() => set({ page: String(meta.page + 1) })}
                >
                  Next
                  <ChevronRight />
                </Button>
              </div>
            </nav>
          ) : null}
        </div>
      </div>

      <LabCaseSheet id={open} onClose={() => set({ case: null })} />
    </>
  );
}

const STATUS_PRIORITY = { urgent: "Urgent", same_day: "Same day" } as const;

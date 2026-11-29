import { useState } from "react";
import { ChevronRight } from "lucide-react";

import { formatDate } from "@/features/patients/lib/format";
import {
  GroupCaption,
  InsetGroup,
  LoadingState,
} from "@/features/treatment/components/inset-group";
import { usePreviousVisits, useVisitRecords } from "@/features/treatment/hooks/use-plan";
import { VitalsRow } from "@/features/treatment/components/visit-vitals";
import { readingsOf } from "@/features/treatment/lib/intake";
import { toothLabel } from "@/features/treatment/lib/dentition";
import { colorOf } from "@/features/treatment/lib/marks";
import { byNumber, coverageLabel } from "@/features/treatment/lib/scope";
import type { PlanItem } from "@/features/treatment/lib/types";
import type { Encounter } from "@/features/treatment/api/treatment-api";

import { cn } from "@/utils/cn";

/** How many visits show before the rest fold away. */
const VISIT_LIMIT = 5;

/** The badge for work on no single tooth: "UL", "Upper", "All", or the teeth. */
const regionBadge = (item: PlanItem) => {
  switch (item.scope) {
    case "quadrant":
      return item.region ?? "Quad";
    case "arch":
      return item.region === "lower" ? "Lower" : "Upper";
    case "teeth":
      return byNumber(item.coveredTeeth ?? []).map(toothLabel).join(", ");
    default:
      return "All";
  }
};

type Row = { key: string; tooth: number | null; badge: string; items: PlanItem[] };

/**
 * Items by tooth, lowest number first. Work on a group, quadrant, arch or the mouth comes
 * first, one row for each thing it covers, labelled by it ("UL", "Upper", "All").
 */
const byTooth = (items: PlanItem[]): Row[] => {
  const regions = new Map<string, Row>();
  const teeth = new Map<number, Row>();
  for (const item of items) {
    if (item.tooth === null) {
      const badge = regionBadge(item);
      const key = `${item.scope ?? "mouth"}:${badge}`;
      const row = regions.get(key) ?? { key, tooth: null, badge, items: [] };
      row.items.push(item);
      regions.set(key, row);
    } else {
      const row =
        teeth.get(item.tooth) ??
        { key: String(item.tooth), tooth: item.tooth, badge: toothLabel(item.tooth), items: [] };
      row.items.push(item);
      teeth.set(item.tooth, row);
    }
  }
  return [...regions.values(), ...[...teeth.values()].sort((a, b) => a.tooth! - b.tooth!)];
};

/**
 * One tooth's records as a row: its number, what was recorded, a dot per record in
 * its colour. Tapping opens the tooth. Region work has no tooth, so it doesn't open.
 */
export function ToothRow({
  tooth,
  badge,
  items,
  onSelectTooth,
}: {
  tooth: number | null;
  /** What the row is for, when it's not one tooth: "UL", "Upper", "All". */
  badge?: string;
  items: PlanItem[];
  onSelectTooth: (tooth: number) => void;
}) {
  const content = (
    <>
      <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-lg bg-contrast-higher/[0.07] px-1.5 text-xs font-semibold tabular-nums">
        {tooth === null ? (badge ?? "All") : toothLabel(tooth)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">
          {items
            .map((i) => {
              if (tooth !== null) return i.label;
              const where = i.note ?? coverageLabel(i);
              return where ? `${i.label} · ${where}` : i.label;
            })
            .join(", ")}
        </span>
        <span className="mt-1 flex gap-1">
          {items.map((i) => (
            <span
              key={i.id}
              aria-hidden
              className="size-1.5 rounded-full"
              style={{ backgroundColor: colorOf(i) }}
            />
          ))}
        </span>
      </span>
    </>
  );
  return (
    <li className="relative">
      {tooth === null ? (
        <div className="flex w-full items-center gap-3 px-3 py-2.5">{content}</div>
      ) : (
        <button
          type="button"
          onClick={() => onSelectTooth(tooth)}
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
        >
          {content}
          <span aria-hidden className="text-contrast-low">
            ›
          </span>
        </button>
      )}
    </li>
  );
}

/**
 * The patient's earlier visits, newest first, one card per visit headed by its date.
 * The latest is open; the rest open on a tap, which is when their findings and
 * diagnoses are fetched.
 */
export function PreviousVisits({
  patientId,
  encounterId,
  onSelectTooth,
}: {
  patientId: string;
  encounterId: string;
  onSelectTooth: (tooth: number) => void;
}) {
  const { visits, isLoading } = usePreviousVisits(patientId, encounterId);
  const [all, setAll] = useState(false);
  const shown = all ? visits : visits.slice(0, VISIT_LIMIT);

  return (
    <section aria-label="Previous visits">
      <GroupCaption
        trailing={
          visits.length ? (
            <span className="rounded-full bg-contrast-higher/[0.07] px-1.5 text-2xs font-medium tabular-nums text-contrast-medium">
              {visits.length}
            </span>
          ) : null
        }
      >
        Previous visits
      </GroupCaption>
      {isLoading ? (
        <LoadingState label="Loading visits" />
      ) : visits.length === 0 ? (
        <p className="px-3 text-sm text-contrast-medium">This is the patient's first visit.</p>
      ) : (
        <div className="space-y-2">
          {shown.map((v, index) => (
            <VisitCard
              key={v.encounter.id}
              encounter={v.encounter}
              work={v.work}
              defaultOpen={index === 0}
              onSelectTooth={onSelectTooth}
            />
          ))}
          {visits.length > VISIT_LIMIT ? (
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              className="w-full rounded-lg px-3 py-2 text-left text-sm text-primary outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:ring-2 focus-visible:ring-primary/50 active:bg-contrast-higher/[0.07]"
            >
              {all ? "Show fewer visits" : `Show ${visits.length - VISIT_LIMIT} earlier visits`}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function VisitCard({
  encounter,
  work,
  defaultOpen,
  onSelectTooth,
}: {
  encounter: Encounter;
  work: PlanItem[];
  defaultOpen: boolean;
  onSelectTooth: (tooth: number) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const records = useVisitRecords(encounter.id, open);
  const done = work.filter((i) => i.status === "done").length;
  const planned = work.length - done;
  const summary = [
    encounter.chiefComplaint,
    done ? `${done} done` : null,
    planned ? `${planned} planned` : null,
    work.length === 0 ? "No treatment" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const rows = byTooth([...records.items, ...work]);
  const hasVitals = readingsOf(encounter).length > 0;

  return (
    <InsetGroup aria-label={`Visit on ${formatDate(encounter.startedAt)}`}>
      <li className="relative">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-[background-color] duration-100 ease-apple hover:bg-contrast-higher/[0.03] focus-visible:bg-contrast-higher/[0.05] active:bg-contrast-higher/[0.07]"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold tabular-nums">
              {formatDate(encounter.startedAt)}
            </span>
            <span className="block truncate text-xs text-contrast-medium">{summary}</span>
          </span>
          <ChevronRight
            aria-hidden
            className={cn(
              "size-4 shrink-0 text-contrast-low transition-transform duration-200 ease-apple",
              open && "rotate-90",
            )}
          />
        </button>
      </li>
      {open ? <VitalsRow vitals={encounter} /> : null}
      {open ? (
        records.isLoading ? (
          <li className="relative">
            <LoadingState label="Loading records" className="py-4" />
          </li>
        ) : rows.length === 0 ? (
          hasVitals ? null : (
            <li className="relative px-3 py-2.5 text-sm text-contrast-medium">
              Nothing was charted at this visit.
            </li>
          )
        ) : (
          rows.map((row) => (
            <ToothRow
              key={row.key}
              tooth={row.tooth}
              badge={row.badge}
              items={row.items}
              onSelectTooth={onSelectTooth}
            />
          ))
        )
      ) : null}
    </InsetGroup>
  );
}

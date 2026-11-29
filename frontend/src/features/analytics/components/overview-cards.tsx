import { format, formatDistanceToNowStrict } from "date-fns";
import { motion } from "framer-motion";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { DentalCrownIcon, ToothDrillIcon } from "@/components/dental-icons";
import type { PatientRef } from "@/features/analytics/api/analytics-api";
import { Card } from "@/features/analytics/components/overview-kit";
import { EmptyNote } from "@/features/analytics/components/widgets";
import { fullName, num, patientName, rupees } from "@/features/analytics/lib/format";
import { ROW } from "@/features/analytics/lib/overview";
import type { LabCaseStatus } from "@/features/labs/api/labs-api";
import { STATUS_META as LAB_STATUS } from "@/features/labs/lib/labs";
import { parseDate } from "@/lib/time";
import { cn } from "@/utils/cn";

// The two follow-up cards both overviews end with: treatment plans waiting on a
// patient, and lab cases sorted into queues. The clinic sees everyone's; a doctor
// sees their own, without the lab's name or any cost.

/** A label/value pair pinned to the bottom of a card. */
function Footer({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border pt-3">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="truncate text-xs text-contrast-medium">{item.label}</dt>
          <dd className="truncate text-sm font-semibold tabular-nums text-contrast-higher">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Headline({ value, caption }: { value: string; caption: string }) {
  return (
    <div className="mb-3">
      <p className="text-lg leading-none font-semibold tracking-tight tabular-nums text-contrast-higher">{value}</p>
      <p className="mt-1 truncate text-xs text-contrast-medium">{caption}</p>
    </div>
  );
}

type WaitingPlan = {
  id: string;
  createdAt: string;
  value: number;
  patient: PatientRef;
  createdBy?: { firstName: string; lastName: string };
};

export function PlansCard({
  base,
  title,
  waiting,
  activePlans,
  inProgress,
  action,
  empty,
}: {
  base: string;
  title: string;
  waiting: { count: number; value: number; oldest: WaitingPlan[] };
  activePlans: number;
  inProgress: number;
  action?: { to: string; label: string };
  empty: string;
}) {
  const navigate = useNavigate();
  return (
    <Card title={title} description="Waiting on the patient's yes" icon={ToothDrillIcon} detailed action={action} className="h-full">
      <Headline
        value={rupees(waiting.value)}
        caption={`${num(waiting.count)} ${waiting.count === 1 ? "plan" : "plans"} awaiting acceptance`}
      />
      {waiting.oldest.length === 0 ? (
        <EmptyNote className="mb-3 py-4">{empty}</EmptyNote>
      ) : (
        <ul className="-mx-2 mb-3 flex flex-col">
          {waiting.oldest.slice(0, 3).map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => navigate(`${base}/patients/${p.patient.id}`)} className={ROW}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-contrast-higher">{patientName(p.patient)}</span>
                  <span className="block truncate text-xs text-contrast-medium">
                    Proposed {formatDistanceToNowStrict(new Date(p.createdAt), { addSuffix: true })}
                    {p.createdBy ? ` by ${fullName(p.createdBy)}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-medium tabular-nums text-contrast-higher">{rupees(p.value)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Footer
        items={[
          { label: "Active plans", value: num(activePlans) },
          { label: "Visits in progress", value: num(inProgress) },
        ]}
      />
    </Card>
  );
}

export type LabQueueCase = {
  id: string;
  status: string;
  priority: string;
  expectedReturnDate: string | null;
  patient: PatientRef;
  /** What was ordered, and where it went or which teeth. */
  line: string;
};

export type LabQueue = {
  key: string;
  label: string;
  count: number;
  cases: LabQueueCase[];
  /** The Labs page, filtered to this queue where it can be. */
  to: string;
  alarm?: boolean;
};

export function LabCard({
  base,
  title,
  description,
  total,
  urgent,
  queues,
}: {
  base: string;
  title: string;
  description: string;
  total: { value: number; caption: string };
  urgent: number;
  queues: LabQueue[];
}) {
  const navigate = useNavigate();
  const firstBusy = queues.find((q) => q.count > 0)?.key ?? queues[0].key;
  const [picked, setPicked] = useState<string | null>(null);
  const queue = queues.find((q) => q.key === (picked ?? firstBusy)) ?? queues[0];
  const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));

  return (
    <Card
      title={title}
      description={description}
      icon={DentalCrownIcon}
      detailed
      action={{ to: queue.to, label: "Cases" }}
      className="h-full"
    >
      <Headline
        value={num(total.value)}
        caption={urgent ? `${total.caption} · ${urgent} urgent` : total.caption}
      />

      {/* A segmented control: each queue with its count, the picked one raised. */}
      <div className="grid grid-cols-4 gap-1 rounded-lg bg-contrast-higher/[0.045] p-0.5" role="tablist" aria-label="Lab case queues">
        {queues.map((q) => {
          const selected = q.key === queue.key;
          return (
            <button
              key={q.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setPicked(q.key)}
              className="relative flex min-w-0 flex-col items-center rounded-md px-1 py-1 outline-none transition-transform duration-100 active:scale-[0.96] focus-visible:shadow-[0_0_0_0.125rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.45)]"
            >
              {selected ? (
                <motion.span
                  layoutId={`lab-queue-${base}`}
                  className="absolute inset-0 rounded-md bg-bg-light shadow-[0_0_0_0.0625rem_var(--color-border),0_0.0625rem_0.125rem_hsl(0_0%_0%/0.08)] dark:bg-contrast-higher/[0.14] dark:shadow-none"
                  transition={{ type: "spring", bounce: 0, duration: 0.35 }}
                />
              ) : null}
              <span
                className={cn(
                  "relative text-sm leading-tight font-semibold tabular-nums",
                  q.count === 0
                    ? "text-contrast-low"
                    : q.alarm
                      ? "text-error-dark dark:text-error-light"
                      : "text-contrast-higher",
                )}
              >
                {q.count}
              </span>
              <span className="relative w-full truncate text-center text-2xs text-contrast-medium">{q.label}</span>
            </button>
          );
        })}
      </div>

      {queue.cases.length === 0 ? (
        <EmptyNote className="my-auto py-4">Nothing in this queue.</EmptyNote>
      ) : (
        <ul className="-mx-2 mt-2 flex flex-col">
          {queue.cases.slice(0, 3).map((c) => {
            const due = parseDate(c.expectedReturnDate ?? undefined);
            const late = due ? due < startOfToday : false;
            const status = LAB_STATUS[c.status as LabCaseStatus];
            return (
              <li key={c.id}>
                <button type="button" onClick={() => navigate(`${base}/labs?case=${c.id}`)} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm text-contrast-higher">{patientName(c.patient)}</span>
                      {c.priority !== "normal" ? (
                        <span className="shrink-0 rounded-full bg-error/10 px-2 text-2xs font-semibold text-error-dark dark:text-error-light">
                          {c.priority === "same_day" ? "Same day" : "Urgent"}
                        </span>
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-contrast-medium">{c.line}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    {status ? (
                      <span className="flex items-center gap-1.5 text-xs text-contrast-medium">
                        <span className="size-1.5 rounded-full" style={{ backgroundColor: status.color }} aria-hidden />
                        {status.label}
                      </span>
                    ) : null}
                    {due ? (
                      <span
                        className={cn(
                          "text-xs tabular-nums",
                          late ? "font-medium text-error-dark dark:text-error-light" : "text-contrast-medium",
                        )}
                      >
                        {late ? `${formatDistanceToNowStrict(due)} late` : `Due ${format(due, "d MMM")}`}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {queue.count > Math.min(3, queue.cases.length) && queue.cases.length > 0 ? (
        <p className="mt-auto px-1 pt-2 text-xs text-contrast-medium">
          and {queue.count - Math.min(3, queue.cases.length)} more {queue.label.toLowerCase()}
        </p>
      ) : null}
    </Card>
  );
}

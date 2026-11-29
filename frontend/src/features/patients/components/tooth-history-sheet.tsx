import { useQuery } from "@tanstack/react-query";

import { TabError, TabLoading } from "@/features/patients/components/tab-states";
import { formatDate, humanize } from "@/features/patients/lib/format";
import {
  treatmentApi,
  type ToothHistoryEntry,
} from "@/features/treatment/api/treatment-api";
import { useCatalogNames } from "@/features/treatment/hooks/use-plan";
import type { NameLookup } from "@/features/treatment/lib/visit";
import { coverageLabel } from "@/features/treatment/lib/scope";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

const KIND_LABEL: Record<ToothHistoryEntry["kind"], string> = {
  finding: "Finding",
  diagnosis: "Diagnosis",
  chart_entry: "Chart",
  treatment_plan_item: "Treatment",
};

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** One line describing what a history entry recorded, from the fields each kind carries. */
function summary(entry: ToothHistoryEntry, names: NameLookup) {
  const d = entry.detail;
  switch (entry.kind) {
    case "finding":
      return { title: str(d.finding) ?? "Finding", note: null };
    case "diagnosis":
      return {
        title:
          str(d.customDiagnosis) ??
          (str(d.diagnosisId) ? names.diagnoses.get(d.diagnosisId as string) : null) ??
          "Diagnosis",
        note: str(d.notes),
      };
    case "chart_entry":
      return {
        title: humanize(str(d.condition) ?? "Chart entry"),
        note: str(d.status) ? humanize(d.status as string) : null,
      };
    case "treatment_plan_item": {
      // Work charged once for a group, quadrant, arch or the mouth also lists this tooth.
      const region =
        str(d.scope) && d.scope !== "tooth"
          ? coverageLabel({
              scope: d.scope as string,
              region: str(d.region),
              coveredTeeth: Array.isArray(d.coveredTeeth) ? d.coveredTeeth.map(Number) : [],
            })
          : "";
      return {
        title:
          str(d.customProcedureLabel) ??
          (str(d.procedureId) ? names.procedures.get(d.procedureId as string) : null) ??
          "Procedure",
        note: [
          str(d.status) ? humanize(d.status as string) : null,
          region ? `Part of ${region.charAt(0).toLowerCase()}${region.slice(1)}` : null,
          str(d.notes),
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }
  }
}

interface Props {
  patientId: string;
  /** The FDI tooth code, or null when the sheet is closed. */
  tooth: string | null;
  onClose: () => void;
}

// Everything ever recorded on one tooth, newest first (GET /patients/{id}/dental-chart/history/{tooth}).
export function ToothHistorySheet({ patientId, tooth, onClose }: Props) {
  const { names } = useCatalogNames();
  const history = useQuery({
    queryKey: ["patients", "tooth-history", patientId, tooth],
    queryFn: () => treatmentApi.toothHistory(patientId, tooth as string),
    enabled: Boolean(tooth),
  });
  const entries = [...(history.data ?? [])].sort((a, b) =>
    b.at.localeCompare(a.at),
  );

  return (
    <Sheet open={Boolean(tooth)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Tooth {tooth}</SheetTitle>
          <SheetDescription>Everything recorded on this tooth.</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          {history.isPending ? (
            <TabLoading label="Loading history" />
          ) : history.isError ? (
            <TabError
              title="Couldn't load tooth history"
              onRetry={() => history.refetch()}
            />
          ) : entries.length === 0 ? (
            <p className="py-10 text-center text-sm text-contrast-medium">
              Nothing has been recorded on this tooth yet.
            </p>
          ) : (
            <ol className="flex flex-col">
              {entries.map((entry, i) => {
                const { title, note } = summary(entry, names);
                return (
                  <li
                    key={`${entry.kind}-${entry.at}-${i}`}
                    className="flex gap-3 border-b border-border py-3 last:border-0"
                  >
                    <span
                      aria-hidden
                      className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-contrast-higher">
                        {title}
                      </p>
                      {note ? (
                        <p className="text-xs text-contrast-medium">{note}</p>
                      ) : null}
                      <p className="mt-0.5 text-xs text-contrast-low">
                        {KIND_LABEL[entry.kind]} · {formatDate(entry.at)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

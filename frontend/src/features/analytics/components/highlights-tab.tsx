import type { TabProps } from "@/features/analytics/components/analytics-tabs";
import { useReport } from "@/features/analytics/hooks/use-analytics";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Alert, AlertDescription } from "@/components/ui/alert";

/** "netCollections" -> "Net collections" */
const label = (key: string) => {
  const words = key.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Beta, opened per clinic with a Flagsmith flag: what moved most this period. */
export function HighlightsTab({ filters }: TabProps) {
  const { data, isPending, isError } = useReport("highlights", filters);

  if (isPending) {
    return (
      <div className="grid place-items-center py-16" aria-busy="true">
        <ActivityIndicator className="size-6" label="Loading highlights" />
      </div>
    );
  }
  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Highlights aren't available right now.</AlertDescription>
      </Alert>
    );
  }
  if (data.movers.length === 0) {
    return <p className="px-1 py-8 text-contrast-medium">Nothing changed against the period before.</p>;
  }
  return (
    <ul className="grid gap-3 md:grid-cols-3">
      {data.movers.map((mover) => (
        <li key={mover.key} className="group-panel p-4">
          <p className="text-sm text-contrast-medium">{label(mover.key)}</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">
            {mover.changePct > 0 ? "+" : ""}
            {mover.changePct}%
          </p>
          <p className="mt-1 text-xs text-contrast-medium tabular-nums">
            {mover.previous} before, {mover.value} now
          </p>
        </li>
      ))}
    </ul>
  );
}

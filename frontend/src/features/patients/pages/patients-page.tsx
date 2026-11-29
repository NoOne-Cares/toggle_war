import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  initials,
  patientName,
} from "@/features/appointments/lib/appointments";
import { Page } from "@/features/dashboard/components/page";
import { patientsApi } from "@/features/patients/api/patients-api";
import { shortId } from "@/features/patients/lib/format";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// The header and the body are separate tables so only the body scrolls
// vertically. Both use these column widths, so they stay aligned.
const columns = (
  <colgroup>
    <col />
    <col className="hidden w-28 lg:table-column" />
    <col className="w-36" />
    <col className="w-28" />
    <col className="hidden w-[20%] md:table-column" />
    <col className="w-10 sm:w-12" />
  </colgroup>
);

function StateRow({ children }: { children: React.ReactNode }) {
  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={6} className="h-72 whitespace-normal">
        {/* Pinned to the visible width, so the state stays centred while the table scrolls sideways */}
        <div className="sticky left-0 flex w-[100cqw] flex-col items-center justify-center gap-2 text-center">
          {children}
        </div>
      </TableCell>
    </TableRow>
  );
}

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export default function PatientsPage() {
  const navigate = useNavigate();
  // The search and the page live in the URL: the toolbar search lands here with
  // ?q=, and a reload or a shared link keeps both.
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const setParam = (key: "q" | "page", value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        // A new search starts from its first page.
        if (key === "q") next.delete("page");
        return next;
      },
      { replace: true },
    );
  const setSearch = (value: string) => setParam("q", value || null);
  const setPage = (value: number) =>
    setParam("page", value > 1 ? String(value) : null);
  const q = useDebounced(search.trim(), 250);

  // GET /patients is paginated, newest registrations first; `q` searches name and phone.
  const patients = useQuery({
    queryKey: ["patients", "list", q, page],
    queryFn: () => patientsApi.list({ q: q || undefined, page }),
    placeholderData: keepPreviousData,
  });

  const rows = patients.data?.data ?? [];
  const meta = patients.data?.meta;
  const open = (id: string) => navigate(id);

  return (
    <Page
      fill
      title="Patients"
      description={
        meta
          ? `${meta.total} ${meta.total === 1 ? "patient" : "patients"}${q ? " found" : " registered at your clinic"}`
          : "Everyone registered at your clinic."
      }
      actions={
        <div className="relative w-56 max-sm:w-full">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-contrast-medium"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or phone"
            aria-label="Search patients"
            className="h-8 pl-8"
          />
        </div>
      }
    >
      <div className="group-panel min-h-80 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain @container dark:bg-bg-light">
        <div className="flex h-full min-w-[30rem] flex-col md:min-w-176">
          <div className="shrink-0 overflow-y-hidden shadow-[inset_0_-0.0625rem_0_var(--color-border)]">
            <Table className="table-fixed" containerClassName="overflow-visible">
              {columns}
              <TableHeader className="[&_tr]:border-0">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Patient</TableHead>
                  <TableHead className="hidden lg:table-cell">ID</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Age · Gender</TableHead>
                  <TableHead className="hidden md:table-cell">Tags</TableHead>
                  <TableHead className="pr-4" />
                </TableRow>
              </TableHeader>
            </Table>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
            <Table className="table-fixed" containerClassName="overflow-visible">
              {columns}
              <TableBody>
                {patients.isPending ? (
                  <StateRow>
                    <ActivityIndicator
                      className="size-6"
                      label="Loading patients"
                    />
                    <p className="text-sm text-contrast-medium">
                      Loading patients…
                    </p>
                  </StateRow>
                ) : patients.isError ? (
                  <StateRow>
                    <p className="text-sm font-semibold text-contrast-higher">
                      Couldn&apos;t load patients
                    </p>
                    <p className="text-sm text-contrast-medium">
                      Check your connection and try again.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => patients.refetch()}
                    >
                      Retry
                    </Button>
                  </StateRow>
                ) : rows.length === 0 ? (
                  <StateRow>
                    <div className="grid size-12 place-items-center rounded-xl bg-contrast-higher/6 text-contrast-medium">
                      <UserRound className="size-6" strokeWidth={1.6} />
                    </div>
                    <p className="text-lead font-semibold tracking-[-0.011em] text-contrast-higher">
                      {q ? "No matching patients" : "No patients yet"}
                    </p>
                    <p className="text-sm text-contrast-medium">
                      {q
                        ? "Try a different name or phone number."
                        : "Patients are added when you book their first appointment."}
                    </p>
                  </StateRow>
                ) : (
                  rows.map((p) => {
                    const name = patientName(p);
                    const facts = [
                      p.age != null ? `${p.age} y` : null,
                      p.gender
                        ? p.gender[0].toUpperCase() + p.gender.slice(1)
                        : null,
                    ].filter(Boolean);
                    return (
                      <TableRow
                        key={p.id}
                        onClick={() => open(p.id)}
                        className="cursor-pointer transition-[background-color] duration-100 ease-out active:bg-contrast-higher/[0.06]"
                      >
                        <TableCell className="pl-4">
                          <div className="flex items-center gap-3">
                            <span
                              aria-hidden
                              className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary"
                            >
                              {initials(name)}
                            </span>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  open(p.id);
                                }}
                                className="flex max-w-full items-center gap-1.5 rounded-sm text-left text-sm font-medium text-contrast-higher outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                              >
                                <span className="truncate">{name}</span>
                                {p.allergies?.length ? (
                                  <TriangleAlert
                                    aria-label="Has allergies"
                                    className="size-3.5 shrink-0 text-error-dark dark:text-error"
                                  />
                                ) : null}
                              </button>
                              {p.email ? (
                                <p className="truncate text-xs text-contrast-medium">
                                  {p.email}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="hidden text-xs tabular-nums text-contrast-medium lg:table-cell">
                          {shortId(p.id)}
                        </TableCell>
                        <TableCell className="text-sm tabular-nums text-contrast-higher">
                          {p.phone}
                        </TableCell>
                        <TableCell className="text-sm text-contrast-medium">
                          {facts.length ? facts.join(" · ") : "—"}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {p.tags?.length ? (
                            <span className="flex flex-wrap gap-1">
                              {p.tags.slice(0, 2).map((t) => (
                                <span
                                  key={t}
                                  className="rounded-md bg-contrast-higher/6 px-1.5 py-0.5 text-xs text-contrast-higher"
                                >
                                  {t}
                                </span>
                              ))}
                              {p.tags.length > 2 ? (
                                <span className="text-xs text-contrast-medium">
                                  +{p.tags.length - 2}
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-sm text-contrast-medium">
                              —
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="pr-4">
                          <ChevronRight
                            aria-hidden
                            className="ml-auto size-4 text-contrast-low"
                          />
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
              aria-label="Patient pages"
              className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 shadow-[inset_0_0.0625rem_0_var(--color-border)]"
            >
              <p className="text-xs tabular-nums text-contrast-medium">
                Page {meta.page} of {meta.totalPages}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={meta.page <= 1 || patients.isFetching}
                  onClick={() => setPage(meta.page - 1)}
                >
                  <ChevronLeft />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={meta.page >= meta.totalPages || patients.isFetching}
                  onClick={() => setPage(meta.page + 1)}
                >
                  Next
                  <ChevronRight />
                </Button>
              </div>
            </nav>
          ) : null}
        </div>
      </div>
    </Page>
  );
}

import { useState } from "react";
import {
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

import {
  doctorColorOf,
  rangeTitle,
  type View,
} from "@/features/appointments/lib/appointments";
import type { OrgUser } from "@/features/users/api/users-api";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const VIEWS: { value: View; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

export type PageTab = "calendar" | "queue";

/** Queue / Calendar switch, shared by both tabs' top rows. */
export function PageTabs({
  value,
  onChange,
}: {
  value: PageTab;
  onChange: (tab: PageTab) => void;
}) {
  return (
    <Tabs
      value={value}
      onValueChange={(v) => onChange(v as PageTab)}
      className="gap-0"
    >
      <TabsList>
        <TabsTrigger value="queue" className="max-sm:px-2.5">
          Queue
        </TabsTrigger>
        <TabsTrigger value="calendar" className="max-sm:px-2.5">
          Calendar
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

export function NewAppointmentButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" onClick={onClick} aria-label="New appointment">
      <CalendarPlus />
      <span className="max-sm:hidden">New</span>
    </Button>
  );
}

interface CalendarToolbarProps {
  tab: PageTab;
  onTab: (tab: PageTab) => void;
  onNew: () => void;
  view: View;
  date: Date;
  onView: (view: View) => void;
  onDate: (date: Date) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  doctors: OrgUser[];
  /** Dentists shown; empty means everyone. */
  selected: ReadonlySet<string>;
  onToggleDoctor: (id: string) => void;
  onClearDoctors: () => void;
}

export function CalendarToolbar({
  tab,
  onTab,
  onNew,
  view,
  date,
  onView,
  onDate,
  onPrev,
  onNext,
  onToday,
  doctors,
  selected,
  onToggleDoctor,
  onClearDoctors,
}: CalendarToolbarProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const label = view === "day" ? "day" : view === "week" ? "week" : "month";

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {/* Below xl the toolbar is two lines (three on a phone), each with its own job:
          line 1  tabs .............. dentist filter, New
          line 2  previous/today/next, title ............ Day/Week/Month
          On xl there is room for all of it on one line. */}
      <div className="order-1">
        <PageTabs value={tab} onChange={onTab} />
      </div>

      <div className="order-2 ml-auto flex items-center gap-2 xl:order-5 xl:ml-0">
        {doctors.length > 0 ? (
          <DoctorFilter
            doctors={doctors}
            selected={selected}
            onToggle={onToggleDoctor}
            onClear={onClearDoctors}
          />
        ) : null}
        <NewAppointmentButton onClick={onNew} />
      </div>

      {/* Line break below xl */}
      <div aria-hidden className="order-3 h-0 basis-full xl:hidden" />

      <div className="order-4 flex items-center gap-1 xl:order-2">
        <Button
          variant="outline"
          size="icon"
          className="size-8 max-sm:size-7"
          aria-label={`Previous ${label}`}
          onClick={onPrev}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="max-sm:px-2.5"
          onClick={onToday}
        >
          Today
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="size-8 max-sm:size-7"
          aria-label={`Next ${label}`}
          onClick={onNext}
        >
          <ChevronRight />
        </Button>
      </div>

      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${rangeTitle(view, date)}. Jump to a date`}
            className="order-5 flex min-w-0 flex-1 items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold tracking-[-0.011em] text-contrast-higher outline-none transition-colors duration-150 hover:bg-contrast-higher/6 focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)] data-[state=open]:bg-contrast-higher/6 xl:order-3 xl:flex-none"
          >
            <span className="truncate">{rangeTitle(view, date)}</span>
            <ChevronDown className="size-4 shrink-0 text-contrast-medium" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={date}
            defaultMonth={date}
            weekStartsOn={1}
            onSelect={(next) => {
              if (!next) return;
              onDate(next);
              setPickerOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>

      {/* Full width on a phone, so the three views are easy to hit */}
      <Tabs
        value={view}
        onValueChange={(v) => onView(v as View)}
        className="order-6 gap-0 max-sm:basis-full xl:order-4 xl:ml-auto"
      >
        <TabsList className="max-sm:w-full">
          {VIEWS.map((v) => (
            <TabsTrigger key={v.value} value={v.value}>
              {v.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}

// Which dentists the calendar shows. A menu, not a row of chips, to keep the top slim.
function DoctorFilter({
  doctors,
  selected,
  onToggle,
  onClear,
}: {
  doctors: OrgUser[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  const active = doctors.filter((d) => selected.has(d.id));
  const dots = active.length > 0 ? active : doctors;
  const label =
    active.length === 0
      ? "All dentists"
      : active.length === 1
        ? active[0].displayName
        : `${active.length} dentists`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Filter by dentist">
          <span aria-hidden className="flex -space-x-1">
            {dots.slice(0, 4).map((d) => (
              <span
                key={d.id}
                className="size-2.5 rounded-full ring-2 ring-bg-light"
                style={{ backgroundColor: doctorColorOf(d) }}
              />
            ))}
          </span>
          <span className="max-w-32 truncate max-sm:hidden">{label}</span>
          <ChevronDown className="text-contrast-medium" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuCheckboxItem
          checked={selected.size === 0}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={onClear}
        >
          All dentists
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {doctors.map((doctor) => (
          <DropdownMenuCheckboxItem
            key={doctor.id}
            checked={selected.has(doctor.id)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={() => onToggle(doctor.id)}
          >
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: doctorColorOf(doctor) }}
            />
            {doctor.displayName}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

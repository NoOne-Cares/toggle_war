import {
  CalendarClock,
  ChartNoAxesColumn,
  Clock,
  FileText,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  Settings,
  Users,
  UserRound,
} from "lucide-react";
import type { ComponentType } from "react";

import {
  DentalCostIcon,
  DentalScheduleIcon,
} from "@/components/dental-icons";
import type { Role } from "@/types/role";
import { FEATURES, type FeatureFlag } from "@/features/subscription/lib/plans";

export interface NavItem {
  label: string;
  path: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** A finely drawn dental icon: it fills the icon slot, where a Lucide glyph sits a little smaller. */
  detailed?: boolean;
  /** A plan feature flag: the item stays visible, tagged with the plan that includes it. */
  feature?: FeatureFlag;
}

// Every signed-in user has a profile and appearance settings, whatever their role.
const settingsItem: NavItem = {
  label: "Settings",
  path: "/me",
  icon: Settings,
};

const currentItem = (base: string): NavItem => ({
  label: "Today's Appointments",
  path: `${base}/current`,
  icon: CalendarClock,
});

export const sidebarConfig: Record<Role, NavItem[]> = {
  admin: [
    { label: "Overview", path: "/admin", icon: LayoutDashboard },
    {
      label: "Analytics",
      path: "/admin/analytics",
      icon: ChartNoAxesColumn,
      feature: FEATURES.analytics,
    },
    { label: "Users", path: "/admin/users", icon: Users },
    {
      label: "Appointments",
      path: "/admin/appointments",
      icon: DentalScheduleIcon,
      detailed: true,
    },
    currentItem("/admin"),
    { label: "Patients", path: "/admin/patients", icon: UserRound },
    { label: "Labs", path: "/admin/labs", icon: FlaskConical },
    settingsItem,
  ],
  dentist: [
    { label: "Overview", path: "/dentist", icon: LayoutDashboard },
    currentItem("/dentist"),
    { label: "Patients", path: "/dentist/patients", icon: UserRound },
    { label: "Labs", path: "/dentist/labs", icon: FlaskConical },
    { label: "Schedule", path: "/dentist/schedule", icon: Clock },
    settingsItem,
  ],
  receptionist: [
    {
      label: "Appointments",
      path: "/receptionist/appointments",
      icon: DentalScheduleIcon,
      detailed: true,
    },
    { label: "Patients", path: "/receptionist/patients", icon: UserRound },
    { label: "Billing", path: "/receptionist/billing", icon: DentalCostIcon, detailed: true },
    settingsItem,
  ],
  assistant: [
    { label: "Overview", path: "/assistant", icon: LayoutDashboard },
    { label: "Tasks", path: "/assistant/tasks", icon: ListChecks },
    {
      label: "Appointments",
      path: "/assistant/appointments",
      icon: DentalScheduleIcon,
      detailed: true,
    },
    currentItem("/assistant"),
    settingsItem,
  ],
  patient: [
    { label: "Overview", path: "/patient", icon: LayoutDashboard },
    {
      label: "Appointments",
      path: "/patient/appointments",
      icon: DentalScheduleIcon,
      detailed: true,
    },
    { label: "Records", path: "/patient/records", icon: FileText },
    { label: "Billing", path: "/patient/billing", icon: DentalCostIcon, detailed: true },
    settingsItem,
  ],
};

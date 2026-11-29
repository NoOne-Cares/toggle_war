import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";

import type { Role } from "@/types/role";
import { ClinicFlags } from "@/features/dashboard/components/clinic-flags";
import { Sidebar } from "@/features/dashboard/components/sidebar";
import { Toolbar } from "@/features/dashboard/components/toolbar";
import {
  SubscriptionBanner,
  SubscriptionLock,
} from "@/features/subscription/components/subscription-blocks";
import { useEntitlements } from "@/features/subscription/hooks/use-subscription";
import { BILLING_PATH } from "@/features/subscription/lib/plans";

interface DashboardLayoutProps {
  role: Role;
}

// Sidebar + content. The toolbar floats over the scroll area, so pages scroll
// underneath it and blur through.
export function DashboardLayout({ role }: DashboardLayoutProps) {
  // The chart needs the width: the sidebar folds away on it, and comes back (as the
  // breakpoint dictates) once the user leaves. The toggle still works on the chart.
  const { pathname } = useLocation();
  const onChart = /\/current\/[^/]+\/?$/.test(pathname);
  const docked = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 64rem)").matches;

  const [isSidebarOpen, setIsSidebarOpen] = useState(() => !onChart && docked());
  const [wasOnChart, setWasOnChart] = useState(onChart);
  const [scrolled, setScrolled] = useState(false);

  // A locked or suspended clinic sees one explanation instead of every page
  // failing on its own. The billing page stays open, since it's how they pay.
  const accessState = useEntitlements().data?.accessState;
  const blocked =
    (accessState === "locked" || accessState === "suspended") &&
    pathname !== BILLING_PATH;

  // Adjusted during render, when the route changes to or from the chart.
  if (onChart !== wasOnChart) {
    setWasOnChart(onChart);
    setIsSidebarOpen(!onChart && docked());
  }

  // Docked sidebar from laptop width up; a slide-over drawer below it. Follow the
  // breakpoint when the window is resized or the device is rotated.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 64rem)");
    const sync = (e: MediaQueryListEvent) => setIsSidebarOpen(e.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return (
    <ClinicFlags>
    <div className="flex h-dvh w-full overflow-hidden bg-bg text-contrast-higher">
      <Sidebar
        role={role}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="relative flex min-w-0 flex-1 flex-col">
        <Toolbar
          role={role}
          scrolled={scrolled}
          onToggleSidebar={() => setIsSidebarOpen((open) => !open)}
        />
        <div
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 8)}
          className="h-full overflow-y-auto overscroll-contain"
        >
          <main className="flex min-h-full w-full flex-col px-(--page-gutter) pt-[calc(var(--toolbar-height)+0.5rem)] pb-2">
            <SubscriptionBanner />
            {blocked ? <SubscriptionLock /> : <Outlet />}
          </main>
        </div>
      </div>
    </div>
    </ClinicFlags>
  );
}

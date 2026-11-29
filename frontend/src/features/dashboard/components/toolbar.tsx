import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { PanelLeft } from "lucide-react";

import type { Role } from "@/types/role";
import { sidebarConfig } from "@/features/dashboard/config/sidebar-config";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

interface ToolbarProps {
  role: Role;
  /** True once the page has scrolled under the toolbar. */
  scrolled: boolean;
  onToggleSidebar: () => void;
}

const SLOT_ID = "toolbar-slot";
const slotElement = () => document.getElementById(SLOT_ID);
// The toolbar may mount in the same pass as the page: look for the slot again once it has.
const afterMount = (recheck: () => void) => {
  queueMicrotask(recheck);
  return () => {};
};

/**
 * Lets a page put its own context in the toolbar (whose chart this is, say). It takes
 * the section title's place for as long as the page is mounted.
 */
export function ToolbarSlot({ children }: { children: ReactNode }) {
  const host = useSyncExternalStore(afterMount, slotElement, () => null);
  return host ? createPortal(children, host) : null;
}

function useSectionTitle(role: Role) {
  const { pathname } = useLocation();
  if (pathname === "/me" || pathname.startsWith("/me/")) return "Settings";
  const match = [...sidebarConfig[role]]
    .sort((a, b) => b.path.length - a.path.length)
    .find(
      (item) => pathname === item.path || pathname.startsWith(item.path + "/"),
    );
  return match?.label ?? role;
}

// A unified toolbar: translucent, floating over the content. The hairline and the
// title only appear once content has scrolled beneath it, like a native window.
export function Toolbar({ role, scrolled, onToggleSidebar }: ToolbarProps) {
  const title = useSectionTitle(role);

  return (
    <header
      className={cn(
        "material absolute inset-x-0 top-0 z-20 flex h-(--toolbar-height) items-center gap-2 border-b px-[calc(var(--page-gutter)-0.5rem)] transition-[border-color] duration-200 ease-apple",
        scrolled ? "border-border" : "border-transparent",
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label="Toggle sidebar"
        onClick={onToggleSidebar}
        className="size-8 shrink-0 rounded-md"
      >
        <PanelLeft strokeWidth={1.9} />
      </Button>

      <div id={SLOT_ID} className="peer min-w-0 flex-1 empty:hidden" />

      <h2
        aria-hidden={!scrolled}
        className={cn(
          "min-w-0 flex-1 peer-not-empty:hidden truncate text-lead font-semibold tracking-[-0.011em] capitalize transition-opacity duration-200 ease-apple",
          scrolled ? "opacity-100" : "opacity-0",
        )}
      >
        {title}
      </h2>
    </header>
  );
}

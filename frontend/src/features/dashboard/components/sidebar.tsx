import { useEffect, useRef, type PointerEvent } from "react";
import { NavLink } from "react-router-dom";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "framer-motion";

import type { Role } from "@/types/role";
import { sidebarConfig } from "@/features/dashboard/config/sidebar-config";
import { Notifications } from "@/features/dashboard/components/notifications";
import { UserMenu } from "@/features/dashboard/components/user-menu";
import { useOrganization } from "@/features/organization/hooks/use-organization";
import { PlanTag } from "@/features/subscription/components/subscription-blocks";
import { useTheme } from "@/components/theme-provider";
import PredentLogo from "@/assets/predent-icon-teal.svg?react";
import { cn } from "@/utils/cn";
import {
  flickSettle,
  project,
  quickFade,
  rubberband,
  settle,
} from "@/lib/motion";

interface SidebarProps {
  role: Role;
  isOpen: boolean;
  onClose: () => void;
}

// The drawer is dragged in device pixels, so its rem width (15.5rem, see
// --sidebar-width in macos.css) is resolved against the user's root font size.
const SIDEBAR_REM = 15.5;
const rootFontPx = () =>
  typeof document === "undefined"
    ? 16
    : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
// Read on demand: the text-size preference changes the root font size at runtime.
const getWidth = () => SIDEBAR_REM * rootFontPx();
const isMobile = () => window.matchMedia("(max-width: 63.9375rem)").matches;

interface Drag {
  id: number;
  startX: number;
  startY: number;
  base: number;
  committed: boolean;
  samples: { t: number; x: number }[];
}

// A source-list sidebar. On desktop it slides away entirely (the way macOS
// sidebars do). On mobile it is a drawer the finger can own: dragged 1:1,
// released with its velocity, interruptible mid-flight.
export function Sidebar({ role, isOpen, onClose }: SidebarProps) {
  const items = sidebarConfig[role];
  const organization = useOrganization().data;
  const reduceMotion = useReducedMotion();
  const { textSize } = useTheme();

  const x = useMotionValue(isOpen ? 0 : -getWidth());
  const scrimOpacity = useTransform(x, (v) =>
    Math.min(1, Math.max(0, 1 + v / getWidth())),
  );
  const playback = useRef<AnimationPlaybackControls | null>(null);
  const target = useRef(isOpen ? 0 : -getWidth());
  const drag = useRef<Drag | null>(null);

  const moveTo = (to: number, transition: object = settle) => {
    playback.current?.stop(); // start from the live value, never the old target
    target.current = to;
    playback.current = animate(x, to, reduceMotion ? quickFade : transition);
  };

  useEffect(() => {
    const to = isOpen ? 0 : -getWidth();
    // A swipe already animated to its target with the release velocity;
    // don't restart it from zero velocity.
    if (target.current !== to) moveTo(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // A different text size changes the drawer's pixel width: re-seat it.
  useEffect(() => {
    playback.current?.stop();
    target.current = isOpen ? 0 : -getWidth();
    x.set(target.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textSize]);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!isMobile() || !isOpen || e.pointerType === "mouse") return; // drawer is a touch gesture
    playback.current?.stop(); // grabbing mid-flight interrupts the spring
    drag.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      base: x.get(),
      committed: false,
      samples: [{ t: e.timeStamp, x: e.clientX }],
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    if (e.buttons === 0) {
      drag.current = null; // the release was missed; never follow a hovering pointer
      return;
    }

    if (!d.committed) {
      const dx = Math.abs(e.clientX - d.startX);
      const dy = Math.abs(e.clientY - d.startY);
      if (dx < 10 && dy < 10) return; // hysteresis before choosing a direction
      if (dy > dx) {
        drag.current = null; // a vertical scroll, not ours
        return;
      }
      d.committed = true;
      d.startX = e.clientX; // no jump when the gesture is recognised
      d.base = x.get();
      e.currentTarget.setPointerCapture(e.pointerId);
    }

    const next = d.base + (e.clientX - d.startX);
    x.set(
      next > 0 ? rubberband(next, getWidth()) : Math.max(next, -getWidth()),
    );

    d.samples.push({ t: e.timeStamp, x: e.clientX });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > 100) {
      d.samples.shift();
    }
  };

  const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.committed) return;

    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = (last.t - first.t) / 1000;
    const velocity = dt > 0 ? (last.x - first.x) / dt : 0;

    // Decide from where the gesture is going, not where it was released.
    const willClose = x.get() + project(velocity) < -getWidth() / 2;
    if (willClose) {
      moveTo(-getWidth(), { ...settle, velocity });
      onClose();
    } else {
      moveTo(0, {
        ...(Math.abs(velocity) > 500 ? flickSettle : settle),
        velocity,
      });
    }
  };

  return (
    <>
      {/* Scrim tracks the drawer position, so it responds during the drag */}
      <motion.div
        aria-hidden
        onClick={onClose}
        style={{ opacity: scrimOpacity }}
        className={cn(
          "fixed inset-0 z-40 bg-black/30 lg:hidden",
          !isOpen && "pointer-events-none",
        )}
      />

      <motion.aside
        style={{ x }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        aria-label="Sidebar"
        className={cn(
          "material-thick [--material-base:var(--sidebar-tint)] fixed inset-y-0 left-0 z-50 w-(--sidebar-width) shrink-0 touch-pan-y overflow-hidden",
          "lg:static lg:z-auto lg:transform-none! lg:bg-(image:--sidebar-bg) lg:shadow-none lg:backdrop-filter-none",
          "lg:transition-[width] lg:duration-300 lg:ease-apple",
          // The drawer's shadow must not bleed onto the screen edge while it is off-canvas.
          "transition-shadow duration-300",
          !isOpen && "shadow-none",
          isOpen ? "lg:w-(--sidebar-width)" : "lg:w-0",
        )}
      >
        {/* Fixed-width inner column, so content never squishes while the width animates */}
        <div className="flex h-full w-(--sidebar-width) flex-col border-r border-(--sidebar-edge)">
          <div className="flex h-(--toolbar-height) shrink-0 items-center gap-2.5 px-5">
            {/* Inline, so it takes the brand teal here and turns white in dark mode. */}
            <PredentLogo
              aria-hidden
              className="h-7 w-auto shrink-0 text-[#025B67] dark:text-white"
            />
            {/* Sized to the mark: display-size type wants tight leading and negative tracking. */}
            <span className="text-[1.375rem] leading-none font-semibold tracking-[-0.022em] text-primary">
              Predent
            </span>
          </div>

          <nav
            aria-label="Main"
            className="flex-1 overflow-x-hidden overflow-y-auto px-3 pb-3"
          >
            <p className="truncate px-2.5 pt-1 pb-1.5 text-2xs font-medium text-contrast-medium">
              {organization?.name ?? "Workspace"}
            </p>
            <ul className="flex flex-col gap-0.5">
              {items.map((item, index) => {
                const Icon = item.icon;
                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={index === 0}
                      onClick={() => isMobile() && onClose()}
                      className={({ isActive }) =>
                        cn(
                          "relative flex h-8 items-center gap-2 rounded-md px-2.5 text-sm tracking-[-0.006em] outline-none",
                          "transition-colors duration-150 ease-apple",
                          "focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)]",
                          isActive
                            ? "font-medium text-contrast-higher"
                            : "text-contrast-high hover:bg-contrast-higher/[0.05]",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            // One selection that glides between rows (shared layout spring)
                            <motion.span
                              layoutId="sidebar-selection"
                              transition={reduceMotion ? quickFade : settle}
                              className="absolute inset-0 rounded-md bg-(--sidebar-selected-bg) shadow-(--sidebar-selected-shadow)"
                            />
                          )}
                          {/* One slot for every icon, so labels line up whichever set the icon is from. */}
                          <span className="relative grid size-5 shrink-0 place-items-center">
                            <Icon
                              className={cn(
                                "transition-colors duration-150",
                                item.detailed ? "size-5" : "size-[1.0625rem]",
                                isActive
                                  ? "text-primary"
                                  : "text-contrast-medium",
                              )}
                              strokeWidth={1.9}
                            />
                          </span>
                          <span className="relative truncate">
                            {item.label}
                          </span>
                          {item.feature && (
                            <PlanTag feature={item.feature} className="relative" />
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="flex shrink-0 items-center gap-1 p-3 pt-2">
            <div className="min-w-0 flex-1">
              <UserMenu role={role} />
            </div>
            <Notifications />
          </div>
        </div>
      </motion.aside>
    </>
  );
}

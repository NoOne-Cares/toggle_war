import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  type AnimationPlaybackControls,
} from "framer-motion";

import { cn } from "@/utils/cn";

/**
 * Where the drawer rests, as its share of the frame: a peek under the chart, half way,
 * and nearly all of it. The top stop leaves the chart's back button uncovered.
 */
const PEEK = 0.2;
const HALF = 0.55;
const TOP_CLEARANCE_REM = 3.5;
const LABELS = ["collapsed", "half open", "open"] as const;

/** How far a flick carries past the release point (Apple's scroll deceleration). */
const project = (velocity: number, rate = 0.99) => ((velocity / 1000) * rate) / (1 - rate);

/** Past an end the drawer follows less and less, instead of stopping dead. */
const rubberband = (overshoot: number, dimension: number, c = 0.55) =>
  (overshoot * dimension * c) / (dimension + c * overshoot);

type Drag = {
  id: number;
  startY: number;
  startHeight: number;
  moved: boolean;
  samples: { y: number; t: number }[];
};

/**
 * Below lg the chart fills the frame and the clinical workflow is a bottom drawer over
 * its lower edge. Drag the grabber, flick it, or tap it to step between the stops.
 * Nothing is dimmed: the chart stays live beside the drawer.
 */
export function WorkflowDrawer({
  chart,
  children,
  raise,
  className,
  ...rest
}: {
  chart: ReactNode;
  children: ReactNode;
  /** Becoming true lifts a peeking drawer to half, so what just opened can be seen. */
  raise: boolean;
} & Omit<ComponentProps<"div">, "children">) {
  const frame = useRef<HTMLDivElement>(null);
  const frameHeight = useRef(0);
  const [detent, setDetent] = useState(0);
  const detentRef = useRef(0);
  const height = useMotionValue(0);
  const motionRef = useRef<AnimationPlaybackControls | null>(null);
  const drag = useRef<Drag | null>(null);
  const reduced = useReducedMotion();

  const stops = useCallback(() => {
    const h = frameHeight.current;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return [h * PEEK, h * HALF, Math.max(h * HALF, h - TOP_CLEARANCE_REM * rem)];
  }, []);

  /** Springs to a stop, carrying on at the finger's speed so there's no seam after a drag. */
  const settle = useCallback(
    (index: number, velocity = 0) => {
      detentRef.current = index;
      setDetent(index);
      motionRef.current?.stop();
      motionRef.current = animate(
        height,
        stops()[index],
        reduced
          ? { duration: 0.2, ease: [0.32, 0.72, 0, 1] }
          : // A thrown drawer lands with a little give; a tapped one settles without bounce.
            { type: "spring", velocity, bounce: Math.abs(velocity) > 500 ? 0.15 : 0, duration: 0.4 },
      );
    },
    [height, reduced, stops],
  );

  // The frame follows the window; the drawer keeps its stop without animating.
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = (h: number) => {
      frameHeight.current = h;
      if (drag.current) return;
      motionRef.current?.stop();
      height.set(stops()[detentRef.current]);
    };
    fit(el.getBoundingClientRect().height);
    const observer = new ResizeObserver(([entry]) => fit(entry.contentRect.height));
    observer.observe(el);
    return () => observer.disconnect();
  }, [height, stops]);

  const raised = useRef(raise);
  useEffect(() => {
    if (raise && !raised.current && detentRef.current === 0) settle(1);
    raised.current = raise;
  }, [raise, settle]);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // Caught mid-flight, it stays where it is on screen and follows from there.
    motionRef.current?.stop();
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startHeight: height.get(),
      moved: false,
      samples: [{ y: e.clientY, t: e.timeStamp }],
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = d.startY - e.clientY;
    // A little slack first, so a tap with a wobble is still a tap.
    if (!d.moved && Math.abs(dy) < 6) return;
    d.moved = true;
    const [min, , max] = stops();
    const raw = d.startHeight + dy;
    const span = frameHeight.current;
    height.set(
      raw < min ? min - rubberband(min - raw, span) : raw > max ? max + rubberband(raw - max, span) : raw,
    );
    d.samples.push({ y: e.clientY, t: e.timeStamp });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > 100) d.samples.shift();
  };

  const release = (e: PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const all = stops();
    if (!d.moved) {
      // Where it was stopped, if caught mid-flight; otherwise a tap steps up, and from the top, back down.
      if (cancelled) return settle(detentRef.current);
      return settle(detentRef.current === all.length - 1 ? 0 : detentRef.current + 1);
    }
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = (last.t - first.t) / 1000;
    // Upward is positive: the drawer grows.
    const velocity = cancelled || dt <= 0 ? 0 : (first.y - last.y) / dt;
    const landing = height.get() + project(velocity);
    let nearest = 0;
    all.forEach((stop, i) => {
      if (Math.abs(stop - landing) < Math.abs(all[nearest] - landing)) nearest = i;
    });
    settle(nearest, velocity);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = LABELS.length - 1;
    const next =
      e.key === "ArrowUp"
        ? Math.min(last, detent + 1)
        : e.key === "ArrowDown"
          ? Math.max(0, detent - 1)
          : e.key === "Enter" || e.key === " "
            ? detent === last
              ? 0
              : detent + 1
            : null;
    if (next === null) return;
    e.preventDefault();
    settle(next);
  };

  return (
    <div ref={frame} className={cn("relative", className)} {...rest}>
      {/* The chart sits above the peeking drawer, so nothing on it is hidden at rest. It's
          isolated so its tooth labels (z-indexed HTML over the canvas) stay under the drawer. */}
      <div className="isolate" style={{ height: `calc(${(1 - PEEK) * 100}% - 0.5rem)` }}>
        {chart}
      </div>
      <motion.div
        style={{ height }}
        className="group-panel absolute inset-x-0 bottom-0 flex flex-col overflow-hidden shadow-md contain-[layout_paint] dark:bg-bg-light"
      >
        <button
          type="button"
          aria-label={`Resize the panel, ${LABELS[detent]}`}
          aria-expanded={detent > 0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => release(e, false)}
          onPointerCancel={(e) => release(e, true)}
          onKeyDown={onKeyDown}
          className="group flex h-6 w-full shrink-0 touch-none cursor-grab items-center justify-center outline-none active:cursor-grabbing"
        >
          <span
            aria-hidden
            // One colour in every state; only its length answers the pointer, like the split handle.
            className={cn(
              "h-1.5 w-10 rounded-full bg-contrast-higher/20",
              "transition-[width] duration-200 ease-apple",
              "group-hover:w-12 group-focus-visible:w-12 group-active:w-14",
            )}
          />
        </button>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </motion.div>
    </div>
  );
}

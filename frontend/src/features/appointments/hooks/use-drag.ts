import { useEffect, useRef, useState } from "react";

// One pointer gesture for everything draggable in the scheduler. It follows
// Apple's rules: nothing lifts until the pointer has clearly meant to drag
// (a small hysteresis), tracking is 1:1 from where it was grabbed, the release
// velocity is reported so motion can carry on from it, and Escape puts the
// thing back. On touch, a short press picks it up so the page still scrolls.

const MOUSE_SLOP = 5;
const TOUCH_SLOP = 8;
const VELOCITY_WINDOW = 100;

export interface DragMove {
  /** Distance from where the pointer went down. */
  dx: number;
  dy: number;
  clientX: number;
  clientY: number;
}

export interface DragEnd extends DragMove {
  /** Release velocity in px/s. */
  vx: number;
  vy: number;
  /** Escape or a system interruption: put it back. */
  cancelled: boolean;
}

interface DragOptions {
  enabled: boolean;
  /** How long a touch must be held before it lifts. */
  holdMs?: number;
  onStart?: () => void;
  onMove: (move: DragMove) => void;
  onEnd: (end: DragEnd) => void;
}

interface Session {
  pointerId: number;
  x0: number;
  y0: number;
  touch: boolean;
  active: boolean;
  timer?: number;
  target: HTMLElement;
  samples: { t: number; x: number; y: number }[];
  last: DragMove;
  cleanup: () => void;
}

export function useDrag(options: DragOptions) {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const session = useRef<Session | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  const finish = (cancelled: boolean) => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    window.clearTimeout(s.timer);
    s.cleanup();
    try {
      s.target.releasePointerCapture(s.pointerId);
    } catch {
      /* already released */
    }
    if (!s.active) return;

    // Velocity over the last few frames, for the spring that takes over.
    const recent = s.samples.filter(
      (p) => s.samples[s.samples.length - 1].t - p.t <= VELOCITY_WINDOW,
    );
    const a = recent[0];
    const b = recent[recent.length - 1];
    const dt = b && a ? b.t - a.t : 0;
    const vx = dt > 0 ? ((b.x - a.x) / dt) * 1000 : 0;
    const vy = dt > 0 ? ((b.y - a.y) / dt) * 1000 : 0;

    // A drag must not also count as a click on release.
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 60);
    setDragging(false);
    optionsRef.current.onEnd({ ...s.last, vx, vy, cancelled });
  };

  const activate = (s: Session) => {
    s.active = true;
    setDragging(true);
    try {
      s.target.setPointerCapture(s.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    optionsRef.current.onStart?.();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const { enabled, holdMs = 320 } = optionsRef.current;
    if (!enabled || session.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const touch = e.pointerType === "touch";
    const target = e.currentTarget;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") finish(true);
    };
    // Once a touch has lifted the item, the page must not scroll under the finger.
    const onTouchMove = (ev: TouchEvent) => {
      if (session.current?.active) ev.preventDefault();
    };
    const s: Session = {
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      touch,
      active: false,
      target,
      samples: [],
      last: { dx: 0, dy: 0, clientX: e.clientX, clientY: e.clientY },
      cleanup: () => {
        window.removeEventListener("keydown", onKey);
        target.removeEventListener("touchmove", onTouchMove);
      },
    };
    window.addEventListener("keydown", onKey);
    if (touch) {
      target.addEventListener("touchmove", onTouchMove, { passive: false });
      s.timer = window.setTimeout(() => {
        if (session.current === s && !s.active) activate(s);
      }, holdMs);
    }
    session.current = s;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const s = session.current;
    if (!s || e.pointerId !== s.pointerId) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;

    if (!s.active) {
      const distance = Math.hypot(dx, dy);
      if (s.touch) {
        // Moved before the hold finished: that was a scroll, not a pick-up.
        if (distance > TOUCH_SLOP) {
          window.clearTimeout(s.timer);
          s.cleanup();
          session.current = null;
        }
        return;
      }
      if (distance < MOUSE_SLOP) return;
      activate(s);
    }

    const move = { dx, dy, clientX: e.clientX, clientY: e.clientY };
    s.last = move;
    s.samples.push({ t: e.timeStamp, x: dx, y: dy });
    if (s.samples.length > 12) s.samples.shift();
    optionsRef.current.onMove(move);
  };

  return {
    dragging,
    /** True once, right after a drag ends, so the click that follows can be ignored. */
    consumeClick: () => {
      if (!suppressClick.current) return false;
      suppressClick.current = false;
      return true;
    },
    /** Puts the item down by hand, e.g. when the pointer moves while auto-scrolling. */
    update: (move: DragMove) => {
      const s = session.current;
      if (!s?.active) return;
      s.last = move;
      optionsRef.current.onMove(move);
    },
    bind: {
      onPointerDown,
      onPointerMove,
      onPointerUp: () => finish(false),
      onPointerCancel: () => finish(true),
      onContextMenu: (e: React.MouseEvent) => {
        // A long press must not open the context menu mid-drag.
        if (session.current?.touch) e.preventDefault();
      },
    },
  };
}

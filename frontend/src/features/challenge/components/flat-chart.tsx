import {
  kindOf,
  LOWER_ROW,
  toothName,
  UPPER_ROW,
  type ToothKind,
} from "@/features/treatment/lib/dentition";
import { cn } from "@/utils/cn";

interface Props {
  selected: number | null;
  onSelect: (fdi: number) => void;
  className?: string;
}

const WIDTH = 360;
const HEIGHT = 540;
const SIZE: Record<ToothKind, { w: number; h: number }> = {
  incisor: { w: 24, h: 30 },
  canine: { w: 25, h: 32 },
  premolar: { w: 28, h: 30 },
  molar: { w: 34, h: 34 },
};

/** Places a row of 16 teeth along half an ellipse, evenly spaced by tooth width. */
function arch(row: number[], upper: boolean) {
  const centreY = upper ? HEIGHT / 2 - 18 : HEIGHT / 2 + 18;
  const radiusX = 148;
  const radiusY = 220;
  const direction = upper ? -1 : 1;
  const point = (t: number) => ({
    x: WIDTH / 2 - radiusX * Math.cos(t),
    y: centreY + direction * radiusY * Math.sin(t),
  });

  // Arc length along the half ellipse, so teeth don't bunch up at the front.
  const steps = 240;
  const lengths = [0];
  for (let i = 1; i <= steps; i++) {
    const a = point((Math.PI * (i - 1)) / steps);
    const b = point((Math.PI * i) / steps);
    lengths.push(lengths[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = lengths[steps];
  const widths = row.map((fdi) => SIZE[kindOf(fdi)].w);
  const sum = widths.reduce((a, b) => a + b, 0);

  let before = 0;
  return row.map((fdi, index) => {
    const target = ((before + widths[index] / 2) / sum) * total;
    before += widths[index];
    const step = lengths.findIndex((length) => length >= target);
    const t = (Math.PI * step) / steps;
    const { x, y } = point(t);
    const tangentX = radiusX * Math.sin(t);
    const tangentY = direction * radiusY * Math.cos(t);
    const angle = (Math.atan2(tangentY, tangentX) * 180) / Math.PI;
    // Numbers sit inside the arch.
    const label = {
      x: x + (WIDTH / 2 - x) * 0.2,
      y: y + (centreY - y) * 0.13,
    };
    return { fdi, x, y, angle, label, scale: (total / sum) * 0.9, ...SIZE[kindOf(fdi)] };
  });
}

const TEETH = [...arch(UPPER_ROW, true), ...arch(LOWER_ROW, false)];

/** The control variant: a flat 2D chart of the permanent teeth, FDI numbered. */
export function FlatChart({ selected, onSelect, className }: Props) {
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="group"
      aria-label="Tooth chart"
      className={cn("touch-manipulation select-none", className)}
    >
      {TEETH.map(({ fdi, x, y, angle, label, scale, w, h }) => {
        const active = selected === fdi;
        const width = w * Math.min(scale, 1);
        return (
          <g
            key={fdi}
            role="button"
            tabIndex={0}
            aria-label={`Tooth ${fdi}, ${toothName(fdi)}`}
            aria-pressed={active}
            className="group cursor-pointer outline-none"
            onClick={() => onSelect(fdi)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onSelect(fdi);
            }}
          >
            <rect
              x={-width / 2}
              y={-h / 2}
              width={width}
              height={h}
              rx={width / 3}
              transform={`translate(${x} ${y}) rotate(${angle})`}
              strokeWidth={1.5}
              className={cn(
                "transition-colors group-focus-visible:stroke-primary group-focus-visible:stroke-[3]",
                active ? "fill-primary stroke-primary" : "fill-bg-light stroke-contrast-medium group-hover:fill-bg-dark",
              )}
            />
            <text
              x={label.x}
              y={label.y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-current text-[11px] tabular-nums"
            >
              {fdi}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

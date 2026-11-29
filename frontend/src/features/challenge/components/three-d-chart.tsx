import { useCallback, useState } from "react";

import {
  MAX_ZOOM,
  MIN_ZOOM,
  OdontogramCanvas,
} from "@/features/treatment/components/odontogram-canvas";

interface Props {
  selected: number | null;
  onSelect: (fdi: number) => void;
  className?: string;
}

const NO_MARKS = new Map<number, never[]>();
const NO_GHOSTS = new Set<number>();

/** The treatment variant: Predent's 3D odontogram, used for picking only. */
export default function ThreeDChart({ selected, onSelect, className }: Props) {
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const zoomBy = useCallback(
    (factor: number) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * factor))),
    [],
  );
  return (
    <OdontogramCanvas
      className={className}
      dentition="permanent"
      selected={selected}
      onSelect={onSelect}
      marks={NO_MARKS}
      ghosts={NO_GHOSTS}
      draft={null}
      focusSurface={null}
      zoom={zoom}
      onZoomBy={zoomBy}
    />
  );
}

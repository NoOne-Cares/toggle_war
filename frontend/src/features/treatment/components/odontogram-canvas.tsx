import { Suspense, useEffect, useMemo, useRef } from "react";
import {
  Canvas,
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import { Html, useGLTF, useProgress } from "@react-three/drei";
import * as THREE from "three";

import { extendGLTFLoader } from "@/features/treatment/lib/embedded-textures";
import {
  PRIMARY_TEETH_MODEL_URL,
  TEETH_MODEL_URL,
  modelUrlFor,
} from "@/features/treatment/lib/model-url";
import {
  allTeethFor,
  jawOf,
  rowsFor,
  toothLabel,
  type Dentition,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";
import { dotColors, type SurfaceMark } from "@/features/treatment/lib/marks";
import {
  REST_ROTATION,
  buildTeeth,
  rotationFor,
  surfaceGeometry,
  type Rotation,
  type ToothAsset,
} from "@/features/treatment/lib/tooth-model";
import { cn } from "@/utils/cn";

useGLTF.preload(TEETH_MODEL_URL, true, true, extendGLTFLoader);
useGLTF.preload(PRIMARY_TEETH_MODEL_URL, true, true, extendGLTFLoader);

// Each dentition's teeth are built once per loaded scene and kept for the session, so
// switching back and forth is just choosing which map and layout to render.
const builtTeeth = new WeakMap<THREE.Object3D, Map<number, ToothAsset>>();
function teethFrom(scene: THREE.Object3D, dentition: Dentition) {
  let teeth = builtTeeth.get(scene);
  if (!teeth) {
    teeth = buildTeeth(scene, dentition);
    builtTeeth.set(scene, teeth);
  }
  return teeth;
}

const FOV = 24;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const GAP = 0.05;
const MIDLINE = 0.24;
const BITE = 0.16;
/** Roughly how tall ChartHud's top/bottom chrome reads, in CSS pixels, at any canvas size. */
const HUD_VERTICAL_MARGIN_PX = 56;

/** 1 is the size the chart opens at — zooming out never goes below it. */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

export interface Draft {
  tooth: number;
  surfaces: SurfaceId[];
  /** What's being recorded, in its colour. Null while only surfaces are picked. */
  color: string | null;
  /** Surfaces picked in "Where on the tooth", drawn with a dashed edge. */
  outline: SurfaceId[];
}

interface Props {
  dentition: Dentition;
  selected: number | null;
  /** A tap on a tooth: opens it, or toggles it while several are being picked. */
  onSelect: (fdi: number) => void;
  marks: Map<number, SurfaceMark[]>;
  ghosts: Set<number>;
  /**
   * Picking several teeth (or a quadrant, an arch): taps toggle instead of zooming in,
   * and the teeth in `picked` are lit.
   */
  picking?: boolean;
  picked?: Set<number>;
  draft: Draft | null;
  /** The surface to turn toward the viewer while a tooth is open. */
  focusSurface: SurfaceId | null;
  /** Camera zoom, MIN_ZOOM…MAX_ZOOM. */
  zoom: number;
  /** A pinch on the canvas asks for a zoom change by this factor. */
  onZoomBy: (factor: number) => void;
  className?: string;
}

const reduceMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// --- Layout --------------------------------------------------------------------

interface Layout {
  home: Map<number, { x: number; y: number }>;
  labelY: { upper: number; lower: number };
  width: number;
  height: number;
  /** The average tooth's length, to match how big teeth read across dentitions. */
  toothHeight: number;
}

function computeLayout(
  teeth: Map<number, ToothAsset>,
  rows: number[][],
): Layout {
  const home = new Map<number, { x: number; y: number }>();
  let width = 0;
  let tallest = 0;
  let heights = 0;
  for (const row of rows) {
    const widths = row.map((fdi) => teeth.get(fdi)?.size.x ?? 0.4);
    const total =
      widths.reduce((a, b) => a + b, 0) + GAP * (row.length - 2) + MIDLINE;
    width = Math.max(width, total);
    let cursor = -total / 2;
    row.forEach((fdi, i) => {
      const asset = teeth.get(fdi);
      const w = widths[i];
      const h = asset?.size.y ?? 0.7;
      tallest = Math.max(tallest, h);
      heights += h;
      // Bites line up on the middle, whatever each tooth's length.
      const y = jawOf(fdi) === "upper" ? BITE + h / 2 : -BITE - h / 2;
      home.set(fdi, { x: cursor + w / 2, y });
      cursor += w + GAP + (i === row.length / 2 - 1 ? MIDLINE - GAP : 0);
    });
  }
  const labelOffset = BITE + tallest + 0.2;
  return {
    home,
    labelY: { upper: labelOffset, lower: -labelOffset },
    width,
    height: labelOffset * 2 + 0.3,
    toothHeight: heights / Math.max(rows.flat().length, 1),
  };
}

// --- Overlay materials, shared across teeth ------------------------------------------

const overlayMaterials = new Map<string, THREE.MeshLambertMaterial>();
function overlayMaterial(color: string, opacity: number) {
  const key = `${color}/${opacity}`;
  let material = overlayMaterials.get(key);
  if (!material) {
    const c = new THREE.Color(color);
    material = new THREE.MeshLambertMaterial({
      color: c,
      emissive: c.clone().multiplyScalar(0.45),
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    overlayMaterials.set(key, material);
  }
  return material;
}

const surfaceCache = new WeakMap<
  ToothAsset,
  Map<SurfaceId, THREE.BufferGeometry>
>();
function geometryFor(asset: ToothAsset, surface: SurfaceId) {
  let perTooth = surfaceCache.get(asset);
  if (!perTooth) surfaceCache.set(asset, (perTooth = new Map()));
  let geometry = perTooth.get(surface);
  if (!geometry)
    perTooth.set(surface, (geometry = surfaceGeometry(asset, [surface])));
  return geometry;
}

/**
 * The edge of a surface as closed loops, for the dashed outline of a picked surface.
 * An edge belongs to the boundary when only one of the surface's triangles uses it.
 * Vertices are matched by position (the mesh splits them at seams), and each point is
 * lifted a hair along its normal so the line doesn't flicker into the enamel. The
 * triangle edges zig-zag, so each loop is relaxed toward its neighbours and its corners
 * rounded off before use. Every loop carries its running length, so the dashes run
 * evenly round it.
 */
const outlineCache = new WeakMap<ToothAsset, Map<SurfaceId, THREE.BufferGeometry[]>>();
function outlineFor(asset: ToothAsset, surface: SurfaceId): THREE.BufferGeometry[] {
  let perTooth = outlineCache.get(asset);
  if (!perTooth) outlineCache.set(asset, (perTooth = new Map()));
  const cached = perTooth.get(surface);
  if (cached) return cached;

  const source = asset.geometry;
  const index = source.index!;
  const position = source.attributes.position;
  const normal = source.attributes.normal;
  const keyOf = (i: number) =>
    `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`;

  // Undirected edges by position, with how many of the surface's triangles share each.
  const edges = new Map<string, { a: string; b: string; count: number }>();
  const vertexOf = new Map<string, number>();
  for (const t of asset.triangles[surface] ?? []) {
    const v = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    for (let k = 0; k < 3; k++) {
      const a = keyOf(v[k]);
      const b = keyOf(v[(k + 1) % 3]);
      if (a === b) continue;
      vertexOf.set(a, v[k]);
      vertexOf.set(b, v[(k + 1) % 3]);
      const id = a < b ? `${a}|${b}` : `${b}|${a}`;
      const edge = edges.get(id);
      if (edge) edge.count++;
      else edges.set(id, { a, b, count: 1 });
    }
  }

  // Walk the boundary edges into loops.
  const next = new Map<string, string[]>();
  for (const { a, b, count } of edges.values()) {
    if (count !== 1) continue;
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const lift = Math.max(asset.size.x, asset.size.y, asset.size.z) * 0.004;
  const loops: THREE.BufferGeometry[] = [];
  const seen = new Set<string>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const chain: string[] = [];
    let at: string | undefined = start;
    while (at && !seen.has(at)) {
      seen.add(at);
      chain.push(at);
      at = (next.get(at) ?? []).find((n) => !seen.has(n));
    }
    if (chain.length < 3) continue;
    let loop = chain.map((key) => {
      const i = vertexOf.get(key)!;
      return new THREE.Vector3(
        position.getX(i) + normal.getX(i) * lift,
        position.getY(i) + normal.getY(i) * lift,
        position.getZ(i) + normal.getZ(i) * lift,
      );
    });
    loop = roundCorners(relax(loop, 4), 2);
    const points: number[] = [];
    const distances: number[] = [];
    let run = 0;
    loop.forEach((p, n) => {
      if (n > 0) run += p.distanceTo(loop[n - 1]);
      points.push(p.x, p.y, p.z);
      distances.push(run);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute("lineDistance", new THREE.Float32BufferAttribute(distances, 1));
    loops.push(geometry);
  }
  perTooth.set(surface, loops);
  return loops;
}

/** Moves each point of a closed loop halfway toward its neighbours' midpoint, `times` over. */
function relax(loop: THREE.Vector3[], times: number): THREE.Vector3[] {
  let out = loop;
  for (let t = 0; t < times; t++) {
    out = out.map((p, i) => {
      const prev = out[(i - 1 + out.length) % out.length];
      const next = out[(i + 1) % out.length];
      return p.clone().lerp(prev.clone().add(next).multiplyScalar(0.5), 0.5);
    });
  }
  return out;
}

/** Chaikin's corner cutting on a closed loop: every corner becomes two points a quarter in. */
function roundCorners(loop: THREE.Vector3[], times: number): THREE.Vector3[] {
  let out = loop;
  for (let t = 0; t < times; t++) {
    out = out.flatMap((p, i) => {
      const q = out[(i + 1) % out.length];
      return [p.clone().lerp(q, 0.25), p.clone().lerp(q, 0.75)];
    });
  }
  return out;
}

// Material tweaks live outside the components: three.js objects are mutated in place.
const setGlow = (m: THREE.MeshStandardMaterial, value: number) => {
  m.emissiveIntensity = value;
};
const setOpacity = (m: THREE.Material, value: number) => {
  m.opacity = value;
};
const applyGhost = (m: THREE.Material, ghost: boolean, picked: boolean) => {
  m.transparent = ghost;
  // A missing tooth can still be picked (a pontic, a denture); it firms up so it reads as chosen.
  m.opacity = ghost ? (picked ? 0.5 : 0.2) : 1;
  m.depthWrite = !ghost;
  m.needsUpdate = true;
};

/** Picked teeth glow in the system accent, --color-primary. */
const PICK_GLOW = new THREE.Color("hsl(211, 100%, 48%)");
const HOVER_GLOW = new THREE.Color("#ffffff");

// --- Scene ---------------------------------------------------------------------------

function Scene({
  dentition,
  selected,
  onSelect,
  marks,
  ghosts,
  picking = false,
  picked,
  draft,
  focusSurface,
  zoom,
  onZoomBy,
}: Props) {
  // Permanent and primary teeth come from their own models; both are preloaded above,
  // so switching dentition rarely waits on a download.
  const { scene } = useGLTF(
    modelUrlFor(dentition),
    true,
    true,
    extendGLTFLoader,
  );
  const teeth = useMemo(() => teethFrom(scene, dentition), [scene, dentition]);
  const activeList = allTeethFor(dentition);
  const layout = useMemo(
    () => computeLayout(teeth, rowsFor(dentition)),
    [teeth, dentition],
  );
  // The permanent chart sets how big a tooth reads; the primary one is framed to match.
  const { scene: permanentScene } = useGLTF(
    TEETH_MODEL_URL,
    true,
    true,
    extendGLTFLoader,
  );
  const reference = useMemo(
    () =>
      computeLayout(
        teethFrom(permanentScene, "permanent"),
        rowsFor("permanent"),
      ),
    [permanentScene],
  );

  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const instant = useMemo(() => reduceMotion(), []);

  const aspect = size.width / Math.max(size.height, 1);
  // ChartHud floats "Patient's right/left" and the legend over the canvas at a fixed
  // pixel height, top and bottom, regardless of how tall the canvas is. A purely
  // proportional margin shrinks with the canvas on short mobile layouts until it's
  // thinner than that chrome, and the tooth labels ride into the text. Inflating the
  // height-constraint distance by this factor reserves the same pixel margin at any
  // canvas size instead.
  const heightMarginFactor = Math.max(
    1 - (HUD_VERTICAL_MARGIN_PX * 2) / size.height,
    0.55,
  );
  // Far enough back that the whole chart fits, at any window shape.
  const fit = (l: Layout) =>
    Math.max(
      (l.width * 1.08) / (2 * TAN * aspect),
      (l.height * 1.12) / (2 * TAN * heightMarginFactor),
    );
  // The primary arch has fewer teeth, so fitting it alone would blow each tooth up.
  // It sits as far back as it takes for its teeth to read the size permanent ones do;
  // the camera eases there below, so the switch reads as a single smooth zoom.
  const distance = Math.max(
    fit(layout),
    (fit(reference) * layout.toothHeight) / reference.toothHeight,
  );
  const viewHeight = 2 * TAN * distance;
  const viewWidth = viewHeight * aspect;

  const camDistance = useRef(distance);
  useEffect(() => {
    camera.position.set(0, 0, camDistance.current);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate]);
  // Zoom brings the camera closer; panning (only while zoomed in) slides it sideways,
  // never past the edges of the chart as it opens.
  const pan = useRef({ x: 0, y: 0 });
  const panNow = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const panLimit = useRef({ x: 0, y: 0, perPx: 0 });
  useEffect(() => {
    zoomRef.current = zoom;
    const shrink = 1 - 1 / zoom;
    panLimit.current = {
      x: (viewWidth * shrink) / 2,
      y: (viewHeight * shrink) / 2,
      perPx: (2 * TAN * distance) / zoom / Math.max(size.height, 1),
    };
    pan.current.x = THREE.MathUtils.clamp(
      pan.current.x,
      -panLimit.current.x,
      panLimit.current.x,
    );
    pan.current.y = THREE.MathUtils.clamp(
      pan.current.y,
      -panLimit.current.y,
      panLimit.current.y,
    );
    invalidate();
  }, [zoom, viewWidth, viewHeight, distance, size.height, invalidate]);
  useEffect(() => {
    // A different tooth or dentition starts from the middle again.
    pan.current = { x: 0, y: 0 };
  }, [selected, dentition]);

  useFrame((_, delta) => {
    const lambda = instant ? 200 : 7;
    const nextD = THREE.MathUtils.damp(
      camDistance.current,
      distance / zoom,
      lambda,
      delta,
    );
    const nextX = THREE.MathUtils.damp(
      panNow.current.x,
      pan.current.x,
      lambda,
      delta,
    );
    const nextY = THREE.MathUtils.damp(
      panNow.current.y,
      pan.current.y,
      lambda,
      delta,
    );
    const moved =
      Math.abs(nextD - camDistance.current) > 1e-4 ||
      Math.abs(nextX - panNow.current.x) > 1e-4 ||
      Math.abs(nextY - panNow.current.y) > 1e-4;
    if (!moved) return;
    camDistance.current = nextD;
    panNow.current = { x: nextX, y: nextY };
    camera.position.set(nextX, nextY, nextD);
    camera.lookAt(nextX, nextY, 0);
    camera.updateProjectionMatrix();
    invalidate();
  });

  // The pose the open tooth is easing toward. Dragging edits it directly.
  const pose = useRef<Rotation>({ x: 0, y: 0 });
  // The pose a view button last set; dragging can only lean the tooth a limited way from it.
  const poseBase = useRef<Rotation>({ x: 0, y: 0 });
  const openRef = useRef<number | null>(selected);
  useEffect(() => {
    openRef.current = selected;
    pose.current = selected ? { ...REST_ROTATION } : { x: 0, y: 0 };
    poseBase.current = { ...pose.current };
    invalidate();
  }, [selected, invalidate]);

  useEffect(() => {
    if (selected && focusSurface) {
      pose.current = { ...rotationFor(selected, focusSurface) };
      poseBase.current = { ...pose.current };
      invalidate();
    }
  }, [selected, focusSurface, invalidate]);

  // Fingers, on phones and tablets only: two pinch to zoom, one slides the chart while
  // zoomed in. The open tooth is spun sideways by dragging (tilt is limited), or snapped with the view buttons.
  useEffect(() => {
    const el = gl.domElement;
    const touchZoom = () => window.matchMedia("(max-width: 63.999rem)").matches;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: number | null = null;
    let drag: { id: number; x: number; y: number } | null = null;
    let spin: { id: number; x: number; y: number } | null = null;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const down = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && touchZoom()) {
        el.setPointerCapture(e.pointerId);
        pinch = spread();
        drag = null;
        return;
      }
      if (pointers.size > 1) return;
      if (openRef.current !== null) {
        spin = { id: e.pointerId, x: e.clientX, y: e.clientY };
        el.setPointerCapture(e.pointerId);
        return;
      }
      if (!touchZoom() || zoomRef.current <= 1) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const known = pointers.get(e.pointerId);
      if (known) {
        known.x = e.clientX;
        known.y = e.clientY;
      }
      if (pinch !== null && pointers.size >= 2) {
        const now = spread();
        if (pinch > 0) onZoomBy(now / pinch);
        pinch = now;
        return;
      }
      if (spin && e.pointerId === spin.id) {
        // A limited lean, so the crown stays recognisably upper or lower.
        const base = poseBase.current;
        // Sideways is free, all the way round; up and down is limited.
        pose.current.y += (e.clientX - spin.x) * SPIN_PER_PX;
        pose.current.x = THREE.MathUtils.clamp(
          pose.current.x + (e.clientY - spin.y) * SPIN_PER_PX,
          base.x - SPIN_LIMIT_TILT,
          base.x + SPIN_LIMIT_TILT,
        );
        spin.x = e.clientX;
        spin.y = e.clientY;
        invalidate();
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      // Grab-and-slide: the chart follows the finger, within the zoomed-in view.
      const { x: mx, y: my, perPx } = panLimit.current;
      pan.current.x = THREE.MathUtils.clamp(
        pan.current.x - dx * perPx,
        -mx,
        mx,
      );
      pan.current.y = THREE.MathUtils.clamp(
        pan.current.y + dy * perPx,
        -my,
        my,
      );
      invalidate();
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && e.pointerId === drag.id) drag = null;
      if (spin && e.pointerId === spin.id) spin = null;
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [gl, invalidate, onZoomBy]);

  return (
    <>
      <ambientLight intensity={0.95} />
      <directionalLight position={[-3, 5, 8]} intensity={2.3} />
      <directionalLight position={[6, -2, 4]} intensity={0.7} />
      <directionalLight position={[0, 2, -6]} intensity={0.6} />

      {activeList.map((fdi) => {
        const asset = teeth.get(fdi);
        const home = layout.home.get(fdi);
        if (!asset || !home) return null;
        return (
          <Tooth
            key={`${dentition}-${fdi}`}
            asset={asset}
            home={home}
            labelY={
              jawOf(fdi) === "upper" ? layout.labelY.upper : layout.labelY.lower
            }
            selected={selected}
            viewHeight={viewHeight}
            viewWidth={viewWidth}
            pxPerUnit={size.width / viewWidth}
            pose={pose}
            onSelect={onSelect}
            marks={marks.get(fdi)}
            ghost={ghosts.has(fdi)}
            picking={picking}
            picked={picked?.has(fdi) ?? false}
            draft={draft?.tooth === fdi ? draft : null}
          />
        );
      })}
    </>
  );
}

interface ToothProps {
  asset: ToothAsset;
  home: { x: number; y: number };
  labelY: number;
  selected: number | null;
  viewHeight: number;
  viewWidth: number;
  /** Canvas pixels per world unit, at the bite plane — how big this tooth actually reads on screen. */
  pxPerUnit: number;
  pose: React.RefObject<Rotation>;
  onSelect: (fdi: number) => void;
  marks?: SurfaceMark[];
  ghost: boolean;
  picking: boolean;
  picked: boolean;
  draft: Draft | null;
}

// Below this per-tooth screen width, the number/letter label shrinks with the tooth
// rather than staying fixed size and spilling into its neighbours — a chart with 32
// permanent teeth on a phone gets noticeably tighter than one on a desktop aside.
const LABEL_REFERENCE_PX = 32;
/** Radians turned per pixel dragged on the open tooth. */
const SPIN_PER_PX = 0.011;
/** How far a vertical drag may tilt the tooth from its current view, in radians (180° either way). */
const SPIN_LIMIT_TILT = 1;
const LABEL_MIN_SCALE = 0.62;

function Tooth({
  asset,
  home,
  labelY,
  selected,
  viewHeight,
  viewWidth,
  pxPerUnit,
  pose,
  onSelect,
  marks,
  ghost,
  picking,
  picked,
  draft,
}: ToothProps) {
  const { fdi, size } = asset;
  const labelScale = THREE.MathUtils.clamp(
    (size.x * pxPerUnit) / LABEL_REFERENCE_PX,
    LABEL_MIN_SCALE,
    1,
  );
  const invalidate = useThree((s) => s.invalidate);
  const anchor = useRef<THREE.Group>(null);
  const turner = useRef<THREE.Group>(null);
  const hover = useRef(false);
  const motion = useRef({
    x: home.x,
    y: home.y,
    scale: 1,
    rx: 0,
    ry: 0,
    glow: 0,
  });

  // Each tooth wears its own copy of the material so it can glow and fade alone.
  const material = useMemo(() => {
    const m = asset.material.clone() as THREE.MeshStandardMaterial;
    m.emissive = new THREE.Color("#ffffff");
    m.emissiveIntensity = 0;
    return m;
  }, [asset]);

  const draftColor = draft?.color;
  const draftMaterial = useMemo(() => {
    if (!draftColor) return null;
    const c = new THREE.Color(draftColor);
    return new THREE.MeshLambertMaterial({
      color: c,
      emissive: c,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }, [draftColor]);

  // The dashed edge of a picked surface: a soft grey, light enough not to shout.
  const outlineMaterial = useMemo(() => {
    const longest = Math.max(size.x, size.y, size.z);
    return new THREE.LineDashedMaterial({
      color: "#8e8e93",
      dashSize: longest * 0.025,
      gapSize: longest * 0.018,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
  }, [size]);
  const outlined = draft?.outline ?? [];

  useEffect(() => {
    applyGhost(material, ghost, picked);
    material.emissive.copy(picked ? PICK_GLOW : HOVER_GLOW);
    invalidate();
  }, [ghost, picked, material, invalidate]);

  const isOpen = selected === fdi;
  const someOpen = selected !== null;
  const zoom = useMemo(() => {
    const longest = Math.max(size.x, size.y, size.z);
    return Math.min((viewHeight * 0.66) / longest, (viewWidth * 0.5) / longest);
  }, [size, viewHeight, viewWidth]);

  const instant = useMemo(() => reduceMotion(), []);

  useFrame((state, delta) => {
    const m = motion.current;
    const λ = instant ? 200 : 9;
    const targetScale = someOpen
      ? isOpen
        ? zoom
        : 0.0001
      : hover.current
        ? 1.07
        : picked
          ? 1.04
          : 1;
    const targetX = isOpen ? 0 : home.x;
    const targetY = isOpen ? 0 : home.y;
    const targetRx = isOpen ? pose.current.x : 0;
    const targetRy = isOpen ? pose.current.y : 0;
    const targetGlow = someOpen ? 0 : picked ? 0.38 : hover.current ? 0.16 : 0;

    m.scale = THREE.MathUtils.damp(m.scale, targetScale, λ, delta);
    m.x = THREE.MathUtils.damp(m.x, targetX, λ, delta);
    m.y = THREE.MathUtils.damp(m.y, targetY, λ, delta);
    m.rx = THREE.MathUtils.damp(m.rx, targetRx, isOpen ? 12 : λ, delta);
    m.ry = THREE.MathUtils.damp(m.ry, targetRy, isOpen ? 12 : λ, delta);
    m.glow = THREE.MathUtils.damp(m.glow, targetGlow, 14, delta);

    const g = anchor.current;
    if (g) {
      g.position.set(m.x, m.y, 0);
      g.scale.setScalar(m.scale);
      g.visible = m.scale > 0.02;
    }
    turner.current?.rotation.set(m.rx, m.ry, 0, "YXZ");
    setGlow(material, m.glow);

    const moving =
      Math.abs(m.scale - targetScale) > 0.001 ||
      Math.abs(m.x - targetX) > 0.001 ||
      Math.abs(m.y - targetY) > 0.001 ||
      Math.abs(m.rx - targetRx) > 0.001 ||
      Math.abs(m.ry - targetRy) > 0.001 ||
      Math.abs(m.glow - targetGlow) > 0.002;

    // The unsaved marking breathes so it reads as provisional.
    const breathing = draftMaterial !== null && isOpen;
    if (breathing)
      setOpacity(
        draftMaterial,
        0.62 + 0.22 * Math.sin(state.clock.elapsedTime * 4.2),
      );
    if (moving || breathing) state.invalidate();
  });

  const savedMarks = marks ?? [];
  const dots = dotColors(marks);

  const over = (e: ThreeEvent<PointerEvent>) => {
    if (someOpen) return;
    e.stopPropagation();
    hover.current = true;
    document.body.style.cursor = "pointer";
    invalidate();
  };
  const out = () => {
    if (!hover.current) return;
    hover.current = false;
    document.body.style.cursor = "";
    invalidate();
  };

  return (
    <>
      <group ref={anchor} position={[home.x, home.y, 0]}>
        <group ref={turner}>
          <mesh
            geometry={asset.geometry}
            material={material}
            onPointerOver={over}
            onPointerOut={out}
            onClick={(e) => {
              if (someOpen) return;
              e.stopPropagation();
              out();
              onSelect(fdi);
            }}
          />
          {savedMarks.map((mark) => (
            <mesh
              key={mark.surface}
              geometry={geometryFor(asset, mark.surface)}
              material={overlayMaterial(
                mark.color,
                mark.surface === "whole" ? 0.34 : 0.64,
              )}
              renderOrder={1}
            />
          ))}
          {draftMaterial &&
            draft?.surfaces.map((surface) => (
              <mesh
                key={`draft-${surface}`}
                geometry={geometryFor(asset, surface)}
                material={draftMaterial}
                renderOrder={2}
              />
            ))}
          {outlined.flatMap((surface) =>
            outlineFor(asset, surface).map((geometry, n) => (
              <lineLoop
                key={`outline-${surface}-${n}`}
                geometry={geometry}
                material={outlineMaterial}
                renderOrder={3}
              />
            )),
          )}
        </group>
      </group>

      <Html
        position={[home.x, labelY, 0]}
        center
        zIndexRange={[5, 0]}
        className="select-none"
      >
        <button
          type="button"
          tabIndex={someOpen ? -1 : 0}
          aria-label={`Tooth ${toothLabel(fdi)}`}
          aria-pressed={picking ? picked : undefined}
          onClick={() => !someOpen && onSelect(fdi)}
          className={cn(
            "flex flex-col items-center gap-1 rounded-sm px-1.5 py-1 outline-none transition-[opacity,transform,background-color] duration-300 ease-apple hover:bg-contrast-higher/[0.06] focus-visible:bg-contrast-higher/[0.08] active:scale-90",
            someOpen ? "pointer-events-none scale-90 opacity-0" : "opacity-100",
            // A picked tooth's number sits in a filled capsule, the way a selected chip does.
            picked && "bg-primary hover:bg-primary focus-visible:bg-primary",
          )}
        >
          <span
            className="flex flex-col items-center gap-1 transition-transform duration-200 ease-apple"
            style={{ transform: `scale(${labelScale})` }}
          >
            <span
              className={cn(
                "text-[0.6875rem] leading-none font-semibold tracking-[0.01em] tabular-nums",
                picked
                  ? "text-white"
                  : ghost
                    ? "text-contrast-low"
                    : "text-contrast-higher",
              )}
            >
              {toothLabel(fdi)}
            </span>
            <span className="flex h-1.5 items-center gap-0.5">
              {dots.map((c) => (
                <span
                  key={c}
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: c }}
                />
              ))}
            </span>
          </span>
        </button>
      </Html>
    </>
  );
}

// --- Public component --------------------------------------------------------------------

function LoadingVeil() {
  const { active, progress } = useProgress();
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 transition-opacity duration-500 ease-apple",
        active ? "opacity-100" : "opacity-0",
      )}
      aria-hidden={!active}
    >
      <div className="h-1 w-40 overflow-hidden rounded-full bg-contrast-higher/10">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-200"
          style={{ width: `${Math.max(progress, 4)}%` }}
        />
      </div>
      <p className="text-xs text-contrast-medium">Loading dentition…</p>
    </div>
  );
}

export function OdontogramCanvas(props: Props) {
  return (
    <div className={cn("relative", props.className)}>
      <Canvas
        dpr={[1, 2]}
        frameloop="demand"
        camera={{ fov: FOV, near: 0.1, far: 100, position: [0, 0, 12] }}
        gl={{ antialias: true, alpha: true }}
        className="touch-none lg:touch-auto"
      >
        <Suspense fallback={null}>
          <Scene {...props} />
        </Suspense>
      </Canvas>
      <LoadingVeil />
    </div>
  );
}

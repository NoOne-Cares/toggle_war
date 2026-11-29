import * as THREE from "three";

import {
  bitingSurfaceOf,
  isPrimary,
  jawOf,
  kindOf,
  mesialSignOf,
  positionOf,
  type Dentition,
  type SurfaceId,
} from "@/features/treatment/lib/dentition";

// Each GLB is one scene holding a whole dentition, posed as in a mouth: incisors face
// +Z, the upper arch sits above the lower, roots point away from the bite. We split it
// into standalone teeth (32 permanent, or 20 primary), number them, and turn each so its buccal face looks at the
// camera. Surfaces are then found from triangle normals and height, so any tooth can be
// painted by surface without the model carrying any extra data.

export interface ToothAsset {
  fdi: number;
  /** Centred on the origin, buccal face toward +Z, crown toward the bite. */
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  size: THREE.Vector3;
  /** Triangle start offsets into the index, per surface. */
  triangles: Partial<Record<SurfaceId, Uint32Array>>;
}

interface RawTooth {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  center: THREE.Vector3;
}

const MIN_TOOTH_HEIGHT = 0.3;

export function buildTeeth(
  scene: THREE.Object3D,
  dentition: Dentition = "permanent",
): Map<number, ToothAsset> {
  // Primary quadrants are numbered 5-8 and hold five teeth each.
  const primary = dentition === "primary";
  const quadrantOffset = primary ? 4 : 0;
  const perQuadrant = primary ? 5 : 8;

  scene.updateMatrixWorld(true);

  const raw: RawTooth[] = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    // The file carries a few stray points that are not teeth.
    if (box.max.y - box.min.y < MIN_TOOTH_HEIGHT) {
      geometry.dispose();
      return;
    }
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    raw.push({ geometry, material, center: box.getCenter(new THREE.Vector3()) });
  });

  const midY =
    (Math.min(...raw.map((t) => t.center.y)) + Math.max(...raw.map((t) => t.center.y))) / 2;

  // Quadrant by jaw and side; position by distance back from the front (z, descending).
  const slots = new Map<number, RawTooth>();
  for (const upper of [true, false]) {
    for (const right of [true, false]) {
      const quadrant = (upper ? (right ? 1 : 2) : right ? 4 : 3) + quadrantOffset;
      raw
        .filter((t) => t.center.y > midY === upper && t.center.x < 0 === right)
        .sort((a, b) => b.center.z - a.center.z)
        .slice(0, perQuadrant)
        .forEach((tooth, i) => slots.set(quadrant * 10 + i + 1, tooth));
    }
  }

  const teeth = new Map<number, ToothAsset>();
  for (const jaw of ["upper", "lower"] as const) {
    const base = (jaw === "upper" ? [1, 2] : [4, 3]).map((q) => q + quadrantOffset);
    // Right molar → left molar, so neighbours give each tooth its local arch direction.
    const chain = [
      ...Array.from({ length: perQuadrant }, (_, i) => base[0] * 10 + perQuadrant - i),
      ...Array.from({ length: perQuadrant }, (_, i) => base[1] * 10 + i + 1),
    ].filter((fdi) => slots.has(fdi));
    const centroid = new THREE.Vector3();
    for (const fdi of chain) centroid.add(slots.get(fdi)!.center);
    centroid.divideScalar(chain.length);

    chain.forEach((fdi, i) => {
      const here = slots.get(fdi)!;
      const before = slots.get(chain[Math.max(0, i - 1)])!.center;
      const after = slots.get(chain[Math.min(chain.length - 1, i + 1)])!.center;
      // The buccal face is the arch normal that points out of the horseshoe.
      const tangent = new THREE.Vector3().subVectors(after, before).setY(0);
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
      const outward = new THREE.Vector3().subVectors(here.center, centroid).setY(0);
      if (normal.dot(outward) < 0) normal.negate();

      const geometry = here.geometry;
      geometry.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.atan2(normal.x, normal.z)));
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      geometry.translate(...box.getCenter(new THREE.Vector3()).negate().toArray());
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      if (!geometry.index) {
        geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, k) => k));
      }

      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      teeth.set(fdi, {
        fdi,
        geometry,
        material: here.material,
        size,
        triangles: classify(geometry, fdi),
      });
    });
  }
  return teeth;
}

// Fraction of the tooth's length, measured from the biting edge, where the crown ends.
// Primary crowns are short against their roots, so the boundary sits nearer the bite.
const CROWN_END = { incisor: 0.42, canine: 0.42, premolar: 0.4, molar: 0.38 } as const;
const PRIMARY_CROWN_END = { incisor: 0.37, canine: 0.37, premolar: 0.36, molar: 0.36 } as const;
const CERVICAL_BAND = 0.13;

function classify(
  geometry: THREE.BufferGeometry,
  fdi: number,
): Partial<Record<SurfaceId, Uint32Array>> {
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const index = geometry.index!;
  const box = geometry.boundingBox!;
  const height = box.max.y - box.min.y;
  const upper = jawOf(fdi) === "upper";
  const kind = kindOf(fdi);
  const crownEnd = (isPrimary(fdi) ? PRIMARY_CROWN_END : CROWN_END)[kind];
  const mesialSign = mesialSignOf(fdi);
  const biting: SurfaceId = bitingSurfaceOf(fdi);

  const buckets: Record<string, number[]> = {};
  const push = (surface: SurfaceId, at: number) => (buckets[surface] ??= []).push(at);

  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const nx = (nor.getX(a) + nor.getX(b) + nor.getX(c)) / 3;
    const ny = (nor.getY(a) + nor.getY(b) + nor.getY(c)) / 3;
    const nz = (nor.getZ(a) + nor.getZ(b) + nor.getZ(c)) / 3;

    const fromBite = upper ? (y - box.min.y) / height : (box.max.y - y) / height;
    if (fromBite > crownEnd) push("root", t);
    else if (fromBite > crownEnd - CERVICAL_BAND) push("cervical", t);
    else if ((upper ? -ny : ny) > 0.55) push(biting, t);
    else if (Math.abs(nz) >= Math.abs(nx)) push(nz > 0 ? "buccal" : "lingual", t);
    else push(nx * mesialSign > 0 ? "mesial" : "distal", t);
  }

  const out: Partial<Record<SurfaceId, Uint32Array>> = {};
  for (const [surface, list] of Object.entries(buckets)) {
    out[surface as SurfaceId] = Uint32Array.from(list);
  }
  return out;
}

/** A mesh-ready geometry made of just the given surfaces, sharing the tooth's vertex data. */
export function surfaceGeometry(asset: ToothAsset, surfaces: SurfaceId[]) {
  const source = asset.geometry;
  const index = source.index!;
  const picked: number[] = [];
  const wanted = surfaces.includes("whole")
    ? (Object.keys(asset.triangles) as SurfaceId[])
    : surfaces;
  for (const surface of wanted) {
    for (const t of asset.triangles[surface] ?? []) {
      picked.push(index.getX(t), index.getX(t + 1), index.getX(t + 2));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", source.attributes.position);
  geometry.setAttribute("normal", source.attributes.normal);
  geometry.setIndex(picked);
  return geometry;
}

// --- Views ---------------------------------------------------------------------

export interface Rotation {
  x: number;
  y: number;
}

/** A resting pose that shows the tooth with a little depth. */
export const REST_ROTATION: Rotation = { x: 0.1, y: 0.28 };

/** The rotation that turns a surface toward the viewer. */
export function rotationFor(fdi: number, surface: SurfaceId | null): Rotation {
  const mesialSign = mesialSignOf(fdi);
  const upper = jawOf(fdi) === "upper";
  switch (surface) {
    case "buccal":
    case "cervical":
    case "root":
      return { x: 0, y: 0 };
    case "lingual":
      return { x: 0, y: Math.PI };
    case "mesial":
      return { x: 0, y: (-mesialSign * Math.PI) / 2 };
    case "distal":
      return { x: 0, y: (mesialSign * Math.PI) / 2 };
    case "occlusal":
    case "incisal":
      return { x: upper ? -Math.PI / 2 : Math.PI / 2, y: 0 };
    default:
      return REST_ROTATION;
  }
}

export const isPosterior = (fdi: number) => positionOf(fdi) >= 4;

import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { BODIES, bodyMath, dimsOf, partOfMark, partOnSurface, pillarAt, regionsOf, wheelsOf, type BodyShape, type PartKey, type Region, type Surface } from '../../domain/carBody';
import { rayOfMark, toDrawing, viewOfNormal, VIEW_ANGLES } from '../../domain/damage3d';
import type { DamageMark, DamageView } from '../../domain/types';
import { DAMAGE_COLORS } from '../DamageDiagram';

/*
 * The job card's car in 3D (three.js, loaded only with the job card): drawn from its body's own numbers
 * (domain/carBody.ts — a sedan, a hatchback, an SUV, an MPV, a pickup, a van, a bus, a truck; v1.31) — no model file —
 * so it weighs nothing and builds in a moment: the body, the glass, the roof, the wheels; and on the body what a damage
 * is told by (v0.20): the seams of the doors, the bonnet, the boot lid or tailgate and the bumpers, the door handles,
 * the dark sills and wheel-arch lips, the pillars that make the glass windows, lamps shaped to the corners, mirrors on
 * their arms; a soft shadow under it. Its panels are its body's regions: a damaged part is tinted in its damage's
 * colour, the part of the point picked more (a shader made of the same regions that name a point — what is tinted is
 * exactly the part the job card writes). One finger turns it round (it coasts a little when let go), two bring it
 * closer or further, to the place between them, and move it (a wheel on a PC); a tap puts a damage point where the
 * finger is — kept, as before, as a side of the car and a place on that side's drawing (domain/damage3d.ts), with the
 * part under the finger. Turning, zooming or catching the car as it coasts never puts a point. The points are pins over
 * the picture, hidden when their side faces away. Drawn only when something moves. `carPictures` draws the same car
 * from its sides, the points on it, for the job card's PDF.
 */

const rad = (d: number) => (d * Math.PI) / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const PI = Math.PI;

type Ring = number[][];

/** A cross-section: `m` points round a surface at `z` (closed, from 0 round to 2π) or `k` + 1 from `from` to `to`. */
const ringOf = (f: Surface, z: number, m: number): Ring => Array.from({ length: m }, (_, j) => [...f(z, (j / m) * PI * 2), z]);
const archOf = (f: Surface, z: number, k: number, from = 0, to = PI): Ring => Array.from({ length: k + 1 }, (_, j) => [...f(z, from + ((to - from) * j) / k), z]);

const pointOn = (f: Surface, z: number, s: number) => {
  const [x, y] = f(z, s);
  return new Vector3(x, y, z);
};
/** The outward normal of a surface at (z, s). */
function normalOn(f: Surface, z: number, s: number): Vector3 {
  const e = 1e-3;
  const [xz1, yz1] = f(z + e, s);
  const [xz0, yz0] = f(z - e, s);
  const [xs1, ys1] = f(z, s + e);
  const [xs0, ys0] = f(z, s - e);
  // (ds) × (dz), dz = (Δx, Δy, 2e), ds = (Δx, Δy, 0).
  const dzx = xz1 - xz0;
  const dzy = yz1 - yz0;
  const dsx = xs1 - xs0;
  const dsy = ys1 - ys0;
  const n = new Vector3(dsy * 2 * e, -dsx * 2 * e, dsx * dzy - dsy * dzx);
  return n.lengthSq() > 1e-20 ? n.normalize() : new Vector3(Math.sign(Math.cos(s)) || 1, 0, 0);
}

/** An angle round the skin as the shader reads it: −π/2 … 3π/2 (where it wraps — underneath — nothing is tinted). */
const wrapS = (s: number) => {
  let v = s % (PI * 2);
  if (v < -PI / 2) v += PI * 2;
  if (v >= (PI * 3) / 2) v -= PI * 2;
  return v;
};

/**
 * A surface through rings (one cross-section each, the same number of points), faces outward; `closed` — each ring
 * round; `ss` — each point's angle round its surface (kept on it for the panels' shader; a cap's middle — the top).
 */
function loft(rings: Ring[], closed: boolean, caps = false, ss?: number[]): BufferGeometry {
  const n = rings.length;
  const m = rings[0].length;
  const pos: number[] = [];
  const sAt: number[] = [];
  for (const ring of rings)
    ring.forEach((p, j) => {
      pos.push(p[0], p[1], p[2]);
      sAt.push(ss ? ss[j] : 0);
    });
  const idx: number[] = [];
  const cols = closed ? m : m - 1;
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * m + j;
      const b = i * m + ((j + 1) % m);
      const c = (i + 1) * m + j;
      const d = (i + 1) * m + ((j + 1) % m);
      idx.push(a, b, c, b, d, c);
    }
  if (caps)
    for (const [ring, outward] of [
      [rings[0], -1],
      [rings[n - 1], 1],
    ] as const) {
      // A cap of its own points (its edge sharp, not smoothed into the sides).
      const base = pos.length / 3;
      const cx = ring.reduce((s, p) => s + p[0], 0) / m;
      const cy = ring.reduce((s, p) => s + p[1], 0) / m;
      pos.push(cx, cy, ring[0][2]);
      sAt.push(PI / 2);
      ring.forEach((p, j) => {
        pos.push(p[0], p[1], p[2]);
        sAt.push(ss ? ss[j] : 0);
      });
      for (let j = 0; j < m; j++) {
        const p = base + 1 + j;
        const q = base + 1 + ((j + 1) % m);
        if (outward > 0) idx.push(base, p, q);
        else idx.push(base, q, p);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aS', new Float32BufferAttribute(sAt, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Stations along a length, closer together at its ends (where its shape turns fastest) — and about its steps. */
function stations(from: number, to: number, count: number, ease = true, breaks: number[] = []): number[] {
  const base = Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count;
    return from + (to - from) * (ease ? 0.5 - 0.5 * Math.cos(Math.PI * t) : t);
  });
  if (!breaks.length) return base;
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const extra = breaks.flatMap((b) => [-0.06, -0.035, -0.02, -0.01, -0.004, 0, 0.004, 0.01, 0.02, 0.035, 0.06].map((d) => b + d)).filter((z) => z > lo && z < hi);
  const all = [...base, ...extra].sort((a, b) => (from < to ? a - b : b - a));
  return all.filter((z, i) => i === 0 || Math.abs(z - all[i - 1]) > 1e-4);
}

/** How far the details lie off the surface they are on (and are drawn over it). */
const LIFT = 0.0025;

/**
 * A surface as it is drawn: its formula, and where its flat pieces meet — the stations along the car and the angles
 * of the points round each cross-section. What lies on it bends at each such ridge as well: laid straight across
 * one, it would dip under the paint there (the line of a seam broken in the middle of a door).
 */
interface Faceted {
  f: Surface;
  zs: number[];
  ss: number[];
  /** The angles go round a closed cross-section. */
  period?: number;
}

/** Where the ridges of a list lie between a and b (not at them): as `t`, 0 at a, 1 at b. */
function crossings(a: number, b: number, ridges: number[], period?: number): number[] {
  if (a === b) return [];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const ts: number[] = [];
  for (const r of ridges) {
    const first = period ? r + Math.ceil((lo - r) / period) * period : r;
    for (let v = first; v < hi; v += period ?? Infinity) if (v > lo + 1e-9) ts.push((v - a) / (b - a));
  }
  return ts;
}

/** A line of (z, s) with a point put in wherever it crosses a ridge of the surface. */
function refine(sk: Faceted, line: [number, number][]): [number, number][] {
  const out: [number, number][] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [z0, s0] = line[i - 1];
    const [z1, s1] = line[i];
    const ts = [...crossings(z0, z1, sk.zs), ...crossings(s0, s1, sk.ss, sk.period)].filter((t) => t > 1e-6 && t < 1 - 1e-6).sort((x, y) => x - y);
    for (const t of ts) out.push([lerp(z0, z1, t), lerp(s0, s1, t)]);
    out.push(line[i]);
  }
  return out;
}

/** Values from a to b at most `step` apart, the ridges between them among them. */
function spans(a: number, b: number, step: number, ridges: number[], period?: number): number[] {
  const n = Math.max(1, Math.ceil(Math.abs(b - a) / step));
  const ts = [...Array.from({ length: n + 1 }, (_, i) => i / n), ...crossings(a, b, ridges, period)].sort((x, y) => x - y);
  return ts.filter((t, i) => i === 0 || t - ts[i - 1] > 1e-6).map((t) => lerp(a, b, t));
}

/**
 * Details lying on the car's surfaces — seams, trims, lamps — gathered into one geometry per material (one draw
 * each): strips along lines and patches of a surface, each lifted a little off it along its normal (each point keeps
 * its angle round the surface, for the panels' shader).
 */
function skinLayer() {
  const pos: number[] = [];
  const nor: number[] = [];
  const sAt: number[] = [];
  const idx: number[] = [];
  const put = (p: Vector3, n: Vector3, lift: number, s: number) => {
    pos.push(p.x + n.x * lift, p.y + n.y * lift, p.z + n.z * lift);
    nor.push(n.x, n.y, n.z);
    sAt.push(wrapS(s));
  };
  return {
    /** A strip `width` wide along a line of (z, s) on a surface. */
    strip(sk: Faceted, line: [number, number][], width: number, lift = LIFT) {
      const at = refine(sk, line);
      const pts = at.map(([z, s]) => pointOn(sk.f, z, s));
      const ns = at.map(([z, s]) => normalOn(sk.f, z, s));
      const base = pos.length / 3;
      const t = new Vector3();
      const side = new Vector3();
      for (let i = 0; i < pts.length; i++) {
        t.subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
        side.crossVectors(ns[i], t).normalize().multiplyScalar(width / 2);
        put(pts[i].clone().add(side), ns[i], lift, at[i][1]);
        put(pts[i].clone().sub(side), ns[i], lift, at[i][1]);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const l = base + i * 2;
        idx.push(l, l + 1, l + 2, l + 1, l + 3, l + 2);
      }
    },
    /** A patch of a surface: a column at each z of `zs`, each of the angles `rows(z)` — as many in every column. */
    patch(sk: Faceted, zs: number[], rows: (z: number) => number[], lift = LIFT) {
      const base = pos.length / 3;
      const cols = zs.map(rows);
      const nv = cols[0].length;
      zs.forEach((z, i) => cols[i].forEach((s) => put(pointOn(sk.f, z, s), normalOn(sk.f, z, s), lift, s)));
      // Faces outward: the winding is checked against the normal in the middle.
      const i0 = Math.floor((zs.length - 1) / 2);
      const j0 = Math.floor((nv - 1) / 2);
      const pm = pointOn(sk.f, zs[i0], cols[i0][j0]);
      const du = pointOn(sk.f, zs[i0 + 1], cols[i0 + 1][j0]).sub(pm);
      const dv = pointOn(sk.f, zs[i0], cols[i0][j0 + 1]).sub(pm);
      const flip = new Vector3().crossVectors(du, dv).dot(normalOn(sk.f, zs[i0], cols[i0][j0])) < 0;
      for (let i = 0; i < zs.length - 1; i++)
        for (let j = 0; j < nv - 1; j++) {
          const a = base + i * nv + j;
          const b = a + nv;
          if (flip) idx.push(a, a + 1, b, b, a + 1, b + 1);
          else idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
    },
    empty: () => !idx.length,
    geometry(): BufferGeometry {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
      g.setAttribute('aS', new Float32BufferAttribute(sAt, 1));
      g.setIndex(idx);
      return g;
    },
  };
}

/** Points along a line: `n` + 1 of them, t from 0 to 1. */
const along = (n: number, fn: (t: number) => [number, number]): [number, number][] => Array.from({ length: n + 1 }, (_, i) => fn(i / n));

/** A tyre: a rounded ring turned about its axle (along x). */
function tyre(rIn: number, rOut: number, half: number): BufferGeometry {
  const c = Math.min(0.05, half * 0.45);
  const pts: Vector2[] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let k = 0; k <= 5; k++) {
      const a = a0 + (k / 5) * (Math.PI / 2);
      pts.push(new Vector2(cx + c * Math.cos(a), cy + c * Math.sin(a)));
    }
  };
  pts.push(new Vector2(rIn, -half));
  corner(rOut - c, -half + c, -Math.PI / 2);
  corner(rOut - c, half - c, 0);
  pts.push(new Vector2(rIn, half));
  const g = new LatheGeometry(pts, 40);
  g.rotateZ(Math.PI / 2);
  return g;
}

/** The soft shadow under the car: a blurred dark patch on the ground. */
function shadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 2, 0, 0);
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.42)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.26)');
  grd.addColorStop(0.85, 'rgba(0,0,0,0.06)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

/* ---------- The panels' tint: a shader made of the body's regions ---------- */

/** A number as GLSL reads a float (always with its point). */
const num = (v: number) => {
  const t = String(Math.round(v * 1e5) / 1e5);
  return /[.e]/.test(t) ? t : `${t}.0`;
};

/** The GLSL that tints a fragment by the region that holds it (the first, as `partOnSurface` reads them). */
function tintGlsl(regions: Region[], on: 'skin' | 'glass', index: (key: PartKey) => number): string {
  const lines = regions
    .filter((r) => r.on === on)
    .map((r) => {
      const c: string[] = [`p.z >= ${num(r.z[0])}`, `p.z <= ${num(r.z[1])}`];
      if (r.side) c.push(r.side > 0 ? 'p.x >= 0.0' : 'p.x < 0.0');
      if (r.y) c.push(`p.y >= ${num(r.y[0])}`, `p.y <= ${num(r.y[1])}`);
      if (r.s) c.push(`s >= ${num(r.s[0])} + ${num(r.s[1])} * p.z`, `s <= ${num(r.s[2])} + ${num(r.s[3])} * p.z`);
      return `  if (${c.join(' && ')}) return uCarTint[${index(r.key)}];`;
    });
  return `
varying vec3 vCarP;
varying float vCarS;
vec4 carTint() {
  vec3 p = vCarP;
  float s = vCarS;
  if (p.x < 0.0) {
    s = 3.14159265 - s;
    if (s < -1.5707963) s += 6.2831853;
    if (s >= 4.7123890) s -= 6.2831853;
  }
${lines.join('\n')}
  return vec4(0.0);
}
`;
}

/** A material whose panels are tinted: what the job card writes of a point is what is coloured. */
function tinted<M extends MeshPhongMaterial>(m: M, key: string, glsl: string, uniform: { value: Vector4[] }): M {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uCarTint = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aS;\nvarying vec3 vCarP;\nvarying float vCarS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarP = position;\nvCarS = aS;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec4 uCarTint[${uniform.value.length}];\n${glsl}`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );\n{ vec4 tc = carTint(); diffuseColor.rgb = mix(diffuseColor.rgb, tc.rgb, tc.a); }');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** A part's tint: its colour and how much of it. */
export type Tints = Map<PartKey, { color: string; amount: number }>;

/**
 * The car itself: meshes in one group, and those a tap can land on (each knows its part, or the surface it lies on);
 * `details` adds what lies on the body (seams, trims, lamps, handles, mirrors) — done after the car is first drawn, so
 * the job card opens as quickly as without them; `tint` colours the parts.
 */
function buildCar(shape: BodyShape): { car: Group; touchable: Object3D[]; details: () => void; tint: (t: Tints) => void; dispose: () => void } {
  const spec = BODIES[shape];
  const M = bodyMath(shape);
  const { skin, glass: glass0, glassAt, sAtHeight, waist, underside, zEnd } = M;
  const L = spec.length;
  const W = spec.width;
  const car = new Group();
  const geos: BufferGeometry[] = [];
  const mats: Material[] = [];
  const mat = <T extends Material>(m: T) => (mats.push(m), m);
  const geo = <G extends BufferGeometry>(g: G) => (geos.push(g), g);

  // The parts the shader and the tagged meshes tint: each its place in the tint array.
  const regions = regionsOf(shape);
  const keys: PartKey[] = [];
  const index = (k: PartKey) => {
    let i = keys.indexOf(k);
    if (i < 0) i = keys.push(k) - 1;
    return i;
  };
  for (const r of regions) index(r.key);
  // (The shader knows the regions' parts; a mesh that is one part has its own colour.)
  const shaded = keys.length;
  const tintUniform = { value: keys.map(() => new Vector4(0, 0, 0, 0)) };
  const skinGlsl = tintGlsl(regions, 'skin', index);
  const glassGlsl = tintGlsl(regions, 'glass', index);
  const sillGlsl = tintGlsl(
    regions.filter((r) => r.key.startsWith('sill.')),
    'skin',
    index,
  );
  // Meshes that are one part each: tinted by their own material's colour.
  const tagged: { key: PartKey; mat: MeshPhongMaterial | MeshLambertMaterial; base: Color }[] = [];

  const paint = mat(tinted(new MeshPhongMaterial({ color: 0xe9ecef, specular: 0x9aa1a9, shininess: 80 }), `car-${shape}-paint`, skinGlsl, tintUniform));
  const glass = mat(tinted(new MeshPhongMaterial({ color: 0x263240, specular: 0xb8c4d0, shininess: 120 }), `car-${shape}-glass`, glassGlsl, tintUniform));
  const rubber = mat(new MeshLambertMaterial({ color: 0x25272a, side: DoubleSide }));
  const metal = mat(new MeshPhongMaterial({ color: 0xc9cdd3, specular: 0xffffff, shininess: 90 }));
  const trim = mat(new MeshPhongMaterial({ color: 0x2c3036, specular: 0x555555, shininess: 40 }));
  const plate = mat(new MeshLambertMaterial({ color: 0xffffff }));
  const touchable: Object3D[] = [];
  /** A mesh: on a surface (its part read from where a tap lands), or one part (`key`, its own colour to tint). */
  const add = (g: BufferGeometry, m: Material, at?: [number, number, number], who?: { on: 'skin' | 'glass' } | { key: PartKey } | null) => {
    let material = m;
    if (who && 'key' in who && (m instanceof MeshPhongMaterial || m instanceof MeshLambertMaterial)) {
      const own = mat(m.clone());
      tagged.push({ key: who.key, mat: own, base: own.color.clone() });
      index(who.key);
      material = own;
    }
    const mesh = new Mesh(geo(g), material);
    if (at) mesh.position.set(...at);
    mesh.userData = who ?? {};
    car.add(mesh);
    if (who !== null) touchable.push(mesh);
    return mesh;
  };

  // The body and the glass as drawn (their stations and the points round them): what lies on them follows that.
  const BODY: Faceted = { f: skin, zs: stations(-zEnd, zEnd, 110, true, spec.breaks), ss: Array.from({ length: 44 }, (_, j) => (j / 44) * PI * 2), period: PI * 2 };
  const G = spec.glass;
  const GLASS: Faceted = { f: glass0, zs: stations(G.z[0], G.z[1], G.stations, false, G.breaks), ss: Array.from({ length: 27 }, (_, j) => (PI * j) / 26) };
  add(
    loft(
      BODY.zs.map((z) => ringOf(skin, z, BODY.ss.length)),
      true,
      true,
      BODY.ss.map(wrapS),
    ),
    paint,
    undefined,
    { on: 'skin' },
  );
  add(
    loft(
      GLASS.zs.map((z) => archOf(glass0, z, GLASS.ss.length - 1)),
      false,
      false,
      GLASS.ss,
    ),
    glass,
    undefined,
    { on: 'glass' },
  );
  // The roof: the top of the glass between the windscreen and the rear window, in the car's colour, lying on it.
  const half = spec.roof.half;
  add(
    loft(
      stations(spec.roof.z[0], spec.roof.z[1], Math.max(30, Math.round((spec.roof.z[1] - spec.roof.z[0]) * 22)), false).map((z) => archOf(glassAt(0.008), z, 18, PI / 2 - half, PI / 2 + half)),
      false,
    ),
    mat(new MeshPhongMaterial({ color: 0xe9ecef, specular: 0x9aa1a9, shininess: 80 })),
    undefined,
    { key: 'roof' },
  );

  /* What a damage is told by: panels, their seams, trims, lamps. */
  const details = () => {
    // What lies on the surfaces is drawn over them (and lifted a little off them).
    const over = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const seamInk = mat(new MeshBasicMaterial({ color: 0x3a4048, ...over }));
    // (The dark trims are tinted only as the sills they are: an arch's lip is not the door above it.)
    const trimOn = mat(tinted(new MeshPhongMaterial({ color: 0x2c3036, specular: 0x555555, shininess: 40, ...over }), `car-${shape}-trim`, sillGlsl, tintUniform));
    const paintOn = mat(new MeshPhongMaterial({ color: 0xe9ecef, specular: 0x9aa1a9, shininess: 80, ...over }));
    const postOn = mat(new MeshPhongMaterial({ color: 0x2c3036, specular: 0x555555, shininess: 40, ...over }));
    const lampOn = mat(new MeshPhongMaterial({ color: 0x4f5964, specular: 0xffffff, shininess: 150, ...over }));
    const lensOn = mat(new MeshPhongMaterial({ color: 0xe4ebf2, emissive: 0x58636f, specular: 0xffffff, shininess: 150, ...over }));
    const tailOn = mat(new MeshPhongMaterial({ color: 0xe03131, emissive: 0x4a0b0b, specular: 0xffffff, shininess: 100, ...over }));
    const bedOn = mat(new MeshPhongMaterial({ color: 0x3b4047, specular: 0x333333, shininess: 20, ...over }));
    const seams = skinLayer();
    const trims = skinLayer();
    const SEAM = 0.008;
    const k = spec.mirror.scale ?? 1;
    const mirrorPaint = mat(new MeshPhongMaterial({ color: 0xe9ecef, specular: 0x9aa1a9, shininess: 80 }));
    const mirrorGlass = mat(new MeshPhongMaterial({ color: 0x263240, specular: 0xb8c4d0, shininess: 120 }));
    const handleGeo = geo(new SphereGeometry(1, 14, 8).scale(0.014, 0.017, 0.07));
    const mirrorGeo = geo(new SphereGeometry(1, 18, 12).scale(0.055 * k, 0.06 * k, 0.1 * k));
    const mirrorGlassGeo = geo(new SphereGeometry(1, 14, 8).scale(0.045 * k, 0.048 * k, 0.012 * k));
    const armGeo = geo(new BoxGeometry(0.13 * k, 0.03 * k, 0.06 * k));
    const [s0, s1] = spec.seam;
    const { front: bf, rear: br } = spec.bumpers;
    for (const side of [1, -1] as const) {
      const lr = side > 0 ? 'l' : 'r';
      // The same place on either side: the right side is the left one mirrored.
      const S = (s: number) => (side > 0 ? s : PI - s);
      const seam = (line: [number, number][]) => seams.strip(BODY, line.map(([z, s]) => [z, S(s)]), SEAM);
      // The doors and the panels of the side: the line between each two.
      const segs = side > 0 ? spec.sides.l : spec.sides.r;
      for (const g of segs.slice(0, -1)) seam(along(16, (t) => [g.to, lerp(s0, s1, t)]));
      // … and the pillars between the side windows, up the glass.
      for (const post of spec.posts) {
        const layer = skinLayer();
        layer.patch(GLASS, spans(post.z[1], post.z[0], 0.05, GLASS.zs), () => spans(S(0), S(PI / 2 - half + 0.05), 0.1, GLASS.ss), 0.003);
        add(layer.geometry(), postOn, undefined, { key: `${post.part}.${lr}` });
      }
      // The bonnet, the boot lid, the bed: along the wings, and across (to the middle; the other side draws the rest).
      for (const top of spec.tops) {
        if (top.lid && top.s !== undefined) {
          const [z0, z1] = top.lid;
          const s = top.s;
          seam(along(24, (t) => [lerp(z0, z1, t), s]));
          seam(along(10, (t) => [z0, lerp(s, PI / 2, t)]));
          seam(along(10, (t) => [z1, lerp(s, PI / 2, t)]));
        }
        // A tailgate's (rear doors') edge down the side, from the bumper to the top of the body.
        if (top.edge !== undefined) {
          const z = top.edge;
          const from = top.above ?? br.y;
          seam(along(12, (t) => [z, sAtHeight(z, lerp(from, waist(z) - 0.02, t))]));
        }
      }
      // The bumpers: where each meets the wing and the lamps, round the nose and the tail, and down to the arch.
      for (const [y, zA, zTip] of [
        [bf.y, bf.z, zEnd - 0.004],
        [br.y, br.z, -zEnd + 0.004],
      ]) {
        seam(
          along(30, (t) => {
            const z = lerp(zA, zTip, t);
            return [z, sAtHeight(z, y)];
          }),
        );
        seam(along(8, (t) => [zA, sAtHeight(zA, lerp(y, underside(zA) + 0.1, t))]));
      }
      // The sills under the doors, arch to arch, and the lips of the wheel arches: dark, as on the car.
      // (The body's own stations and points round it give these their shape; few more are needed between them.)
      const lower = (a: number, b: number) => () => spans(S(a), S(b), 0.3, BODY.ss, BODY.period);
      if (spec.sill) trims.patch(BODY, spans(spec.sill.z[0], spec.sill.z[1], 0.3, BODY.zs), lower(spec.sill.s[0], spec.sill.s[1]));
      const arches = spec.wheel.arches ?? [true, true];
      spec.wheel.zs.forEach((zw, i) => {
        if (arches[i]) trims.patch(BODY, spans(zw - spec.wheel.arch - 0.04, zw + spec.wheel.arch + 0.04, 0.12, BODY.zs), lower(spec.lips[0], spec.lips[1]));
      });
      // The pillars of the windscreen and of the rear window, in the car's colour: the glass reads as windows.
      for (const d of [spec.front, spec.rear]) {
        const layer = skinLayer();
        layer.strip(GLASS, along(16, (t) => [lerp(d.from[0], d.to[0], t), S(lerp(d.from[1], d.to[1], t))]), d.w, 0.003);
        add(layer.geometry(), paintOn, undefined, { key: `${d.part}.${lr}` });
      }
      // Lamps shaped to the corners: the headlights wrap round from the nose to the wing — a dark housing, a bright
      // lens in it — and the tail lights round the tail.
      const { head, lens, tail } = spec.lamps;
      for (const [lamp, m, key, lift] of [
        [head, lampOn, `headlight.${lr}`, 0.004],
        [lens, lensOn, `headlight.${lr}`, 0.006],
        [tail, tailOn, `taillight.${lr}`, 0.004],
      ] as const) {
        const layer = skinLayer();
        // (Kept inside the body where it drops at its ends: a lamp over its top would spread across the whole tail.)
        const within = (z: number, y: number) => clamp(y, underside(z) + 0.03, waist(z) - 0.035);
        layer.patch(BODY, spans(lamp.z[0], lamp.z[1], 0.04, BODY.zs), (z) => Array.from({ length: 5 }, (_, j) => S(sAtHeight(z, within(z, lerp(lamp.y[0], lamp.y[1], j / 4))))), lift);
        add(layer.geometry(), m, undefined, { key });
      }
      // Door handles, near each door's back edge.
      for (const z of spec.handles.zs) {
        const s = S(sAtHeight(z, spec.handles.y));
        const p = pointOn(skin, z, s).addScaledVector(normalOn(skin, z, s), 0.011);
        const h = new Mesh(handleGeo, metal);
        h.position.copy(p);
        h.userData = { on: 'skin' };
        car.add(h);
        touchable.push(h);
      }
      // Mirrors: the housing on an arm, its glass to the back.
      const mr = spec.mirror;
      const parts: [BufferGeometry, Material, number, number, number][] = [
        [mirrorGeo, mirrorPaint, side * mr.x, mr.y, mr.z],
        [armGeo, trim, side * (mr.x - 0.1 * k), mr.y - 0.032 * k, mr.z + 0.03 * k],
        [mirrorGlassGeo, mirrorGlass, side * (mr.x + 0.003), mr.y, mr.z - 0.098 * k],
      ];
      for (const [g, m, x, y, z] of parts) add(g, m, [x, y, z], { key: `mirror.${lr}` });
    }
    add(seams.geometry(), seamInk, undefined, { on: 'skin' });
    if (!trims.empty()) add(trims.geometry(), trimOn, undefined, { on: 'skin' });
    // A pickup's bed: its floor dark between the rails.
    if (spec.bed) {
      const layer = skinLayer();
      layer.patch(BODY, spans(spec.bed.z[0], spec.bed.z[1], 0.06, BODY.zs), () => spans(spec.bed!.s, PI - spec.bed!.s, 0.12, BODY.ss, BODY.period), 0.004);
      add(layer.geometry(), bedOn, undefined, { key: 'bed' });
    }
    // Roof rails (an SUV): two dark bars along the roof.
    if (spec.roof.rails) {
      const [r0, r1] = spec.roof.rails;
      for (const side of [1, -1]) {
        const layer = skinLayer();
        const s = side > 0 ? PI / 2 - half * 0.82 : PI / 2 + half * 0.82;
        layer.strip({ f: glassAt(0.03), zs: GLASS.zs, ss: GLASS.ss }, along(20, (t) => [lerp(r0, r1, t), s]), 0.045, 0.012);
        add(layer.geometry(), postOn, undefined, { key: 'roof' });
      }
    }
  };

  const tyreGeo = geo(tyre(spec.wheel.hole, spec.wheel.r, spec.wheel.w));
  const rimGeo = geo(new CylinderGeometry(spec.wheel.rim, spec.wheel.rim, spec.wheel.w * 1.74, 30).rotateZ(Math.PI / 2));
  const hubGeo = geo(new CylinderGeometry(0.06, 0.06, spec.wheel.w * 1.87, 16).rotateZ(Math.PI / 2));
  for (const w of wheelsOf(shape))
    for (const side of [-1, 1])
      for (const x of w.x) {
        const at: [number, number, number] = [side * x, spec.wheel.r, w.z];
        const key = `${w.part}.${side > 0 ? 'l' : 'r'}`;
        add(tyreGeo, rubber, at, { key });
        add(rimGeo, metal, at, { key });
        add(hubGeo, trim, at, { key });
      }
  // The grille and the plates.
  const g = spec.grille;
  add(new BoxGeometry(g.w, g.h, 0.06), trim, [0, g.y, zEnd - 0.025], { key: 'grille' });
  add(new BoxGeometry(0.5, 0.11, 0.02), plate, [0, spec.plates.front, zEnd + 0.012], { key: partOnSurface(shape, 'skin', { x: 0, y: spec.plates.front, z: zEnd }) });
  add(new BoxGeometry(0.5, 0.11, 0.02), plate, [0, spec.plates.rear, -zEnd - 0.012], { key: partOnSurface(shape, 'skin', { x: 0, y: spec.plates.rear, z: -zEnd }) });
  // A truck's chassis under its box: dark rails (nothing to tap).
  if (spec.chassis) {
    const c = spec.chassis;
    for (const side of [1, -1]) add(new BoxGeometry(0.12, c.y[1] - c.y[0], c.z[1] - c.z[0]), trim, [side * c.x, (c.y[0] + c.y[1]) / 2, (c.z[0] + c.z[1]) / 2], null);
  }
  const tex = shadowTexture();
  const shadow = new Mesh(geo(new PlaneGeometry(W + 0.78, L + 1.0)), mat(new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.003;
  shadow.renderOrder = -1;
  car.add(shadow);
  const c = new Color();
  return {
    car,
    touchable,
    details,
    tint(t: Tints) {
      keys.slice(0, shaded).forEach((k, i) => {
        const v = t.get(k);
        if (v) {
          c.set(v.color);
          tintUniform.value[i].set(c.r, c.g, c.b, v.amount);
        } else tintUniform.value[i].set(0, 0, 0, 0);
      });
      for (const m of tagged) {
        const v = t.get(m.key);
        m.mat.color.copy(m.base);
        if (v) m.mat.color.lerp(c.set(v.color), v.amount);
      }
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      tex.dispose();
    },
  };
}

/** Whether this device draws WebGL at all (else the job card keeps its drawings). */
export function webglOk(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export type CarView = DamageView | '3d';

/** A point tapped on the car: its side, its place on that side's drawing, the part under the finger. */
export interface CarTap {
  view: DamageView;
  x: number;
  y: number;
  part: PartKey;
}

export interface CarScene {
  /** The points on the car (the picked one stands out), and the parts they are on tinted. */
  setMarks(marks: DamageMark[], picked: string | null): void;
  /** Turn to a side (or the three-quarter view), the whole car in sight; smoothly unless `now`. */
  turnTo(view: CarView, now?: boolean): void;
  /** Turn to face a point. */
  face(mark: DamageMark): void;
  /** Back to the whole car (from close up), the side it is turned to kept. */
  resetZoom(): void;
  dispose(): void;
}

interface Anchor {
  key: string;
  point: Vector3;
  normal: Vector3;
}

/** Where the camera is: turned round the car, raised, how close (1 — the whole car), and the point it looks at. */
interface Pose {
  turn: number;
  rise: number;
  zoom: number;
  target: Vector3;
}

/** How a part is tinted: in the colour of its (first) damage — the picked point's part more. */
function tintsOf(shape: BodyShape, marks: DamageMark[], picked: string | null): Tints {
  const out: Tints = new Map();
  for (const m of marks) {
    const key = partOfMark(shape, m);
    const amount = m.id === picked ? 0.62 : 0.42;
    const known = out.get(key);
    if (!known || known.amount < amount) out.set(key, { color: DAMAGE_COLORS[m.type], amount });
  }
  return out;
}

/** The car on a canvas: its renderer, scene and camera, and how the camera stands for a side. */
function stage(canvas: HTMLCanvasElement, shape: BodyShape, opts: { keep?: boolean; detailed?: boolean } = {}) {
  const spec = BODIES[shape];
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power', preserveDrawingBuffer: !!opts.keep });
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.05, 120);
  const built = buildCar(shape);
  if (opts.detailed) built.details();
  scene.add(built.car);
  scene.add(new HemisphereLight(0xffffff, 0x7d8996, 1.35));
  const key = new DirectionalLight(0xffffff, 2.6);
  key.position.set(3.5, 7, 4.5);
  scene.add(key);
  const rim = new DirectionalLight(0xdfe8ff, 0.9);
  rim.position.set(-5, 3, -4);
  scene.add(rim);
  // The point the camera looks at when the whole car is in sight, and the car's box about it.
  const center = new Vector3(0, spec.height * 0.43, 0);
  const corners = [-1, 1].flatMap((x) => [0, spec.height + 0.05].flatMap((y) => [-1, 1].map((z) => new Vector3(x * (spec.width / 2 + 0.07), y - center.y, z * (spec.length / 2 + 0.03)))));
  /** The distance that keeps the whole car in sight from this direction (its box's corners inside the picture). */
  const fit = (dir: Vector3, margin = 0.9) => {
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize();
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    const up = new Vector3().crossVectors(dir, right).normalize();
    const tanV = Math.tan(rad(camera.fov / 2)) * margin;
    const tanH = tanV * camera.aspect;
    let d = 2;
    for (const c of corners) {
      const depth = c.dot(dir);
      d = Math.max(d, depth + Math.abs(c.dot(right)) / tanH, depth + Math.abs(c.dot(up)) / tanV);
    }
    return d;
  };
  const dirOf = (turn: number, rise: number) => {
    const t = rad(turn);
    const r = rad(rise);
    return new Vector3(Math.sin(t) * Math.cos(r), Math.sin(r), Math.cos(t) * Math.cos(r));
  };
  const place = (turn: number, rise: number, zoom: number, target: Vector3, margin = 0.9) => {
    const dir = dirOf(turn, rise);
    camera.position.copy(target).addScaledVector(dir, fit(dir, margin) / zoom);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };
  /* Where a kept point is on this car: its ray from outside its side, on the car's meshes. */
  const raycaster = new Raycaster();
  const dims = dimsOf(shape);
  const anchorFor = (m: DamageMark): Anchor => {
    const k = `${m.view}:${m.x}:${m.y}`;
    // Its ray from outside its side; a mark just off the car's outline (the drawings are drawings) is drawn in a little.
    for (let i = 0; i <= 6; i++) {
      const f = i * 0.12;
      const { from, dir } = rayOfMark(m.view, m.x + (0.5 - m.x) * f, m.y + (0.5 - m.y) * f, dims);
      raycaster.set(new Vector3(from.x, from.y, from.z), new Vector3(dir.x, dir.y, dir.z));
      const hit = raycaster.intersectObjects(built.touchable, false)[0];
      if (hit?.face) return { key: k, point: hit.point.clone(), normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld) };
    }
    const { from, dir } = rayOfMark(m.view, m.x, m.y, dims);
    const far = Math.max(6, spec.length) - 1;
    return { key: k, point: new Vector3(from.x + dir.x * far, from.y + dir.y * far, from.z + dir.z * far), normal: new Vector3(-dir.x, -dir.y, -dir.z) };
  };
  /** The part a tap lands on: the mesh's own, or where on its surface. */
  const partOfHit = (object: Object3D, point: Vector3): PartKey => {
    const who = object.userData as { key?: PartKey; on?: 'skin' | 'glass' };
    if (who.key) return who.key;
    if (who.on) return partOnSurface(shape, who.on, point);
    return pillarAt(shape, point);
  };
  return { spec, renderer, scene, camera, built, center, fit, dirOf, place, raycaster, anchorFor, partOfHit, dims };
}

/** The views of the car in its PDF: the three-quarters front left and rear right, each side, from above. */
export type CarShot = 'front3' | 'rear3' | 'left' | 'right' | 'front' | 'rear' | 'top';
const SHOTS: Record<CarShot, { turn: number; rise: number }> = {
  front3: { turn: 38, rise: 20 },
  rear3: { turn: -142, rise: 20 },
  left: { turn: 90, rise: 3 },
  right: { turn: -90, rise: 3 },
  front: { turn: 0, rise: 4 },
  rear: { turn: 180, rise: 4 },
  // From above, lying along the picture (the front to the left, as from its left side).
  top: { turn: 90, rise: 89.5 },
};

/** A picture of the car for the PDF: a JPEG on white, cropped to the car (its size in pixels). */
export interface CarPicture {
  url: string;
  w: number;
  h: number;
}

/** Each view's frame (a side is long and low, the front and the back square-ish). */
const FRAMES: Record<CarShot, { w: number; h: number }> = {
  front3: { w: 1300, h: 860 },
  rear3: { w: 1300, h: 860 },
  left: { w: 1700, h: 680 },
  right: { w: 1700, h: 680 },
  front: { w: 1000, h: 820 },
  rear: { w: 1000, h: 820 },
  top: { w: 1700, h: 680 },
};

/**
 * The car drawn from its sides for the job card's PDF: each view a JPEG on white cropped to the car, the damaged parts
 * tinted in their damage's colour, each point a numbered pin where it is (only those its side shows) — big enough to read
 * on paper. Off the screen, then let go.
 */
export async function carPictures(shape: BodyShape, marks: DamageMark[], views: CarShot[]): Promise<Partial<Record<CarShot, CarPicture>>> {
  const canvas = document.createElement('canvas');
  const s = stage(canvas, shape, { keep: true, detailed: true });
  const out: Partial<Record<CarShot, CarPicture>> = {};
  try {
    s.renderer.setPixelRatio(1);
    s.renderer.setClearColor(0xffffff, 1);
    s.built.tint(tintsOf(shape, marks, null));
    const anchors = marks.map((m) => ({ m, a: s.anchorFor(m) }));
    const flat = document.createElement('canvas');
    const g = flat.getContext('2d', { willReadFrequently: true })!;
    const eye = new Vector3();
    const p = new Vector3();
    for (const view of views) {
      const { w, h } = FRAMES[view];
      s.renderer.setSize(w, h, false);
      s.camera.aspect = w / h;
      s.camera.updateProjectionMatrix();
      const pose = SHOTS[view];
      s.place(pose.turn, pose.rise, 1, s.center, 0.97);
      s.renderer.render(s.scene, s.camera);
      flat.width = w;
      flat.height = h;
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.drawImage(canvas, 0, 0);
      const r = Math.round(Math.max(w, h) * 0.022);
      anchors.forEach(({ m, a }, i) => {
        eye.copy(s.camera.position).sub(a.point).normalize();
        if (a.normal.dot(eye) <= 0.12) return;
        p.copy(a.point).project(s.camera);
        const x = ((p.x + 1) / 2) * w;
        const y = ((1 - p.y) / 2) * h;
        g.beginPath();
        g.arc(x, y, r + 4, 0, PI * 2);
        g.fillStyle = '#ffffff';
        g.shadowColor = 'rgba(0,0,0,0.35)';
        g.shadowBlur = 8;
        g.fill();
        g.shadowBlur = 0;
        g.beginPath();
        g.arc(x, y, r, 0, PI * 2);
        g.fillStyle = DAMAGE_COLORS[m.type];
        g.fill();
        g.fillStyle = '#ffffff';
        g.font = `700 ${Math.round(r * 1.2)}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(i + 1), x, y + r * 0.06);
      });
      // Cropped to what is drawn (the car, its shadow, its pins), a little room round it.
      const px = g.getImageData(0, 0, w, h).data;
      let x0 = w;
      let y0 = h;
      let x1 = 0;
      let y1 = 0;
      for (let y = 0; y < h; y += 2)
        for (let x = 0; x < w; x += 2) {
          const k = (y * w + x) * 4;
          if (px[k] < 238 || px[k + 1] < 238 || px[k + 2] < 238) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      if (x1 <= x0 || y1 <= y0) continue;
      const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
      const cx = Math.max(0, x0 - pad);
      const cy = Math.max(0, y0 - pad);
      const cw = Math.min(w, x1 + pad) - cx;
      const ch = Math.min(h, y1 + pad) - cy;
      const crop = document.createElement('canvas');
      crop.width = cw;
      crop.height = ch;
      crop.getContext('2d')!.drawImage(flat, cx, cy, cw, ch, 0, 0, cw, ch);
      out[view] = { url: crop.toDataURL('image/jpeg', 0.9), w: cw, h: ch };
      // Let the browser breathe between views.
      await new Promise((res) => setTimeout(res, 0));
    }
  } finally {
    s.built.dispose();
    s.renderer.dispose();
    s.renderer.forceContextLoss();
  }
  return out;
}

/**
 * The 3D car in `host` (its canvas and the points' pins go in there): a tap on the car — `onTap` with the side, the
 * place on its drawing and the part (not when `locked`); a tap on a pin — `onPick`; a turn by the finger — `onTurn`;
 * close up or back to the whole car — `onZoom`.
 */
export function createCarScene(
  host: HTMLElement,
  opts: {
    shape: BodyShape;
    onTap: (at: CarTap) => void;
    onPick: (id: string) => void;
    onTurn: () => void;
    onZoom?: (closeUp: boolean) => void;
    locked: boolean;
  },
): CarScene {
  const canvas = document.createElement('canvas');
  canvas.className = 'car3d-canvas';
  host.appendChild(canvas);
  const pinsHost = document.createElement('div');
  pinsHost.className = 'car3d-pins';
  host.appendChild(pinsHost);

  const shape = opts.shape;
  const st = stage(canvas, shape);
  const { renderer, scene, camera, built, center: CENTER, spec } = st;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const { touchable, details } = built;
  const ZOOM_MAX = spec.zoomMax ?? 5;
  // The details come right after the car is first on the screen (and the points are found on them again).
  let detailed = false;
  let detailTimer = 0;

  let turn = VIEW_ANGLES['3d'].turn;
  let rise = VIEW_ANGLES['3d'].rise;
  let zoom = 1;
  const target = CENTER.clone();
  let width = 1;
  let height = 1;

  const dirNow = () => st.dirOf(turn, rise);
  const place = () => st.place(turn, rise, zoom, target);
  /** Half the picture's height, in metres, where the camera looks (at the point it looks at). */
  const halfHeight = () => (st.fit(dirNow()) / zoom) * Math.tan(rad(camera.fov / 2));
  const axes = () => {
    place();
    return { right: new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up: new Vector3().setFromMatrixColumn(camera.matrixWorld, 1) };
  };
  /** Close up, the camera may look at another part of the car — the closer, the further from the middle. */
  const keepNear = () => {
    const room = 1 - 1 / zoom;
    const hw = spec.width / 2 + 0.09;
    target.set(clamp(target.x, -hw * room, hw * room), clamp(target.y, CENTER.y - CENTER.y * 0.8 * room, CENTER.y + spec.height * 0.52 * room), clamp(target.z, (-spec.length / 2) * room, (spec.length / 2) * room));
  };
  let closeUp = false;
  const tellZoom = () => {
    const now = zoom > 1.03;
    if (now !== closeUp) {
      closeUp = now;
      opts.onZoom?.(now);
    }
  };
  /** Closer by `f` (further when < 1) to the place under (cx, cy): it stays under the fingers. */
  const zoomAt = (f: number, cx: number, cy: number) => {
    const next = clamp(zoom * f, 1, ZOOM_MAX);
    if (next === zoom) return;
    const r = canvas.getBoundingClientRect();
    const nx = ((cx - r.left) / Math.max(1, r.width)) * 2 - 1;
    const ny = 1 - ((cy - r.top) / Math.max(1, r.height)) * 2;
    const { right, up } = axes();
    const h = halfHeight();
    const h2 = (h * zoom) / next;
    target.addScaledVector(right, nx * camera.aspect * (h - h2)).addScaledVector(up, ny * (h - h2));
    zoom = next;
    if (zoom <= 1) target.copy(CENTER);
    keepNear();
    tellZoom();
  };
  /** Moved with the fingers (pixels): the car follows them. */
  const panBy = (dx: number, dy: number) => {
    if (zoom <= 1) return;
    const { right, up } = axes();
    const k = (2 * halfHeight()) / Math.max(1, height);
    target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    keepNear();
  };

  /* The pins of the points: placed over the picture every frame, hidden when their side faces away. */
  const raycaster = st.raycaster;
  let marks: DamageMark[] = [];
  let picked: string | null = null;
  const anchors = new Map<string, Anchor>();
  const pins = new Map<string, HTMLButtonElement>();
  const anchorOf = (m: DamageMark): Anchor => {
    const key = `${m.view}:${m.x}:${m.y}`;
    const known = anchors.get(m.id);
    if (known?.key === key) return known;
    const found = st.anchorFor(m);
    anchors.set(m.id, found);
    return found;
  };
  const toEye = new Vector3();
  const projected = new Vector3();
  const placePins = () => {
    marks.forEach((m) => {
      const pin = pins.get(m.id);
      if (!pin) return;
      const a = anchorOf(m);
      toEye.copy(camera.position).sub(a.point).normalize();
      const facing = a.normal.dot(toEye) > 0.08;
      projected.copy(a.point).project(camera);
      const x = ((projected.x + 1) / 2) * width;
      const y = ((1 - projected.y) / 2) * height;
      pin.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      pin.style.opacity = facing ? '1' : '0';
      pin.style.pointerEvents = facing ? 'auto' : 'none';
    });
  };

  /* Drawing: one frame when asked; frames on while a move eases or the car coasts. */
  let frame = 0;
  let tween: { from: Pose; to: Pose; t0: number; ms: number } | null = null;
  let coast: { vt: number; vr: number; last: number } | null = null;
  const draw = (now: number) => {
    frame = 0;
    let more = false;
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      turn = lerp(tween.from.turn, tween.to.turn, e);
      rise = lerp(tween.from.rise, tween.to.rise, e);
      zoom = lerp(tween.from.zoom, tween.to.zoom, e);
      target.lerpVectors(tween.from.target, tween.to.target, e);
      tellZoom();
      if (k < 1) more = true;
      else tween = null;
    } else if (coast) {
      const dt = Math.min(48, now - coast.last);
      coast.last = now;
      turn += coast.vt * dt;
      rise = clamp(rise + coast.vr * dt, 2, 89);
      const fade = Math.pow(0.9935, dt);
      coast.vt *= fade;
      coast.vr *= fade;
      if (Math.abs(coast.vt) + Math.abs(coast.vr) > 0.004) more = true;
      else coast = null;
    }
    place();
    renderer.render(scene, camera);
    placePins();
    if (!detailed) {
      detailed = true;
      detailTimer = window.setTimeout(() => {
        details();
        built.tint(tintsOf(shape, marks, picked));
        anchors.clear();
        request();
      }, 0);
    }
    if (more) frame = requestAnimationFrame(draw);
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  /** Ease to a pose (the turn the short way round). */
  const easeTo = (to: Omit<Pose, 'target'> & { target?: Vector3 }) => {
    let goal = to.turn;
    while (goal - turn > 180) goal -= 360;
    while (goal - turn < -180) goal += 360;
    coast = null;
    tween = { from: { turn, rise, zoom, target: target.clone() }, to: { turn: goal, rise: to.rise, zoom: to.zoom, target: (to.target ?? CENTER).clone() }, t0: performance.now(), ms: 520 };
    request();
  };

  const resize = () => {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    request();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  /*
   * The fingers. One: a drag turns the car round (and over, from the side to above); a tap — short, still, the car
   * standing — puts a point. Two: closer or further, to the place between them, and moved along with them; the
   * gesture puts no point, nor does the finger left on the glass after it (it turns the car from where it is).
   */
  const fingers = new Map<number, { x: number; y: number }>();
  let press: { id: number; x0: number; y0: number; x: number; y: number; t0: number; moved: boolean; tap: boolean; v: [number, number, number][] } | null = null;
  let pinch: { d: number; mx: number; my: number } | null = null;
  let wheelEnd = 0;
  const two = () => {
    const [a, b] = [...fingers.values()];
    return { d: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  /** Let go a hair away from the whole car: back to it. */
  const settle = () => {
    if (zoom > 1 && zoom < 1.06) easeTo({ turn, rise, zoom: 1 });
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A touch that catches the car while it moves only stops it.
    const moving = !!(tween || coast);
    tween = null;
    coast = null;
    if (fingers.size === 1) {
      press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), moved: false, tap: !moving, v: [] };
    } else if (fingers.size === 2) {
      press = null;
      pinch = two();
    }
  };
  const onMove = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX;
    f.y = e.clientY;
    if (pinch && fingers.size >= 2) {
      const now = two();
      zoomAt(now.d / pinch.d, now.mx, now.my);
      panBy(now.mx - pinch.mx, now.my - pinch.my);
      pinch = now;
      request();
      return;
    }
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    press.x = e.clientX;
    press.y = e.clientY;
    if (!press.moved && Math.hypot(e.clientX - press.x0, e.clientY - press.y0) > (e.pointerType === 'mouse' ? 5 : 9)) {
      press.moved = true;
      opts.onTurn();
    }
    if (!press.moved) return;
    // Close up, the same move turns it less (the place looked at stays under the finger longer).
    const k = 1 / Math.sqrt(zoom);
    turn -= dx * 0.42 * k;
    rise = clamp(rise + dy * 0.32 * k, 2, 89);
    press.v.push([e.timeStamp, dx * k, dy * k]);
    if (press.v.length > 6) press.v.shift();
    request();
  };
  const onUp = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (pinch) {
      if (fingers.size >= 2) {
        pinch = two();
        return;
      }
      pinch = null;
      // The finger still down turns the car from where it is now — and puts no point when it lets go.
      const [rest] = [...fingers.entries()];
      press = rest ? { id: rest[0], x0: rest[1].x, y0: rest[1].y, x: rest[1].x, y: rest[1].y, t0: performance.now(), moved: true, tap: false, v: [] } : null;
      settle();
      return;
    }
    if (!press || e.pointerId !== press.id) return;
    const d = press;
    press = null;
    // Taken away by the system (a swipe of the phone's own): nothing happens.
    if (e.type === 'pointercancel') return;
    if (!d.moved) {
      if (d.tap && performance.now() - d.t0 < 700) tap(e.clientX, e.clientY);
      return;
    }
    // Let go while moving: the car coasts on a little.
    const recent = d.v.filter(([ts]) => e.timeStamp - ts < 90);
    if (recent.length >= 2) {
      const span = Math.max(16, recent[recent.length - 1][0] - recent[0][0]);
      const sx = recent.reduce((s, [, x]) => s + x, 0);
      const sy = recent.reduce((s, [, , y]) => s + y, 0);
      coast = { vt: (-sx * 0.42) / span, vr: (sy * 0.32) / span, last: performance.now() };
      request();
    }
  };
  /** A wheel (or a trackpad's pinch, which comes as a wheel with ctrl): closer or further, to the place under it. */
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    tween = null;
    coast = null;
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(Math.exp(-px * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY);
    request();
    window.clearTimeout(wheelEnd);
    wheelEnd = window.setTimeout(settle, 260);
  };
  const tap = (cx: number, cy: number) => {
    if (opts.locked) return;
    const r = canvas.getBoundingClientRect();
    place();
    raycaster.setFromCamera(new Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
    const hit = raycaster.intersectObjects(touchable, false)[0];
    if (!hit?.face) return;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    const view = viewOfNormal(n);
    opts.onTap({ view, ...toDrawing(view, hit.point, st.dims), part: st.partOfHit(hit.object, hit.point) });
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  // A wheel over a point's pin brings the car closer too (the pin lies over the canvas; without this the sheet scrolled).
  pinsHost.addEventListener('wheel', onWheel, { passive: false });

  const turnTo = (view: CarView, now = false) => {
    const to = VIEW_ANGLES[view];
    if (now) {
      tween = null;
      coast = null;
      turn = to.turn;
      rise = to.rise;
      zoom = 1;
      target.copy(CENTER);
      tellZoom();
      request();
    } else easeTo({ turn: to.turn, rise: to.rise, zoom: 1 });
  };

  return {
    setMarks(next, pick) {
      marks = next;
      picked = pick;
      for (const [id, pin] of pins)
        if (!next.some((m) => m.id === id)) {
          pin.remove();
          pins.delete(id);
          anchors.delete(id);
        }
      next.forEach((m, i) => {
        let pin = pins.get(m.id);
        if (!pin) {
          pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'jc-pin';
          pin.addEventListener('click', () => opts.onPick(m.id));
          pinsHost.appendChild(pin);
          pins.set(m.id, pin);
        }
        pin.textContent = String(i + 1);
        pin.style.background = DAMAGE_COLORS[m.type];
        pin.toggleAttribute('data-picked', m.id === picked);
      });
      built.tint(tintsOf(shape, marks, picked));
      request();
    },
    turnTo,
    face(m) {
      const a = anchorOf(m);
      const n = a.normal;
      const t = (Math.atan2(n.x, n.z) * 180) / Math.PI;
      const r = clamp((Math.asin(clamp(n.y, -1, 1)) * 180) / Math.PI + 12, 8, 80);
      easeTo({ turn: t, rise: r, zoom: 1 });
    },
    resetZoom() {
      easeTo({ turn, rise, zoom: 1 });
    },
    dispose() {
      cancelAnimationFrame(frame);
      window.clearTimeout(wheelEnd);
      window.clearTimeout(detailTimer);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      pinsHost.removeEventListener('wheel', onWheel);
      built.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      pinsHost.remove();
    },
  };
}

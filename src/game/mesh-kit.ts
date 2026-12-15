// Low-poly modelling kit (S9 look pass, PRD 11): rounded boxes, lathed shapes (cylinders, cones, bottles, cups) and
// spheres, built into one vertex-coloured mesh per model, so a seat, a bin or a suitcase is one draw call with soft
// bevels and a gentle top-to-bottom shade instead of flat primitive boxes. Presentation only; built at start, never
// per frame.
import { CULLFACE_BACK, Mat4, Mesh, Quat, StandardMaterial, Vec3, type GraphicsDevice, type Texture } from 'playcanvas';

export type Rgb = readonly [number, number, number];
export const hex = (h: string): Rgb => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
export const shadeRgb = (c: Rgb, k: number): Rgb => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
export const mixRgb = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Shading of a shape: how much darker its bottom is than its top (0 = flat colour), like soft ambient occlusion. */
export const DEFAULT_SHADE = 0.22;
// Rounded corners: segments per quarter round. One (a chamfer with smooth normals) reads as a soft bevel at a third of
// the triangles of two; the cabin has hundreds of boxes, and the vertex count matters on phones.
const ROUND_SEGMENTS = 1;
// Lathed shapes: sides around (low-poly facets stay visible but read round).
export const LATHE_SIDES = 14;

export interface ShapeOptions {
  /** Corner radius (m), clamped to half the smallest side. */
  radius?: number;
  /** Bottom darkening (0..1), see DEFAULT_SHADE. */
  shade?: number;
  /** A cushion: the face toward this axis bulges out by `amount` (m) in the middle. */
  bulge?: { axis: 'x' | 'y' | 'z' | '-x' | '-y' | '-z'; amount: number };
  /** Texture coordinates scale (repeats per metre) for a textured material; 0 = none. */
  uvPerMeter?: number;
  /** Texture coordinates 0..1 across each face (one picture per face, v down), instead of uvPerMeter. */
  uvUnit?: boolean;
}

// Vertex colours are given in sRGB (like every colour in the data) and stored linear.
const GAMMA = 2.2;
const tmp = new Vec3(), tmpN = new Vec3();

/** Collects shapes into one mesh. Positions go through the current transform (`at`, `rotate`, `push`/`pop`). */
export class MeshBuilder {
  readonly positions: number[] = []; readonly normals: number[] = []; readonly colors: number[] = []; readonly uvs: number[] = []; readonly indices: number[] = [];
  private m = new Mat4(); private n = new Mat4(); private stack: Mat4[] = [];
  private static readonly R = new Quat(); private static readonly T = new Vec3(); private static readonly S = new Vec3();
  /** Resets the transform to a translation. */
  at(x: number, y: number, z: number): this { return this.place(x, y, z); }
  /** Sets the transform from position, Euler angles (degrees) and scale. */
  place(x: number, y: number, z: number, ex = 0, ey = 0, ez = 0, sx = 1, sy = 1, sz = 1): this {
    MeshBuilder.R.setFromEulerAngles(ex, ey, ez);
    this.m.setTRS(MeshBuilder.T.set(x, y, z), MeshBuilder.R, MeshBuilder.S.set(sx, sy, sz));
    // Normals go through the inverse transpose (non-uniform scale).
    this.n.copy(this.m).invert().transpose();
    return this;
  }
  push(): this { this.stack.push(this.m.clone(), this.n.clone()); return this; }
  pop(): this { const n = this.stack.pop(), m = this.stack.pop(); if (m && n) { this.m.copy(m); this.n.copy(n); } return this; }
  get vertexCount(): number { return this.positions.length / 3; }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Rgb, u: number, v: number): number {
    this.m.transformPoint(tmp.set(x, y, z), tmp); this.n.transformVector(tmpN.set(nx, ny, nz), tmpN); tmpN.normalize();
    this.positions.push(tmp.x, tmp.y, tmp.z); this.normals.push(tmpN.x, tmpN.y, tmpN.z); this.colors.push(c[0] ** GAMMA, c[1] ** GAMMA, c[2] ** GAMMA, 1); this.uvs.push(u, v);
    return this.vertexCount - 1;
  }

  /** A box of size (sx, sy, sz) centred at the transform's origin with rounded edges, coloured `c` with a bottom shade. */
  roundedBox(sx: number, sy: number, sz: number, c: Rgb, o: ShapeOptions = {}): this {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const r = Math.max(0, Math.min(o.radius ?? Math.min(sx, sy, sz) * 0.18, hx * 0.999, hy * 0.999, hz * 0.999));
    const shade = o.shade ?? DEFAULT_SHADE, uvk = o.uvPerMeter ?? 0;
    // Coordinates along one face axis: arc from -h to -h+r, flat, arc to h.
    // A cushion also gets a point in the middle so the bulge has somewhere to rise.
    const axisPts = (h: number): number[] => {
      const pts: number[] = [];
      for (let i = 0; i <= ROUND_SEGMENTS; i++) pts.push(-h + r * (i / ROUND_SEGMENTS));
      if (o.bulge) pts.push(0);
      for (let i = 0; i <= ROUND_SEGMENTS; i++) pts.push(h - r + r * (i / ROUND_SEGMENTS));
      return pts;
    };
    const ax = axisPts(hx), ay = axisPts(hy), az = axisPts(hz), cnt = ax.length;
    const faces: [number, number, number, number[], number[], number][] = [
      // [axis of normal, u-axis, v-axis, u points, v points, sign]
      [0, 2, 1, az, ay, 1], [0, 2, 1, az, ay, -1], [1, 0, 2, ax, az, 1], [1, 0, 2, ax, az, -1], [2, 0, 1, ax, ay, 1], [2, 0, 1, ax, ay, -1],
    ];
    const half = [hx, hy, hz], inner = [hx - r, hy - r, hz - r];
    const bulgeAxis = o.bulge ? ['x', 'y', 'z'].indexOf(o.bulge.axis.replace('-', '')) : -1, bulgeSign = o.bulge?.axis.startsWith('-') ? -1 : 1;
    const p = [0, 0, 0];
    for (const [na, ua, va, us, vs, sign] of faces) {
      const base = this.vertexCount;
      for (let j = 0; j < cnt; j++) for (let i = 0; i < cnt; i++) {
        p[na] = sign * half[na]; p[ua] = us[i]; p[va] = vs[j];
        // Round: pull the point onto a sphere of radius r around the nearest inner-box point.
        const qx = Math.max(-inner[0], Math.min(inner[0], p[0])), qy = Math.max(-inner[1], Math.min(inner[1], p[1])), qz = Math.max(-inner[2], Math.min(inner[2], p[2]));
        let dx = p[0] - qx, dy = p[1] - qy, dz = p[2] - qz;
        const len = Math.hypot(dx, dy, dz);
        if (len > 1e-9) { dx /= len; dy /= len; dz /= len; } else { dx = na === 0 ? sign : 0; dy = na === 1 ? sign : 0; dz = na === 2 ? sign : 0; }
        let x = qx + dx * r, y = qy + dy * r, z = qz + dz * r;
        if (r === 0) { x = p[0]; y = p[1]; z = p[2]; }
        if (bulgeAxis === na && sign === bulgeSign && o.bulge) {
          // Cushion: lift the face's middle; 1 at the centre, 0 at the rounded rim.
          const fu = 1 - Math.min(1, Math.abs(us[i]) / Math.max(1e-6, half[ua])) ** 2, fv = 1 - Math.min(1, Math.abs(vs[j]) / Math.max(1e-6, half[va])) ** 2;
          const lift = o.bulge.amount * fu * fv;
          if (na === 0) x += sign * lift; else if (na === 1) y += sign * lift; else z += sign * lift;
        }
        const k = 1 - shade * (1 - (y + hy) / Math.max(1e-6, sy));
        const u = o.uvUnit ? (p[ua] + half[ua]) / (2 * half[ua]) : (p[ua] + half[ua]) * uvk, v = o.uvUnit ? 1 - (p[va] + half[va]) / (2 * half[va]) : (p[va] + half[va]) * uvk;
        this.vertex(x, y, z, dx, dy, dz, shadeRgb(c, k), u, v);
      }
      for (let j = 0; j < cnt - 1; j++) for (let i = 0; i < cnt - 1; i++) {
        const a = base + j * cnt + i, b = a + 1, d = a + cnt, e = d + 1;
        // Winding so the face points along its normal: (a, b, d) turns toward -x / -y / +z for the x / y / z faces.
        if ((na === 2 ? 1 : -1) === sign) this.indices.push(a, b, d, b, e, d); else this.indices.push(a, d, b, b, d, e);
      }
    }
    return this;
  }

  /** A flat rounded-rectangle frame in the xy plane facing +z (a window bezel): outer size (w, h), border width,
   *  depth along z (from -depth/2 to +depth/2), outer corner radius. */
  frame(w: number, h: number, border: number, depth: number, radius: number, c: Rgb, o: { shade?: number } = {}): this {
    const seg = 4, ri = Math.max(0.002, radius - border);
    const contour = (hw: number, hh: number, r: number): [number, number][] => {
      const pts: [number, number][] = [];
      const corners: [number, number, number][] = [[hw - r, hh - r, 0], [-hw + r, hh - r, 90], [-hw + r, -hh + r, 180], [hw - r, -hh + r, 270]];
      for (const [cx, cy, a0] of corners) for (let i = 0; i <= seg; i++) { const a = (a0 + (90 * i) / seg) * Math.PI / 180; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      return pts;
    };
    const outer = contour(w / 2, h / 2, radius), inner = contour(w / 2 - border, h / 2 - border, ri), n = outer.length, z = depth / 2;
    const shade = o.shade ?? DEFAULT_SHADE, col = (y: number) => shadeRgb(c, 1 - shade * (1 - (y + h / 2) / h));
    for (const [zz, nz] of [[z, 1], [-z, -1]] as const) {
      const base = this.vertexCount;
      for (let i = 0; i < n; i++) { this.vertex(outer[i][0], outer[i][1], zz, 0, 0, nz, col(outer[i][1]), 0, 0); this.vertex(inner[i][0], inner[i][1], zz, 0, 0, nz, col(inner[i][1]), 0, 0); }
      for (let i = 0; i < n; i++) {
        const a = base + i * 2, b = base + ((i + 1) % n) * 2;
        if (nz > 0) this.indices.push(a, b, a + 1, a + 1, b, b + 1); else this.indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    // Outer and inner rims.
    for (const [pts, out] of [[outer, 1], [inner, -1]] as const) {
      const base = this.vertexCount;
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n], r0 = pts[(i + n - 1) % n];
        let nx = q[1] - r0[1], ny = -(q[0] - r0[0]); const l = Math.hypot(nx, ny) || 1; nx = (nx / l) * out; ny = (ny / l) * out;
        this.vertex(p[0], p[1], z, nx, ny, 0, col(p[1]), 0, 0); this.vertex(p[0], p[1], -z, nx, ny, 0, col(p[1]), 0, 0);
      }
      for (let i = 0; i < n; i++) {
        const a = base + i * 2, b = base + ((i + 1) % n) * 2;
        if (out > 0) this.indices.push(a, a + 1, b, b, a + 1, b + 1); else this.indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return this;
  }

  /** A shape turned around the y axis from a profile of [radius, y] points (bottom to top), coloured `c`. Caps close
   *  the ends where the radius is not 0. */
  lathe(profile: readonly (readonly [number, number])[], c: Rgb, o: { sides?: number; shade?: number; top?: Rgb } = {}): this {
    const sides = o.sides ?? LATHE_SIDES, shade = o.shade ?? DEFAULT_SHADE;
    const y0 = profile[0][1], y1 = profile[profile.length - 1][1], h = Math.max(1e-6, y1 - y0);
    const col = (y: number) => shadeRgb(c, 1 - shade * (1 - (y - y0) / h));
    // Each profile segment gets its own ring pair (hard edges between segments: low-poly facets).
    for (let s = 0; s < profile.length - 1; s++) {
      const [ra, ya] = profile[s], [rb, yb] = profile[s + 1];
      const dr = rb - ra, dy = yb - ya, len = Math.hypot(dr, dy) || 1, ny = -dr / len, nr = dy / len;
      const base = this.vertexCount;
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, cx = Math.cos(a), sz = Math.sin(a);
        this.vertex(cx * ra, ya, sz * ra, cx * nr, ny, sz * nr, col(ya), i / sides, 0);
        this.vertex(cx * rb, yb, sz * rb, cx * nr, ny, sz * nr, col(yb), i / sides, 1);
      }
      for (let i = 0; i < sides; i++) { const a = base + i * 2; this.indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    for (const [end, up] of [[0, -1], [profile.length - 1, 1]] as const) {
      const [r, y] = profile[end];
      if (r <= 1e-6) continue;
      const centre = this.vertex(0, y, 0, 0, up, 0, up > 0 && o.top ? o.top : col(y), 0.5, 0.5), base = this.vertexCount;
      for (let i = 0; i <= sides; i++) { const a = (i / sides) * Math.PI * 2; this.vertex(Math.cos(a) * r, y, Math.sin(a) * r, 0, up, 0, up > 0 && o.top ? o.top : col(y), 0, 0); }
      for (let i = 0; i < sides; i++) { if (up > 0) this.indices.push(centre, base + i + 1, base + i); else this.indices.push(centre, base + i, base + i + 1); }
    }
    return this;
  }

  /** A cylinder of diameter d and height h centred on the origin, with bevelled rims. */
  cylinder(d: number, h: number, c: Rgb, o: { bevel?: number; shade?: number; top?: Rgb; sides?: number } = {}): this {
    const r = d / 2, b = Math.min(o.bevel ?? Math.min(r, h / 2) * 0.25, r * 0.9, h / 2 * 0.9), y = h / 2;
    return this.lathe([[0, -y], [r - b, -y], [r, -y + b], [r, y - b], [r - b, y], [0, y]], c, o);
  }

  /** A cone of base diameter d and height h centred on the origin (tip up), slightly rounded at the tip. */
  cone(d: number, h: number, c: Rgb, o: { shade?: number; sides?: number } = {}): this {
    const r = d / 2, y = h / 2;
    return this.lathe([[0, -y], [r, -y], [r * 0.15, y - h * 0.06], [0, y]], c, o);
  }

  /** An ellipsoid of size (sx, sy, sz), smooth. */
  sphere(sx: number, sy: number, sz: number, c: Rgb, o: { shade?: number; rings?: number; sides?: number } = {}): this {
    const rings = o.rings ?? 8, sides = o.sides ?? LATHE_SIDES, shade = o.shade ?? DEFAULT_SHADE, base = this.vertexCount;
    for (let j = 0; j <= rings; j++) {
      const v = j / rings, phi = v * Math.PI, y = -Math.cos(phi), rr = Math.sin(phi);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, nx = Math.cos(a) * rr, nz = Math.sin(a) * rr;
        this.vertex(nx * sx / 2, y * sy / 2, nz * sz / 2, nx / sx, y / sy, nz / sz, shadeRgb(c, 1 - shade * (1 - (y + 1) / 2)), i / sides, v);
      }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) {
      const a = base + j * (sides + 1) + i, b = a + sides + 1;
      this.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return this;
  }

  /** A capsule standing on y of diameter d and full height h. */
  capsule(d: number, h: number, c: Rgb, o: { shade?: number } = {}): this {
    const r = d / 2, y = Math.max(0, h / 2 - r), steps = 4, prof: [number, number][] = [];
    for (let i = 0; i <= steps; i++) { const a = -Math.PI / 2 + (i / steps) * Math.PI / 2; prof.push([Math.cos(a) * r, -y + Math.sin(a) * r]); }
    for (let i = 0; i <= steps; i++) { const a = (i / steps) * Math.PI / 2; prof.push([Math.cos(a) * r, y + Math.sin(a) * r]); }
    return this.lathe(prof, c, o);
  }

  build(device: GraphicsDevice): Mesh {
    const mesh = new Mesh(device);
    mesh.setPositions(this.positions); mesh.setNormals(this.normals); mesh.setColors(this.colors); mesh.setUvs(0, this.uvs);
    mesh.setIndices(this.vertexCount > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices));
    mesh.update();
    return mesh;
  }
}

/** A material that takes its colour from the vertices, optionally times a texture (a subtle pattern). */
export function vertexColorMaterial(opts: { gloss?: number; map?: Texture | null; emissive?: number } = {}): StandardMaterial {
  const m = new StandardMaterial();
  m.diffuseVertexColor = true;
  m.gloss = opts.gloss ?? 0.3; m.useMetalness = true; m.metalness = 0; m.cull = CULLFACE_BACK;
  if (opts.map) { m.diffuseMap = opts.map; }
  if (opts.emissive) { m.emissiveVertexColor = true; m.emissiveIntensity = opts.emissive; m.emissive.set(1, 1, 1); }
  m.update();
  return m;
}

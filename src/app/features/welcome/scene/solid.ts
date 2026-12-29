import { BufferAttribute, BufferGeometry } from 'three';

/** Distance to a surface: negative inside, positive outside. */
export type Field = (x: number, y: number, z: number) => number;
export type Points = readonly (readonly [number, number])[];
type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];

/** Two shapes joined with a soft fillet of about `k`. */
export function join(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** What both shapes share, with a soft edge of about `k`. */
export function overlap(a: number, b: number, k: number): number {
  return -join(-a, -b, k);
}

/** Cuts the corners of a closed outline, so it bends instead of folding. */
export function soften(points: Points, times: number): Points {
  let out = points;
  for (let t = 0; t < times; t++) {
    out = out.flatMap(([ax, ay], i) => {
      const [bx, by] = out[(i + 1) % out.length]!;
      return [
        [ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25],
        [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75],
      ] as const;
    });
  }
  return out;
}

function distance(points: Points, u: number, v: number): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    const ex = bx - ax;
    const ey = by - ay;
    const wx = u - ax;
    const wy = v - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    best = Math.min(best, dx * dx + dy * dy);
    if (ay > v !== by > v && u < (ex * (v - ay)) / ey + ax) inside = !inside;
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best);
}

const PAD = 0.24;
const CELL = 0.04;

/**
 * Signed distance to a softened outline. Sampled once into a small map and read back
 * with a cubic, so a shape with many edges costs the same as a simple one.
 */
export function outline(points: Points, corners = 3): (u: number, v: number) => number {
  const smooth = soften(points, corners);
  const us = points.map((p) => p[0]);
  const vs = points.map((p) => p[1]);
  const u0 = Math.min(...us) - PAD;
  const v0 = Math.min(...vs) - PAD;
  const nu = Math.ceil((Math.max(...us) + PAD - u0) / CELL) + 1;
  const nv = Math.ceil((Math.max(...vs) + PAD - v0) / CELL) + 1;
  const map = new Float32Array(nu * nv);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) map[i + j * nu] = distance(smooth, u0 + i * CELL, v0 + j * CELL);
  }
  const row = (at: number, t: number) => {
    const a = map[at - 1]!;
    const b = map[at]!;
    const c = map[at + 1]!;
    const d = map[at + 2]!;
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  };
  return (u, v) => {
    const x = (u - u0) / CELL;
    const y = (v - v0) / CELL;
    const cx = Math.max(1, Math.min(nu - 3.001, x));
    const cy = Math.max(1, Math.min(nv - 3.001, y));
    const i = cx | 0;
    const j = cy | 0;
    const at = i + j * nu;
    const tx = cx - i;
    const t = cy - j;
    const a = row(at - nu, tx);
    const b = row(at, tx);
    const c = row(at + nu, tx);
    const d = row(at + 2 * nu, tx);
    const inner =
      b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    return x === cx && y === cy ? inner : inner + Math.hypot(x - cx, y - cy) * CELL;
  };
}

const BLOCK = 4;

/** Hands the thread back whenever the work since the last break passed 12 ms. */
function breather(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < 12) return;
    await new Promise((resolve) => setTimeout(resolve));
    since = performance.now();
  };
}

/**
 * Turns a distance field into a smooth mesh (naive surface nets). The normals come
 * from the field itself, so reflections stay clean on a coarse grid. Every shape here
 * has equal left and right halves, so only x >= 0 is worked out and then mirrored. It
 * lets the page breathe between slices of work.
 */
export async function solid(
  field: Field,
  low: Vec2,
  high: Vec3,
  step: number,
): Promise<BufferGeometry> {
  const min: Vec3 = [0, ...low];
  const max = high;
  const size = min.map((low, i) => Math.ceil((max[i]! - low) / step / BLOCK) * BLOCK + 1);
  const [nx, ny, nz] = size as [number, number, number];
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const values = new Float32Array(nx * ny * nz).fill(NaN);
  const cells = new Int32Array(nx * ny * nz).fill(-1);
  const X = (i: number) => min[0] + i * step;
  const Y = (j: number) => min[1] + j * step;
  const Z = (k: number) => min[2] + k * step;

  // Only the blocks the surface can pass through are worth sampling.
  const reach = BLOCK * step * 0.87 * 1.35;
  const near: number[] = [];
  const rest = breather();
  for (let k = 0; k < nz - 1; k += BLOCK) {
    await rest();
    for (let j = 0; j < ny - 1; j += BLOCK) {
      for (let i = 0; i < nx - 1; i += BLOCK) {
        const half = BLOCK / 2;
        if (Math.abs(field(X(i + half), Y(j + half), Z(k + half))) > reach) continue;
        near.push(i, j, k);
        for (let c = k; c <= k + BLOCK; c++) {
          for (let b = j; b <= j + BLOCK; b++) {
            for (let a = i; a <= i + BLOCK; a++) {
              const id = at(a, b, c);
              if (Number.isNaN(values[id])) values[id] = field(X(a), Y(b), Z(c));
            }
          }
        }
      }
    }
  }

  const position: number[] = [];
  const normal: number[] = [];
  const e = step * 0.35;
  for (let n = 0; n < near.length; n += 3) {
    if (n % 48 === 0) await rest();
    for (let c = near[n + 2]!; c < near[n + 2]! + BLOCK; c++) {
      for (let b = near[n + 1]!; b < near[n + 1]! + BLOCK; b++) {
        for (let a = near[n]!; a < near[n]! + BLOCK; a++) {
          let sx = 0;
          let sy = 0;
          let sz = 0;
          let hits = 0;
          const edge = (x0: number, y0: number, z0: number, axis: number) => {
            const v0 = values[at(a + x0, b + y0, c + z0)]!;
            const v1 =
              values[
                at(a + x0 + +(axis === 0), b + y0 + +(axis === 1), c + z0 + +(axis === 2))
              ]!;
            if (v0 < 0 === v1 < 0) return;
            const t = v0 / (v0 - v1);
            sx += x0 + (axis === 0 ? t : 0);
            sy += y0 + (axis === 1 ? t : 0);
            sz += z0 + (axis === 2 ? t : 0);
            hits++;
          };
          for (let p = 0; p < 2; p++) {
            for (let q = 0; q < 2; q++) {
              edge(0, p, q, 0);
              edge(p, 0, q, 1);
              edge(p, q, 0, 2);
            }
          }
          if (!hits) continue;
          let x = X(a + sx / hits);
          let y = Y(b + sy / hits);
          let z = Z(c + sz / hits);
          let gx = 0;
          let gy = 0;
          let gz = 0;
          // One step along the gradient puts the point on the real surface.
          for (let pass = 0; pass < 2; pass++) {
            gx = field(x + e, y, z) - field(x - e, y, z);
            gy = field(x, y + e, z) - field(x, y - e, z);
            gz = field(x, y, z + e) - field(x, y, z - e);
            const length = Math.hypot(gx, gy, gz) || 1;
            gx /= length;
            gy /= length;
            gz /= length;
            if (pass) break;
            const d = Math.max(-step, Math.min(step, field(x, y, z)));
            x -= gx * d;
            y -= gy * d;
            z -= gz * d;
          }
          cells[at(a, b, c)] = position.length / 3;
          position.push(x, y, z);
          normal.push(gx, gy, gz);
        }
      }
    }
  }

  const half = position.length / 3;
  for (let i = 0; i < half * 3; i += 3) {
    position.push(-position[i]!, position[i + 1]!, position[i + 2]!);
    normal.push(-normal[i]!, normal[i + 1]!, normal[i + 2]!);
  }

  const index: number[] = [];
  const quad = (inside: boolean, p: number, q: number, r: number, s: number, twin: boolean) => {
    if (p < 0 || q < 0 || r < 0 || s < 0) return;
    if (inside) index.push(p, q, r, p, r, s);
    else index.push(p, r, q, p, s, r);
    if (twin) quad(!inside, p + half, q + half, r + half, s + half, false);
  };
  for (let c = 1; c < nz - 1; c++) {
    for (let b = 1; b < ny - 1; b++) {
      for (let a = 0; a < nx - 1; a++) {
        const id = at(a, b, c);
        if (cells[id]! < 0) continue;
        const v = values[id]!;
        // The cell left of the middle is the mirror of the one right of it.
        const cell = (i: number, j: number, k: number) =>
          i > a ? cells[at(0, b - j, c - k)]! + half : cells[at(a - i, b - j, c - k)]!;
        if (v < 0 !== values[at(a + 1, b, c)]! < 0) {
          quad(v < 0, cell(0, 1, 1), cell(0, 0, 1), cell(0, 0, 0), cell(0, 1, 0), true);
        }
        if (v < 0 !== values[at(a, b + 1, c)]! < 0) {
          quad(v < 0, cell(1, 0, 1), cell(1, 0, 0), cell(0, 0, 0), cell(0, 0, 1), a > 0);
        }
        if (v < 0 !== values[at(a, b, c + 1)]! < 0) {
          quad(v < 0, cell(1, 1, 0), cell(0, 1, 0), cell(0, 0, 0), cell(1, 0, 0), a > 0);
        }
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex(index);
  return geometry;
}

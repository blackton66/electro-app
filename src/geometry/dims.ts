import type { ElecPoint, PlanData, Wall } from '../model/types';
import { endAllowance, innerSpan, projectOnWall, wallLen } from './walls';
import { roomRects } from './rooms';

export interface DimTick {
  along: number; value: number; refId: string; free: boolean;
  x: number; y: number; lx: number; ly: number;
}
export interface DimChain {
  wallId: string; orient: 'h' | 'v'; nx: number; ny: number; side: 1 | -1;
  ax: number; ay: number; bx: number; by: number;
  ticks: DimTick[];
  ext: { x1: number; y1: number; x2: number; y2: number; free: boolean }[];
}
const GAP = 300;        // отступ размерной цепи от грани стены, мм
const STACK = 260;      // шаг разноса параллельных цепей, мм
const LABEL_GAP = 140;  // вынос подписи за размерную линию, мм

/* Начало отсчёта = внутренний край стены (просвет), а не ось. */
export function clearStartOf(data: PlanData, w: Wall): number {
  return endAllowance(data.walls, w.x1, w.y1, w.id);
}

export function buildDimChains(data: PlanData, pts: ElecPoint[]): DimChain[] {
  const chains: DimChain[] = [];
  const placedLines: { orient: 'h' | 'v'; coord: number; a: number; b: number }[] = [];
  const inAnyRoom = (x: number, y: number) => data.rooms.some((r) => roomRects(r).some((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h));
  const nearestOrient = (p: ElecPoint, orient: 'h' | 'v'): Wall | null => {
    let best: Wall | null = null, bd = Infinity;
    for (const q of data.walls) {
      if (orient === 'h') {
        if (Math.abs(q.y1 - q.y2) >= 1) continue;
        const x0 = Math.min(q.x1, q.x2), x1 = Math.max(q.x1, q.x2);
        if (p.x < x0 || p.x > x1) continue;
        const d = Math.abs(q.y1 - p.y);
        if (d < bd) { bd = d; best = q; }
      } else {
        if (Math.abs(q.x1 - q.x2) >= 1) continue;
        const y0 = Math.min(q.y1, q.y2), y1 = Math.max(q.y1, q.y2);
        if (p.y < y0 || p.y > y1) continue;
        const d = Math.abs(q.x1 - p.x);
        if (d < bd) { bd = d; best = q; }
      }
    }
    return best;
  };
  for (const w of data.walls) {
    const L = wallLen(w); if (L < 1) continue;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
    const nx = -uy, ny = ux;
    const orient: 'h' | 'v' = Math.abs(w.y1 - w.y2) < 1 ? 'h' : 'v';
    const bound = pts.filter((p) => p.wallId === w.id);
    const free: { p: ElecPoint; along: number }[] = [];
    for (const p of pts) {
      if (p.wallId) continue;
      const best = nearestOrient(p, orient);
      if (best && best.id === w.id) free.push({ p, along: projectOnWall(w, p.x, p.y) });
    }
    if (!bound.length && !free.length) continue;
    const cs = clearStartOf(data, w);
    const cl = innerSpan(data.walls, w);
    const mid = { x: w.x1 + ux * L / 2, y: w.y1 + uy * L / 2 };
    const probe = w.thickness / 2 + 400;
    const plusRoom = inAnyRoom(mid.x + nx * probe, mid.y + ny * probe);
    const minusRoom = inAnyRoom(mid.x - nx * probe, mid.y - ny * probe);
    let side: 1 | -1;
    if (plusRoom && !minusRoom) side = -1;
    else if (minusRoom && !plusRoom) side = 1;
    else {
      const ref = bound[0] ?? free[0]?.p;
      const room = ref ? data.rooms.find((r) => r.id === ref.roomId) : undefined;
      const inPlus = !!room && roomRects(room).some((q) => mid.x + nx * probe >= q.x && mid.x + nx * probe <= q.x + q.w && mid.y + ny * probe >= q.y && mid.y + ny * probe <= q.y + q.h);
      side = inPlus ? -1 : 1;
    }
    let off = w.thickness / 2 + GAP;
    const a0 = cs, b0 = cs + cl;
    const coordOf = (o: number) => (orient === 'h' ? w.y1 + ny * side * o : w.x1 + nx * side * o);
    for (let guard = 0; guard < 8; guard++) {
      const c = coordOf(off);
      const clash = placedLines.some((pl) => pl.orient === orient && Math.abs(pl.coord - c) < STACK && Math.max(pl.a, a0) < Math.min(pl.b, b0));
      if (!clash) break;
      off += STACK;
    }
    placedLines.push({ orient, coord: coordOf(off), a: a0, b: b0 });
    const ox = nx * side * off, oy = ny * side * off;
    const ax = w.x1 + ux * a0 + ox, ay = w.y1 + uy * a0 + oy;
    const bx = w.x1 + ux * b0 + ox, by = w.y1 + uy * b0 + oy;
    const refs = [
      ...bound.map((p) => ({ p, along: projectOnWall(w, p.x, p.y), free: false })),
      ...free.map((f) => ({ p: f.p, along: f.along, free: true })),
    ].sort((a, b) => a.along - b.along);
    const ticks: DimTick[] = [];
    const ext: DimChain['ext'] = [];
    const seen = new Set<number>();
    for (const r of refs) {
      const a = Math.max(a0, Math.min(b0, r.along));
      const tx = w.x1 + ux * a + ox, ty = w.y1 + uy * a + oy;
      ext.push({ x1: r.p.x, y1: r.p.y, x2: tx, y2: ty, free: r.free });
      const key = Math.round(a / 10);
      if (seen.has(key)) continue;
      seen.add(key);
      ticks.push({
        along: a, value: Math.round((a - cs) / 10), refId: r.p.id, free: r.free,
        x: tx, y: ty, lx: tx + nx * side * LABEL_GAP, ly: ty + ny * side * LABEL_GAP,
      });
    }
    chains.push({ wallId: w.id, orient, nx, ny, side, ax, ay, bx, by, ticks, ext });
  }
  return chains;
}

/* Значения для таблицы привязок: всё в см от внутренних граней. */
export function pointDimsCm(data: PlanData, p: ElecPoint): { wallName: string; c1: number; c2: number; onWall: boolean } {
  const w = p.wallId ? data.walls.find((q) => q.id === p.wallId) : undefined;
  if (w) {
    const cs = clearStartOf(data, w);
    const cl = innerSpan(data.walls, w);
    const along = Math.max(cs, Math.min(cs + cl, projectOnWall(w, p.x, p.y)));
    return { wallName: w.name, c1: Math.round((along - cs) / 10), c2: Math.round((cs + cl - along) / 10), onWall: true };
  }
  let xCm = 0, yCm = 0;
  let bh: Wall | null = null, bd = Infinity, bv: Wall | null = null, bvd = Infinity;
  for (const q of data.walls) {
    if (Math.abs(q.y1 - q.y2) < 1) {
      const x0 = Math.min(q.x1, q.x2), x1 = Math.max(q.x1, q.x2);
      if (p.x >= x0 && p.x <= x1) { const d = Math.abs(q.y1 - p.y); if (d < bd) { bd = d; bh = q; } }
    } else if (Math.abs(q.x1 - q.x2) < 1) {
      const y0 = Math.min(q.y1, q.y2), y1 = Math.max(q.y1, q.y2);
      if (p.y >= y0 && p.y <= y1) { const d = Math.abs(q.x1 - p.x); if (d < bvd) { bvd = d; bv = q; } }
    }
  }
  if (bh) { const cs = clearStartOf(data, bh); xCm = Math.round((projectOnWall(bh, p.x, p.y) - cs) / 10); }
  if (bv) { const cs = clearStartOf(data, bv); yCm = Math.round((projectOnWall(bv, p.x, p.y) - cs) / 10); }
  return { wallName: '—', c1: xCm, c2: yCm, onWall: false };
}
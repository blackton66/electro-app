import type { Circuit, ElecPoint, Link, PlanData, Pt, RouteSegment, RoutingResult, Wall } from '../model/types';
import { clamp, clean, dist, isSwitchPoint, newId, pathLen } from '../model/helpers';
import { pointOnWallW, wallLen } from './walls';
import { roomContains } from './rooms';

export interface RoutingBuild extends RoutingResult { points: ElecPoint[]; links: Link[]; }
export const postCircuit = (p: ElecPoint, i: number) => (p.postCircuits && p.postCircuits[i]) || p.circuitId;
export const switchPostIndexes = (p: ElecPoint): number[] => {
  const out: number[] = [];
  const kinds = p.postKinds ?? [];
  for (let i = 0; i < Math.max(1, p.posts || 1); i++) if ((kinds[i] ?? p.kind) === 'switch') out.push(i);
  return out;
};

interface Lane { axis: 'h' | 'v'; c: number; a: number; b: number; wallId: string; }
interface Mask { cols: number; rows: number; cell: number; minX: number; minY: number; inside: Uint8Array; }
interface BoxRef { box: ElecPoint; node: number; pts: ElecPoint[]; children: number; parent: BoxRef | null; }
interface Search { d: Float64Array; pv: Int32Array; }
const PART_PENALTY = 400;
const TURN = 300;

class Heap {
  private ids: number[] = []; private fs: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, f: number) {
    this.ids.push(id); this.fs.push(f);
    let i = this.ids.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.fs[p] <= this.fs[i]) break; [this.fs[p], this.fs[i]] = [this.fs[i], this.fs[p]]; [this.ids[p], this.ids[i]] = [this.ids[i], this.ids[p]]; i = p; }
  }
  pop(): number {
    const top = this.ids[0];
    const li = this.ids.pop() as number, lf = this.fs.pop() as number;
    if (this.ids.length) {
      this.ids[0] = li; this.fs[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < this.ids.length && this.fs[l] < this.fs[m]) m = l;
        if (r < this.ids.length && this.fs[r] < this.fs[m]) m = r;
        if (m === i) break;
        [this.fs[m], this.fs[i]] = [this.fs[i], this.fs[m]]; [this.ids[m], this.ids[i]] = [this.ids[i], this.ids[m]]; i = m;
      }
    }
    return top;
  }
}

function buildInsideMask(walls: Wall[], cell: number): Mask | null {
  if (!walls.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  walls.forEach((w) => {
    minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2);
  });
  minX -= 500; minY -= 500; maxX += 500; maxY += 500;
  const cols = Math.ceil((maxX - minX) / cell) + 1;
  const rows = Math.ceil((maxY - minY) / cell) + 1;
  if (cols * rows > 1_200_000 || cols < 4 || rows < 4) return null;
  const segs = walls.map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, th: w.thickness }));
  const ends: { x: number; y: number; th: number; id: number }[] = [];
  walls.forEach((w, i) => { ends.push({ x: w.x1, y: w.y1, th: w.thickness, id: i }); ends.push({ x: w.x2, y: w.y2, th: w.thickness, id: i }); });
  for (const e of ends) {
    let best: { x: number; y: number; d: number } | null = null;
    for (let j = 0; j < walls.length; j++) {
      if (j === e.id) continue;
      const w2 = walls[j];
      const L = wallLen(w2);
      if (L <= 0) continue;
      const dx = w2.x2 - w2.x1, dy = w2.y2 - w2.y1;
      const t = clamp(((e.x - w2.x1) * dx + (e.y - w2.y1) * dy) / (L * L), 0, 1);
      const px = w2.x1 + dx * t, py = w2.y1 + dy * t;
      const d = Math.hypot(px - e.x, py - e.y);
      if (d >= 1 && d <= 400 && (!best || d < best.d)) best = { x: px, y: py, d };
    }
    if (best) segs.push({ x1: e.x, y1: e.y, x2: best.x, y2: best.y, th: Math.max(e.th, 120) });
  }
  const BS = 600;
  const bcols = Math.ceil((maxX - minX) / BS) + 1, brows = Math.ceil((maxY - minY) / BS) + 1;
  const buckets: number[][] = Array.from({ length: bcols * brows }, () => []);
  const info = segs.map((s) => {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const L = Math.hypot(dx, dy);
    return { s, dx, dy, L, L2: L * L, band: s.th / 2 + 25, reach: s.th / 2 + 90 };
  });
  info.forEach((o, i) => {
    const x1 = Math.min(o.s.x1, o.s.x2) - o.reach, x2 = Math.max(o.s.x1, o.s.x2) + o.reach;
    const y1 = Math.min(o.s.y1, o.s.y2) - o.reach, y2 = Math.max(o.s.y1, o.s.y2) + o.reach;
    const c0 = clamp(Math.floor((x1 - minX) / BS), 0, bcols - 1), c1 = clamp(Math.floor((x2 - minX) / BS), 0, bcols - 1);
    const r0 = clamp(Math.floor((y1 - minY) / BS), 0, brows - 1), r1 = clamp(Math.floor((y2 - minY) / BS), 0, brows - 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * bcols + c].push(i);
  });
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = minX + c * cell + cell / 2, y = minY + r * cell + cell / 2;
    const bc = clamp(Math.floor((x - minX) / BS), 0, bcols - 1), br = clamp(Math.floor((y - minY) / BS), 0, brows - 1);
    for (const i of buckets[br * bcols + bc]) {
      const o = info[i];
      let d: number;
      if (o.L <= 0) d = Math.hypot(x - o.s.x1, y - o.s.y1);
      else {
        const t = clamp(((x - o.s.x1) * o.dx + (y - o.s.y1) * o.dy) / o.L2, -60 / o.L, 1 + 60 / o.L);
        d = Math.hypot(x - (o.s.x1 + o.dx * t), y - (o.s.y1 + o.dy * t));
      }
      if (d <= o.band) { blocked[r * cols + c] = 1; break; }
    }
  }
  const dil = new Uint8Array(blocked);
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const i = r * cols + c;
    if (blocked[i]) continue;
    if ((blocked[i - 1] && blocked[i + 1]) || (blocked[i - cols] && blocked[i + cols])) dil[i] = 1;
  }
  const outside = new Uint8Array(cols * rows);
  const stack: number[] = [];
  const push = (i: number) => { if (i >= 0 && i < cols * rows && !dil[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let c = 0; c < cols; c++) { push(c); push((rows - 1) * cols + c); }
  for (let r = 0; r < rows; r++) { push(r * cols); push(r * cols + cols - 1); }
  while (stack.length) {
    const i = stack.pop() as number;
    const r = Math.floor(i / cols), c = i % cols;
    if (c > 0) push(i - 1);
    if (c < cols - 1) push(i + 1);
    if (r > 0) push(i - cols);
    if (r < rows - 1) push(i + cols);
  }
  const inside = new Uint8Array(cols * rows);
  for (let i = 0; i < inside.length; i++) inside[i] = !dil[i] && !outside[i] ? 1 : 0;
  return { cols, rows, cell, minX, minY, inside };
}

export function buildRouting(data: PlanData): RoutingBuild {
  const warnings: string[] = [];
  const ceiling = data.settings.ceilingMm;
  const mode = data.settings.routeMode ?? 'boxes';
  const offset = clamp(data.settings.wallOffsetMm || 200, 50, 600);
  const cap = clamp(data.settings.maxBoxCables || 4, 3, 6);
  const walls = data.walls ?? [];
  const openings = data.openings ?? [];
  const rooms = data.rooms ?? [];
  const heightOf = (p: ElecPoint) => rooms.find((r) => r.id === p.roomId)?.heightMm ?? ceiling;

  const mask = buildInsideMask(walls, 50);
  if (!mask) warnings.push('Не удалось построить область внутри здания: проверьте замкнутость стен.');
  const free = (x: number, y: number): boolean => {
    if (!mask) return false;
    const c = Math.floor((x - mask.minX) / mask.cell), r = Math.floor((y - mask.minY) / mask.cell);
    if (c < 0 || r < 0 || c >= mask.cols || r >= mask.rows) return false;
    return mask.inside[r * mask.cols + c] === 1;
  };
  const clearLine = (a: Pt, b: Pt) => {
    const n = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 40));
    for (let i = 1; i < n; i++) { const t = i / n; if (!free(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false; }
    return true;
  };
  const clearSpan = (a: Pt, b: Pt, skipA: number, skipB: number) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1) return true;
    const n = Math.max(4, Math.ceil(L / 40));
    for (let i = 1; i < n; i++) {
      const t = i / n, d = t * L;
      if (d < skipA || L - d < skipB) continue;
      if (!free(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
    }
    return true;
  };
  /* Запрет прохода сквозь тело несущей стены (с одной стороны на другую). */
  const crossesBearing = (a: Pt, b: Pt) => {
    for (const w of walls) {
      if (w.type !== 'bearing') continue;
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
      const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L, ny = dx / L;
      const sa = (a.x - w.x1) * nx + (a.y - w.y1) * ny;
      const sb = (b.x - w.x1) * nx + (b.y - w.y1) * ny;
      if (sa * sb >= 0) continue;
      const t = sa / (sa - sb);
      const ix = a.x + (b.x - a.x) * t, iy = a.y + (b.y - a.y) * t;
      const along = ((ix - w.x1) * dx + (iy - w.y1) * dy) / L;
      if (along < -w.thickness / 2 || along > L + w.thickness / 2) continue;
      return true;
    }
    return false;
  };
  const straighten = (src: Pt[]): Pt[] => {
    let p = clean(src);
    let changed = true, guard = 0;
    while (changed && guard++ < 80) {
      changed = false;
      for (let i = 1; i < p.length - 1; i++) {
        const a = p[i - 1], b = p[i], c = p[i + 1];
        const colX = Math.abs(a.x - b.x) < 1 && Math.abs(b.x - c.x) < 1;
        const colY = Math.abs(a.y - b.y) < 1 && Math.abs(b.y - c.y) < 1;
        if (colX || colY) { p.splice(i, 1); changed = true; break; }
      }
      if (changed) continue;
      for (let i = 0; i < p.length - 2 && !changed; i++) {
        for (let j = p.length - 1; j > i + 1; j--) {
          const a = p[i], b = p[j];
          if (Math.abs(a.x - b.x) > 1 && Math.abs(a.y - b.y) > 1) continue;
          if (!clearSpan(a, b, 0, 0)) continue;
          p.splice(i + 1, j - i - 1); changed = true; break;
        }
      }
    }
    return clean(p);
  };
  const directL = (f: Pt, t: Pt, skipF: number, skipT: number): Pt[] | null => {
    if (crossesBearing(f, t)) return null;
    const corners: Pt[] = [{ x: f.x, y: t.y }, { x: t.x, y: f.y }];
    let best: Pt[] | null = null, bl = Infinity;
    for (const c of corners) {
      if (!free(c.x, c.y)) continue;
      if (crossesBearing(f, c) || crossesBearing(c, t)) continue;
      if (!clearSpan(f, c, skipF, 0) || !clearSpan(c, t, 0, skipT)) continue;
      const pth = clean([{ x: f.x, y: f.y }, c, { x: t.x, y: t.y }]);
      const L = pathLen(pth);
      if (L < bl) { bl = L; best = pth; }
    }
    return best;
  };

  const gX0 = mask ? mask.minX : 0;
  const gY0 = mask ? mask.minY : 0;
  const gX1 = mask ? mask.minX + mask.cols * mask.cell : 20000;
  const gY1 = mask ? mask.minY + mask.rows * mask.cell : 20000;
  const lanes: Lane[] = [];
  const STEP = 25;
  for (const w of walls) {
    const horiz = Math.abs(w.y1 - w.y2) < 1, vert = Math.abs(w.x1 - w.x2) < 1;
    if ((!horiz && !vert) || wallLen(w) < 60) continue;
    const off = w.thickness / 2 + offset;
    for (const side of [-1, 1]) {
      const c = horiz ? w.y1 + side * off : w.x1 + side * off;
      const lo = horiz ? gX0 : gY0;
      const hi = horiz ? gX1 : gY1;
      let s: number | null = null;
      const n = Math.max(1, Math.ceil((hi - lo) / STEP));
      for (let i = 0; i <= n; i++) {
        const t = Math.min(hi, lo + i * STEP);
        const ok = horiz ? free(t, c) : free(c, t);
        if (ok) { if (s === null) s = t; }
        else if (s !== null) { if (t - STEP - s >= 150) lanes.push({ axis: horiz ? 'h' : 'v', c: Math.round(c), a: Math.round(s), b: Math.round(t - STEP), wallId: w.id }); s = null; }
        if (ok && i === n && s !== null && t - s >= 150) lanes.push({ axis: horiz ? 'h' : 'v', c: Math.round(c), a: Math.round(s), b: Math.round(t), wallId: w.id });
      }
    }
  }
  if (!lanes.length) warnings.push('Трассовые линии не построены: стены не образуют замкнутого контура либо отступ слишком велик.');

  const nodes: Pt[] = [];
  const nIdx = new Map<string, number>();
  const node = (x: number, y: number) => {
    const k = `${Math.round(x)}|${Math.round(y)}`;
    let i = nIdx.get(k);
    if (i === undefined) { i = nodes.length; nodes.push({ x: Math.round(x), y: Math.round(y) }); nIdx.set(k, i); }
    return i;
  };
  const onLane = (li: number, q: Pt) => {
    const l = lanes[li];
    const along = l.axis === 'h' ? q.x : q.y;
    const coord = l.axis === 'h' ? q.y : q.x;
    return Math.abs(coord - l.c) <= 2 && along >= l.a - 2 && along <= l.b + 2;
  };
  lanes.forEach((l) => {
    if (l.axis === 'h') { node(l.a, l.c); node(l.b, l.c); } else { node(l.c, l.a); node(l.c, l.b); }
    for (let t = l.a + 500; t < l.b - 100; t += 500) { if (l.axis === 'h') node(t, l.c); else node(l.c, t); }
  });
  for (const h of lanes) for (const v of lanes) {
    if (h.axis !== 'h' || v.axis !== 'v') continue;
    if (v.c >= h.a - 1 && v.c <= h.b + 1 && h.c >= v.a - 1 && h.c <= v.b + 1) node(v.c, h.c);
  }

  const crossings: { a: number; b: number; w: number }[] = [];
  for (const o of openings) {
    if (o.kind !== 'door') continue;
    const w = walls.find((q) => q.id === o.wallId);
    if (!w) continue;
    const horiz = Math.abs(w.y1 - w.y2) < 1, vert = Math.abs(w.x1 - w.x2) < 1;
    if (!horiz && !vert) continue;
    const off = w.thickness / 2 + offset;
    const c = pointOnWallW(w, o.along + o.width / 2);
    const p1: Pt = horiz ? { x: c.x, y: c.y - off } : { x: c.x - off, y: c.y };
    const p2: Pt = horiz ? { x: c.x, y: c.y + off } : { x: c.x + off, y: c.y };
    if (!free(p1.x, p1.y) || !free(p2.x, p2.y)) continue;
    crossings.push({ a: node(p1.x, p1.y), b: node(p2.x, p2.y), w: 2 * off });
  }
  const partWalls = walls.filter((w) => w.type === 'partition');

  const base: ElecPoint[] = [];
  for (const p of data.points ?? []) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.kind === 'junction' && p.auto) continue;
    base.push(p);
  }
  const byId = new Map(base.map((p) => [p.id, p]));
  const anchors = new Map<string, number>();
  const laneOfPoint = new Map<string, number>();
  const anchorOf = (p: ElecPoint): number | null => {
    const cached = anchors.get(p.id);
    if (cached !== undefined) return cached;
    let best: number | null = null, bestLane = -1;
    const w = p.wallId ? walls.find((q) => q.id === p.wallId) : undefined;
    if (w) {
      const horiz = Math.abs(w.y1 - w.y2) < 1, vert = Math.abs(w.x1 - w.x2) < 1;
      const off = w.thickness / 2 + offset;
      const cands: Pt[] = horiz ? [{ x: p.x, y: w.y1 - off }, { x: p.x, y: w.y1 + off }] : vert ? [{ x: w.x1 - off, y: p.y }, { x: w.x1 + off, y: p.y }] : [];
      const room = rooms.find((r) => r.id === p.roomId);
      let bs = Infinity;
      for (const q of cands) {
        if (!free(q.x, q.y)) continue;
        const inRoom = room ? roomContains(room, q.x, q.y) : false;
        const depth = free(q.x + (horiz ? 0 : (q.x - w.x1) * 2), q.y + (horiz ? (q.y - w.y1) * 2 : 0)) ? 0 : 1;
        const score = (inRoom ? 0 : 100) + depth * 10;
        if (score < bs) {
          bs = score; best = node(q.x, q.y); bestLane = -1;
          lanes.forEach((l, li) => { if (l.wallId === w.id && onLane(li, q)) bestLane = li; });
          if (bestLane < 0) lanes.forEach((_l, li) => { if (onLane(li, q)) bestLane = li; });
        }
      }
    }
    if (best === null) {
      let bd = Infinity;
      lanes.forEach((l, li) => {
        const q: Pt = l.axis === 'h' ? { x: p.x, y: l.c } : { x: l.c, y: p.y };
        const along = l.axis === 'h' ? q.x : q.y;
        if (along < l.a - 1 || along > l.b + 1) return;
        const d = dist(p, q);
        if (d >= bd || !clearLine(p, q)) return;
        bd = d; best = node(q.x, q.y); bestLane = li;
      });
    }
    if (best === null) { warnings.push(`Точка "${p.name}": нет доступа к трассовой линии.`); return null; }
    anchors.set(p.id, best); laneOfPoint.set(p.id, bestLane);
    return best;
  };
  for (const p of base) anchorOf(p);

  /* Подход к точке на стене — только со стороны её комнаты (не сквозь несущую). */
  const candsMap = new Map<string, number[]>();
  const sideNodesOf = (p: ElecPoint): number[] => {
    const out: number[] = [];
    const a = anchors.get(p.id);
    if (a !== undefined) out.push(a);
    const w = p.wallId ? walls.find((q) => q.id === p.wallId) : undefined;
    if (!w) return out;
    const room = rooms.find((r) => r.id === p.roomId);
    const horiz = Math.abs(w.y1 - w.y2) < 1, vert = Math.abs(w.x1 - w.x2) < 1;
    const off = w.thickness / 2 + offset;
    const cands: Pt[] = horiz ? [{ x: p.x, y: w.y1 - off }, { x: p.x, y: w.y1 + off }] : vert ? [{ x: w.x1 - off, y: p.y }, { x: w.x1 + off, y: p.y }] : [];
    cands.forEach((q) => {
      if (!free(q.x, q.y)) return;
      if (room && !roomContains(room, q.x, q.y)) return;
      const n = node(q.x, q.y);
      if (!out.includes(n)) out.push(n);
    });
    return out;
  };
  for (const p of base) candsMap.set(p.id, sideNodesOf(p));

  for (const w of partWalls) {
    const horiz = Math.abs(w.y1 - w.y2) < 1, vert = Math.abs(w.x1 - w.x2) < 1;
    if (!horiz && !vert) continue;
    const L = wallLen(w);
    if (L < 60) continue;
    const off = w.thickness / 2 + offset;
    const a0 = horiz ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2);
    const alongs = new Set<number>();
    for (let t = a0; t <= a0 + L; t += 250) alongs.add(Math.round(t));
    alongs.add(Math.round(a0)); alongs.add(Math.round(a0 + L));
    lanes.forEach((l) => { if (l.wallId !== w.id) return; for (let t = l.a; t <= l.b; t += 250) alongs.add(Math.round(t)); });
    anchors.forEach((ni) => {
      const n = nodes[ni];
      const t = horiz ? n.x : n.y;
      const perp = horiz ? Math.abs(n.y - w.y1) : Math.abs(n.x - w.x1);
      if (Math.abs(perp - off) <= 3 && t >= a0 - 1 && t <= a0 + L + 1) alongs.add(Math.round(t));
    });
    alongs.forEach((t) => {
      if (t < a0 - 1 || t > a0 + L + 1) return;
      const p1: Pt = horiz ? { x: t, y: w.y1 - off } : { x: w.x1 - off, y: t };
      const p2: Pt = horiz ? { x: t, y: w.y1 + off } : { x: w.x1 + off, y: t };
      if (!free(p1.x, p1.y) || !free(p2.x, p2.y)) return;
      crossings.push({ a: node(p1.x, p1.y), b: node(p2.x, p2.y), w: 2 * off + PART_PENALTY });
    });
  }

  const laneNodes: number[][] = lanes.map(() => []);
  nodes.forEach((n, i) => lanes.forEach((_l, li) => { if (onLane(li, n)) laneNodes[li].push(i); }));
  laneNodes.forEach((arr, li) => arr.sort((a, b) => (lanes[li].axis === 'h' ? nodes[a].x - nodes[b].x : nodes[a].y - nodes[b].y)));
  const adj: { to: number; w: number }[][] = nodes.map(() => []);
  const edgeSeen = new Set<string>();
  const addEdge = (a: number, b: number, w: number) => {
    if (a === b || !adj[a] || !adj[b]) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (edgeSeen.has(k)) return;
    edgeSeen.add(k);
    adj[a].push({ to: b, w }); adj[b].push({ to: a, w });
  };
  laneNodes.forEach((arr) => { for (let i = 1; i < arr.length; i++) { const d = dist(nodes[arr[i - 1]], nodes[arr[i]]); if (d > 0.5) addEdge(arr[i - 1], arr[i], d); } });
  crossings.forEach((b) => addEdge(b.a, b.b, b.w));
  const dirOf = (a: number, b: number): 0 | 1 => (Math.abs(nodes[a].y - nodes[b].y) < 0.5 ? 0 : 1);

  const search = (src: number): Search => {
    const N3 = nodes.length * 3;
    const d = new Float64Array(N3).fill(Infinity);
    const pv = new Int32Array(N3).fill(-1);
    const done = new Uint8Array(N3);
    const heap = new Heap();
    const s0 = src * 3 + 2;
    d[s0] = 0; heap.push(s0, 0);
    while (heap.size) {
      const s = heap.pop();
      if (done[s]) continue;
      done[s] = 1;
      const n = Math.floor(s / 3), dir = s % 3;
      for (const e of adj[n] ?? []) {
        const nd = dirOf(n, e.to);
        const cost = e.w + (dir === 2 || dir === nd ? 0 : TURN);
        const ns = e.to * 3 + nd;
        if (d[s] + cost < d[ns]) { d[ns] = d[s] + cost; pv[ns] = s; heap.push(ns, d[ns]); }
      }
    }
    return { d, pv };
  };
  const searchCache = new Map<number, Search>();
  const searchC = (s: number): Search => {
    let r = searchCache.get(s);
    if (!r) { r = search(s); searchCache.set(s, r); }
    return r;
  };
  const statePath = (res: Search, target: number): number[] => {
    let best = -1, bd = Infinity;
    for (let dd = 0; dd < 3; dd++) { const s = target * 3 + dd; if (res.d[s] < bd) { bd = res.d[s]; best = s; } }
    if (best < 0 || !Number.isFinite(bd)) return [];
    const seq: number[] = [];
    let s = best;
    let guard = 0;
    while (s !== -1 && guard++ < nodes.length * 3 + 4) {
      const n = Math.floor(s / 3);
      if (seq[seq.length - 1] !== n) seq.push(n);
      s = res.pv[s];
    }
    return seq.reverse();
  };
  const shortest = (s: number, t: number): number[] | null => {
    if (s === t) return [s];
    if (!adj[s] || !adj[t]) return null;
    const p = statePath(searchC(s), t);
    return p.length ? p : null;
  };
  const bestLanePath = (f: ElecPoint, t: ElecPoint): number[] | null => {
    const A = candsMap.get(f.id) ?? (anchors.has(f.id) ? [anchors.get(f.id) as number] : []);
    const B = candsMap.get(t.id) ?? (anchors.has(t.id) ? [anchors.get(t.id) as number] : []);
    if (!A.length || !B.length) return null;
    let best: number[] | null = null, bc = Infinity;
    for (const a of A) {
      if (!adj[a]) continue;
      const res = searchC(a);
      for (const b of B) {
        if (!adj[b]) continue;
        if (a === b) { if (bc > 0) { bc = 0; best = [a]; } continue; }
        let d = Infinity;
        for (let dd = 0; dd < 3; dd++) d = Math.min(d, res.d[b * 3 + dd]);
        if (d >= bc) continue;
        const seq = statePath(res, b);
        if (seq.length) { bc = d; best = seq; }
      }
    }
    return best;
  };
  const distCache = new Map<string, number>();
  const gDist = (a: number, b: number) => {
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    const c = distCache.get(k);
    if (c !== undefined) return c;
    const p = shortest(a, b);
    const v = p ? pathLen(p.map((i) => nodes[i])) : Infinity;
    distCache.set(k, v);
    return v;
  };

  const manual: Link[] = (data.links ?? []).filter((l) => l && l.manual && l.fromId !== l.toId && byId.has(l.fromId) && byId.has(l.toId));
  const links: Link[] = manual.slice();
  const linkKey = new Set(links.map((l) => l.fromId + '>' + l.toId));
  const link = (c: string, f: string, t: string) => {
    const k = f + '>' + t;
    if (!f || !t || f === t || linkKey.has(k)) return;
    linkKey.add(k);
    links.push({ id: newId(), circuitId: c, fromId: f, toId: t, manual: false });
  };
  const fedIds = new Set(manual.map((l) => l.toId));
  const autoBoxes: ElecPoint[] = [];
  const inCircuit = (p: ElecPoint, c: Circuit) => {
    if (p.kind === 'light' || p.kind === 'bra' || p.kind === 'panel') return p.circuitId === c.id;
    if (p.kind === 'junction') return false;
    if (p.circuitId === c.id) return true;
    for (let i = 0; i < Math.max(1, p.posts || 1); i++) if (postCircuit(p, i) === c.id) return true;
    return false;
  };
  const orderChain = (from: Pt, arr: ElecPoint[]) => {
    const rest = [...arr], out: ElecPoint[] = [];
    let cur: Pt = from;
    while (rest.length) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < rest.length; i++) { const d = dist(rest[i], cur); if (d < bd) { bd = d; bi = i; } }
      const nx = rest.splice(bi, 1)[0];
      out.push(nx); cur = nx;
    }
    return out;
  };
  const corridorKey = (li: number) => (li >= 0 ? `${lanes[li].axis}|${Math.round(lanes[li].c / 25) * 25}` : 'none');
  const corridorNodes = new Map<string, number[]>();
  lanes.forEach((_l, li) => {
    const k = corridorKey(li);
    if (!corridorNodes.has(k)) corridorNodes.set(k, []);
    const arr = corridorNodes.get(k)!;
    laneNodes[li].forEach((i) => { if (!arr.includes(i)) arr.push(i); });
  });
  corridorNodes.forEach((arr, k) => {
    const axis = k.split('|')[0] as 'h' | 'v';
    arr.sort((a, b) => (axis === 'h' ? nodes[a].x - nodes[b].x : nodes[a].y - nodes[b].y));
  });
  const usedNodes = new Set<number>();
  const makeBox = (ni: number, c: Circuit, num: number): ElecPoint => {
    const q = nodes[ni];
    const room = rooms.find((r) => roomContains(r, q.x, q.y));
    const box: ElecPoint = {
      id: newId(), kind: 'junction', name: `КБ${num} · ${room?.name ?? 'трасса'}`, x: q.x, y: q.y,
      powerW: 0, heightMm: room?.heightMm ?? ceiling, circuitId: c.id, roomId: room?.id ?? '',
      switchId: '', switchPost: 0, key: 1, posts: 1, postKeys: [1], postKinds: ['junction'], postCircuits: [''],
      auto: true, wallId: '', along: 0,
    };
    autoBoxes.push(box); byId.set(box.id, box); anchors.set(box.id, ni); candsMap.set(box.id, [ni]); usedNodes.add(ni);
    return box;
  };

  for (const c of data.circuits ?? []) {
    const panel = base.find((p) => p.id === c.panelId && p.kind === 'panel');
    if (!panel) { warnings.push(`Линия "${c.name}": щит не назначен или не найден.`); continue; }
    const panelAnchor = anchorOf(panel);
    if (panelAnchor === null) continue;
    const tree = searchC(panelAnchor);
    const manualIn = new Set(manual.filter((l) => l.circuitId === c.id).map((l) => l.toId));
    const dev = base.filter((p) => inCircuit(p, c) && !manualIn.has(p.id) && p.kind !== 'panel');
    const myBoxes = base.filter((p) => p.kind === 'junction' && !p.auto && p.circuitId === c.id);
    if (!dev.length && !myBoxes.length) continue;

    if (mode === 'direct') {
      let cur = panel;
      orderChain(panel, dev).forEach((p) => { if (!fedIds.has(p.id)) { link(c.id, cur.id, p.id); fedIds.add(p.id); } cur = p; });
      continue;
    }

    const switches = c.type === 'light' ? dev.filter((p) => isSwitchPoint(p)) : [];
    const ceilingLights = c.type === 'light' ? dev.filter((p) => p.kind === 'light') : [];
    const lightOfSwitch = new Map<string, ElecPoint[]>();
    const orphanLights: ElecPoint[] = [];
    ceilingLights.forEach((l) => {
      const sw = (l.switchId ? switches.find((s) => s.id === l.switchId) : undefined) ?? switches[0];
      if (sw) { if (!lightOfSwitch.has(sw.id)) lightOfSwitch.set(sw.id, []); lightOfSwitch.get(sw.id)!.push(l); }
      else orphanLights.push(l);
    });
    const chainedLights = new Set<string>();
    lightOfSwitch.forEach((ls) => ls.forEach((l) => chainedLights.add(l.id)));
    const wired = dev.filter((p) => !chainedLights.has(p.id));

    const groups = new Map<string, ElecPoint[]>();
    [...wired, ...orphanLights].forEach((p) => {
      const k = corridorKey(laneOfPoint.get(p.id) ?? -1);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(p);
    });

    const boxes: BoxRef[] = [];
    myBoxes.forEach((b) => { const a = anchorOf(b); if (a !== null) boxes.push({ box: b, node: a, pts: [], children: 0, parent: null }); });

    const singles: ElecPoint[] = [];
    if (mode === 'boxes') {
      const per = Math.max(1, cap - 2);
      [...groups.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([key, pts]) => {
        if (key === 'none') { pts.forEach((p) => warnings.push(`Точка "${p.name}": не определена трассовая линия.`)); return; }
        if (pts.length === 1) { singles.push(pts[0]); return; }
        const axis = key.split('|')[0] as 'h' | 'v';
        const alongOf = (i: number) => (axis === 'h' ? nodes[i].x : nodes[i].y);
        const cand = corridorNodes.get(key) ?? [];
        for (let s = 0; s < pts.length; s += per) {
          const chunk = pts.slice(s, s + per);
          const alongs = chunk.map((p) => anchors.get(p.id)).filter((i): i is number => i !== undefined).map(alongOf);
          let best: number | null = null, bs = Infinity;
          for (const i of cand) {
            if (usedNodes.has(i) || !Number.isFinite(tree.d[i * 3]) && !Number.isFinite(tree.d[i * 3 + 1]) && !Number.isFinite(tree.d[i * 3 + 2])) continue;
            const a = alongOf(i);
            let dmin = Infinity;
            for (let dd = 0; dd < 2; dd++) dmin = Math.min(dmin, tree.d[i * 3 + dd]);
            const cost = dmin + alongs.reduce((t, v) => t + Math.abs(v - a), 0);
            if (cost < bs) { bs = cost; best = i; }
          }
          if (best === null) { chunk.forEach((p) => singles.push(p)); continue; }
          boxes.push({ box: makeBox(best, c, autoBoxes.length + 1), node: best, pts: chunk, children: 0, parent: null });
        }
      });
      if (!boxes.length && dev.length) {
        const first = dev[0];
        const key = corridorKey(laneOfPoint.get(first.id) ?? -1);
        const cand = (corridorNodes.get(key) ?? []).filter((i) => Number.isFinite(tree.d[i * 3]) || Number.isFinite(tree.d[i * 3 + 1]));
        if (cand.length) {
          const ni = cand.reduce((a, b) => (tree.d[a * 3] <= tree.d[b * 3] ? a : b));
          boxes.push({ box: makeBox(ni, c, autoBoxes.length + 1), node: ni, pts: [], children: 0, parent: null });
        }
      }
    }
    if (!boxes.length) { warnings.push(`Линия "${c.name}": нет коробок для подключения точек.`); continue; }

    const nodeToBox = new Map<number, BoxRef>();
    boxes.forEach((b) => nodeToBox.set(b.node, b));
    const parentOfNode = (ni: number, self: BoxRef | null): BoxRef | null => {
      const seq = statePath(tree, ni);
      for (let i = seq.length - 2; i >= 1; i--) {
        const hit = nodeToBox.get(seq[i]);
        if (hit && hit !== self) return hit;
      }
      return null;
    };
    boxes.forEach((b) => { b.parent = parentOfNode(b.node, b); if (b.parent) b.parent.children++; });
    boxes.forEach((b) => {
      const from = b.parent ? b.parent.box : panel;
      if (!fedIds.has(b.box.id)) { link(c.id, from.id, b.box.id); fedIds.add(b.box.id); }
    });

    const loadOf = (b: BoxRef) => 1 + b.pts.length + b.children;
    const attach = (p: ElecPoint) => {
      const a = anchorOf(p);
      if (a === null || fedIds.has(p.id)) return;
      let best: BoxRef | null = null, bs = Infinity;
      boxes.forEach((b) => {
        if (loadOf(b) + 1 > cap) return;
        const d = gDist(b.node, a);
        if (d < bs) { bs = d; best = b; }
      });
      if (!best) {
        const key = corridorKey(laneOfPoint.get(p.id) ?? -1);
        const cand = (corridorNodes.get(key) ?? []).filter((i) => !usedNodes.has(i) && (Number.isFinite(tree.d[i * 3]) || Number.isFinite(tree.d[i * 3 + 1])));
        if (!cand.length) { warnings.push(`Точка "${p.name}": коробки заполнены (лимит ${cap}), новую не разместить.`); return; }
        const ni = cand.reduce((x, y) => (tree.d[x * 3] <= tree.d[y * 3] ? x : y));
        const nb: BoxRef = { box: makeBox(ni, c, autoBoxes.length + 1), node: ni, pts: [], children: 0, parent: null };
        nodeToBox.set(ni, nb);
        nb.parent = parentOfNode(ni, nb);
        if (nb.parent) nb.parent.children++;
        link(c.id, (nb.parent ? nb.parent.box : panel).id, nb.box.id);
        fedIds.add(nb.box.id);
        boxes.push(nb); best = nb;
      }
      best.pts.push(p);
    };
    if (mode === 'manual') dev.forEach(attach);
    else { singles.forEach(attach); orphanLights.forEach(attach); }

    boxes.forEach((b) => {
      b.pts.forEach((p) => {
        if (fedIds.has(p.id)) return;
        link(c.id, b.box.id, p.id); fedIds.add(p.id);
        if (c.type === 'light' && isSwitchPoint(p)) {
          const ls = lightOfSwitch.get(p.id) ?? [];
          const keys = new Map<number, ElecPoint[]>();
          ls.forEach((l) => { const k = l.key || 1; if (!keys.has(k)) keys.set(k, []); keys.get(k)!.push(l); });
          keys.forEach((group) => {
            let cur: ElecPoint = p;
            orderChain(p, group).forEach((l) => { if (!fedIds.has(l.id)) { link(c.id, cur.id, l.id); fedIds.add(l.id); } cur = l; });
          });
        }
      });
    });
    ceilingLights.forEach((l) => {
      if (fedIds.has(l.id) || !l.switchId) return;
      const sw = byId.get(l.switchId);
      if (sw && fedIds.has(sw.id)) { link(c.id, sw.id, l.id); fedIds.add(l.id); }
    });
  }

  const outCount = new Map<string, number>();
  links.forEach((l) => outCount.set(l.fromId, (outCount.get(l.fromId) ?? 0) + 1));
  const dead = new Set(autoBoxes.filter((b) => (outCount.get(b.id) ?? 0) === 0).map((b) => b.id));
  const keptBoxes = autoBoxes.filter((b) => !dead.has(b.id));
  const keptLinks = links.filter((l) => !dead.has(l.toId) && !dead.has(l.fromId));
  const allBoxes = [...base.filter((p) => p.kind === 'junction'), ...keptBoxes];

  const segments: RouteSegment[] = [];
  for (const l of keptLinks) {
    const f = byId.get(l.fromId), t = byId.get(l.toId);
    if (!f || !t) continue;
    if (!l.circuitId) warnings.push(`Связь ${f.name} → ${t.name}: линия не назначена.`);
    let plan: Pt[] | null = null;
    if (l.path && l.path.length >= 2) {
      let mp = clean(l.path);
      if (dist(mp[0], f) > 1) mp = [{ x: f.x, y: f.y }, ...mp];
      if (dist(mp[mp.length - 1], t) > 1) mp = [...mp, { x: t.x, y: t.y }];
      plan = mp;
    } else {
      const seq = bestLanePath(f, t);
      const pa: Pt | null = f.kind === 'junction' ? null : { x: f.x, y: f.y };
      const pb: Pt | null = t.kind === 'junction' ? null : { x: t.x, y: t.y };
      const lanePlan = seq && seq.length ? clean([...(pa ? [pa] : []), ...seq.map((i) => nodes[i]), ...(pb ? [pb] : [])]) : null;
      const sameRoom = !f.roomId || !t.roomId || f.roomId === t.roomId;
      const skipF = f.wallId ? 300 : 0;
      const skipT = t.wallId ? 300 : 0;
      const dir = sameRoom ? directL({ x: f.x, y: f.y }, { x: t.x, y: t.y }, skipF, skipT) : null;
      if (lanePlan && dir) plan = pathLen(dir) < pathLen(lanePlan) ? dir : lanePlan;
      else plan = lanePlan ?? dir;
      if (!plan) { warnings.push(`${f.name} → ${t.name}: нет прохода — несущую стену можно пройти только через дверь.`); continue; }
      if (seq) {
        const onPath = allBoxes.find((j) => j.id !== f.id && j.id !== t.id && anchors.has(j.id) && seq.includes(anchors.get(j.id)!));
        if (onPath && plan === lanePlan) warnings.push(`${f.name} → ${t.name}: трасса идёт через ${onPath.name}. Переключите «Питание от» на неё — уйдёт дублирующий кабель.`);
      }
      plan = straighten(plan);
    }
    if (!plan || plan.length < 2) continue;
    const dFrom = Math.max(0, heightOf(f) - f.heightMm);
    const dTo = Math.max(0, heightOf(t) - t.heightMm);
    const runMm = pathLen(plan);
    segments.push({
      id: newId(), linkId: l.id, circuitId: l.circuitId, fromId: l.fromId, toId: l.toId,
      path: plan, runMm: Math.round(runMm), dropMm: Math.round(dFrom + dTo),
      dropFromMm: Math.round(dFrom), dropToMm: Math.round(dTo), lengthMm: Math.round(runMm + dFrom + dTo),
    });
  }
  for (const b of allBoxes) {
    let inc = 0, out = 0;
    for (const l of keptLinks) { if (l.toId === b.id) inc++; if (l.fromId === b.id) out++; }
    if (inc === 0) warnings.push(`Коробка ${b.name}: нет входа.`);
    if (inc + out > cap) warnings.push(`Коробка ${b.name}: ${inc + out} кабелей при лимите ${cap}.`);
  }
  for (const p of base) {
    if (p.kind === 'panel' || p.kind === 'junction') continue;
    if (!(p.circuitId || (p.postCircuits ?? []).some(Boolean))) continue;
    if (!fedIds.has(p.id) && !keptLinks.some((l) => l.toId === p.id)) warnings.push(`Точка "${p.name}": не подключена.`);
  }
  return { points: keptBoxes, links: keptLinks, segments, warnings, calculatedAt: Date.now() };
}
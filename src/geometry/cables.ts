import type { RouteSegment, Pt } from '../model/types';

export interface CableDraw { segId: string; circuitId: string; points: Pt[]; }
export interface BundleMark { id: string; circuitId: string; axis: 'h' | 'v'; coord: number; a: number; b: number; count: number; }
interface Leg { segId: string; circuitId: string; idx: number; axis: 'h' | 'v'; coord: number; a: number; b: number; lane: number; offset: number; }

const EPS = 0.5;
const JOG = 2.5; // ступеньки до 2.5 мм — огрех округления, выпрямляем
const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;

/* Приводим путь к строго ортогональному виду: убираем микро-ступеньки в 1–2 мм
   (из-за них участок считался диагональным и вся трасса рисовалась без разноса,
   накладываясь на соседние кабели — отсюда «не видно после поворота»). */
export function simplifyPath(path: Pt[]): Pt[] {
  const src: Pt[] = [];
  for (const q of path) {
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    const p = { x: Math.round(q.x), y: Math.round(q.y) };
    if (src.length && same(src[src.length - 1], p)) continue;
    src.push(p);
  }
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i];
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    if (dx <= JOG && dy <= JOG) { b.x = a.x; b.y = a.y; }
    else if (dy <= JOG) b.y = a.y;
    else if (dx <= JOG) b.x = a.x;
  }
  const dd: Pt[] = [];
  for (const q of src) if (!dd.length || !same(dd[dd.length - 1], q)) dd.push(q);
  let changed = true;
  while (changed && dd.length > 2) {
    changed = false;
    for (let i = 1; i < dd.length - 1; i++) {
      const a = dd[i - 1], b = dd[i], c = dd[i + 1];
      const colX = Math.abs(a.x - b.x) < EPS && Math.abs(b.x - c.x) < EPS;
      const colY = Math.abs(a.y - b.y) < EPS && Math.abs(b.y - c.y) < EPS;
      if (colX || colY) { dd.splice(i, 1); changed = true; break; }
    }
  }
  const out: Pt[] = [];
  for (const q of dd) if (!out.length || !same(out[out.length - 1], q)) out.push(q);
  return out;
}

export function computeCableDraw(segments: RouteSegment[], gapMm: number): { cables: CableDraw[]; bundles: BundleMark[] } {
  const paths = new Map<string, Pt[]>();
  segments.forEach((s) => paths.set(s.id, simplifyPath(s.path)));

  const legs: Leg[] = [];
  segments.forEach((s) => {
    const path = paths.get(s.id)!;
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1], q = path[i];
      if (same(p, q)) continue;
      if (Math.abs(p.y - q.y) < EPS) legs.push({ segId: s.id, circuitId: s.circuitId, idx: i - 1, axis: 'h', coord: p.y, a: Math.min(p.x, q.x), b: Math.max(p.x, q.x), lane: 0, offset: 0 });
      else if (Math.abs(p.x - q.x) < EPS) legs.push({ segId: s.id, circuitId: s.circuitId, idx: i - 1, axis: 'v', coord: p.x, a: Math.min(p.y, q.y), b: Math.max(p.y, q.y), lane: 0, offset: 0 });
    }
  });

  /* Полосы раздаются ПО ВСЕМУ КОРИДОРУ, а не внутри одной линии:
     иначе кабели разных линий получали одинаковое смещение и ложились друг на друга. */
  const corridors = new Map<string, Leg[]>();
  legs.forEach((l) => {
    const k = `${l.axis}|${Math.round(l.coord)}`;
    if (!corridors.has(k)) corridors.set(k, []);
    corridors.get(k)!.push(l);
  });
  corridors.forEach((g) => {
    g.sort((x, y) => x.a - y.a || x.b - y.b);
    const ends: number[] = [];
    g.forEach((l) => {
      let lane = ends.findIndex((e) => e <= l.a + 1);
      if (lane === -1) { lane = ends.length; ends.push(l.b); } else ends[lane] = l.b;
      l.lane = lane;
    });
    const lanes = ends.length;
    g.forEach((l) => { l.offset = (l.lane - (lanes - 1) / 2) * gapMm; });
  });

  /* Бирки ×N — по каждой линии отдельно (для таблицы расчётов). */
  const bundles: BundleMark[] = [];
  const perCircuit = new Map<string, Leg[]>();
  legs.forEach((l) => {
    const k = `${l.circuitId}|${l.axis}|${Math.round(l.coord)}`;
    if (!perCircuit.has(k)) perCircuit.set(k, []);
    perCircuit.get(k)!.push(l);
  });
  perCircuit.forEach((g, key) => {
    const [ci, axis, coordStr] = key.split('|');
    const ev: { pos: number; d: number }[] = [];
    g.forEach((l) => { ev.push({ pos: l.a, d: 1 }, { pos: l.b, d: -1 }); });
    ev.sort((x, y) => x.pos - y.pos || y.d - x.d);
    let count = 0, start = 0;
    ev.forEach((e) => {
      const prev = count;
      count += e.d;
      if (prev >= 2 && count !== prev && e.pos - start >= 250) {
        bundles.push({ id: `${key}|${start}|${e.pos}|${prev}`, circuitId: ci, axis: axis as 'h' | 'v', coord: Number(coordStr), a: start, b: e.pos, count: prev });
      }
      if (count >= 2 && (prev < 2 || count !== prev)) start = e.pos;
    });
  });

  const bySeg = new Map<string, Leg[]>();
  legs.forEach((l) => {
    if (!bySeg.has(l.segId)) bySeg.set(l.segId, []);
    bySeg.get(l.segId)!.push(l);
  });

  const cables: CableDraw[] = [];
  segments.forEach((s) => {
    const path = paths.get(s.id)!;
    const ls = (bySeg.get(s.id) ?? []).sort((x, y) => x.idx - y.idx);
    if (ls.length === 0 || ls.length !== path.length - 1) {
      cables.push({ segId: s.id, circuitId: s.circuitId, points: path });
      return;
    }
    const off = (l: Leg, q: Pt): Pt => (l.axis === 'h' ? { x: q.x, y: l.coord + l.offset } : { x: l.coord + l.offset, y: q.y });
    const pts: Pt[] = [];
    const push = (q: Pt) => { if (!pts.length || !same(pts[pts.length - 1], q)) pts.push(q); };
    push(path[0]);
    for (let i = 0; i < ls.length; i++) {
      const L = ls[i];
      if (i === 0) push(off(L, path[0]));
      else {
        const P = ls[i - 1];
        if (P.axis !== L.axis) {
          push(P.axis === 'h'
            ? { x: L.coord + L.offset, y: P.coord + P.offset }
            : { x: P.coord + P.offset, y: L.coord + L.offset });
        } else push(off(L, path[i]));
      }
      push(off(L, path[i + 1]));
    }
    push(path[path.length - 1]);
    cables.push({ segId: s.id, circuitId: s.circuitId, points: pts });
  });

  return { cables, bundles };
}
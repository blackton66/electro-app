import type { Rect, Room, Wall } from '../model/types';
import { clamp, newId } from '../model/helpers';
import { pointOnWallW, projectOnWall, wallLen } from './walls';

interface Seg { x1: number; y1: number; x2: number; y2: number; thickness: number; }
interface Raster { cols: number; rows: number; blocked: Uint8Array; minX: number; minY: number; cell: number; }
interface CompResult { cells: number; rects: Rect[]; bbox: Rect; }
const SEAL_GAP = 400;

export const roomRects = (r: Room): Rect[] => (r.rects && r.rects.length ? r.rects : [{ x: r.x, y: r.y, w: r.w, h: r.h }]);
export const rectContains = (q: Rect, x: number, y: number) => x >= q.x - 1 && x <= q.x + q.w + 1 && y >= q.y - 1 && y <= q.y + q.h + 1;
export const roomContains = (r: Room, x: number, y: number) => roomRects(r).some((q) => rectContains(q, x, y));
export function roomRectAt(r: Room, x: number, y: number): Rect {
  const rs = roomRects(r);
  return rs.find((q) => rectContains(q, x, y)) ?? rs[0];
}
const rectInter = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};
export const rectsInterArea = (a: Room, b: Room) => {
  let s = 0;
  for (const qa of roomRects(a)) for (const qb of roomRects(b)) s += rectInter(qa, qb);
  return s;
};
const rectDist = (q: Rect, x: number, y: number) => {
  const dx = Math.max(q.x - x, 0, x - (q.x + q.w));
  const dy = Math.max(q.y - y, 0, y - (q.y + q.h));
  return Math.hypot(dx, dy);
};
const areaOf = (r: Room) => r.areaMm2 ?? roomRects(r).reduce((s, q) => s + q.w * q.h, 0);

function sealGaps(walls: Wall[]): Seg[] {
  const segs: Seg[] = walls.map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, thickness: w.thickness }));
  const ends: { w: Wall; x: number; y: number }[] = [];
  walls.forEach((w) => { ends.push({ w, x: w.x1, y: w.y1 }); ends.push({ w, x: w.x2, y: w.y2 }); });
  for (const e of ends) {
    let best: { x: number; y: number; d: number } | null = null;
    for (const w2 of walls) {
      if (w2.id === e.w.id) continue;
      const L = wallLen(w2);
      if (L <= 0) continue;
      const a = projectOnWall(w2, e.x, e.y);
      const pt = pointOnWallW(w2, a);
      const d = Math.hypot(pt.x - e.x, pt.y - e.y);
      if (d < 1 || d > SEAL_GAP) continue;
      if (!best || d < best.d) best = { x: pt.x, y: pt.y, d };
    }
    if (best) segs.push({ x1: e.x, y1: e.y, x2: best.x, y2: best.y, thickness: Math.max(e.w.thickness, 120) });
  }
  return segs;
}

/* ГЛАВНОЕ ИСПРАВЛЕНИЕ: полоса блокировки считается по ТОЛЩИНЕ КАЖДОЙ стены,
   а не одним общим числом. Раньше несущая 250 мм блокировалась полосой 110 мм —
   зоны «залезали» в тело стены и точки на стене попадали не в ту комнату. */
function buildRaster(segs: Seg[], cell: number, gap: number, ext: number): Raster | null {
  if (segs.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  segs.forEach((w) => {
    minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2);
  });
  minX -= 400; minY -= 400; maxX += 400; maxY += 400;
  const cols = Math.ceil((maxX - minX) / cell) + 1;
  const rows = Math.ceil((maxY - minY) / cell) + 1;
  if (cols * rows > 1_200_000 || cols < 3 || rows < 3) return null;
  const blocked = new Uint8Array(cols * rows);
  const BS = 600;
  const bcols = Math.ceil((maxX - minX) / BS) + 1;
  const brows = Math.ceil((maxY - minY) / BS) + 1;
  const buckets: number[][] = Array.from({ length: bcols * brows }, () => []);
  const info = segs.map((w) => {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const L = Math.hypot(dx, dy);
    return { w, dx, dy, L, L2: L * L, band: w.thickness / 2 + gap, reach: w.thickness / 2 + gap + ext + 2 };
  });
  info.forEach((s, i) => {
    const x1 = Math.min(s.w.x1, s.w.x2) - s.reach, x2 = Math.max(s.w.x1, s.w.x2) + s.reach;
    const y1 = Math.min(s.w.y1, s.w.y2) - s.reach, y2 = Math.max(s.w.y1, s.w.y2) + s.reach;
    const c0 = clamp(Math.floor((x1 - minX) / BS), 0, bcols - 1), c1 = clamp(Math.floor((x2 - minX) / BS), 0, bcols - 1);
    const r0 = clamp(Math.floor((y1 - minY) / BS), 0, brows - 1), r1 = clamp(Math.floor((y2 - minY) / BS), 0, brows - 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * bcols + c].push(i);
  });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = minX + c * cell + cell / 2, y = minY + r * cell + cell / 2;
      const bc = clamp(Math.floor((x - minX) / BS), 0, bcols - 1);
      const br = clamp(Math.floor((y - minY) / BS), 0, brows - 1);
      for (const i of buckets[br * bcols + bc]) {
        const s = info[i];
        let d: number;
        if (s.L <= 0) d = Math.hypot(x - s.w.x1, y - s.w.y1);
        else {
          const t = clamp(((x - s.w.x1) * s.dx + (y - s.w.y1) * s.dy) / s.L2, -ext / s.L, 1 + ext / s.L);
          d = Math.hypot(x - (s.w.x1 + s.dx * t), y - (s.w.y1 + s.dy * t));
        }
        if (d <= s.band) { blocked[r * cols + c] = 1; break; }
      }
    }
  }
  // закрытие волосяных щелей: один проход дилатации
  const dil = new Uint8Array(blocked);
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const i = r * cols + c;
    if (blocked[i]) continue;
    if (blocked[i - 1] && blocked[i + 1]) dil[i] = 1;
    else if (blocked[i - cols] && blocked[i + cols]) dil[i] = 1;
  }
  return { cols, rows, blocked: dil, minX, minY, cell };
}
function floodOutside(ras: Raster): Uint8Array {
  const seen = new Uint8Array(ras.cols * ras.rows);
  const stack: number[] = [];
  const push = (i: number) => { if (i >= 0 && i < ras.cols * ras.rows && !ras.blocked[i] && !seen[i]) { seen[i] = 1; stack.push(i); } };
  for (let c = 0; c < ras.cols; c++) { push(c); push((ras.rows - 1) * ras.cols + c); }
  for (let r = 0; r < ras.rows; r++) { push(r * ras.cols); push(r * ras.cols + ras.cols - 1); }
  while (stack.length) {
    const i = stack.pop() as number;
    const r = Math.floor(i / ras.cols), c = i % ras.cols;
    if (c > 0) push(i - 1);
    if (c < ras.cols - 1) push(i + 1);
    if (r > 0) push(i - ras.cols);
    if (r < ras.rows - 1) push(i + ras.cols);
  }
  return seen;
}
const sameRuns = (a: [number, number][], b: [number, number][]) => a.length === b.length && a.every((r, i) => r[0] === b[i][0] && r[1] === b[i][1]);
function component(ras: Raster, seen: Uint8Array, start: number): CompResult {
  const stack = [start];
  seen[start] = 1;
  const rowCols = new Map<number, number[]>();
  let cells = 0;
  while (stack.length) {
    const cur = stack.pop() as number;
    cells++;
    const r = Math.floor(cur / ras.cols), c = cur % ras.cols;
    if (!rowCols.has(r)) rowCols.set(r, []);
    rowCols.get(r)!.push(c);
    const nb: number[] = [];
    if (c > 0) nb.push(cur - 1);
    if (c < ras.cols - 1) nb.push(cur + 1);
    if (r > 0) nb.push(cur - ras.cols);
    if (r < ras.rows - 1) nb.push(cur + ras.cols);
    for (const n of nb) if (n >= 0 && n < ras.cols * ras.rows && !ras.blocked[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
  }
  const rowsSorted = [...rowCols.keys()].sort((a, b) => a - b);
  const runsOf = (r: number): [number, number][] => {
    const cs = rowCols.get(r)!.sort((a, b) => a - b);
    const runs: [number, number][] = [];
    let a = cs[0], b = cs[0];
    for (let i = 1; i < cs.length; i++) {
      if (cs[i] === b + 1) b = cs[i];
      else { runs.push([a, b]); a = cs[i]; b = cs[i]; }
    }
    runs.push([a, b]);
    return runs;
  };
  const blocks: { r0: number; r1: number; runs: [number, number][] }[] = [];
  let curBlock: { r0: number; r1: number; runs: [number, number][] } | null = null;
  for (const r of rowsSorted) {
    const runs = runsOf(r);
    if (curBlock && sameRuns(curBlock.runs, runs)) curBlock.r1 = r;
    else { if (curBlock) blocks.push(curBlock); curBlock = { r0: r, r1: r, runs }; }
  }
  if (curBlock) blocks.push(curBlock);
  const ex = ras.cell / 2;
  const rects: Rect[] = blocks.flatMap((q) => q.runs.map(([c0, c1]) => ({
    x: ras.minX + c0 * ras.cell - ex, y: ras.minY + q.r0 * ras.cell - ex,
    w: (c1 - c0 + 1) * ras.cell + 2 * ex, h: (q.r1 - q.r0 + 1) * ras.cell + 2 * ex,
  })));
  const xs = rects.map((q) => q.x), ys = rects.map((q) => q.y);
  const xe = rects.map((q) => q.x + q.w), ye = rects.map((q) => q.y + q.h);
  const bbox: Rect = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xe) - Math.min(...xs), h: Math.max(...ye) - Math.min(...ys) };
  return { cells, rects, bbox };
}
function compToRoom(ras: Raster, cp: CompResult, ceiling: number, idx: number): Room {
  return {
    id: newId(), name: 'Комната ' + idx, kind: 'living',
    x: cp.bbox.x, y: cp.bbox.y, w: cp.bbox.w, h: cp.bbox.h,
    heightMm: ceiling, areaMm2: cp.cells * ras.cell * ras.cell, rects: cp.rects,
  };
}
function detect(walls: Wall[], ceiling: number, cell: number, gap: number, ext: number, minArea: number): Room[] {
  const ras = buildRaster(sealGaps(walls), cell, gap, ext);
  if (!ras) return [];
  const outside = floodOutside(ras);
  const rooms: Room[] = [];
  for (let i = 0; i < ras.cols * ras.rows; i++) {
    if (ras.blocked[i] || outside[i]) continue;
    const cp = component(ras, outside, i);
    if (cp.cells * ras.cell * ras.cell < minArea) continue;
    rooms.push(compToRoom(ras, cp, ceiling, rooms.length + 1));
  }
  return rooms;
}
const bboxOf = (rects: Rect[]): Rect => {
  const xs = rects.map((q) => q.x), ys = rects.map((q) => q.y);
  const xe = rects.map((q) => q.x + q.w), ye = rects.map((q) => q.y + q.h);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xe) - Math.min(...xs), h: Math.max(...ye) - Math.min(...ys) };
};
/* мелкие «обрезки» поглощаются соседней большой зоной, а не живут отдельной комнатой */
function absorbSlivers(rooms: Room[], minArea: number): Room[] {
  const big = rooms.filter((r) => areaOf(r) >= minArea);
  const small = rooms.filter((r) => areaOf(r) < minArea);
  if (!big.length) return rooms;
  for (const s of small) {
    let host: Room | null = null, bd = Infinity;
    for (const b of big) {
      let d = Infinity;
      for (const qa of roomRects(s)) for (const qb of roomRects(b)) d = Math.min(d, rectDist(qb, qa.x + qa.w / 2, qa.y + qa.h / 2));
      if (d < bd) { bd = d; host = b; }
    }
    if (host && bd <= 400) {
      host.rects = [...roomRects(host), ...roomRects(s)];
      const bb = bboxOf(host.rects);
      host.x = bb.x; host.y = bb.y; host.w = bb.w; host.h = bb.h;
      host.areaMm2 = areaOf(host) + areaOf(s);
    }
  }
  return big;
}
export function autoRooms(walls: Wall[], ceiling: number, minAreaM2 = 1.5): Room[] {
  const minArea = Math.max(300_000, minAreaM2 * 1_000_000);
  const passes: Room[] = [
    ...detect(walls, ceiling, 50, 60, 60, minArea),
    ...detect(walls, ceiling, 100, 90, 90, minArea),
  ];
  passes.sort((a, b) => areaOf(b) - areaOf(a));
  const merged: Room[] = [];
  passes.forEach((r) => {
    const ra = areaOf(r);
    const dup = merged.some((m) => {
      const inter = rectsInterArea(m, r);
      return inter > 0.15 * ra || inter > 0.7 * Math.min(ra, areaOf(m));
    });
    if (!dup) merged.push(r);
  });
  return absorbSlivers(merged, minArea).map((r, i) => ({ ...r, name: 'Комната ' + (i + 1) }));
}
export function reconcileRooms(old: Room[], walls: Wall[], ceiling: number, dropManual = false, minAreaM2 = 1.5): Room[] {
  const detected = autoRooms(walls, ceiling, minAreaM2);
  const donors = dropManual ? old.filter((r) => !r.manual) : old;
  const out: Room[] = detected.map((d) => {
    const da = areaOf(d);
    let best: Room | null = null, bestK = 0;
    for (const o of donors) {
      const k = rectsInterArea(o, d) / (da || 1);
      if (k > bestK) { bestK = k; best = o; }
    }
    if (best && bestK > 0.3) return { ...d, name: best.name, kind: best.kind, heightMm: best.heightMm, manual: best.manual };
    return d;
  });
  const keptManual = (dropManual ? [] : old.filter((r) => r.manual)).filter(
    (m) => !out.some((d) => rectsInterArea(d, m) > 0.5 * areaOf(d)),
  );
  const all = [...out, ...keptManual];
  const seen = new Map<string, number>();
  return all.map((r) => {
    const n = seen.get(r.name) ?? 0;
    seen.set(r.name, n + 1);
    return n === 0 ? r : { ...r, name: `${r.name} (${n + 1})` };
  });
}
export function splitRoomsByWall(rooms: Room[], w: Wall): Room[] {
  const vertical = Math.abs(w.x1 - w.x2) < 1;
  const horizontal = Math.abs(w.y1 - w.y2) < 1;
  if (!vertical && !horizontal) return rooms;
  const line = vertical ? w.x1 : w.y1;
  const out: Room[] = [];
  for (const r of rooms) {
    const src = roomRects(r);
    const A: Rect[] = [], B: Rect[] = [];
    for (const q of src) {
      if (vertical) {
        if (q.x + q.w <= line + 1) A.push(q);
        else if (q.x >= line - 1) B.push(q);
        else { A.push({ ...q, w: line - q.x }); B.push({ x: line, y: q.y, w: q.x + q.w - line, h: q.h }); }
      } else {
        if (q.y + q.h <= line + 1) A.push(q);
        else if (q.y >= line - 1) B.push(q);
        else { A.push({ ...q, h: line - q.y }); B.push({ x: q.x, y: line, w: q.w, h: q.y + q.h - line }); }
      }
    }
    const crosses = A.length > 0 && B.length > 0;
    const spans = vertical
      ? src.some((q) => q.y < Math.min(w.y1, w.y2) + 300 && q.y + q.h > Math.max(w.y1, w.y2) - 300)
      : src.some((q) => q.x < Math.min(w.x1, w.x2) + 300 && q.x + q.w > Math.max(w.x1, w.x2) - 300);
    if (crosses && spans) {
      const mk = (rects: Rect[], name: string): Room => {
        const bb = bboxOf(rects);
        return { ...r, id: newId(), name, ...bb, rects, areaMm2: rects.reduce((s, q) => s + q.w * q.h, 0) };
      };
      out.push(mk(A, r.name));
      out.push(mk(B, `${r.name} (2)`));
      continue;
    }
    out.push(r);
  }
  return out;
}
export function roomAtPoint(walls: Wall[], x: number, y: number, ceiling: number, minAreaM2 = 0.3): Room | null {
  const ras = buildRaster(sealGaps(walls), 50, 60, 60);
  if (!ras) return null;
  const c = Math.floor((x - ras.minX) / ras.cell);
  const r = Math.floor((y - ras.minY) / ras.cell);
  if (c < 0 || r < 0 || c >= ras.cols || r >= ras.rows) return null;
  const idx = r * ras.cols + c;
  if (ras.blocked[idx]) return null;
  const outside = floodOutside(ras);
  if (outside[idx]) return null;
  const cp = component(ras, outside, idx);
  if (cp.cells * ras.cell * ras.cell < minAreaM2 * 1_000_000) return null;
  return compToRoom(ras, cp, ceiling, 1);
}
export function roomsNearPoint(rooms: Room[], x: number, y: number, tol: number): string[] {
  const scored: { id: string; d: number }[] = [];
  for (const r of rooms) {
    let d = Infinity;
    for (const q of roomRects(r)) d = Math.min(d, rectDist(q, x, y));
    if (d <= tol) scored.push({ id: r.id, d: d - (areaOf(r) > 3_000_000 ? 40 : 0) });
  }
  scored.sort((a, b) => a.d - b.d);
  return scored.map((s) => s.id);
}
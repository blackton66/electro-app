import type { ElecPoint, Pt, Room, Wall } from '../model/types';
import { clamp, pointOnWallW, projectOnWall, wallLen } from './walls';
import { roomRects } from './rooms';

export const SNAP = 100;
export const TOUCH = 200;
export interface SnapResult extends Pt { kind: 'endpoint' | 'body' | 'axis' | 'grid'; gx: number | null; gy: number | null; }
export const snapKindLabel = (k: string) => (k === 'endpoint' ? 'стык' : k === 'body' ? 'к стене' : k === 'axis' ? 'ось' : 'сетка');

export function smartPoint(walls: Wall[], x: number, y: number): SnapResult {
  for (const w of walls) {
    if (Math.hypot(w.x1 - x, w.y1 - y) <= SNAP) return { x: w.x1, y: w.y1, kind: 'endpoint', gx: w.x1, gy: w.y1 };
    if (Math.hypot(w.x2 - x, w.y2 - y) <= SNAP) return { x: w.x2, y: w.y2, kind: 'endpoint', gx: w.x2, gy: w.y2 };
  }
  let best: { x: number; y: number; d: number; gx: number | null; gy: number | null } | null = null;
  for (const w of walls) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const L = Math.hypot(dx, dy);
    if (L <= 0) continue;
    const t = clamp(((x - w.x1) * dx + (y - w.y1) * dy) / (L * L), 0, 1);
    const px = w.x1 + dx * t, py = w.y1 + dy * t;
    const d = Math.hypot(x - px, y - py);
    if (d <= TOUCH && d > 0.5 && (!best || d < best.d)) {
      const horiz = Math.abs(dy) < 1, vert = Math.abs(dx) < 1;
      best = { x: Math.round(px), y: Math.round(py), d, gx: vert ? Math.round(px) : null, gy: horiz ? Math.round(py) : null };
    }
  }
  if (best) return { x: best.x, y: best.y, kind: 'body', gx: best.gx, gy: best.gy };
  let gx: number | null = null, gy: number | null = null, bx = x, by = y;
  for (const w of walls) {
    if (gx === null && Math.abs(x - w.x1) <= SNAP) { gx = w.x1; bx = w.x1; }
    if (gx === null && Math.abs(x - w.x2) <= SNAP) { gx = w.x2; bx = w.x2; }
    if (gy === null && Math.abs(y - w.y1) <= SNAP) { gy = w.y1; by = w.y1; }
    if (gy === null && Math.abs(y - w.y2) <= SNAP) { gy = w.y2; by = w.y2; }
  }
  if (gx !== null || gy !== null) return { x: bx, y: by, kind: 'axis', gx, gy };
  return { x: Math.round(x / 10) * 10, y: Math.round(y / 10) * 10, kind: 'grid', gx: null, gy: null };
}

export function wallEndFrom(sp: SnapResult, start: Pt, free: boolean, walls: Wall[] = []): Pt {
  if (free || sp.kind === 'endpoint') return { x: sp.x, y: sp.y };
  const horiz = Math.abs(sp.x - start.x) >= Math.abs(sp.y - start.y);
  let end: Pt = horiz ? { x: sp.x, y: start.y } : { x: start.x, y: sp.y };
  if (sp.kind === 'body' && walls.length) {
    const w = walls.find((q) =>
      (sp.gx !== null && Math.abs(q.x1 - q.x2) < 1 && Math.abs(q.x1 - sp.gx) < 2) ||
      (sp.gy !== null && Math.abs(q.y1 - q.y2) < 1 && Math.abs(q.y1 - sp.gy) < 2));
    if (w) {
      const p = pointOnWallW(w, projectOnWall(w, end.x, end.y));
      end = { x: Math.round(p.x), y: Math.round(p.y) };
    }
  }
  return end;
}
export function duplicateWall(walls: Wall[], x1: number, y1: number, x2: number, y2: number): boolean {
  return walls.some((w) =>
    (Math.hypot(w.x1 - x1, w.y1 - y1) <= 60 && Math.hypot(w.x2 - x2, w.y2 - y2) <= 60) ||
    (Math.hypot(w.x1 - x2, w.y1 - y2) <= 60 && Math.hypot(w.x2 - x1, w.y2 - y1) <= 60));
}
export function overlapsExisting(walls: Wall[], x1: number, y1: number, x2: number, y2: number): boolean {
  return walls.some((w) => {
    const horiz = Math.abs(y1 - y2) < 1, whoriz = Math.abs(w.y1 - w.y2) < 1;
    if (horiz && whoriz && Math.abs(y1 - w.y1) < 60) {
      const a1 = Math.min(x1, x2), a2 = Math.max(x1, x2), b1 = Math.min(w.x1, w.x2), b2 = Math.max(w.x1, w.x2);
      return Math.min(a2, b2) - Math.max(a1, b1) > 100;
    }
    const vert = Math.abs(x1 - x2) < 1, wvert = Math.abs(w.x1 - w.x2) < 1;
    if (vert && wvert && Math.abs(x1 - w.x1) < 60) {
      const a1 = Math.min(y1, y2), a2 = Math.max(y1, y2), b1 = Math.min(w.y1, w.y2), b2 = Math.max(w.y1, w.y2);
      return Math.min(a2, b2) - Math.max(a1, b1) > 100;
    }
    return false;
  });
}

export interface JunctionSnap extends Pt { kind: 'corner' | 'device' | 'wall' | 'free'; }
export function snapJunction(walls: Wall[], devices: ElecPoint[], offset: number, x: number, y: number, grab = 400): JunctionSnap {
  const isH = (w: Wall) => Math.abs(w.y1 - w.y2) < 1;
  const isV = (w: Wall) => Math.abs(w.x1 - w.x2) < 1;
  const off = (w: Wall) => w.thickness / 2 + offset;
  const targets: { x: number; y: number; kind: 'corner' | 'device'; d: number }[] = [];
  for (const v of walls) {
    if (!isV(v)) continue;
    const vMin = Math.min(v.y1, v.y2) - 50, vMax = Math.max(v.y1, v.y2) + 50;
    for (const h of walls) {
      if (!isH(h)) continue;
      if (h.y1 < vMin || h.y1 > vMax) continue;
      const hMin = Math.min(h.x1, h.x2) - 50, hMax = Math.max(h.x1, h.x2) + 50;
      if (v.x1 < hMin || v.x1 > hMax) continue;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const px = v.x1 + sx * off(v), py = h.y1 + sy * off(h);
        const d = Math.hypot(px - x, py - y);
        if (d <= grab) targets.push({ x: px, y: py, kind: 'corner', d });
      }
    }
  }
  for (const dv of devices) {
    const w = walls.find((q) => q.id === dv.wallId);
    if (!w || (!isH(w) && !isV(w))) continue;
    const base = pointOnWallW(w, dv.along);
    for (const s of [-1, 1]) {
      const px = isH(w) ? base.x : w.x1 + s * off(w);
      const py = isH(w) ? w.y1 + s * off(w) : base.y;
      const d = Math.hypot(px - x, py - y);
      if (d <= grab) targets.push({ x: px, y: py, kind: 'device', d });
    }
  }
  if (targets.length) {
    targets.sort((a, b) => a.d - b.d);
    return { x: Math.round(targets[0].x), y: Math.round(targets[0].y), kind: targets[0].kind };
  }
  let bestWall: { x: number; y: number; d: number } | null = null;
  for (const w of walls) {
    if (!isH(w) && !isV(w)) continue;
    const L = wallLen(w);
    if (L <= 0) continue;
    const along = projectOnWall(w, x, y);
    if (along < -50 || along > L + 50) continue;
    const perp = isH(w) ? Math.abs(y - w.y1) : Math.abs(x - w.x1);
    if (perp > w.thickness / 2 + 600) continue;
    const side = isH(w) ? (y > w.y1 ? 1 : -1) : (x > w.x1 ? 1 : -1);
    const base = pointOnWallW(w, along);
    const px = isH(w) ? base.x : w.x1 + side * off(w);
    const py = isH(w) ? w.y1 + side * off(w) : base.y;
    const d = Math.hypot(px - x, py - y);
    if (!bestWall || d < bestWall.d) bestWall = { x: px, y: py, d };
  }
  if (bestWall) return { x: Math.round(bestWall.x), y: Math.round(bestWall.y), kind: 'wall' };
  return { x: Math.round(x), y: Math.round(y), kind: 'free' };
}

/* Центр комнаты для потолочного светильника (люстры).
   Для Г-образных зон берём центроид по площади, а если он вне зоны — центр наибольшего прямоугольника. */
export function roomCenter(r: Room): Pt {
  const rs = roomRects(r);
  let ax = 0, ay = 0, aa = 0;
  for (const q of rs) { const a = q.w * q.h; ax += (q.x + q.w / 2) * a; ay += (q.y + q.h / 2) * a; aa += a; }
  const c = aa > 0 ? { x: ax / aa, y: ay / aa } : { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  const inside = rs.some((q) => c.x >= q.x && c.x <= q.x + q.w && c.y >= q.y && c.y <= q.y + q.h);
  if (inside) return { x: Math.round(c.x), y: Math.round(c.y) };
  let big = rs[0];
  for (const q of rs) if (q.w * q.h > big.w * big.h) big = q;
  return { x: Math.round(big.x + big.w / 2), y: Math.round(big.y + big.h / 2) };
}
export function snapLightToCenter(rooms: Room[], x: number, y: number, grab = 1200): { x: number; y: number; snapped: boolean; roomId: string } {
  const hit = rooms.find((r) => roomRects(r).some((q) => x >= q.x - 200 && x <= q.x + q.w + 200 && y >= q.y - 200 && y <= q.y + q.h + 200));
  if (!hit) return { x: Math.round(x), y: Math.round(y), snapped: false, roomId: '' };
  const c = roomCenter(hit);
  const d = Math.hypot(c.x - x, c.y - y);
  if (d <= grab) return { x: c.x, y: c.y, snapped: true, roomId: hit.id };
  return { x: Math.round(x), y: Math.round(y), snapped: false, roomId: hit.id };
}
export { wallLen };
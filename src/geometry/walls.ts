import type { ElecPoint, Pt, Room, Wall } from '../model/types';
import { clamp, dist, resizeKeys } from '../model/helpers';

export const wallLen = (w: Wall) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
export const wallAngle = (w: Wall) => (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI;
export const wallAngleDeg = (w: Wall) => {
  const a = wallAngle(w);
  return Math.round(a * 10) / 10;
};
export function pointOnWallW(w: Wall, along: number): Pt {
  const L = wallLen(w);
  const t = L > 0 ? clamp(along, 0, L) / L : 0;
  return { x: w.x1 + (w.x2 - w.x1) * t, y: w.y1 + (w.y2 - w.y1) * t };
}
export function projectOnWall(w: Wall, x: number, y: number): number {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return 0;
  const t = clamp(((x - w.x1) * dx + (y - w.y1) * dy) / len2, 0, 1);
  return Math.round(t * Math.sqrt(len2));
}
export function nearestWallAt(walls: Wall[], x: number, y: number, tol: number): { wall: Wall; along: number; d: number } | null {
  let best: { wall: Wall; along: number; d: number } | null = null;
  for (const w of walls) {
    const along = projectOnWall(w, x, y);
    const p = pointOnWallW(w, along);
    const d = Math.hypot(x - p.x, y - p.y);
    if (d <= tol && (!best || d < best.d)) best = { wall: w, along, d };
  }
  return best;
}
export function bindToWalls(walls: Wall[], x: number, y: number, tol: number): { wallId: string; along: number } | null {
  const b = nearestWallAt(walls, x, y, tol);
  return b ? { wallId: b.wall.id, along: b.along } : null;
}
export function rebindPoints(points: ElecPoint[], walls: Wall[]): ElecPoint[] {
  const byId = new Map(walls.map((w) => [w.id, w]));
  return points.map((p) => {
    if (!p.wallId) return p;
    const w = byId.get(p.wallId);
    if (!w) return p;
    const pt = pointOnWallW(w, p.along);
    return { ...p, x: Math.round(pt.x), y: Math.round(pt.y) };
  });
}
export function movePointSmart(points: ElecPoint[], walls: Wall[], id: string, x: number, y: number): ElecPoint[] {
  return points.map((p) => {
    if (p.id !== id) return p;
    const w = walls.find((q) => q.id === p.wallId);
    if (w) {
      const along = projectOnWall(w, x, y);
      const pt = pointOnWallW(w, along);
      return { ...p, along, x: Math.round(pt.x), y: Math.round(pt.y) };
    }
    return { ...p, x: Math.round(x), y: Math.round(y) };
  });
}

/* Половина толщины стены, в которую упирается конец данной стены (для внутреннего просвета). */
export function endAllowance(walls: Wall[], x: number, y: number, ignoreId?: string): number {
  let best = 0, bd = Infinity;
  for (const w of walls) {
    if (w.id === ignoreId) continue;
    const along = projectOnWall(w, x, y);
    const pt = pointOnWallW(w, along);
    const d = Math.hypot(pt.x - x, pt.y - y);
    const tol = Math.max(60, w.thickness);
    if (d <= tol && d < bd) { bd = d; best = w.thickness / 2; }
  }
  return best;
}
/* Внутренний просвет стены = длина по осям минус половины толщин стен на обоих концах. */
export function innerSpan(walls: Wall[], w: Wall): number {
  const a = endAllowance(walls, w.x1, w.y1, w.id);
  const b = endAllowance(walls, w.x2, w.y2, w.id);
  return Math.max(0, wallLen(w) - a - b);
}
export function setWallAxisLen(walls: Wall[], id: string, len: number): Wall[] {
  return walls.map((w) => {
    if (w.id !== id) return w;
    const L = wallLen(w) || 1;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
    const nl = Math.max(20, len);
    return { ...w, x2: Math.round(w.x1 + ux * nl), y2: Math.round(w.y1 + uy * nl) };
  });
}
export function setWallInnerLen(walls: Wall[], id: string, inner: number): Wall[] {
  const w = walls.find((q) => q.id === id);
  if (!w) return walls;
  const a = endAllowance(walls, w.x1, w.y1, id);
  const b = endAllowance(walls, w.x2, w.y2, id);
  return setWallAxisLen(walls, id, Math.max(20, inner + a + b));
}
export function setWallAngleDeg(walls: Wall[], id: string, deg: number): Wall[] {
  return walls.map((w) => {
    if (w.id !== id) return w;
    const L = wallLen(w) || 1;
    const a = (deg * Math.PI) / 180;
    return { ...w, x2: Math.round(w.x1 + Math.cos(a) * L), y2: Math.round(w.y1 + Math.sin(a) * L) };
  });
}
export function setWallStart(walls: Wall[], id: string, x: number, y: number): Wall[] {
  return walls.map((w) => {
    if (w.id !== id) return w;
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    return { ...w, x1: Math.round(x), y1: Math.round(y), x2: Math.round(x + dx), y2: Math.round(y + dy) };
  });
}

/* ЖЁСТКАЯ СВАРКА СЕН. */
export function weldWalls(walls: Wall[], tol = 40): Wall[] {
  const ws: Wall[] = walls.map((w) => ({
    ...w,
    x1: Math.round(Number(w.x1) || 0), y1: Math.round(Number(w.y1) || 0),
    x2: Math.round(Number(w.x2) || 0), y2: Math.round(Number(w.y2) || 0),
  }));
  const isH = (w: Wall) => Math.abs(w.y1 - w.y2) < 1;
  const isV = (w: Wall) => Math.abs(w.x1 - w.x2) < 1;

  const align = (vert: boolean) => {
    const list = ws.filter((w) => (vert ? isV(w) : isH(w)));
    const key = (w: Wall) => (vert ? w.x1 : w.y1);
    const sorted = [...list].sort((a, b) => key(a) - key(b));
    let group: Wall[] = [];
    const flush = () => {
      if (group.length >= 2) {
        let best = group[0];
        for (const w of group) if (wallLen(w) > wallLen(best)) best = w;
        const c = key(best);
        group.forEach((w) => { if (vert) { w.x1 = c; w.x2 = c; } else { w.y1 = c; w.y2 = c; } });
      }
      group = [];
    };
    for (const w of sorted) {
      if (!group.length || Math.abs(key(w) - key(group[0])) <= tol) group.push(w);
      else { flush(); group = [w]; }
    }
    flush();
  };
  align(false);
  align(true);

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const w of ws) {
      if (isV(w)) {
        for (const end of [1, 2] as const) {
          const y = end === 1 ? w.y1 : w.y2;
          let best: number | null = null, bd = Infinity;
          for (const h of ws) {
            if (!isH(h)) continue;
            const d = Math.abs(h.y1 - y);
            if (d > tol || d >= bd) continue;
            const lo = Math.min(h.x1, h.x2) - tol, hi = Math.max(h.x1, h.x2) + tol;
            if (w.x1 < lo || w.x1 > hi) continue;
            bd = d; best = h.y1;
          }
          if (best !== null && best !== y) { if (end === 1) w.y1 = best; else w.y2 = best; changed = true; }
        }
      } else if (isH(w)) {
        for (const end of [1, 2] as const) {
          const x = end === 1 ? w.x1 : w.x2;
          let best: number | null = null, bd = Infinity;
          for (const v of ws) {
            if (!isV(v)) continue;
            const d = Math.abs(v.x1 - x);
            if (d > tol || d >= bd) continue;
            const lo = Math.min(v.y1, v.y2) - tol, hi = Math.max(v.y1, v.y2) + tol;
            if (w.y1 < lo || w.y1 > hi) continue;
            bd = d; best = v.x1;
          }
          if (best !== null && best !== x) { if (end === 1) w.x1 = best; else w.x2 = best; changed = true; }
        }
      }
    }
    if (!changed) break;
  }

  for (const a of ws) for (const b of ws) {
    if (a === b) continue;
    if (isH(a) && isH(b) && a.y1 === b.y1) {
      const d1 = Math.abs(a.x2 - b.x1), d2 = Math.abs(a.x1 - b.x2);
      if (d1 > 0 && d1 <= tol) { const m = Math.round((a.x2 + b.x1) / 2); a.x2 = m; b.x1 = m; }
      if (d2 > 0 && d2 <= tol) { const m = Math.round((a.x1 + b.x2) / 2); a.x1 = m; b.x2 = m; }
    }
    if (isV(a) && isV(b) && a.x1 === b.x1) {
      const d1 = Math.abs(a.y2 - b.y1), d2 = Math.abs(a.y1 - b.y2);
      if (d1 > 0 && d1 <= tol) { const m = Math.round((a.y2 + b.y1) / 2); a.y2 = m; b.y1 = m; }
      if (d2 > 0 && d2 <= tol) { const m = Math.round((a.y1 + b.y2) / 2); a.y1 = m; b.y2 = m; }
    }
  }
  return ws.filter((w) => wallLen(w) >= 20);
}

const wallKey = (x1: number, y1: number, x2: number, y2: number) => {
  const a = `${Math.round(x1)}:${Math.round(y1)}`, b = `${Math.round(x2)}:${Math.round(y2)}`;
  return a < b ? a + '|' + b : b + '|' + a;
};
export function migrateWalls(rooms: Room[], existing: Wall[] | undefined): Wall[] {
  if (existing && existing.length > 0) return existing;
  const out: Wall[] = [];
  const seen = new Set<string>();
  const push = (w: Wall) => {
    const k = wallKey(w.x1, w.y1, w.x2, w.y2);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(w);
  };
  rooms.forEach((r) => {
    const t = 100;
    push({ id: `${r.id}:N`, name: `${r.name} верх`, x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y, thickness: t, type: 'partition' });
    push({ id: `${r.id}:E`, name: `${r.name} право`, x1: r.x + r.w, y1: r.y, x2: r.x + r.w, y2: r.y + r.h, thickness: t, type: 'partition' });
    push({ id: `${r.id}:S`, name: `${r.name} низ`, x1: r.x, y1: r.y + r.h, x2: r.x + r.w, y2: r.y + r.h, thickness: t, type: 'partition' });
    push({ id: `${r.id}:W`, name: `${r.name} лево`, x1: r.x, y1: r.y, x2: r.x, y2: r.y + r.h, thickness: t, type: 'partition' });
  });
  return out;
}
export { dist, clamp, resizeKeys };
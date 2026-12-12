import type { ElecPoint, PointKind, Pt, Room } from './types';
export const newId = (): string => {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + '-' + Math.random().toString(36).slice(2, 6);
};
export const dist = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
export const pathLen = (p: Pt[]) => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; };
export const clean = (p: Pt[]) => { const o: Pt[] = []; for (const q of p) { if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue; if (o.length === 0 || dist(o[o.length - 1], q) > 0.5) o.push(q); } return o; };
export const roomAreaM2 = (r: Room) => {
  if (typeof r.areaMm2 === 'number' && r.areaMm2 > 0) return r.areaMm2 / 1_000_000;
  if (r.rects && r.rects.length) return r.rects.reduce((s, q) => s + q.w * q.h, 0) / 1_000_000;
  return (r.w * r.h) / 1_000_000;
};
export const resizeKeys = (a: number[] | undefined, n: number) => { const o = (a ?? []).slice(0, n); while (o.length < n) o.push(1); return o; };
export const isBlockKind = (k: PointKind) => k === 'socket' || k === 'switch' || k === 'weak' || k === 'bra';
export const blockPosts = (p: ElecPoint) => (isBlockKind(p.kind) || (p.postKinds ?? []).some(isBlockKind) ? Math.max(1, p.posts || 1) : 1);
export const blockKinds = (p: ElecPoint): PointKind[] => {
  const n = blockPosts(p);
  const src = p.postKinds ?? [];
  const out: PointKind[] = [];
  for (let i = 0; i < n; i++) out.push(src[i] ?? p.kind);
  return out;
};
export const blockKeys = (p: ElecPoint) => {
  const ks = resizeKeys(p.postKeys ?? [1], blockPosts(p));
  return blockKinds(p).reduce((s, k, i) => s + (k === 'switch' ? ks[i] : 0), 0);
};
export const isSwitchPoint = (p: ElecPoint) => blockKinds(p).includes('switch');
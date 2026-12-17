import type { PlanData } from '../model/types';
import { circuitColor, kindInfo } from '../model/constants';
import { roomRects } from '../geometry/rooms';
import { pointOnWallW } from '../geometry/walls';

export interface Sheets { plan: string; generatedAt: number }

/* ---------- План (SVG, мм) ---------- */
export function buildPlanSvg(data: PlanData): string {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const eat = (x: number, y: number) => { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); };
  data.walls.forEach((w) => { eat(w.x1, w.y1); eat(w.x2, w.y2); });
  data.rooms.forEach((r) => { eat(r.x, r.y); eat(r.x + r.w, r.y + r.h); });
  data.points.forEach((p) => eat(p.x, p.y));
  if (!Number.isFinite(x1)) { x1 = 0; y1 = 0; x2 = 4000; y2 = 3000; }
  const pad = 400; x1 -= pad; y1 -= pad; x2 += pad; y2 += pad;
  const bw = Math.max(1, x2 - x1), bh = Math.max(1, y2 - y1);
  const W = 1000, H = Math.max(200, Math.round(1000 * bh / bw));
  const ci = (id: string) => data.circuits.findIndex((c) => c.id === id);
  const el: string[] = [];
  el.push(`<rect x="${x1}" y="${y1}" width="${bw}" height="${bh}" fill="#ffffff"/>`);
  data.rooms.forEach((r) => roomRects(r).forEach((q) => {
    el.push(`<rect x="${q.x}" y="${q.y}" width="${q.w}" height="${q.h}" fill="#f6f3ec" opacity="0.7"/>`);
  }));
  data.walls.forEach((w) => {
    el.push(`<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#2b2620" stroke-width="${w.thickness}" stroke-linecap="square"/>`);
  });
  data.openings.forEach((o) => {
    const w = data.walls.find((q) => q.id === o.wallId); if (!w) return;
    const A = pointOnWallW(w, o.along), B = pointOnWallW(w, o.along + o.width);
    el.push(`<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="#ffffff" stroke-width="${w.thickness + 20}"/>`);
    el.push(`<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="#9aa7b4" stroke-width="14"/>`);
  });
  (data.routing?.segments ?? []).forEach((s) => {
    if (s.path.length < 2) return;
    el.push(`<polyline points="${s.path.map((p) => p.x + ',' + p.y).join(' ')}" fill="none" stroke="${circuitColor(Math.max(0, ci(s.circuitId)))}" stroke-width="22" stroke-linejoin="round" stroke-linecap="round"/>`);
  });
  data.points.forEach((p) => {
    el.push(`<circle cx="${p.x}" cy="${p.y}" r="60" fill="${kindInfo(p.kind).color}" stroke="${circuitColor(Math.max(0, ci(p.circuitId)))}" stroke-width="14"/>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x1} ${y1} ${bw} ${bh}">${el.join('')}</svg>`;
}

export function buildSheets(data: PlanData): Sheets {
  return { plan: buildPlanSvg(data), generatedAt: Date.now() };
}
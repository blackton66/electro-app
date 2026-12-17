import type { PlanData } from '../model/types';
import { circuitColor, kindInfo } from '../model/constants';
import { roomRects } from '../geometry/rooms';
import { wallLen, pointOnWallW } from '../geometry/walls';
import { openingHeights } from '../geometry/elevations';

export interface Sheets { plan: string; iso: string; generatedAt: number }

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

/* ---------- Изометрия (SVG, px) ---------- */
export function buildIsoSvg(data: PlanData): string {
  const yaw = 35, pitch = 32, light = 210, wallOp = 0.92;
  const VW = 1200, VH = 800;
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const mix = (hex: string, f: number) => {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255), g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255), b = clamp(Math.round((n & 255) * f), 0, 255);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  };
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  data.walls.forEach((w) => { x1 = Math.min(x1, w.x1, w.x2); y1 = Math.min(y1, w.y1, w.y2); x2 = Math.max(x2, w.x1, w.x2); y2 = Math.max(y2, w.y1, w.y2); });
  if (!Number.isFinite(x1)) { x1 = 0; y1 = 0; x2 = 5000; y2 = 5000; }
  const bw = x2 - x1, bh = y2 - y1;
  const cy = Math.cos(yaw * Math.PI / 180), sy = Math.sin(yaw * Math.PI / 180);
  const sp = Math.sin(pitch * Math.PI / 180), cp = Math.cos(pitch * Math.PI / 180);
  const base = Math.min(VW / (bw + 1600), VH / (bh + 1600)) * 1.35;
  const cx = x1 + bw / 2, cy2 = y1 + bh / 2;
  const iso = (x: number, y: number, z: number) => {
    const X = (x - cx) * cy - (y - cy2) * sy, Y = (x - cx) * sy + (y - cy2) * cy;
    return { x: VW / 2 + X * base, y: VH / 2 + (Y * sp - z * cp) * base, d: Y * cp + z * sp };
  };
  const la = light * Math.PI / 180, lx = Math.cos(la), ly = Math.sin(la), lz = 0.6, ll = Math.hypot(lx, ly, lz);
  const shade = (nx: number, ny: number, nz: number) => 0.45 + 0.55 * Math.max(0, (nx * lx + ny * ly + nz * lz) / ll);
  const WALL = '#8a94a2', TOP = '#b9c2cd', FLOOR = '#2a3340', LINE = '#3b4656';
  const faces: { d: number; el: string }[] = [];
  data.rooms.forEach((r) => roomRects(r).forEach((q) => {
    const p = [iso(q.x, q.y, 0), iso(q.x + q.w, q.y, 0), iso(q.x + q.w, q.y + q.h, 0), iso(q.x, q.y + q.h, 0)];
    faces.push({ d: p.reduce((s, a) => s + a.d, 0) / 4 - 1, el: `<polygon points="${p.map((a) => a.x + ',' + a.y).join(' ')}" fill="${FLOOR}" stroke="${LINE}" stroke-width="0.8" opacity="0.95"/>` });
  }));
  const wallH = (w: PlanData['walls'][number]) => {
    const L = wallLen(w) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux;
    const mx = w.x1 + ux * L / 2, my = w.y1 + uy * L / 2, pr = w.thickness / 2 + 300;
    const hs = [1, -1].map((s) => data.rooms.find((r) => roomRects(r).some((q) => mx + nx * s * pr >= q.x && mx + nx * s * pr <= q.x + q.w && my + ny * s * pr >= q.y && my + ny * s * pr <= q.y + q.h))?.heightMm).filter((v): v is number => typeof v === 'number');
    return hs.length ? Math.max(...hs) : data.settings.ceilingMm;
  };
  data.walls.forEach((w) => {
    const L = wallLen(w); if (L < 1) return;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux, t = w.thickness / 2, H = wallH(w);
    const ops = data.openings.filter((o) => o.wallId === w.id).map((o) => ({ a: clamp(o.along, 0, L), b: clamp(o.along + o.width, 0, L), ...openingHeights(o) })).sort((a, b) => a.a - b.a);
    const segs: { a: number; b: number; sill: number; head: number; full: boolean }[] = [];
    let cur = 0;
    for (const o of ops) { if (o.a > cur) segs.push({ a: cur, b: o.a, sill: 0, head: H, full: true }); segs.push({ a: o.a, b: o.b, sill: o.sill, head: o.head, full: false }); cur = Math.max(cur, o.b); }
    if (cur < L) segs.push({ a: cur, b: L, sill: 0, head: H, full: true });
    segs.forEach((sg) => {
      const pieces = sg.full ? [{ z0: 0, z1: H }] : [{ z0: 0, z1: sg.sill }, { z0: sg.head, z1: H }].filter((p) => p.z1 > p.z0);
      const A = pointOnWallW(w, sg.a), B = pointOnWallW(w, sg.b);
      const cor = [{ x: A.x + nx * t, y: A.y + ny * t }, { x: B.x + nx * t, y: B.y + ny * t }, { x: B.x - nx * t, y: B.y - ny * t }, { x: A.x - nx * t, y: A.y - ny * t }];
      const defs = [{ i: [0, 1], n: [nx, ny] }, { i: [1, 2], n: [ux, uy] }, { i: [2, 3], n: [-nx, -ny] }, { i: [3, 0], n: [-ux, -uy] }];
      pieces.forEach((pc) => {
        defs.forEach((fd) => {
          const p0 = cor[fd.i[0]], p1 = cor[fd.i[1]];
          const poly = [iso(p0.x, p0.y, pc.z0), iso(p1.x, p1.y, pc.z0), iso(p1.x, p1.y, pc.z1), iso(p0.x, p0.y, pc.z1)];
          const f = shade(fd.n[0], fd.n[1], 0);
          faces.push({ d: poly.reduce((s, a) => s + a.d, 0) / 4, el: `<polygon points="${poly.map((a) => a.x + ',' + a.y).join(' ')}" fill="${mix(WALL, f)}" stroke="${mix(WALL, f * 0.6)}" stroke-width="0.7" opacity="${wallOp}" stroke-linejoin="round"/>` });
        });
        const top = cor.map((c2) => iso(c2.x, c2.y, pc.z1));
        faces.push({ d: top.reduce((s, a) => s + a.d, 0) / 4 + 0.5, el: `<polygon points="${top.map((a) => a.x + ',' + a.y).join(' ')}" fill="${mix(TOP, shade(0, 0, 1))}" stroke="${mix(TOP, 0.7)}" stroke-width="0.6" opacity="${wallOp}"/>` });
      });
    });
  });
  (data.routing?.segments ?? []).forEach((sg) => {
    const col = circuitColor(Math.max(0, data.circuits.findIndex((c) => c.id === sg.circuitId)));
    const z = Math.max(60, data.settings.ceilingMm - 200);
    const pts = sg.path.map((p) => iso(p.x, p.y, z));
    if (pts.length < 2) return;
    faces.push({ d: pts.reduce((s, p) => s + p.d, 0) / pts.length + 0.2, el: `<polyline points="${pts.map((p) => p.x + ',' + p.y).join(' ')}" fill="none" stroke="${col}" stroke-width="1.6" opacity="0.85" stroke-linejoin="round" stroke-linecap="round"/>` });
  });
  data.points.forEach((p) => {
    const roomH = data.rooms.find((r) => r.id === p.roomId)?.heightMm ?? data.settings.ceilingMm;
    const z = p.kind === 'light' ? roomH - 40 : p.kind === 'junction' ? Math.min(p.heightMm, roomH - 100) : p.heightMm;
    const pr = iso(p.x, p.y, z);
    faces.push({ d: pr.d + 1, el: `<circle cx="${pr.x}" cy="${pr.y}" r="6.5" fill="${kindInfo(p.kind).color}" stroke="#0b0f16" stroke-width="1.4"/>` });
  });
  faces.sort((a, b) => b.d - a.d);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${VW}" height="${VH}" viewBox="0 0 ${VW} ${VH}"><rect width="${VW}" height="${VH}" fill="#12161c"/>${faces.map((f) => f.el).join('')}</svg>`;
}

export function buildSheets(data: PlanData): Sheets {
  return { plan: buildPlanSvg(data), iso: buildIsoSvg(data), generatedAt: Date.now() };
}
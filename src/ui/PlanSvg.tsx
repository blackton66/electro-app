import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OpeningKind, PlanData, PointKind, Pt, Rect, Tool, Wall } from '../model/types';
import { BUILD, circuitColor, kindInfo, roomColor, routeModeInfo } from '../model/constants';
import { blockKinds, roomAreaM2 } from '../model/helpers';
import { bindToWalls, pointOnWallW, projectOnWall, wallAngle, wallLen } from '../geometry/walls';
import { duplicateWall, overlapsExisting, smartPoint, snapKindLabel, wallEndFrom } from '../geometry/snap';
import { roomRectAt, roomRects } from '../geometry/rooms';
import { computeCableDraw } from '../geometry/cables';

export interface LabelFilter { socket: boolean; switch: boolean; light: boolean; junction: boolean; room: boolean; }
type BoxVariant = 'socket' | 'light' | 'weak' | 'other';
interface Props {
  data: PlanData; tool: Tool; selectedId: string | null; editLinkId: string | null; mono: boolean;
  hiddenCircuits: string[]; hiddenKinds: PointKind[]; hidePointsWithCircuit: boolean;
  showRouting: boolean; showDrops: boolean; showLabels: boolean; labelFilter: LabelFilter; showCircuitTags: boolean; showBundles: boolean; showGrid: boolean; showZones: boolean;
  bundleGap: number; lineWidth: number;
  onSelect: (id: string | null, kind: 'room' | 'point' | 'wall' | 'opening' | 'link') => void;
  onAddRoom: (x: number, y: number, w: number, h: number) => void;
  onFillRoom: (x: number, y: number) => void;
  onAddPoint: (k: PointKind, x: number, y: number) => void;
  onAddWall: (x1: number, y1: number, x2: number, y2: number) => void;
  onAddOpening: (kind: OpeningKind, wallId: string, along: number) => void;
  onMovePoint: (id: string, x: number, y: number) => void;
  onMoveRoom: (id: string, x: number, y: number) => void;
  onMoveWall: (id: string, patch: Partial<Wall>) => void;
  onMoveOpening: (id: string, along: number) => void;
  onCommitRoute: (linkId: string, pts: Pt[]) => void;
  onCancelRoute: () => void;
}
type DragState =
  | { mode: 'none' }
  | { mode: 'pan'; sx: number; sy: number; ox: number; oy: number; moved: boolean }
  | { mode: 'point'; id: string }
  | { mode: 'room'; id: string; sx: number; sy: number; ox: number; oy: number }
  | { mode: 'wall'; id: string; sx: number; sy: number; ox1: number; oy1: number; ox2: number; oy2: number }
  | { mode: 'wallend'; id: string; end: 1 | 2 }
  | { mode: 'opening'; id: string; wallId: string }
  | { mode: 'draw' };
interface SLabel { x: number; y: number; w: number; h: number; fs: number; text: string; stroke: string; chip?: string; ax?: number; ay?: number; }
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const POINT_TOOLS: string[] = ['socket', 'switch', 'light', 'bra', 'panel', 'junction', 'weak'];
const HINT_SHORT: Record<string, string> = {
  select: 'Выбор · тянуть — переместить · фон/СКМ — панорама · колесо — зум',
  wall: 'Клик — начало · клик — конец · Shift — своб. угол · Esc — стоп',
  door: 'Клик по стене — дверь 900', window: 'Клик по стене — окно 1400',
  room: 'Клик в контуре — зона · тянуть — прямоугольник',
  socket: 'Клик — розетка (к стене)', switch: 'Клик — выключатель', light: 'Клик — светильник (центр комнаты)',
  bra: 'Клик — бра', panel: 'Клик — щит', junction: 'Клик — коробка (липнет к углу/точке)', weak: 'Клик — слаботочка',
};
const CODE: Record<PointKind, string> = { socket: 'XS', switch: 'SA', light: 'EL', bra: 'ELB', panel: 'ЩК', junction: 'КР', weak: 'TV' };
const BOX_CODE: Record<BoxVariant, string> = { socket: 'КР-Р', light: 'КР-О', weak: 'КР-С', other: 'КР' };
function outerEdges(rects: Rect[]): { x1: number; y1: number; x2: number; y2: number }[] {
  const inside = (q: Rect, x: number, y: number) => x > q.x + 1 && x < q.x + q.w - 1 && y > q.y + 1 && y < q.y + q.h - 1;
  const edges: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const q of rects) {
    const mx = q.x + q.w / 2, my = q.y + q.h / 2;
    if (!rects.some((r) => r !== q && inside(r, mx, q.y))) edges.push({ x1: q.x, y1: q.y, x2: q.x + q.w, y2: q.y });
    if (!rects.some((r) => r !== q && inside(r, mx, q.y + q.h))) edges.push({ x1: q.x, y1: q.y + q.h, x2: q.x + q.w, y2: q.y + q.h });
    if (!rects.some((r) => r !== q && inside(r, q.x, my))) edges.push({ x1: q.x, y1: q.y, x2: q.x, y2: q.y + q.h });
    if (!rects.some((r) => r !== q && inside(r, q.x + q.w, my))) edges.push({ x1: q.x + q.w, y1: q.y, x2: q.x + q.w, y2: q.y + q.h });
  }
  return edges;
}
const chip: React.CSSProperties = { background: 'rgba(255,255,255,.94)', border: '1px solid #d5dde6', borderRadius: 6, padding: '5px 9px', fontSize: 12, color: '#55636f', pointerEvents: 'none', boxShadow: '0 2px 8px rgba(29,39,51,.08)' };
const ctrlBtn: React.CSSProperties = { width: 36, height: 32, display: 'grid', placeItems: 'center', padding: 0, fontSize: 15, boxShadow: '0 2px 8px rgba(29,39,51,.12)' };

export default function PlanSvg(p: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 600 });
  const [scale, setScale] = useState(0.06);
  const [pos, setPos] = useState({ x: 80, y: 80 });
  const scaleRef = useRef(scale); scaleRef.current = scale;
  const posRef = useRef(pos); posRef.current = pos;
  const sizeRef = useRef(size); sizeRef.current = size;
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [wallDraft, setWallDraft] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [snapKind, setSnapKind] = useState('grid');
  const [guides, setGuides] = useState<{ gx: number | null; gy: number | null }>({ gx: null, gy: null });
  const [routeDraft, setRouteDraft] = useState<Pt[] | null>(null);
  const [routePreview, setRoutePreview] = useState<Pt | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [hoverWall, setHoverWall] = useState<{ id: string; along: number } | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const drag = useRef<DragState>({ mode: 'none' });
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; mx: number; my: number } | null>(null);
  const spaceRef = useRef(false);
  const didFit = useRef(false);
  const msgTimer = useRef<number | undefined>(undefined);
  const px = (n: number) => n / scale;
  const flash = (text: string, bad = false) => { setMsg({ text, bad }); window.clearTimeout(msgTimer.current); msgTimer.current = window.setTimeout(() => setMsg(null), 2600); };
  const INK = p.mono ? '#000' : '#101418';

  const hidCKey = (p.hiddenCircuits ?? []).join(',');
  const hidKKey = (p.hiddenKinds ?? []).join(',');
  const hiddenC = useMemo(() => new Set(p.hiddenCircuits ?? []), [hidCKey]);
  const hiddenK = useMemo(() => new Set(p.hiddenKinds ?? []), [hidKKey]);
  const segs = useMemo(() => (p.data.routing?.segments ?? []).filter((s) => !hiddenC.has(s.circuitId)), [p.data.routing, hiddenC]);
  const pointVisible = (pt: { kind: PointKind; circuitId: string }) => !hiddenK.has(pt.kind) && !(p.hidePointsWithCircuit && hiddenC.has(pt.circuitId));

  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setSize({ w: Math.max(80, r.width), h: Math.max(80, r.height) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setWallDraft(null); setDraft(null); setGuides({ gx: null, gy: null }); setHoverWall(null); drag.current = { mode: 'none' }; }, [p.tool]);
  useEffect(() => { setRouteDraft(p.editLinkId ? [] : null); setRoutePreview(null); }, [p.editLinkId]);

  const editLink = p.editLinkId ? p.data.links.find((l) => l.id === p.editLinkId) ?? null : null;
  const editFrom = editLink ? p.data.points.find((x) => x.id === editLink.fromId) ?? null : null;
  const editTo = editLink ? p.data.points.find((x) => x.id === editLink.toId) ?? null : null;
  const draw = useMemo(() => computeCableDraw(segs, p.bundleGap), [segs, p.bundleGap]);
  const cableLines = p.showBundles && draw.cables.length > 0 ? draw.cables : segs.map((s) => ({ segId: s.id, circuitId: s.circuitId, points: s.path }));

  const toWorld = useCallback((cx: number, cy: number): Pt => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (cx - r.left - posRef.current.x) / scaleRef.current, y: (cy - r.top - posRef.current.y) / scaleRef.current };
  }, []);
  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return;
    const s = scaleRef.current, po = posRef.current;
    const ns = clamp(s * factor, 0.006, 1.2);
    const pxc = cx - r.left, pyc = cy - r.top;
    setPos({ x: pxc - ((pxc - po.x) / s) * ns, y: pyc - ((pyc - po.y) / s) * ns });
    setScale(ns);
  }, []);
  const fit = useCallback(() => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    const eat = (x: number, y: number) => { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); };
    p.data.walls.forEach((w) => { eat(w.x1, w.y1); eat(w.x2, w.y2); });
    p.data.rooms.forEach((r) => { eat(r.x, r.y); eat(r.x + r.w, r.y + r.h); });
    p.data.points.forEach((q) => eat(q.x, q.y));
    const sz = sizeRef.current;
    if (!Number.isFinite(x1)) { setScale(0.06); setPos({ x: sz.w / 2 - 300, y: sz.h / 2 - 200 }); return; }
    const pad = 700; x1 -= pad; y1 -= pad; x2 += pad; y2 += pad;
    const ns = clamp(Math.min(sz.w / Math.max(1, x2 - x1), sz.h / Math.max(1, y2 - y1)), 0.006, 1.2);
    setScale(ns);
    setPos({ x: (sz.w - (x2 - x1) * ns) / 2 - x1 * ns, y: (sz.h - (y2 - y1) * ns) / 2 - y1 * ns });
  }, [p.data.walls, p.data.rooms, p.data.points]);
  useEffect(() => { if (!didFit.current && size.w > 100) { didFit.current = true; fit(); } }, [size, fit]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const commitRoute = () => {
    if (p.editLinkId && editFrom && editTo) {
      const verts = (routeDraft ?? []).map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) }));
      const path = verts.length
        ? [{ x: editFrom.x, y: editFrom.y }, ...verts, { x: editTo.x, y: editTo.y }]
        : [{ x: editFrom.x, y: editFrom.y }, { x: editTo.x, y: editFrom.y }, { x: editTo.x, y: editTo.y }];
      p.onCommitRoute(p.editLinkId, path);
    } else p.onCancelRoute();
    setRouteDraft(null); setRoutePreview(null);
  };
  useEffect(() => {
    const dn = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceRef.current = true;
      if (p.editLinkId) {
        if (e.key === 'Enter') { e.preventDefault(); commitRoute(); }
        if (e.key === 'Escape') { e.preventDefault(); setRouteDraft(null); setRoutePreview(null); p.onCancelRoute(); }
        return;
      }
      if (e.key === 'Escape' || e.key === 'Enter') { setWallDraft(null); setGuides({ gx: null, gy: null }); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceRef.current = false; };
    window.addEventListener('keydown', dn); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
  });

  const snap10 = (q: Pt): Pt => ({ x: Math.round(q.x / 10) * 10, y: Math.round(q.y / 10) * 10 });
  const orthoTo = (from: Pt, to: Pt, free: boolean): Pt => {
    if (free) return snap10(to);
    return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? { x: snap10(to).x, y: from.y } : { x: from.x, y: snap10(to).y };
  };
  const nearestWall = (x: number, y: number, tol: number) => {
    let best: { wall: Wall; along: number; d: number } | null = null;
    for (const w of p.data.walls) {
      const along = projectOnWall(w, x, y);
      const q = pointOnWallW(w, along);
      const d = Math.hypot(x - q.x, y - q.y);
      if (d <= tol && (!best || d < best.d)) best = { wall: w, along, d };
    }
    return best;
  };
  const wallSegs = (w: Wall) => {
    const L = wallLen(w);
    const ops = p.data.openings.filter((o) => o.wallId === w.id).map((o) => ({ a: clamp(o.along, 0, L), b: clamp(o.along + o.width, 0, L) })).sort((x, y) => x.a - y.a);
    const out: { a: number; b: number }[] = [];
    let cur = 0;
    for (const o of ops) { if (o.a > cur) out.push({ a: cur, b: o.a }); cur = Math.max(cur, o.b); }
    if (cur < L) out.push({ a: cur, b: L });
    return out;
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      drag.current = { mode: 'none' };
      return;
    }
    const w = toWorld(e.clientX, e.clientY);
    const startPan = () => { drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox: posRef.current.x, oy: posRef.current.y, moved: false }; };
    if (e.button === 1 || e.button === 2 || spaceRef.current) { startPan(); return; }
    if (p.editLinkId) {
      const base = routeDraft && routeDraft.length ? routeDraft[routeDraft.length - 1] : editFrom ? { x: editFrom.x, y: editFrom.y } : null;
      setRouteDraft([...(routeDraft ?? []), base ? orthoTo(base, w, e.shiftKey) : snap10(w)]);
      return;
    }
    if (p.tool === 'wall') {
      const sp = smartPoint(p.data.walls, w.x, w.y);
      setGuides({ gx: sp.gx, gy: sp.gy }); setSnapKind(sp.kind);
      if (!wallDraft) { setWallDraft({ x1: sp.x, y1: sp.y, x2: sp.x, y2: sp.y }); return; }
      const end = wallEndFrom(sp, { x: wallDraft.x1, y: wallDraft.y1 }, e.shiftKey, p.data.walls);
      const len = Math.hypot(end.x - wallDraft.x1, end.y - wallDraft.y1);
      if (len < 100) flash('Стена короче 100 мм — отменено', true);
      else if (duplicateWall(p.data.walls, wallDraft.x1, wallDraft.y1, end.x, end.y)) flash('Такая стена уже есть', true);
      else if (overlapsExisting(p.data.walls, wallDraft.x1, wallDraft.y1, end.x, end.y)) flash('Стена накладывается на существующую', true);
      else p.onAddWall(Math.round(wallDraft.x1), Math.round(wallDraft.y1), Math.round(end.x), Math.round(end.y));
      setWallDraft({ x1: end.x, y1: end.y, x2: end.x, y2: end.y });
      return;
    }
    if (p.tool === 'door' || p.tool === 'window') {
      const nw = nearestWall(w.x, w.y, 300);
      if (!nw) { flash('Кликните по стене', true); return; }
      p.onAddOpening(p.tool, nw.wall.id, nw.along);
      return;
    }
    if (p.tool === 'room') { drag.current = { mode: 'draw' }; setDraft({ x0: w.x, y0: w.y, x1: w.x, y1: w.y }); return; }
    if (POINT_TOOLS.includes(p.tool)) { p.onAddPoint(p.tool as PointKind, w.x, w.y); return; }
    startPan();
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch.current.d > 0) zoomAt(d / Math.max(1, pinch.current.d), mx, my);
      setPos((v) => ({ x: v.x + (mx - pinch.current!.mx), y: v.y + (my - pinch.current!.my) }));
      pinch.current = { d, mx, my };
      return;
    }
    const d = drag.current;
    const w = toWorld(e.clientX, e.clientY);
    setCursor(w);
    if (p.editLinkId) {
      const base = routeDraft && routeDraft.length ? routeDraft[routeDraft.length - 1] : editFrom ? { x: editFrom.x, y: editFrom.y } : null;
      setRoutePreview(base ? orthoTo(base, w, e.shiftKey) : snap10(w));
      return;
    }
    if (p.tool === 'wall' && wallDraft) {
      const sp = smartPoint(p.data.walls, w.x, w.y);
      setGuides({ gx: sp.gx, gy: sp.gy }); setSnapKind(sp.kind);
      const q = wallEndFrom(sp, { x: wallDraft.x1, y: wallDraft.y1 }, e.shiftKey, p.data.walls);
      setWallDraft({ ...wallDraft, x2: q.x, y2: q.y });
      return;
    }
    if (p.tool === 'door' || p.tool === 'window') {
      const nw = nearestWall(w.x, w.y, 300);
      setHoverWall(nw ? { id: nw.wall.id, along: nw.along } : null);
    } else if (hoverWall) setHoverWall(null);
    if (d.mode === 'pan') {
      if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) d.moved = true;
      setPos({ x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) });
      return;
    }
    if (d.mode === 'room') { p.onMoveRoom(d.id, Math.round(d.ox + (e.clientX - d.sx) / scale), Math.round(d.oy + (e.clientY - d.sy) / scale)); return; }
    if (d.mode === 'wall') {
      const dx = (e.clientX - d.sx) / scale, dy = (e.clientY - d.sy) / scale;
      p.onMoveWall(d.id, { x1: Math.round(d.ox1 + dx), y1: Math.round(d.oy1 + dy), x2: Math.round(d.ox2 + dx), y2: Math.round(d.oy2 + dy) });
      return;
    }
    if (d.mode === 'wallend') {
      const sp = smartPoint(p.data.walls.filter((q) => q.id !== d.id), w.x, w.y);
      setGuides({ gx: sp.gx, gy: sp.gy });
      p.onMoveWall(d.id, d.end === 1 ? { x1: sp.x, y1: sp.y } : { x2: sp.x, y2: sp.y });
      return;
    }
    if (d.mode === 'opening') {
      const wall = p.data.walls.find((q) => q.id === d.wallId);
      if (wall) p.onMoveOpening(d.id, projectOnWall(wall, w.x, w.y));
      return;
    }
    if (d.mode === 'draw' && draft) { setDraft({ ...draft, x1: w.x, y1: w.y }); return; }
    if (d.mode === 'point') p.onMovePoint(d.id, Math.round(w.x), Math.round(w.y));
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    if (d.mode === 'draw' && draft) {
      const x = Math.min(draft.x0, draft.x1), y = Math.min(draft.y0, draft.y1);
      const w = Math.abs(draft.x1 - draft.x0), h = Math.abs(draft.y1 - draft.y0);
      if (w >= 300 && h >= 300) p.onAddRoom(x, y, w, h); else p.onFillRoom(draft.x0, draft.y0);
    }
    if (d.mode === 'pan' && !d.moved && p.tool === 'select' && !p.editLinkId) p.onSelect(null, 'room');
    drag.current = { mode: 'none' };
    setDraft(null);
  };
  const onDouble = () => { if (p.editLinkId) { commitRoute(); return; } setWallDraft(null); setGuides({ gx: null, gy: null }); };

  const ci = (id: string) => p.data.circuits.findIndex((c) => c.id === id);
  const circuitName = (id: string) => p.data.circuits.find((c) => c.id === id)?.name ?? '';
  const color = (id: string) => (p.mono ? '#000' : ci(id) >= 0 ? circuitColor(ci(id)) : '#98a2ad');
  const boxVariant = (cid: string): BoxVariant => {
    const t = p.data.circuits.find((c) => c.id === cid)?.type;
    return t === 'light' ? 'light' : t === 'weak' ? 'weak' : t ? 'socket' : 'other';
  };
  const roomIdx = (id: string) => p.data.rooms.findIndex((r) => r.id === id);
  const allPts = p.data.points.filter((x) => Number.isFinite(x.x) && Number.isFinite(x.y) && pointVisible(x));
  const boxes = allPts.filter((x) => x.kind === 'junction');
  const devices = allPts.filter((x) => x.kind !== 'junction');
  const selWall = p.data.walls.find((w) => w.id === p.selectedId);
  const empty = p.data.walls.length === 0 && p.data.points.length === 0 && p.data.rooms.length === 0;

  /* сторона стены, куда смотрит пиктограмма: всегда внутрь своей комнаты */
  const wallFlip = (wallId: string, along: number, roomId: string): { angle: number; flip: number } => {
    const w = p.data.walls.find((q) => q.id === wallId);
    if (!w) return { angle: 0, flip: 1 };
    const angle = wallAngle(w);
    const mp = pointOnWallW(w, along);
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L;
    let side = 0;
    const room = p.data.rooms.find((r) => r.id === roomId);
    if (room) {
      const rr = roomRectAt(room, mp.x, mp.y);
      const cx = rr.x + rr.w / 2, cy = rr.y + rr.h / 2;
      const cross = dx * (cy - mp.y) - dy * (cx - mp.x);
      if (Math.abs(cross) > 1) side = cross > 0 ? 1 : -1;
    }
    if (!side) {
      const inside = (sgn: number) => {
        const qx = mp.x + nx * sgn * 260, qy = mp.y + ny * sgn * 260;
        return p.data.rooms.some((r) => roomRects(r).some((q) => qx >= q.x && qx <= q.x + q.w && qy >= q.y && qy <= q.y + q.h));
      };
      const a = inside(1), b = inside(-1);
      side = a && !b ? 1 : b && !a ? -1 : 1;
    }
    return { angle, flip: side > 0 ? -1 : 1 };
  };

  const step = scale > 0.09 ? 100 : scale > 0.02 ? 500 : 1000;
  const gx0 = Math.floor((-pos.x / scale) / step) * step, gx1 = (size.w - pos.x) / scale;
  const gy0 = Math.floor((-pos.y / scale) / step) * step, gy1 = (size.h - pos.y) / scale;
  const gridV: number[] = [], gridH: number[] = [];
  if (p.showGrid && !p.mono) {
    for (let v = gx0; v <= gx1 && gridV.length < 400; v += step) gridV.push(v);
    for (let v = gy0; v <= gy1 && gridH.length < 400; v += step) gridH.push(v);
  }
  const labels: SLabel[] = [];
  if (p.showLabels) {
    const placed: SLabel[] = [];
    const hit = (l: SLabel, yy: number, xx: number) => placed.some((q) => xx < q.x + q.w && q.x < xx + l.w && yy < q.y + q.h && q.y < yy + l.h);
    if (p.showZones && p.labelFilter.room) {
      p.data.rooms.forEach((r, i) => {
        const q0 = roomRects(r)[0];
        placed.push({ x: q0.x * scale + pos.x + 6, y: q0.y * scale + pos.y + 6, w: r.name.length * 6.4 + 44, h: 16, fs: 10, text: `${r.name} · ${roomAreaM2(r).toFixed(1)} м²`, stroke: p.mono ? '#000' : roomColor(i), chip: p.mono ? undefined : roomColor(i) });
      });
    }
    const offsets: [number, number][] = [[26, -26], [-26, -26], [26, 26], [-26, 26], [44, -8], [-44, -8], [8, -44], [8, 44], [60, -40], [-60, -40], [60, 40], [-60, 40]];
    const pushLeader = (sx: number, sy: number, text: string, stroke: string, chipColor?: string) => {
      const l: SLabel = { x: sx, y: sy, w: text.length * 6.4 + 10, h: 16, fs: 10, text, stroke, chip: chipColor, ax: sx, ay: sy };
      for (const [ox, oy] of offsets) {
        const xx = sx + ox - (ox < 0 ? l.w : 0), yy = sy + oy - (oy < 0 ? l.h : 0);
        if (!hit(l, yy, xx)) { placed.push({ ...l, x: xx, y: yy }); return; }
      }
      let yy = sy - 26, guard = 0;
      while (hit(l, yy, sx + 26) && guard < 14) { yy -= 18; guard++; }
      placed.push({ ...l, x: sx + 26, y: yy });
    };
    if (p.labelFilter.junction) boxes.forEach((b) => {
      const inc = p.data.links.filter((l) => l.toId === b.id).length;
      const out = p.data.links.filter((l) => l.fromId === b.id).length;
      const v = boxVariant(b.circuitId);
      const mark = v === 'light' ? 'О' : v === 'weak' ? 'С' : v === 'socket' ? 'Р' : '—';
      pushLeader(b.x * scale + pos.x, b.y * scale + pos.y, `${b.name} [${mark}] ${inc}→${out}`, p.mono ? '#000' : color(b.circuitId));
    });
    devices.forEach((d) => {
      const skip = d.kind === 'socket' || d.kind === 'weak' ? !p.labelFilter.socket : d.kind === 'switch' ? !p.labelFilter.switch : d.kind === 'panel' ? false : !p.labelFilter.light;
      if (skip) return;
      const ri = roomIdx(d.roomId);
      const rc = p.mono ? '#000' : ri >= 0 ? roomColor(ri) : 'rgba(60,72,85,0.4)';
      const rn = ri >= 0 ? p.data.rooms[ri].name : '';
      const text = d.name + (p.showCircuitTags && circuitName(d.circuitId) ? ` [${circuitName(d.circuitId)}]` : '') + (rn ? ` · ${rn}` : '');
      pushLeader(d.x * scale + pos.x, d.y * scale + pos.y, text, rc, p.mono ? undefined : rc);
    });
    labels.push(...placed);
  }
  const ghost: { kind: PointKind; x: number; y: number } | null = (() => {
    if (p.editLinkId || !cursor || !POINT_TOOLS.includes(p.tool)) return null;
    const kind = p.tool as PointKind;
    let x = cursor.x, y = cursor.y;
    if (['socket', 'switch', 'weak', 'bra', 'panel'].includes(kind)) {
      const b = bindToWalls(p.data.walls, x, y, 500);
      if (b) { const w = p.data.walls.find((q) => q.id === b.wallId); if (w) { const q = pointOnWallW(w, b.along); x = q.x; y = q.y; } }
    }
    return { kind, x, y };
  })();
  const hint = p.editLinkId ? 'Ручная трасса: клик — вершина · Enter — сохранить · Esc — отмена' : HINT_SHORT[p.tool] ?? '';
  const newWallCol = p.mono ? '#9aa7b4' : p.data.settings.newWallType === 'bearing' ? '#7d8996' : '#c3cdd6';
  const modeInfo = routeModeInfo(p.data.settings.routeMode);
  const hiddenCount = (p.hiddenCircuits?.length ?? 0) + (p.hiddenKinds?.length ?? 0);

  const sym = (kind: PointKind, keys: number, s: number, variant: BoxVariant = 'other', col: string = INK) => {
    const st = { fill: '#fff', stroke: col, strokeWidth: 1.7, vectorEffect: 'non-scaling-stroke' as const };
    const ln = { stroke: col, strokeWidth: 1.6, vectorEffect: 'non-scaling-stroke' as const };
    if (kind === 'socket' || kind === 'weak') {
      return (
        <g>
          <path d={`M ${-s} 0 A ${s} ${s} 0 0 1 ${s} 0 Z`} {...st} />
          <line x1={0} y1={-s} x2={0} y2={-s * 1.7} {...ln} />
          {kind === 'weak' && <line x1={-s * 0.5} y1={-s * 0.35} x2={s * 0.5} y2={-s * 0.35} {...ln} />}
        </g>
      );
    }
    if (kind === 'switch') {
      return (
        <g>
          <circle r={s * 0.5} {...st} />
          {Array.from({ length: Math.max(1, keys) }, (_, i) => (
            <line key={i} x1={0} y1={0} x2={s * 1.1} y2={-s * (0.9 - i * 0.35)} {...ln} />
          ))}
        </g>
      );
    }
    if (kind === 'light' || kind === 'bra') {
      return (
        <g>
          <circle r={s * 0.85} {...st} />
          <line x1={-s * 0.6} y1={-s * 0.6} x2={s * 0.6} y2={s * 0.6} {...ln} />
          <line x1={-s * 0.6} y1={s * 0.6} x2={s * 0.6} y2={-s * 0.6} {...ln} />
          {kind === 'bra' && <line x1={0} y1={-s * 0.85} x2={0} y2={-s * 1.5} {...ln} />}
        </g>
      );
    }
    if (kind === 'panel') {
      return (
        <g>
          <rect x={-s * 1.3} y={-s * 0.95} width={s * 2.6} height={s * 1.9} {...st} />
          <line x1={-s * 1.3} y1={s * 0.95} x2={s * 1.3} y2={-s * 0.95} {...ln} />
        </g>
      );
    }
    return (
      <g>
        <path d={`M 0 ${-s} L ${s} 0 L 0 ${s} L ${-s} 0 Z`} {...st} />
        {variant === 'light' ? (
          <g>
            <line x1={-s * 0.34} y1={-s * 0.34} x2={s * 0.34} y2={s * 0.34} {...ln} />
            <line x1={-s * 0.34} y1={s * 0.34} x2={s * 0.34} y2={-s * 0.34} {...ln} />
          </g>
        ) : variant === 'weak' ? (
          <line x1={-s * 0.42} y1={0} x2={s * 0.42} y2={0} {...ln} />
        ) : (
          <circle r={s * 0.24} fill={col} />
        )}
      </g>
    );
  };

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <svg ref={ref} width="100%" height="100%" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onDoubleClick={onDouble} onContextMenu={(e) => { e.preventDefault(); setWallDraft(null); setGuides({ gx: null, gy: null }); }}
        style={{ cursor: p.editLinkId ? 'crosshair' : p.tool === 'select' ? 'default' : 'crosshair', display: 'block', touchAction: 'none', userSelect: 'none', background: p.mono ? '#fff' : undefined }}>
        <g transform={`translate(${pos.x} ${pos.y}) scale(${scale})`}>
          {gridV.map((v) => <line key={'v' + v} x1={v} y1={gy0} x2={v} y2={gy1} stroke={v % 1000 === 0 ? '#dfe6ee' : '#eef2f7'} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          {gridH.map((v) => <line key={'h' + v} x1={gx0} y1={v} x2={gx1} y2={v} stroke={v % 1000 === 0 ? '#dfe6ee' : '#eef2f7'} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          {guides.gx !== null && <line x1={guides.gx} y1={gy0} x2={guides.gx} y2={gy1} stroke="#e91e63" strokeWidth={1} strokeDasharray="6 6" vectorEffect="non-scaling-stroke" opacity={0.55} />}
          {guides.gy !== null && <line x1={gx0} y1={guides.gy} x2={gx1} y2={guides.gy} stroke="#e91e63" strokeWidth={1} strokeDasharray="6 6" vectorEffect="non-scaling-stroke" opacity={0.55} />}
          {p.showZones && p.data.rooms.map((r, i) => (
            <g key={r.id} onPointerDown={(e) => {
              if (p.tool !== 'select' || p.editLinkId) return;
              e.stopPropagation();
              p.onSelect(r.id, 'room');
              drag.current = { mode: 'room', id: r.id, sx: e.clientX, sy: e.clientY, ox: r.x, oy: r.y };
            }} style={{ cursor: 'move' }}>
              <path d={roomRects(r).map((q) => `M${q.x} ${q.y}h${q.w}v${q.h}h${-q.w}Z`).join('')} fill={p.mono ? 'none' : `${roomColor(i)}14`} stroke="none" shapeRendering="crispEdges" />
              {p.selectedId === r.id && outerEdges(roomRects(r)).map((e2, j) => (
                <line key={j} x1={e2.x1} y1={e2.y1} x2={e2.x2} y2={e2.y2} stroke={p.mono ? '#000' : '#e67e22'} strokeWidth={2} strokeDasharray="8 6" vectorEffect="non-scaling-stroke" />
              ))}
            </g>
          ))}
          {p.data.walls.map((w) => {
            const col = p.mono ? '#4a4a4a' : w.type === 'bearing' ? '#7d8996' : '#c3cdd6';
            const hov = hoverWall?.id === w.id;
            return (
              <g key={w.id} shapeRendering="crispEdges">
                {wallSegs(w).map((s, i) => {
                  const a = pointOnWallW(w, s.a), b = pointOnWallW(w, s.b);
                  return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={hov && !p.mono ? '#e08a3c' : col} strokeWidth={w.thickness} strokeLinecap="square" />;
                })}
                <rect x={w.x1 - w.thickness / 2} y={w.y1 - w.thickness / 2} width={w.thickness} height={w.thickness} fill={col} />
                <rect x={w.x2 - w.thickness / 2} y={w.y2 - w.thickness / 2} width={w.thickness} height={w.thickness} fill={col} />
                <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" shapeRendering="auto"
                  onPointerDown={(e) => {
                    if (p.tool !== 'select' || p.editLinkId) return;
                    e.stopPropagation();
                    p.onSelect(w.id, 'wall');
                    drag.current = { mode: 'wall', id: w.id, sx: e.clientX, sy: e.clientY, ox1: w.x1, oy1: w.y1, ox2: w.x2, oy2: w.y2 };
                  }} style={{ cursor: 'move' }} />
                {p.selectedId === w.id && (
                  <g shapeRendering="auto">
                    <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={p.mono ? '#000' : '#e67e22'} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                    {[1, 2].map((end) => (
                      <circle key={end} cx={end === 1 ? w.x1 : w.x2} cy={end === 1 ? w.y1 : w.y2} r={px(6)} fill="#fff" stroke={p.mono ? '#000' : '#e67e22'} strokeWidth={2.5} vectorEffect="non-scaling-stroke"
                        onPointerDown={(e) => { e.stopPropagation(); p.onSelect(w.id, 'wall'); drag.current = { mode: 'wallend', id: w.id, end: end as 1 | 2 }; }} style={{ cursor: 'crosshair' }} />
                    ))}
                  </g>
                )}
                {p.data.openings.filter((o) => o.wallId === w.id).map((o) => {
                  const a = pointOnWallW(w, clamp(o.along, 0, wallLen(w)));
                  const b = pointOnWallW(w, clamp(o.along + o.width, 0, wallLen(w)));
                  return (
                    <g key={o.id} shapeRendering="auto">
                      {o.kind === 'door' ? (
                        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={p.mono ? '#000' : '#8b5a2b'} strokeWidth={3} vectorEffect="non-scaling-stroke" />
                      ) : (
                        <g>
                          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={p.mono ? '#000' : '#7fb3e3'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                          <line x1={a.x} y1={a.y - w.thickness / 3} x2={b.x} y2={b.y - w.thickness / 3} stroke={p.mono ? '#000' : '#7fb3e3'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                          <line x1={a.x} y1={a.y + w.thickness / 3} x2={b.x} y2={b.y + w.thickness / 3} stroke={p.mono ? '#000' : '#7fb3e3'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                        </g>
                      )}
                      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={p.selectedId === o.id ? (p.mono ? '#000' : '#e67e22') : 'transparent'} strokeWidth={12} vectorEffect="non-scaling-stroke"
                        onPointerDown={(e) => {
                          if (p.tool !== 'select' || p.editLinkId) return;
                          e.stopPropagation();
                          p.onSelect(o.id, 'opening');
                          drag.current = { mode: 'opening', id: o.id, wallId: w.id };
                        }} style={{ cursor: 'move' }} />
                    </g>
                  );
                })}
              </g>
            );
          })}
          {(p.tool === 'door' || p.tool === 'window') && hoverWall && (() => {
            const w = p.data.walls.find((q) => q.id === hoverWall.id); if (!w) return null;
            const width = p.tool === 'door' ? 900 : 1400;
            const a0 = clamp(hoverWall.along - width / 2, 0, Math.max(0, wallLen(w) - width));
            const a = pointOnWallW(w, a0), b = pointOnWallW(w, a0 + width);
            return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={p.tool === 'door' ? '#8b5a2b' : '#7fb3e3'} strokeWidth={w.thickness + 20} opacity={0.35} style={{ pointerEvents: 'none' }} />;
          })()}
          {p.showRouting && segs.map((s) => (
            <polyline key={`sk${s.id}`} points={s.path.map((q) => `${q.x},${q.y}`).join(' ')} fill="none"
              stroke={p.mono ? 'rgba(0,0,0,.35)' : 'rgba(85,99,111,0.4)'} strokeWidth={1} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" style={{ pointerEvents: 'none' }} />
          ))}
          {wallDraft && (
            <g style={{ pointerEvents: 'none' }}>
              <line x1={wallDraft.x1} y1={wallDraft.y1} x2={wallDraft.x2} y2={wallDraft.y2} stroke={newWallCol} strokeWidth={p.data.settings.newWallThicknessMm} opacity={0.45} />
              <line x1={wallDraft.x1} y1={wallDraft.y1} x2={wallDraft.x2} y2={wallDraft.y2} stroke="#27ae60" strokeWidth={2} strokeDasharray="8 6" vectorEffect="non-scaling-stroke" />
              <circle cx={wallDraft.x2} cy={wallDraft.y2} r={px(6)} fill="none" stroke="#27ae60" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </g>
          )}
          {p.showRouting && segs.map((s) => (
            <polyline key={`hit${s.id}`} points={s.path.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke"
              onPointerDown={(e) => { if (p.tool !== 'select' || p.editLinkId) return; e.stopPropagation(); p.onSelect(s.linkId, 'link'); }} style={{ cursor: 'pointer' }} />
          ))}
          {p.showRouting && p.selectedId && segs.filter((s) => s.linkId === p.selectedId).map((s) => (
            <polyline key={`sel${s.id}`} points={s.path.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke={p.mono ? '#000' : '#e67e22'} strokeWidth={p.lineWidth + 4} vectorEffect="non-scaling-stroke" opacity={0.35} />
          ))}
          {p.showRouting && cableLines.map((c) => (
            <polyline key={c.segId} points={c.points.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke={color(c.circuitId)} strokeWidth={p.lineWidth} vectorEffect="non-scaling-stroke" opacity={0.92} strokeLinejoin="round" />
          ))}
          {p.showRouting && p.showBundles && draw.bundles.map((b) => {
            const mid = (b.a + b.b) / 2;
            const extra = 320 + (b.count * p.bundleGap) / 2;
            const x = (b.axis === 'h' ? mid : b.coord + extra) * scale + pos.x;
            const y = (b.axis === 'h' ? b.coord + extra : mid) * scale + pos.y;
            const t = `×${b.count}`;
            return (
              <g key={b.id} transform={`translate(${x} ${y})`} style={{ pointerEvents: 'none' }}>
                <rect width={t.length * 7.2 + 12} height={20} fill={p.mono ? '#fff' : color(b.circuitId)} stroke={p.mono ? '#000' : 'rgba(0,0,0,.25)'} rx={4} />
                <text x={6} y={14} fontSize={12} fill={p.mono ? '#000' : '#fff'} fontWeight={700}>{t}</text>
              </g>
            );
          })}
          {p.editLinkId && editFrom && editTo && (
            <g style={{ pointerEvents: 'none' }}>
              <polyline points={[{ x: editFrom.x, y: editFrom.y }, ...(routeDraft ?? []), ...(routePreview ? [routePreview] : []), { x: editTo.x, y: editTo.y }].map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#27ae60" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
              {(routeDraft ?? []).map((q, i) => <rect key={i} x={q.x - px(4)} y={q.y - px(4)} width={px(8)} height={px(8)} fill="#fff" stroke="#27ae60" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
              <circle cx={editFrom.x} cy={editFrom.y} r={px(10)} fill="none" stroke="#2980b9" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
              <circle cx={editTo.x} cy={editTo.y} r={px(10)} fill="none" stroke="#27ae60" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
            </g>
          )}
          {boxes.map((b) => {
            const v = boxVariant(b.circuitId);
            const col = p.mono ? '#000' : ci(b.circuitId) >= 0 ? circuitColor(ci(b.circuitId)) : kindInfo('junction').color;
            return (
              <g key={b.id} onPointerDown={(e) => { if (p.tool !== 'select' || p.editLinkId) return; e.stopPropagation(); p.onSelect(b.id, 'point'); drag.current = { mode: 'point', id: b.id }; }} style={{ cursor: 'move' }}>
                {p.selectedId === b.id && <circle cx={b.x} cy={b.y} r={px(16)} fill="none" stroke={p.mono ? '#000' : '#e67e22'} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                <g transform={`translate(${b.x} ${b.y})`}>{sym('junction', 1, px(8), v, col)}</g>
                <text x={b.x + px(11)} y={b.y - px(9)} fontSize={px(9)} fill={p.mono ? '#000' : col} style={{ pointerEvents: 'none' }}>{BOX_CODE[v]}</text>
              </g>
            );
          })}
          {devices.map((d) => {
            const kinds = blockKinds(d);
            const n = kinds.length;
            const stepPx = px(16);
            const or = d.wallId ? wallFlip(d.wallId, d.along, d.roomId) : { angle: 0, flip: 1 };
            return (
              <g key={d.id} style={{ cursor: 'move' }} onPointerDown={(e) => { if (p.tool !== 'select' || p.editLinkId) return; e.stopPropagation(); p.onSelect(d.id, 'point'); drag.current = { mode: 'point', id: d.id }; }}>
                {p.selectedId === d.id && <circle cx={d.x} cy={d.y} r={px(15) + n * px(4)} fill="none" stroke={p.mono ? '#000' : '#e67e22'} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                {!p.mono && ci(d.circuitId) >= 0 && <circle cx={d.x} cy={d.y} r={px(13) + n * px(3)} fill="none" stroke={circuitColor(ci(d.circuitId))} strokeWidth={1.2} vectorEffect="non-scaling-stroke" opacity={0.7} />}
                {d.wallId ? (
                  <g transform={`translate(${d.x} ${d.y}) rotate(${or.angle})`}>
                    {kinds.map((k, i) => (
                      <g key={i} transform={`translate(${i * stepPx - ((n - 1) * stepPx) / 2} 0) scale(1 ${or.flip})`}>
                        {sym(k, d.postKeys?.[i] ?? 1, px(8))}
                      </g>
                    ))}
                  </g>
                ) : (
                  kinds.map((k, i) => (
                    <g key={i} transform={`translate(${d.x + i * stepPx - ((n - 1) * stepPx) / 2} ${d.y})`}>{sym(k, d.postKeys?.[i] ?? 1, px(8))}</g>
                  ))
                )}
                {p.mono && <text x={d.x + px(11)} y={d.y + px(16)} fontSize={px(9)} fill="#000" style={{ pointerEvents: 'none' }}>{CODE[d.kind]}{n > 1 ? `×${n}` : ''}</text>}
                {p.showDrops && !p.mono && d.kind !== 'panel' && d.kind !== 'light' && (
                  <text x={d.x + px(11)} y={d.y + px(16)} fontSize={px(9)} fill="#7b8794" style={{ pointerEvents: 'none' }}>h{d.heightMm}</text>
                )}
              </g>
            );
          })}
          {ghost && <g transform={`translate(${ghost.x} ${ghost.y})`} opacity={0.45} style={{ pointerEvents: 'none' }}>{sym(ghost.kind, 1, px(8))}</g>}
          {draft && <rect x={Math.min(draft.x0, draft.x1)} y={Math.min(draft.y0, draft.y1)} width={Math.abs(draft.x1 - draft.x0)} height={Math.abs(draft.y1 - draft.y0)} fill="rgba(46,204,113,0.15)" stroke="#27ae60" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" style={{ pointerEvents: 'none' }} />}
        </g>
        <g style={{ pointerEvents: 'none' }}>
          {wallDraft && (
            <g transform={`translate(${((wallDraft.x1 + wallDraft.x2) / 2) * scale + pos.x + 12} ${((wallDraft.y1 + wallDraft.y2) / 2) * scale + pos.y - 26})`}>
              <rect width={158} height={20} fill="rgba(39,174,96,0.95)" rx={4} />
              <text x={6} y={14} fontSize={12} fill="#fff" fontWeight={700}>{Math.round(Math.hypot(wallDraft.x2 - wallDraft.x1, wallDraft.y2 - wallDraft.y1))} мм · {snapKindLabel(snapKind)}</text>
            </g>
          )}
          {selWall && !p.editLinkId && (
            <g transform={`translate(${((selWall.x1 + selWall.x2) / 2) * scale + pos.x + 12} ${((selWall.y1 + selWall.y2) / 2) * scale + pos.y + 8})`}>
              <rect width={(selWall.name.length + 26) * 7.2} height={20} fill="rgba(255,255,255,0.95)" stroke={p.mono ? '#000' : '#e67e22'} rx={4} />
              <text x={6} y={14} fontSize={12} fill={p.mono ? '#000' : '#b3541e'}>{selWall.name} · {Math.round(wallLen(selWall))} мм · {selWall.type === 'bearing' ? 'несущая' : 'перегородка'} {selWall.thickness}</text>
            </g>
          )}
          {labels.map((l, i) => (
            <g key={i}>
              {l.ax !== undefined && l.ay !== undefined && <line x1={l.ax} y1={l.ay} x2={clamp(l.ax, l.x, l.x + l.w)} y2={clamp(l.ay, l.y, l.y + l.h)} stroke="#9aa7b4" strokeWidth={1} />}
              <g transform={`translate(${l.x} ${l.y})`}>
                <rect width={l.w} height={l.h} fill="rgba(255,255,255,0.94)" stroke={l.stroke} strokeWidth={1.2} rx={3} />
                {l.chip && <rect x={2} y={3} width={10} height={10} fill={l.chip} rx={2} />}
                <text x={l.chip ? 15 : 4} y={l.fs + 2} fontSize={l.fs} fill="#33404d">{l.text}</text>
              </g>
            </g>
          ))}
        </g>
      </svg>
      <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', flexDirection: 'column', gap: 6, zIndex: 5 }}>
        <button className="btn mini" style={ctrlBtn} title="Приблизить" onClick={() => { const r = ref.current!.getBoundingClientRect(); zoomAt(1.25, r.left + r.width / 2, r.top + r.height / 2); }}>＋</button>
        <button className="btn mini" style={ctrlBtn} title="Отдалить" onClick={() => { const r = ref.current!.getBoundingClientRect(); zoomAt(0.8, r.left + r.width / 2, r.top + r.height / 2); }}>－</button>
        <button className="btn mini" style={ctrlBtn} title="Вписать план" onClick={fit}>⤢</button>
        <button className="btn mini" style={{ ...ctrlBtn, fontSize: 11 }} title="1 px = 10 мм" onClick={() => { const sz = sizeRef.current; const cx = (sz.w / 2 - posRef.current.x) / scaleRef.current, cy = (sz.h / 2 - posRef.current.y) / scaleRef.current; setScale(0.1); setPos({ x: sz.w / 2 - cx * 0.1, y: sz.h / 2 - cy * 0.1 }); }}>1:10</button>
      </div>
      {!p.mono && (
        <div style={{ ...chip, position: 'absolute', top: 10, left: 10, borderLeft: '3px solid #16a085' }}>
          <b style={{ color: '#0c6e5f' }}>{modeInfo.label}</b> · отступ {p.data.settings.wallOffsetMm} мм · участков: {segs.length} · коробок: {boxes.length}
          {hiddenCount > 0 && <span style={{ color: '#c2622c', fontWeight: 700 }}> · скрыто: {hiddenCount}</span>}
          {p.data.circuits.length === 0 && <span style={{ color: '#c0392b', fontWeight: 700 }}> · НЕТ ЛИНИЙ</span>}
        </div>
      )}
      <div style={{ ...chip, position: 'absolute', right: 10, bottom: 10 }}>1 px = {(1 / scale).toFixed(0)} мм{p.mono ? ' · Ч/Б' : ''} · {BUILD}</div>
      <div style={{ ...chip, position: 'absolute', left: 10, bottom: 10, maxWidth: 'min(560px, 66%)', borderLeft: `3px solid ${msg?.bad ? '#c0392b' : '#1f6fb2'}`, color: msg?.bad ? '#c0392b' : '#33404d', fontWeight: msg?.bad ? 700 : 600, fontSize: 12.5 }}>
        {msg ? msg.text : hint}
      </div>
      {empty && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <div style={{ ...chip, maxWidth: 420, padding: '16px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <b style={{ fontSize: 16, color: '#c2622c' }}>План пуст</b>
            <span>«Стена» → контур → «Комнаты из стен» → щит и точки → линия → «Рассчитать трассы».</span>
          </div>
        </div>
      )}
    </div>
  );
}
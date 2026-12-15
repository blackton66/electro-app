import { useMemo, useRef, useState } from 'react';
import type { ElecPoint, PlanData, Pt, Rect, Room } from '../model/types';
import { KIND_LABEL, circuitInfo, kindInfo } from '../model/constants';
import { blockKinds, roomAreaM2 } from '../model/helpers';
import { pointOnWallW, wallLen } from '../geometry/walls';
import { roomRects } from '../geometry/rooms';
import { buildDimChains, pointDimsCm } from '../geometry/dims';
import { calcAll } from '../calc/electric';
import { printStandalone } from './printKit';

/* Экранная раскладка листов; в печать уходит сериализованный контент листов
   через printKit (каждый .print-page = отдельная страница A4). */
const PRINT_CSS = `@media print { body * { visibility: hidden !important; } .print-root, .print-root * { visibility: visible !important; } .print-root { position: absolute !important; left: 0; top: 0; width: 100%; background: #fff; padding: 0; } .print-screen-bar { display: none !important; } .print-page { box-shadow: none !important; margin: 0 !important; border: none !important; width: auto !important; min-height: 0 !important; padding: 0 !important; page-break-after: always; break-after: page; } .print-page:last-child { page-break-after: auto; break-after: auto; } @page { size: A4 portrait; margin: 12mm; } } .print-root { position: fixed; inset: 0; z-index: 80; background: #6b7280; overflow: auto; padding: 60px 16px 40px; } .print-screen-bar { position: fixed; top: 0; left: 0; right: 0; height: 48px; background: #1d2733; color: #fff; display: flex; align-items: center; gap: 10px; padding: 0 14px; z-index: 90; flex-wrap: wrap; } .print-page { width: 190mm; min-height: 265mm; margin: 0 auto 18px; background: #fff; padding: 10mm; box-shadow: 0 8px 30px rgba(0,0,0,.35); } .print-h { font-size: 15px; font-weight: 700; border-bottom: 2px solid #c2622c; padding-bottom: 4px; margin-bottom: 6px; } .print-sub { font-size: 11px; color: #55636f; margin-bottom: 8px; } .print-tbl { width: 100%; border-collapse: collapse; font-size: 11px; } .print-tbl th, .print-tbl td { border: 1px solid #b9c6d2; padding: 4px 6px; text-align: left; } .print-tbl th { background: #f0f3f7; }`;

/* Стили листов внутри автономного печатного документа printKit. */
const SHEET_CSS = `
.print-page{width:auto;min-height:0;margin:0 0 12px;padding:0;border:none;box-shadow:none;page-break-after:always}
.print-page:last-child{page-break-after:auto}
.print-h{font-size:14px;font-weight:700;border-bottom:2px solid #c2622c;padding-bottom:3px;margin:0 0 5px}
.print-sub{font-size:10px;color:#555;margin:0 0 7px}
.print-tbl{width:100%;border-collapse:collapse;font-size:10px;margin:0 0 10px}
.print-tbl th,.print-tbl td{border:1px solid #999;padding:3px 5px;text-align:left}
.print-tbl th{background:#ececec;font-size:9px;text-transform:uppercase}
.print-tbl tr{page-break-inside:avoid}
.print-tbl thead{display:table-header-group}
.print-page svg{display:block;border:1px solid #bbb;max-width:100%}
`;
const DIM = '#0c6e5f';

interface Bounds { x: number; y: number; w: number; h: number; }
const rectsBounds = (rs: Rect[]): Bounds => {
  const x1 = Math.min(...rs.map((q) => q.x)), y1 = Math.min(...rs.map((q) => q.y));
  const x2 = Math.max(...rs.map((q) => q.x + q.w)), y2 = Math.max(...rs.map((q) => q.y + q.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
};
const pad = (b: Bounds, p: number): Bounds => ({ x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p });
const overlaps = (a: Bounds, b: Bounds) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function Sym({ kind, keys, s }: { kind: string; keys: number; s: number }) {
  const st = { fill: '#fff', stroke: '#000', strokeWidth: s * 0.18 };
  if (kind === 'socket' || kind === 'weak') return (<g><path d={`M ${-s} 0 A ${s} ${s} 0 0 1 ${s} 0 Z`} {...st} /><line x1={0} y1={-s} x2={0} y2={-s * 1.7} stroke="#000" strokeWidth={s * 0.18} />{kind === 'weak' && <line x1={-s * 0.5} y1={-s * 0.35} x2={s * 0.5} y2={-s * 0.35} stroke="#000" strokeWidth={s * 0.15} />}</g>);
  if (kind === 'switch') return (<g><circle r={s * 0.5} {...st} />{Array.from({ length: Math.max(1, keys) }, (_, i) => <line key={i} x1={0} y1={0} x2={s * 1.1} y2={-s * (0.9 - i * 0.35)} stroke="#000" strokeWidth={s * 0.18} />)}</g>);
  if (kind === 'light' || kind === 'bra') return (<g><circle r={s * 0.85} {...st} /><line x1={-s * 0.6} y1={-s * 0.6} x2={s * 0.6} y2={s * 0.6} stroke="#000" strokeWidth={s * 0.15} /><line x1={-s * 0.6} y1={s * 0.6} x2={s * 0.6} y2={-s * 0.6} stroke="#000" strokeWidth={s * 0.15} />{kind === 'bra' && <line x1={0} y1={-s * 0.85} x2={0} y2={-s * 1.5} stroke="#000" strokeWidth={s * 0.18} />}</g>);
  if (kind === 'panel') return (<g><rect x={-s * 1.3} y={-s * 0.95} width={s * 2.6} height={s * 1.9} {...st} /><line x1={-s * 1.3} y1={s * 0.95} x2={s * 1.3} y2={-s * 0.95} stroke="#000" strokeWidth={s * 0.15} /></g>);
  return (<g><path d={`M 0 ${-s} L ${s} 0 L 0 ${s} L ${-s} 0 Z`} /><circle r={s * 0.22} fill="#000" /></g>);
}

interface AItem { ax: number; ay: number; text: string; fs: number; fill: string; bold?: boolean; prefer?: [number, number][]; }
interface AText { x: number; y: number; w: number; h: number; fs: number; text: string; fill: string; bold?: boolean; }
function layoutTexts(items: AItem[], s: number, obstacles: Bounds[]): AText[] {
  const placed: AText[] = obstacles.map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h, fs: 0, text: '', fill: '' }));
  const hit = (r: AText) => placed.some((q) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h);
  const def: [number, number][] = [[1.6, -1.4], [1.6, 2.2], [-1.6, -1.4], [-1.6, 2.2], [3.2, -0.4], [-3.2, -0.4], [0.4, -3.2], [0.4, 3.2]];
  for (const it of items) {
    const w = it.text.length * it.fs * 0.62 + it.fs * 0.6, h = it.fs * 1.35;
    const cands = it.prefer ?? def;
    let done = false;
    for (const [ox, oy] of cands) {
      const x = it.ax + ox * s - (ox < 0 ? w : 0), y = it.ay + oy * s - (oy < 0 ? h : 0);
      const r: AText = { x, y, w, h, fs: it.fs, text: it.text, fill: it.fill, bold: it.bold };
      if (!hit(r)) { placed.push(r); done = true; break; }
    }
    if (!done) {
      const r: AText = { x: it.ax + 1.6 * s, y: it.ay - 1.4 * s, w, h, fs: it.fs, text: it.text, fill: it.fill, bold: it.bold };
      let guard = 0;
      while (hit(r) && guard < 12) { r.y -= h * 0.9; guard++; }
      placed.push(r);
    }
  }
  return placed.filter((t) => t.text !== '');
}

function Annotations({ data, pts, rooms, s, fs, showLabels, showDims }: { data: PlanData; pts: ElecPoint[]; rooms: Room[]; s: number; fs: number; showLabels: boolean; showDims: boolean }) {
  const items: AItem[] = [];
  const lines: { x1: number; y1: number; x2: number; y2: number; dash?: boolean; w?: number; op?: number }[] = [];
  rooms.forEach((r) => {
    const q = roomRects(r)[0];
    items.push({ ax: q.x + s, ay: q.y + fs * 0.4, text: r.name + ' · ' + roomAreaM2(r).toFixed(1) + ' м²', fs: fs * 1.15, fill: '#000', bold: true, prefer: [[0, 0], [0, 1.6], [1.6, 0], [0, 3.2]] });
  });
  if (showLabels) pts.forEach((p) => items.push({ ax: p.x, ay: p.y, text: p.name, fs, fill: '#000' }));
  if (showDims) {
    const chains = buildDimChains(data, pts);
    for (const ch of chains) {
      const tx = ch.nx * ch.side * s * 0.7, ty = ch.ny * ch.side * s * 0.7;
      for (const e of ch.ext) lines.push({ x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, dash: e.free, w: s * 0.1, op: e.free ? 0.35 : 0.7 });
      lines.push({ x1: ch.ax, y1: ch.ay, x2: ch.bx, y2: ch.by, w: s * 0.14, op: 0.9 });
      lines.push({ x1: ch.ax - tx, y1: ch.ay - ty, x2: ch.ax + tx, y2: ch.ay + ty, w: s * 0.2, op: 1 });
      lines.push({ x1: ch.bx - tx, y1: ch.by - ty, x2: ch.bx + tx, y2: ch.by + ty, w: s * 0.2, op: 1 });
      const outY = ch.ny * ch.side, outX = ch.nx * ch.side;
      const prefer: [number, number][] = ch.orient === 'h'
        ? (outY < 0 ? [[0, -1.2], [0, 0.4], [-2, -1.2], [2, -1.2]] : [[0, 0.4], [0, -1.2], [-2, 0.4], [2, 0.4]])
        : (outX < 0 ? [[-1.2, 0], [0.2, 0], [-1.2, -1.6], [0.2, -1.6]] : [[0.2, 0], [-1.2, 0], [0.2, -1.6], [-1.2, -1.6]]);
      for (const t of ch.ticks) {
        lines.push({ x1: t.x - tx, y1: t.y - ty, x2: t.x + tx, y2: t.y + ty, w: s * 0.2, op: 1 });
        items.push({ ax: t.lx, ay: t.ly, text: String(t.value), fs: fs * 0.8, fill: DIM, prefer });
      }
    }
  }
  const obstacles: Bounds[] = pts.map((p) => ({ x: p.x - s * 1.6, y: p.y - s * 1.6, w: s * 3.2, h: s * 3.2 }));
  const placed = layoutTexts(items, s, obstacles);
  return (
    <g>
      {lines.map((ln, i) => (<line key={'l' + i} x1={ln.x1} y1={ln.y1} x2={ln.x2} y2={ln.y2} stroke={DIM} strokeWidth={ln.w ?? s * 0.12} strokeDasharray={ln.dash ? `${s * 0.5} ${s * 0.5}` : undefined} opacity={ln.op ?? 0.95} />))}
      {placed.map((t, i) => (
        <g key={'t' + i}>
          <rect x={t.x} y={t.y} width={t.w} height={t.h} fill="#fff" opacity={0.88} />
          <text x={t.x + t.fs * 0.3} y={t.y + t.fs} fontSize={t.fs} fill={t.fill} fontWeight={t.bold ? 700 : 400}>{t.text}</text>
        </g>
      ))}
    </g>
  );
}

function Sheet({ title, sub, b, data, showLabels, showDims }: { title: string; sub: string; b: Bounds; data: PlanData; showLabels: boolean; showDims: boolean }) {
  const s = Math.max(b.w, b.h) * 0.009;
  const fs = Math.max(b.w, b.h) * 0.014;
  const walls = data.walls.filter((w) => overlaps(b, { x: Math.min(w.x1, w.x2) - w.thickness, y: Math.min(w.y1, w.y2) - w.thickness, w: Math.abs(w.x2 - w.x1) + w.thickness * 2, h: Math.abs(w.y2 - w.y1) + w.thickness * 2 }));
  const pts = data.points.filter((p) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  const rooms = data.rooms.filter((r) => overlaps(b, rectsBounds(roomRects(r))));
  const segs = data.routing?.segments ?? [];
  return (
    <div className="print-page">
      <div className="print-h">{title}</div>
      <div className="print-sub">{sub}</div>
      <svg viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} width="100%" style={{ display: 'block', border: '1px solid #d5dde6' }} preserveAspectRatio="xMidYMid meet">
        <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#fff" />
        {rooms.map((r) => (<path key={r.id} d={roomRects(r).map((q) => `M${q.x} ${q.y}h${q.w}v${q.h}h${-q.w}Z`).join('')} fill="#f4f6f9" stroke="none" />))}
        {walls.map((w) => {
          const L = wallLen(w);
          const ops = data.openings.filter((o) => o.wallId === w.id).map((o) => ({ a: Math.max(0, Math.min(o.along, L)), b: Math.max(0, Math.min(o.along + o.width, L)), kind: o.kind })).sort((x, y) => x.a - y.a);
          const segsW: { a: number; b: number }[] = [];
          let cur = 0;
          for (const o of ops) { if (o.a > cur) segsW.push({ a: cur, b: o.a }); cur = Math.max(cur, o.b); }
          if (cur < L) segsW.push({ a: cur, b: L });
          return (
            <g key={w.id}>
              {segsW.map((q, i) => { const a = pointOnWallW(w, q.a), c = pointOnWallW(w, q.b); return <line key={i} x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke={w.type === 'bearing' ? '#2b3a4a' : '#7b8794'} strokeWidth={w.thickness} strokeLinecap="square" />; })}
              {ops.map((o, i) => { const a = pointOnWallW(w, o.a), c = pointOnWallW(w, o.b); return <line key={'o' + i} x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="#fff" strokeWidth={w.thickness * 0.9} />; })}
              {ops.map((o, i) => { const a = pointOnWallW(w, o.a), c = pointOnWallW(w, o.b); return <line key={'d' + i} x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="#000" strokeWidth={s * 0.25} strokeDasharray={o.kind === 'door' ? `${s} ${s * 0.6}` : undefined} />; })}
            </g>
          );
        })}
        {segs.map((sg) => (<polyline key={sg.id} points={sg.path.map((q: Pt) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#000" strokeWidth={s * 0.16} opacity={0.75} />))}
        {pts.map((p) => {
          const kinds = blockKinds(p);
          const n = kinds.length;
          const step = s * 2.1;
          const w = p.wallId ? data.walls.find((q) => q.id === p.wallId) : undefined;
          const ang = w ? (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI : 0;
          return (
            <g key={p.id}>
              <g transform={`translate(${p.x} ${p.y})${w ? ` rotate(${ang})` : ''}`}>
                {kinds.map((k, i) => (<g key={i} transform={`translate(${i * step - ((n - 1) * step) / 2} 0)`}><Sym kind={k} keys={p.postKeys?.[i] ?? 1} s={s} /></g>))}
              </g>
            </g>
          );
        })}
        <Annotations data={data} pts={pts} rooms={rooms} s={s} fs={fs} showLabels={showLabels} showDims={showDims} />
      </svg>
    </div>
  );
}

export default function PrintSheet({ data, project, address, onClose }: { data: PlanData; project: string; address: string; onClose: () => void }) {
  const [perRoom, setPerRoom] = useState(true);
  const [labels, setLabels] = useState(true);
  const [spec, setSpec] = useState(true);
  const [dims, setDims] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const calcs = useMemo(() => calcAll(data), [data]);
  const all = useMemo(() => {
    const rs: Rect[] = [];
    data.walls.forEach((w) => rs.push({ x: Math.min(w.x1, w.x2) - 200, y: Math.min(w.y1, w.y2) - 200, w: Math.abs(w.x2 - w.x1) + 400, h: Math.abs(w.y2 - w.y1) + 400 }));
    data.points.forEach((p) => rs.push({ x: p.x - 300, y: p.y - 300, w: 600, h: 600 }));
    if (!rs.length) rs.push({ x: 0, y: 0, w: 10000, h: 8000 });
    return pad(rectsBounds(rs), 900);
  }, [data]);
  const rooms: Room[] = data.rooms;
  const totalM = calcs.reduce((s, c) => s + c.meters, 0);
  const sAll = all.w * 0.007;
  const fsAll = all.w * 0.014;
  const legend: { k: string; t: string }[] = [
    { k: 'socket', t: 'Розетка силовая' }, { k: 'weak', t: 'Слаботочная розетка' }, { k: 'switch', t: 'Выключатель (число лучей = клавиши)' },
    { k: 'light', t: 'Светильник потолочный' }, { k: 'bra', t: 'Бра настенное' }, { k: 'junction', t: 'Коробка распаячная (сварка)' }, { k: 'panel', t: 'Щит' },
  ];

  /* Печать: сериализуем только листы (.print-page) в автономный документ printKit —
     каждый лист становится страницей A4, экранная панель не попадает в печать. */
  const doPrint = () => {
    const root = rootRef.current;
    if (!root) return;
    const pages = Array.from(root.querySelectorAll('.print-page')).map((n) => n.outerHTML).join('');
    printStandalone(pages, 'Печать проекта — ' + project, SHEET_CSS);
  };

  return (
    <div className="print-root" ref={rootRef}>
      <style>{PRINT_CSS}</style>
      <div className="print-screen-bar">
        <b>Печать проекта</b>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={perRoom} onChange={(e) => setPerRoom(e.target.checked)} />лист на каждую комнату</label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />подписи точек</label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={dims} onChange={(e) => setDims(e.target.checked)} />размеры точек</label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={spec} onChange={(e) => setSpec(e.target.checked)} />спецификация</label>
        <span style={{ flex: 1 }} />
        <button className="btn primary" onClick={doPrint}>Печать / PDF</button>
        <button className="btn" onClick={onClose}>Закрыть</button>
      </div>
      <div className="print-page">
        <div className="print-h">{project} — план электроснабжения</div>
        <div className="print-sub">{address ? address + ' · ' : ''}{new Date().toLocaleDateString('ru-RU')} · линий: {data.circuits.length} · точек: {data.points.length} · коробок: {data.points.filter((p) => p.kind === 'junction').length} · кабеля: {totalM} м{dims ? ' · размеры в см от внутреннего края стены, цепи вынесены за план' : ''}</div>
        <svg viewBox={`${all.x} ${all.y} ${all.w} ${all.h}`} width="100%" style={{ display: 'block', border: '1px solid #d5dde6' }} preserveAspectRatio="xMidYMid meet">
          <rect x={all.x} y={all.y} width={all.w} height={all.h} fill="#fff" />
          {data.rooms.map((r) => (<path key={r.id} d={roomRects(r).map((q) => `M${q.x} ${q.y}h${q.w}v${q.h}h${-q.w}Z`).join('')} fill="#f4f6f9" />))}
          {data.walls.map((w) => (<line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={w.type === 'bearing' ? '#2b3a4a' : '#7b8794'} strokeWidth={w.thickness} strokeLinecap="square" />))}
          {(data.routing?.segments ?? []).map((sg) => (<polyline key={sg.id} points={sg.path.map((q: Pt) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#000" strokeWidth={all.w * 0.0012} opacity={0.7} />))}
          {data.points.map((p) => {
            const kinds = blockKinds(p); const n = kinds.length; const s = sAll; const step = s * 2.1;
            const w = p.wallId ? data.walls.find((q) => q.id === p.wallId) : undefined;
            const ang = w ? (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI : 0;
            return (<g key={p.id} transform={`translate(${p.x} ${p.y})${w ? ` rotate(${ang})` : ''}`}>{kinds.map((k, i) => (<g key={i} transform={`translate(${i * step - ((n - 1) * step) / 2} 0)`}><Sym kind={k} keys={p.postKeys?.[i] ?? 1} s={s} /></g>))}</g>);
          })}
          <Annotations data={data} pts={data.points} rooms={data.rooms} s={sAll} fs={fsAll} showLabels={false} showDims={dims} />
        </svg>
        <div className="print-h" style={{ marginTop: 10, fontSize: 13 }}>Условные обозначения</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px' }}>
          {legend.map((l) => (
            <div key={l.k} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
              <svg width="26" height="26" viewBox="-14 -14 28 28"><Sym kind={l.k} keys={l.k === 'switch' ? 2 : 1} s={8} /></svg>
              {l.t}
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}><svg width="26" height="10"><line x1="0" y1="5" x2="26" y2="5" stroke="#000" strokeWidth="1.5" /></svg>трасса кабеля</div>
          {dims && <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: DIM }}><svg width="26" height="10"><line x1="0" y1="5" x2="26" y2="5" stroke="#000" strokeWidth="1.5" /></svg>размерная цепь: см от внутреннего края (грани) стены; пунктир — привязка светильника к двум стенам</div>}
        </div>
      </div>
      {perRoom && rooms.map((r) => (
        <Sheet key={r.id} title={`${project} — ${r.name}`} sub={`${KIND_LABEL[r.kind ?? 'living']} · ${roomAreaM2(r).toFixed(1)} м² · потолок ${r.heightMm} мм · точек в зоне: ${data.points.filter((p) => p.roomId === r.id).length}`} b={pad(rectsBounds(roomRects(r)), 900)} data={data} showLabels={labels} showDims={dims} />
      ))}
      {spec && (
        <div className="print-page">
          <div className="print-h">{project} — спецификация линий</div>
          <div className="print-sub">Кабель указан с запасом {data.settings.reservePercent}% · опуски учтены отдельно</div>
          <table className="print-tbl">
            <thead><tr><th>Линия</th><th>Тип</th><th>Точек</th><th>Вт</th><th>Ток, А</th><th>Кабель</th><th>Автомат</th><th>УЗО</th><th>План, м</th><th>Опуски, м</th><th>Всего, м</th></tr></thead>
            <tbody>
              {calcs.map((c) => (
                <tr key={c.circuit.id}>
                  <td>{c.circuit.name}</td><td>{circuitInfo(c.circuit.type).label}</td><td>{c.points}</td><td>{c.totalW}</td>
                  <td>{c.currentA ? c.currentA.toFixed(1) : '—'}</td><td>{c.cable}</td>
                  <td>{c.breaker ? `${c.breaker} А` : '—'}</td><td>{c.rcd ?? '—'}</td>
                  <td>{c.planMeters}</td><td>{c.dropMeters}</td><td><b>{c.meters}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="print-h" style={{ marginTop: 14, fontSize: 13 }}>Привязки точек (монтажные размеры, см от внутренних граней)</div>
          <div className="print-sub">Для точек на стене: коорд. 1 — от ближнего края стены вдоль неё, коорд. 2 — до дальнего края. Для светильников: коорд. 1 — от левой стены, коорд. 2 — от верхней (от внутренних граней).</div>
          <table className="print-tbl">
            <thead><tr><th>Точка</th><th>Тип</th><th>Помещение</th><th>Привязка (стена)</th><th>Коорд. 1, см</th><th>Коорд. 2, см</th><th>Высота, мм</th></tr></thead>
            <tbody>
              {data.points.filter((pp) => pp.kind !== 'junction').map((pp) => {
                const dc = pointDimsCm(data, pp);
                return (
                  <tr key={pp.id}>
                    <td>{pp.name}</td>
                    <td>{kindInfo(pp.kind).label}</td>
                    <td>{data.rooms.find((r) => r.id === pp.roomId)?.name ?? '—'}</td>
                    <td>{dc.onWall ? dc.wallName : 'свет: X / Y'}</td>
                    <td>{dc.c1}</td>
                    <td>{dc.c2}</td>
                    <td>{pp.heightMm}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="print-h" style={{ marginTop: 14, fontSize: 13 }}>Точки по помещениям</div>
          <table className="print-tbl">
            <thead><tr><th>Помещение</th><th>Розетки</th><th>Выключатели</th><th>Свет</th><th>Коробки</th></tr></thead>
            <tbody>
              {rooms.map((r) => {
                const ps = data.points.filter((p) => p.roomId === r.id);
                const cnt = (k: string) => ps.filter((p) => p.kind === k).length;
                return <tr key={r.id}><td>{r.name}</td><td>{cnt('socket') + cnt('weak')}</td><td>{cnt('switch')}</td><td>{cnt('light') + cnt('bra')}</td><td>{cnt('junction')}</td></tr>;
              })}
            </tbody>
          </table>
          <div className="print-sub" style={{ marginTop: 10 }}>Обозначения точек: {kindInfo('socket').label} — XS, выключатель — SA, светильник — EL, бра — ELB, щит — ЩК, коробка — КР.</div>
        </div>
      )}
    </div>
  );
}
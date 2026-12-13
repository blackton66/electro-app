import { useMemo, useState } from 'react';
import type { PlanData } from '../model/types';
import { KIND_LABEL, circuitColor, kindInfo } from '../model/constants';
import { blockKinds, roomAreaM2 } from '../model/helpers';
import { buildFaces, faceAlong, openingHeights, type ElevFace } from '../geometry/elevations';

const DIM = '#0c6e5f';
const CSS = `@media print { body * { visibility: hidden !important; } .elev-root, .elev-root * { visibility: visible !important; } .elev-root { position: absolute !important; inset: 0; background: #fff; padding: 0; overflow: visible; } .elev-bar { display: none !important; } .elev-card { break-inside: avoid; page-break-inside: avoid; box-shadow: none !important; border: 1px solid #999 !important; margin: 0 0 8mm !important; } @page { size: A4 landscape; margin: 10mm; } }
.elev-root { position: fixed; inset: 0; z-index: 70; background: #6b7280; overflow: auto; padding: 56px 16px 40px; }
.elev-bar { position: fixed; top: 0; left: 0; right: 0; height: 48px; background: #1d2733; color: #fff; display: flex; align-items: center; gap: 10px; padding: 0 14px; z-index: 71; flex-wrap: wrap; }
.elev-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 14px; }
.elev-grid.single { grid-template-columns: 1fr; }
.elev-card { background: #f6f3ec; border: 1px solid #d5dde6; border-radius: 8px; overflow: hidden; box-shadow: 0 8px 26px rgba(0,0,0,.35); cursor: pointer; }
.elev-card .h { display: flex; justify-content: space-between; gap: 8px; padding: 7px 10px; font-size: 12px; font-weight: 700; color: #2b2620; background: #efe9dd; border-bottom: 1px solid #d8d0c0; }
.elev-card .h span { font-weight: 500; color: #7a6f5d; font-size: 11px; }
.elev-card svg { display: block; width: 100%; height: auto; }`;

interface Box { x: number; y: number; w: number; h: number; }
function place(items: { ax: number; ay: number; text: string; fs: number; fill: string; bold?: boolean; prefer?: [number, number][] }[], unit: number, obstacles: Box[]) {
  const placed: (Box & { text: string; fs: number; fill: string; bold?: boolean })[] = obstacles.map((o) => ({ ...o, text: '', fs: 0, fill: '' }));
  const hit = (r: Box) => placed.some((q) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h);
  const def: [number, number][] = [[1.4, -1.3], [1.4, 1.6], [-1.4, -1.3], [-1.4, 1.6], [2.6, -0.3], [-2.6, -0.3]];
  for (const it of items) {
    const w = it.text.length * it.fs * 0.6 + it.fs * 0.6, h = it.fs * 1.3;
    let done = false;
    for (const [ox, oy] of (it.prefer ?? def)) {
      const x = it.ax + ox * unit - (ox < 0 ? w : 0), y = it.ay + oy * unit - (oy < 0 ? h : 0);
      const r = { x, y, w, h };
      if (!hit(r)) { placed.push({ ...r, text: it.text, fs: it.fs, fill: it.fill, bold: it.bold }); done = true; break; }
    }
    if (!done) {
      const r = { x: it.ax + 1.4 * unit, y: it.ay - 1.3 * unit, w, h };
      let g = 0; while (hit(r) && g < 12) { r.y -= h * 0.9; g++; }
      placed.push({ ...r, text: it.text, fs: it.fs, fill: it.fill, bold: it.bold });
    }
  }
  return placed.filter((t) => t.text);
}

function FaceSvg({ f, data, wide }: { f: ElevFace; data: PlanData; wide: boolean }) {
  const span = f.span, H = f.H;
  const mL = 64, mR = 34, mT = 30, mB = 56;
  const s = Math.min(((wide ? 900 : 400) - mL - mR) / span, 210 / H);
  const W = span * s, Hh = H * s;
  const VW = W + mL + mR, VH = Hh + mT + mB;
  const X = (a: number) => mL + a * s, Y = (h: number) => mT + Hh - h * s;
  const items: Parameters<typeof place>[0] = [];
  const obstacles: Box[] = [];
  const heights = new Set<number>([0]);
  const alongs: number[] = [0, span];
  for (const p of f.pts) {
    const a = faceAlong(f, p), h = Math.min(p.heightMm, H);
    alongs.push(a); heights.add(h);
    obstacles.push({ x: X(a) - s * 1.4, y: Y(h) - s * 1.4, w: s * 2.8, h: s * 2.8 });
    items.push({ ax: X(a), ay: Y(h), text: p.name + (blockKinds(p).length > 1 ? ' ×' + blockKinds(p).length : '') + ' · h' + Math.round(h / 10), fs: 9, fill: '#2b2620' });
  }
  const texts = place(items, s, obstacles);
  const hTicks = [...heights, H].sort((a, b) => a - b);
  const aTicks = [...alongs].sort((a, b) => a - b);
  const ci = (cid: string) => data.circuits.findIndex((c) => c.id === cid);
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`}>
      <rect x={mL} y={mT} width={W} height={Hh} fill="#fbf8f1" stroke="#2b2620" strokeWidth={1.3} />
      {Array.from({ length: Math.floor(W / 9) }, (_, i) => (
        <line key={i} x1={mL + i * 9} y1={mT + Hh} x2={mL + i * 9 - 6} y2={mT + Hh + 7} stroke="#2b2620" strokeWidth={1} opacity={0.55} />
      ))}
      <line x1={mL - 8} y1={mT + Hh} x2={mL + W + 8} y2={mT + Hh} stroke="#2b2620" strokeWidth={2.2} />
      <line x1={mL} y1={mT} x2={mL + W} y2={mT} stroke="#2b2620" strokeWidth={1.1} strokeDasharray="7 4" />
      {f.ops.map((o) => {
        const a = Math.max(0, Math.min(o.along - f.cs, span)), b = Math.max(0, Math.min(o.along + o.width - f.cs, span));
        const { sill, head } = openingHeights(o);
        const hd = Math.min(head, H);
        return (
          <g key={o.id}>
            <rect x={X(a)} y={Y(hd)} width={(b - a) * s} height={(hd - sill) * s} fill="#fff" stroke="#2b2620" strokeWidth={1.1} />
            <line x1={X(a)} y1={Y(hd)} x2={X(b)} y2={Y(sill)} stroke="#2b2620" strokeWidth={0.7} opacity={0.5} />
            <text x={X((a + b) / 2)} y={Y(hd) - 4} fontSize={8.5} fill="#2b2620" textAnchor="middle">{o.kind === 'door' ? 'дверь' : 'окно'} {Math.round((b - a) / 10)} см</text>
          </g>
        );
      })}
      {f.pts.map((p) => {
        const a = faceAlong(f, p), h = Math.min(p.heightMm, H);
        const col = ci(p.circuitId) >= 0 ? circuitColor(ci(p.circuitId)) : '#7b8794';
        const k = kindInfo(p.kind);
        return (
          <g key={p.id}>
            <line x1={X(a)} y1={mT + Hh} x2={X(a)} y2={Y(h)} stroke={col} strokeWidth={0.8} strokeDasharray="3 3" opacity={0.7} />
            <circle cx={X(a)} cy={Y(h)} r={5.5} fill={k.color} stroke="#2b2620" strokeWidth={1.2} />
            {p.kind === 'switch' && <line x1={X(a)} y1={Y(h)} x2={X(a) + 7} y2={Y(h) - 6} stroke="#2b2620" strokeWidth={1.4} />}
            {p.kind === 'light' && <path d={`M${X(a) - 4} ${Y(h) - 4}L${X(a) + 4} ${Y(h) + 4}M${X(a) - 4} ${Y(h) + 4}L${X(a) + 4} ${Y(h) - 4}`} stroke="#2b2620" strokeWidth={1.2} />}
            {p.kind === 'panel' && <rect x={X(a) - 7} y={Y(h) - 5} width={14} height={10} fill="none" stroke="#2b2620" strokeWidth={1.2} />}
          </g>
        );
      })}
      {texts.map((t, i) => (
        <g key={i}>
          <rect x={t.x} y={t.y} width={t.w} height={t.h} fill="#f6f3ec" opacity={0.92} />
          <text x={t.x + t.fs * 0.3} y={t.y + t.fs} fontSize={t.fs} fill={t.fill} fontWeight={t.bold ? 700 : 400}>{t.text}</text>
        </g>
      ))}
      <line x1={X(0)} y1={mT + Hh + 24} x2={X(span)} y2={mT + Hh + 24} stroke={DIM} strokeWidth={1.1} />
      {aTicks.map((a, i) => (
        <g key={'a' + i}>
          <line x1={X(a)} y1={mT + Hh + 20} x2={X(a)} y2={mT + Hh + 28} stroke={DIM} strokeWidth={1.3} />
          <text x={X(a)} y={mT + Hh + 38} fontSize={8.5} fontWeight={700} fill={DIM} textAnchor="middle">{Math.round(a / 10)}</text>
        </g>
      ))}
      <text x={X(span) + 5} y={mT + Hh + 27} fontSize={8} fill={DIM}>см</text>
      <line x1={mL - 24} y1={Y(0)} x2={mL - 24} y2={Y(H)} stroke={DIM} strokeWidth={1.1} />
      {hTicks.map((h, i) => (
        <g key={'h' + i}>
          <line x1={mL - 28} y1={Y(h)} x2={mL - 20} y2={Y(h)} stroke={DIM} strokeWidth={1.3} />
          <text x={mL - 31} y={Y(h) + 3} fontSize={8.5} fontWeight={700} fill={DIM} textAnchor="end">{Math.round(h / 10)}</text>
        </g>
      ))}
      <text x={mL - 24} y={Y(H) - 5} fontSize={8} fill={DIM} textAnchor="middle">см</text>
      <text x={mL} y={VH - 6} fontSize={8} fill="#7a6f5d">Развертка · см: горизонталь от внутреннего края стены, вертикаль от чистового пола · потолок {Math.round(H / 10)} см</text>
    </svg>
  );
}

export default function Elevations({ data, project, onClose }: { data: PlanData; project: string; onClose: () => void }) {
  const faces = useMemo(() => buildFaces(data), [data]);
  const [mode, setMode] = useState<'all' | 'room' | 'face'>('all');
  const [room, setRoom] = useState('');
  const [face, setFace] = useState('');
  const list = faces.filter((f) => mode === 'room' ? (room ? f.room?.id === room : true) : mode === 'face' ? (face ? f.key === face : true) : true);
  return (
    <div className="elev-root">
      <style>{CSS}</style>
      <div className="elev-bar">
        <b>Развертки стен · {project}</b>
        <button className={mode === 'all' ? 'btn primary' : 'btn'} onClick={() => { setMode('all'); setFace(''); }}>Общий вид всех стен</button>
        <select value={room} onChange={(e) => { setRoom(e.target.value); setMode(e.target.value ? 'room' : 'all'); setFace(''); }}>
          <option value="">Все комнаты</option>
          {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select value={face} onChange={(e) => { setFace(e.target.value); setMode(e.target.value ? 'face' : 'all'); }}>
          <option value="">Все грани</option>
          {faces.map((f) => <option key={f.key} value={f.key}>{f.title}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11, opacity: 0.8 }}>Размеры в см от чистового пола и от внутреннего края стены</span>
        <button className="btn primary" onClick={() => window.print()}>Печать / PDF</button>
        <button className="btn" onClick={onClose}>Закрыть</button>
      </div>
      <div className={mode === 'face' ? 'elev-grid single' : 'elev-grid'}>
        {list.map((f) => (
          <div key={f.key} className="elev-card" onClick={() => { setMode('face'); setFace(f.key); }}>
            <div className="h"><span style={{ fontWeight: 700, color: '#2b2620' }}>{f.title}</span><span>{f.pts.length} точек · {f.ops.length} проём. · {f.room ? KIND_LABEL[f.room.kind ?? 'living'] + ' · ' + roomAreaM2(f.room).toFixed(1) + ' м²' : 'наружная'}</span></div>
            <FaceSvg f={f} data={data} wide={mode === 'face'} />
          </div>
        ))}
        {!list.length && <div style={{ color: '#fff', padding: 20 }}>Нет граней с точками или проёмами под выбранный фильтр.</div>}
      </div>
    </div>
  );
}
import { useMemo, useState } from 'react';
import type { ElecPoint, PlanData, Pt, Rect, Room } from '../model/types';
import { KIND_LABEL, circuitInfo, kindInfo } from '../model/constants';
import { blockKinds, roomAreaM2 } from '../model/helpers';
import { pointOnWallW, projectOnWall, wallLen } from '../geometry/walls';
import { roomRects } from '../geometry/rooms';
import { calcAll } from '../calc/electric';

const PRINT_CSS = `@media print { body * { visibility: hidden !important; } .print-root, .print-root * { visibility: visible !important; } .print-root { position: absolute !important; left: 0; top: 0; width: 100%; background: #fff; padding: 0; } .print-screen-bar { display: none !important; } .print-page { box-shadow: none !important; margin: 0 !important; border: none !important; page-break-after: always; break-after: page; } .print-page:last-child { page-break-after: auto; break-after: auto; } @page { size: A4 portrait; margin: 12mm; } } .print-root { position: fixed; inset: 0; z-index: 80; background: #6b7280; overflow: auto; padding: 60px 16px 40px; } .print-screen-bar { position: fixed; top: 0; left: 0; right: 0; height: 48px; background: #1d2733; color: #fff; display: flex; align-items: center; gap: 10px; padding: 0 14px; z-index: 90; flex-wrap: wrap; } .print-page { width: 190mm; min-height: 265mm; margin: 0 auto 18px; background: #fff; padding: 10mm; box-shadow: 0 8px 30px rgba(0,0,0,.35); } .print-h { font-size: 15px; font-weight: 700; border-bottom: 2px solid #c2622c; padding-bottom: 4px; margin-bottom: 6px; } .print-sub { font-size: 11px; color: #55636f; margin-bottom: 8px; } .print-tbl { width: 100%; border-collapse: collapse; font-size: 11px; } .print-tbl th, .print-tbl td { border: 1px solid #b9c6d2; padding: 4px 6px; text-align: left; } .print-tbl th { background: #f0f3f7; }`;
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
  return (<g><path d={`M 0 ${-s} L ${s} 0 L 0 ${s} L ${-s} 0 Z`} {...st} /><circle r={s * 0.22} fill="#000" /></g>);
}

/* Монтажный размер точки: вдоль стены от её начала (мм) либо координаты X/Y. */
function DimsFor({ d, data, s, fs }: { d: ElecPoint; data: PlanData; s: number; fs: number }) {
  const w = d.wallId ? data.walls.find((q) => q.id === d.wallId) : undefined;
  if (w) {
    const L = wallLen(w) || 1;
    const along = Math.max(0, Math.min(projectOnWall(w, d.x, d.y), L));
    const horiz = Math.abs(w.y1 - w.y2) < 1;
    const off = w.thickness / 2 + s * 9;
    const room = data.rooms.find((r) => r.id === d.roomId);
    const inRoom = (qx: number, qy: number) => !!room && roomRects(room).some((q) => qx >= q.x && qx <= q.x + q.w && qy >= q.y && qy <= q.y + q.h);
    const side = inRoom(d.x + (horiz ? 0 : off), d.y + (horiz ? off : 0)) ? -1 : 1;
    const ox = horiz ? 0 : off * side;
    const oy = horiz ? off * side : 0;
    const t = along / L;
    const ax = w.x1 + (w.x2 - w.x1) * t + ox;
    const ay = w.y1 + (w.y2 - w.y1) * t + oy;
    const sx = w.x1 + ox, sy = w.y1 + oy;
    const tk = s * 0.7;
    const tick = horiz ? { x: 0, y: tk } : { x: tk, y: 0 };
    return (
      <g>
        <line x1={d.x} y1={d.y} x2={ax} y2={ay} stroke={DIM} strokeWidth={s * 0.1} strokeDasharray={`${s * 0.5} ${s * 0.5}`} />
        <line x1={sx} y1={sy} x2={ax} y2={ay} stroke={DIM} strokeWidth={s * 0.14} />
        <line x1={sx - tick.x} y1={sy - tick.y} x2={sx + tick.x} y2={sy + tick.y} stroke={DIM} strokeWidth={s * 0.2} />
        <line x1={ax - tick.x} y1={ay - tick.y} x2={ax + tick.x} y2={ay + tick.y} stroke={DIM} strokeWidth={s * 0.2} />
        <text x={(sx + ax) / 2 + (horiz ? 0 : -s * 0.8)} y={(sy + ay) / 2 + (horiz ? -s * 0.8 : s * 1.1)} fontSize={fs * 0.8} fill={DIM} fontWeight={700} textAnchor="middle">{Math.round(along)}</text>
      </g>
    );
  }
  return <text x={d.x + s * 1.4} y={d.y + s * 2.4} fontSize={fs * 0.8} fill={DIM} fontWeight={700}>X {Math.round(d.x)} · Y {Math.round(d.y)}</text>;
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
        {showDims && pts.map((d) => (<DimsFor key={'dm' + d.id} d={d} data={data} s={s} fs={fs} />))}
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
              {showLabels && <text x={p.x + s * 1.6} y={p.y - s * 1.4} fontSize={fs} fill="#000">{p.name}</text>}
            </g>
          );
        })}
        {rooms.map((r) => { const q = roomRects(r)[0]; return <text key={'t' + r.id} x={q.x + s} y={q.y + fs * 1.4} fontSize={fs * 1.15} fontWeight={700} fill="#000">{r.name} · {roomAreaM2(r).toFixed(1)} м²</text>; })}
      </svg>
    </div>
  );
}

export default function PrintSheet({ data, project, address, onClose }: { data: PlanData; project: string; address: string; onClose: () => void }) {
  const [perRoom, setPerRoom] = useState(true);
  const [labels, setLabels] = useState(true);
  const [spec, setSpec] = useState(true);
  const [dims, setDims] = useState(true);
  const calcs = useMemo(() => calcAll(data), [data]);
  const all = useMemo(() => {
    const rs: Rect[] = [];
    data.walls.forEach((w) => rs.push({ x: Math.min(w.x1, w.x2) - 200, y: Math.min(w.y1, w.y2) - 200, w: Math.abs(w.x2 - w.x1) + 400, h: Math.abs(w.y2 - w.y1) + 400 }));
    data.points.forEach((p) => rs.push({ x: p.x - 300, y: p.y - 300, w: 600, h: 600 }));
    if (!rs.length) rs.push({ x: 0, y: 0, w: 10000, h: 8000 });
    return pad(rectsBounds(rs), 500);
  }, [data]);
  const rooms: Room[] = data.rooms;
  const totalM = calcs.reduce((s, c) => s + c.meters, 0);
  const sAll = all.w * 0.007;
  const fsAll = all.w * 0.014;
  const legend: { k: string; t: string }[] = [
    { k: 'socket', t: 'Розетка силовая' }, { k: 'weak', t: 'Слаботочная розетка' }, { k: 'switch', t: 'Выключатель (число лучей = клавиши)' },
    { k: 'light', t: 'Светильник потолочный' }, { k: 'bra', t: 'Бра настенное' }, { k: 'junction', t: 'Коробка распаячная (сварка)' }, { k: 'panel', t: 'Щит' },
  ];
  return (
    <div className="print-root">
      <style>{PRINT_CSS}</style>
      <div className="print-screen-bar">
        <b>Печать проекта</b>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={perRoom} onChange={(e) => setPerRoom(e.target.checked)} />лист на каждую комнату</label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />подписи точек</label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={dims} onChange={(e) => setDims(e.target.checked)} />размеры точек</label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#fff', fontSize: 13 }}><input type="checkbox" checked={spec} onChange={(e) => setSpec(e.target.checked)} />спецификация</label>
        <span style={{ flex: 1 }} />
        <button className="btn primary" onClick={() => window.print()}>Печать / PDF</button>
        <button className="btn" onClick={onClose}>Закрыть</button>
      </div>
      <div className="print-page">
        <div className="print-h">{project} — план электроснабжения</div>
        <div className="print-sub">{address ? address + ' · ' : ''}{new Date().toLocaleDateString('ru-RU')} · линий: {data.circuits.length} · точек: {data.points.length} · коробок: {data.points.filter((p) => p.kind === 'junction').length} · кабеля: {totalM} м{dims ? ' · размеры точек в мм от начала стены' : ''}</div>
        <svg viewBox={`${all.x} ${all.y} ${all.w} ${all.h}`} width="100%" style={{ display: 'block', border: '1px solid #d5dde6' }} preserveAspectRatio="xMidYMid meet">
          <rect x={all.x} y={all.y} width={all.w} height={all.h} fill="#fff" />
          {data.rooms.map((r) => (<path key={r.id} d={roomRects(r).map((q) => `M${q.x} ${q.y}h${q.w}v${q.h}h${-q.w}Z`).join('')} fill="#f4f6f9" />))}
          {data.walls.map((w) => (<line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={w.type === 'bearing' ? '#2b3a4a' : '#7b8794'} strokeWidth={w.thickness} strokeLinecap="square" />))}
          {(data.routing?.segments ?? []).map((sg) => (<polyline key={sg.id} points={sg.path.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#000" strokeWidth={all.w * 0.0012} opacity={0.7} />))}
          {dims && data.points.map((d) => (<DimsFor key={'dm' + d.id} d={d} data={data} s={sAll} fs={fsAll} />))}
          {data.points.map((p) => {
            const kinds = blockKinds(p); const n = kinds.length; const s = sAll; const step = s * 2.1;
            const w = p.wallId ? data.walls.find((q) => q.id === p.wallId) : undefined;
            const ang = w ? (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI : 0;
            return (<g key={p.id} transform={`translate(${p.x} ${p.y})${w ? ` rotate(${ang})` : ''}`}>{kinds.map((k, i) => (<g key={i} transform={`translate(${i * step - ((n - 1) * step) / 2} 0)`}><Sym kind={k} keys={p.postKeys?.[i] ?? 1} s={s} /></g>))}</g>);
          })}
          {data.rooms.map((r) => { const q = roomRects(r)[0]; return <text key={'t' + r.id} x={q.x + all.w * 0.006} y={q.y + all.w * 0.016} fontSize={all.w * 0.014} fontWeight={700}>{r.name}</text>; })}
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
          {dims && <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: DIM }}><svg width="26" height="10"><line x1="0" y1="5" x2="26" y2="5" stroke={DIM} strokeWidth="1.5" /></svg>размер точки от начала стены, мм</div>}
        </div>
      </div>
      {perRoom && rooms.map((r) => (
        <Sheet key={r.id} title={`${project} — ${r.name}`} sub={`${KIND_LABEL[r.kind ?? 'living']} · ${roomAreaM2(r).toFixed(1)} м² · потолок ${r.heightMm} мм · точек в зоне: ${data.points.filter((p) => p.roomId === r.id).length}`} b={pad(rectsBounds(roomRects(r)), 700)} data={data} showLabels={labels} showDims={dims} />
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
          <div className="print-h" style={{ marginTop: 14, fontSize: 13 }}>Привязки точек (монтажные размеры, мм)</div>
          <table className="print-tbl">
            <thead><tr><th>Точка</th><th>Тип</th><th>Помещение</th><th>Стена</th><th>От начала стены</th><th>От конца стены</th><th>X</th><th>Y</th><th>Высота</th></tr></thead>
            <tbody>
              {data.points.filter((pp) => pp.kind !== 'junction').map((pp) => {
                const w = pp.wallId ? data.walls.find((q) => q.id === pp.wallId) : undefined;
                const L = w ? wallLen(w) : 0;
                const along = w ? Math.max(0, Math.min(projectOnWall(w, pp.x, pp.y), L)) : 0;
                return (
                  <tr key={pp.id}>
                    <td>{pp.name}</td>
                    <td>{kindInfo(pp.kind).label}</td>
                    <td>{data.rooms.find((r) => r.id === pp.roomId)?.name ?? '—'}</td>
                    <td>{w?.name ?? '—'}</td>
                    <td>{w ? Math.round(along) : '—'}</td>
                    <td>{w ? Math.round(L - along) : '—'}</td>
                    <td>{Math.round(pp.x)}</td>
                    <td>{Math.round(pp.y)}</td>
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
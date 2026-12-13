import { useMemo, useRef, useState } from 'react';
import type { PlanData, Wall } from '../model/types';
import { circuitColor, kindInfo } from '../model/constants';
import { blockKinds } from '../model/helpers';
import { pointOnWallW, wallLen } from '../geometry/walls';
import { roomRects } from '../geometry/rooms';
import { openingHeights } from '../geometry/elevations';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
interface Face { d: number; el: React.ReactNode; }
const mix = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255), g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255), b = clamp(Math.round((n & 255) * f), 0, 255);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
};

export default function Iso3d({ data, onClose }: { data: PlanData; onClose: () => void }) {
  const [yaw, setYaw] = useState(35);
  const [pitch, setPitch] = useState(32);
  const [zoom, setZoom] = useState(1);
  const [wallOp, setWallOp] = useState(0.92);
  const [light, setLight] = useState(210);
  const [cables, setCables] = useState(true);
  const [labels, setLabels] = useState(true);
  const [floor, setFloor] = useState(true);
  const [ghost, setGhost] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const VW = 1200, VH = 800;

  const scene = useMemo(() => {
    const bb = (() => {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      data.walls.forEach((w) => { x1 = Math.min(x1, w.x1, w.x2); y1 = Math.min(y1, w.y1, w.y2); x2 = Math.max(x2, w.x1, w.x2); y2 = Math.max(y2, w.y1, w.y2); });
      if (!Number.isFinite(x1)) { x1 = 0; y1 = 0; x2 = 5000; y2 = 5000; }
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    })();
    const cy = Math.cos(yaw * Math.PI / 180), sy = Math.sin(yaw * Math.PI / 180);
    const sp = Math.sin(pitch * Math.PI / 180), cp = Math.cos(pitch * Math.PI / 180);
    const base = Math.min(VW / (bb.w + 1600), VH / (bb.h + 1600)) * 1.35 * zoom;
    const cx = bb.x + bb.w / 2, cy2 = bb.y + bb.h / 2;
    const iso = (x: number, y: number, z: number) => {
      const X = (x - cx) * cy - (y - cy2) * sy, Y = (x - cx) * sy + (y - cy2) * cy;
      return { x: VW / 2 + X * base, y: VH / 2 + (Y * sp - z * cp) * base, d: Y * cp + z * sp };
    };
    const la = light * Math.PI / 180, lx = Math.cos(la), ly = Math.sin(la), lz = 0.6, ll = Math.hypot(lx, ly, lz);
    const shade = (nx: number, ny: number, nz: number) => 0.45 + 0.55 * Math.max(0, (nx * lx + ny * ly + nz * lz) / ll);
    const faces: Face[] = [];
    const WALL = '#8a94a2', TOP = '#b9c2cd', FLOOR = '#2a3340', LINE = '#3b4656';
    if (floor) {
      data.rooms.forEach((r, ri) => roomRects(r).forEach((q, qi) => {
        const p = [iso(q.x, q.y, 0), iso(q.x + q.w, q.y, 0), iso(q.x + q.w, q.y + q.h, 0), iso(q.x, q.y + q.h, 0)];
        faces.push({ d: p.reduce((s, a) => s + a.d, 0) / 4 - 1, el: <polygon key={'f' + ri + '-' + qi} points={p.map((a) => a.x + ',' + a.y).join(' ')} fill={FLOOR} stroke={LINE} strokeWidth={0.8} opacity={0.95} /> });
      }));
    }
    const wallH = (w: Wall) => {
      const L = wallLen(w) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux;
      const mx = w.x1 + ux * L / 2, my = w.y1 + uy * L / 2, pr = w.thickness / 2 + 300;
      const hs = [1, -1].map((s) => data.rooms.find((r) => roomRects(r).some((q) => mx + nx * s * pr >= q.x && mx + nx * s * pr <= q.x + q.w && my + ny * s * pr >= q.y && my + ny * s * pr <= q.y + q.h))?.heightMm).filter((v): v is number => typeof v === 'number');
      return hs.length ? Math.max(...hs) : data.settings.ceilingMm;
    };
    data.walls.forEach((w, wi) => {
      const L = wallLen(w); if (L < 1) return;
      const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux, t = w.thickness / 2, H = wallH(w);
      const ops = data.openings.filter((o) => o.wallId === w.id).map((o) => ({ a: clamp(o.along, 0, L), b: clamp(o.along + o.width, 0, L), ...openingHeights(o) })).sort((a, b) => a.a - b.a);
      const segs: { a: number; b: number; sill: number; head: number; full: boolean }[] = [];
      let cur = 0;
      for (const o of ops) { if (o.a > cur) segs.push({ a: cur, b: o.a, sill: 0, head: H, full: true }); segs.push({ a: o.a, b: o.b, sill: o.sill, head: o.head, full: false }); cur = Math.max(cur, o.b); }
      if (cur < L) segs.push({ a: cur, b: L, sill: 0, head: H, full: true });
      segs.forEach((sg, si) => {
        const pieces = sg.full ? [{ z0: 0, z1: H }] : [{ z0: 0, z1: sg.sill }, { z0: sg.head, z1: H }].filter((p) => p.z1 > p.z0);
        const A = pointOnWallW(w, sg.a), B = pointOnWallW(w, sg.b);
        const cor = [{ x: A.x + nx * t, y: A.y + ny * t }, { x: B.x + nx * t, y: B.y + ny * t }, { x: B.x - nx * t, y: B.y - ny * t }, { x: A.x - nx * t, y: A.y - ny * t }];
        const defs = [{ i: [0, 1], n: [nx, ny] }, { i: [1, 2], n: [ux, uy] }, { i: [2, 3], n: [-nx, -ny] }, { i: [3, 0], n: [-ux, -uy] }];
        pieces.forEach((pc, pi) => {
          defs.forEach((fd, fi) => {
            const p0 = cor[fd.i[0]], p1 = cor[fd.i[1]];
            const poly = [iso(p0.x, p0.y, pc.z0), iso(p1.x, p1.y, pc.z0), iso(p1.x, p1.y, pc.z1), iso(p0.x, p0.y, pc.z1)];
            const f = shade(fd.n[0], fd.n[1], 0);
            faces.push({ d: poly.reduce((s, a) => s + a.d, 0) / 4, el: <polygon key={'w' + wi + '-' + si + '-' + pi + '-' + fi} points={poly.map((a) => a.x + ',' + a.y).join(' ')} fill={mix(WALL, f)} stroke={mix(WALL, f * 0.6)} strokeWidth={0.7} opacity={ghost ? 0.28 : wallOp} strokeLinejoin="round" /> });
          });
          const top = cor.map((c2) => iso(c2.x, c2.y, pc.z1));
          faces.push({ d: top.reduce((s, a) => s + a.d, 0) / 4 + 0.5, el: <polygon key={'t' + wi + '-' + si + '-' + pi} points={top.map((a) => a.x + ',' + a.y).join(' ')} fill={mix(TOP, shade(0, 0, 1))} stroke={mix(TOP, 0.7)} strokeWidth={0.6} opacity={ghost ? 0.3 : wallOp} /> });
        });
      });
    });
    if (cables) data.routing?.segments.forEach((sg, i) => {
      const col = circuitColor(Math.max(0, data.circuits.findIndex((c) => c.id === sg.circuitId)));
      const z = Math.max(60, data.settings.ceilingMm - 200);
      const pts = sg.path.map((p) => iso(p.x, p.y, z));
      const a = sg.path[0], b = sg.path[sg.path.length - 1];
      faces.push({
        d: pts.reduce((s, p) => s + p.d, 0) / pts.length + 0.2,
        el: (
          <g key={'c' + i}>
            <polyline points={pts.map((p) => p.x + ',' + p.y).join(' ')} fill="none" stroke={col} strokeWidth={1.6} opacity={0.85} strokeLinejoin="round" strokeLinecap="round" />
            <line x1={pts[0].x} y1={pts[0].y} x2={iso(a.x, a.y, Math.max(0, z - (sg.dropFromMm ?? 0))).x} y2={iso(a.x, a.y, Math.max(0, z - (sg.dropFromMm ?? 0))).y} stroke={col} strokeWidth={1.2} opacity={0.7} strokeDasharray="4 3" />
            <line x1={pts[pts.length - 1].x} y1={pts[pts.length - 1].y} x2={iso(b.x, b.y, Math.max(0, z - (sg.dropToMm ?? 0))).x} y2={iso(b.x, b.y, Math.max(0, z - (sg.dropToMm ?? 0))).y} stroke={col} strokeWidth={1.2} opacity={0.7} strokeDasharray="4 3" />
          </g>
        ),
      });
    });
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    data.points.forEach((p, i) => {
      const roomH = data.rooms.find((r) => r.id === p.roomId)?.heightMm ?? data.settings.ceilingMm;
      const z = p.kind === 'light' ? roomH - 40 : p.kind === 'junction' ? Math.min(p.heightMm, roomH - 100) : p.heightMm;
      const pr = iso(p.x, p.y, z);
      const k = kindInfo(p.kind);
      const col = circuitColor(Math.max(0, data.circuits.findIndex((c) => c.id === p.circuitId)));
      const label = p.name + (blockKinds(p).length > 1 ? ' ×' + blockKinds(p).length : '');
      const w = label.length * 6.2 + 10;
      let lx = pr.x + 10, ly = pr.y - 16, g = 0;
      while (placed.some((q) => lx < q.x + q.w && q.x < lx + w && ly < q.y + q.h && q.y < ly + 14) && g < 10) { ly -= 15; g++; }
      placed.push({ x: lx, y: ly, w, h: 14 });
      faces.push({
        d: pr.d + 1,
        el: (
          <g key={'p' + i}>
            <circle cx={pr.x} cy={pr.y} r={6.5} fill={k.color} stroke="#0b0f16" strokeWidth={1.4} />
            {p.kind === 'switch' && <line x1={pr.x} y1={pr.y} x2={pr.x + 7} y2={pr.y - 6} stroke="#0b0f16" strokeWidth={1.6} />}
            {p.kind === 'light' && <path d={`M${pr.x - 4} ${pr.y - 4}L${pr.x + 4} ${pr.y + 4}M${pr.x - 4} ${pr.y + 4}L${pr.x + 4} ${pr.y - 4}`} stroke="#0b0f16" strokeWidth={1.4} />}
            {p.kind === 'junction' && <rect x={pr.x - 3} y={pr.y - 3} width={6} height={6} fill="#0b0f16" transform={`rotate(45 ${pr.x} ${pr.y})`} />}
            {labels && <g><rect x={lx} y={ly} width={w} height={14} rx={3} fill="rgba(11,15,22,.82)" stroke={col} strokeWidth={0.9} /><text x={lx + 5} y={ly + 10.5} fontSize={10} fill="#e8edf3">{label}</text></g>}
          </g>
        ),
      });
    });
    faces.sort((a, b) => b.d - a.d);
    return faces;
  }, [data, yaw, pitch, zoom, wallOp, light, cables, labels, floor, ghost]);

  const exportSvg = () => {
    const node = svgRef.current; if (!node) return;
    const clone = node.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([clone.outerHTML], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'electro-3d.svg'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  const ctl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: '#aeb9c6' };
  const panel: React.CSSProperties = { position: 'absolute', top: 10, left: 10, width: 230, background: 'rgba(23,29,38,.94)', border: '1px solid #33404f', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 9, zIndex: 5, maxHeight: 'calc(100% - 20px)', overflow: 'auto' };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 72, background: 'radial-gradient(900px 500px at 60% 30%, rgba(31,111,178,.12), transparent 65%), #12161c' }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 48, background: '#1d2733', color: '#fff', display: 'flex', alignItems: 'center', gap: 10, padding: '0 14px', zIndex: 6 }}>
        <b>3D-вид (изометрия) · план А</b>
        <span style={{ fontSize: 11, opacity: 0.75 }}>тяните мышью — вращение · колесо — зум · потолок {data.settings.ceilingMm} мм</span>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={exportSvg}>SVG</button>
        <button className="btn" onClick={onClose}>Закрыть</button>
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${VW} ${VH}`} style={{ position: 'absolute', inset: '48px 0 0 0', width: '100%', height: 'calc(100% - 48px)', cursor: 'grab', touchAction: 'none' }}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, yaw, pitch }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => { if (!drag.current) return; setYaw(drag.current.yaw + (e.clientX - drag.current.x) * 0.35); setPitch(clamp(drag.current.pitch + (e.clientY - drag.current.y) * 0.25, 12, 88)); }}
        onPointerUp={() => { drag.current = null; }}
        onWheel={(e) => setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.4, 3))}>
        <rect x={0} y={0} width={VW} height={VH} fill="#12161c" />
        {scene.map((f, i) => <g key={i}>{f.el}</g>)}
      </svg>
      <div style={panel}>
        <div style={ctl}><span>Поворот: {Math.round(yaw)}°</span><input type="range" min={-180} max={180} value={yaw} onChange={(e) => setYaw(Number(e.target.value))} /></div>
        <div style={ctl}><span>Наклон: {Math.round(pitch)}°</span><input type="range" min={12} max={88} value={pitch} onChange={(e) => setPitch(Number(e.target.value))} /></div>
        <div style={ctl}><span>Масштаб: {zoom.toFixed(2)}×</span><input type="range" min={0.4} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></div>
        <div style={ctl}><span>Прозрачность стен: {wallOp.toFixed(2)}</span><input type="range" min={0.15} max={1} step={0.01} value={wallOp} onChange={(e) => setWallOp(Number(e.target.value))} /></div>
        <div style={ctl}><span>Свет: {light}°</span><input type="range" min={0} max={360} step={5} value={light} onChange={(e) => setLight(Number(e.target.value))} /></div>
        <label style={{ display: 'flex', gap: 6, fontSize: 12, color: '#aeb9c6' }}><input type="checkbox" checked={cables} onChange={(e) => setCables(e.target.checked)} />Кабели и опуски</label>
        <label style={{ display: 'flex', gap: 6, fontSize: 12, color: '#aeb9c6' }}><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />Подписи точек</label>
        <label style={{ display: 'flex', gap: 6, fontSize: 12, color: '#aeb9c6' }}><input type="checkbox" checked={floor} onChange={(e) => setFloor(e.target.checked)} />Пол комнат</label>
        <label style={{ display: 'flex', gap: 6, fontSize: 12, color: '#aeb9c6' }}><input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} />Рентген-стены</label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="btn mini" onClick={() => { setYaw(35); setPitch(32); }}>СВ</button>
          <button className="btn mini" onClick={() => { setYaw(-35); setPitch(32); }}>СЗ</button>
          <button className="btn mini" onClick={() => { setYaw(145); setPitch(32); }}>ЮВ</button>
          <button className="btn mini" onClick={() => { setYaw(90); setPitch(88); }}>Топ</button>
          <button className="btn mini" onClick={() => { setYaw(35); setPitch(32); setZoom(1); setWallOp(0.92); setLight(210); setCables(true); setLabels(true); setFloor(true); setGhost(false); }}>Сброс</button>
        </div>
      </div>
    </div>
  );
}
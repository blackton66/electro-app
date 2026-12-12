import { useEffect, useMemo, useRef, useState } from 'react';
import type { PanelConfig, PanelDevice, PanelDeviceKind, PanelRail, PlanData } from '../model/types';
import { BREAKER_OPTIONS, BUILD, circuitColor, circuitInfo } from '../model/constants';
import { newId } from '../model/helpers';
import { calcAll } from '../calc/electric';
import { allDevices, autoPanel, deviceRating, displayName, iconOf, makeDevice, PANEL_ICONS, PANEL_KIND_INFO, packRails, panelKindInfo, panelSpec } from '../calc/panel';
import { useAppStore } from '../state/store';

const PXM = 2.6;
const FRONT_H = 60;
const STRIP_FRONT = 45;
const RCDS = [16, 25, 40, 63, 80];
const MAS = [10, 30, 100, 300];
const PAPERS = [
  { id: 'a4', label: 'A4 · 297×210', w: 297, h: 210 },
  { id: 'a3', label: 'A3 · 420×297', w: 420, h: 297 },
  { id: 'sra3', label: 'SRA3 · 450×320', w: 450, h: 320 },
];
const PHOTOS_KEY = 'electrocalc.panel.photos.v1';
const IMAGE_KEYS: { key: string; label: string }[] = [
  { key: 'mcb1', label: 'Автомат 1P' },
  { key: 'mcb2', label: 'Автомат 2P / ввод' },
  { key: 'rcd2', label: 'УЗО 2P' },
  { key: 'rcbo2', label: 'Дифавтомат' },
  { key: 'spd2', label: 'УЗИП' },
  { key: 'relay2', label: 'Реле напряжения' },
  { key: 'meter4', label: 'Счётчик' },
  { key: 'terminal2', label: 'Клеммы / слаботочка' },
];
const photoKeyOf = (d: PanelDevice): string => {
  if (d.kind === 'rcd') return 'rcd2';
  if (d.kind === 'diff') return 'rcbo2';
  if (d.kind === 'spd') return 'spd2';
  if (d.kind === 'relay') return 'relay2';
  if (d.kind === 'meter') return 'meter4';
  if (d.kind === 'terminal') return 'terminal2';
  if (d.kind === 'main' || d.poles > 1 || d.modules > 1) return 'mcb2';
  return 'mcb1';
};
const KIND_COLOR: Record<PanelDeviceKind, string> = {
  main: '#8e44ad', breaker: '#c2622c', rcd: '#2980b9', diff: '#16a085', spd: '#d35400',
  relay: '#c0392b', meter: '#2c3e50', terminal: '#7f8c8d', space: '#b9c2cc',
};
const ampColor = (a: number) => (a <= 10 ? '#2e9e4f' : a <= 16 ? '#f2a900' : a <= 25 ? '#e2711d' : a <= 32 ? '#c2418f' : '#d64541');
const ampText = (a: number) => (a <= 16 && a > 10 ? '#1b2430' : '#ffffff');
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const wrap2 = (s: string, max: number): string[] => {
  if (s.length <= max) return [s];
  const words = s.split(' ');
  let l1 = '', l2 = '';
  for (const w of words) {
    if ((l1 + ' ' + w).trim().length <= max) l1 = (l1 + ' ' + w).trim();
    else l2 = (l2 + ' ' + w).trim();
  }
  return [l1, l2].filter(Boolean).slice(0, 2);
};
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
const saveFile = (name: string, text: string, mime: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};
const loadPhotos = (): Record<string, string> => {
  try { const r = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}') as Record<string, string>; return r && typeof r === 'object' ? r : {}; } catch { return {}; }
};

const CSS = `
.pb-print-h { font-size: 15px; font-weight: 700; border-bottom: 2px solid #c2622c; padding-bottom: 4px; margin-bottom: 10px; }
.pb-board { display: flex; flex-direction: column; gap: 16px; }
.pb-rail { background: linear-gradient(180deg,#eceae4,#e2dfd6); border: 1px solid #c6bda9; border-radius: 10px; padding: 10px 12px 14px; }
.pb-rail-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
.pb-rail-name { width: 150px; padding: 3px 6px; font-size: 12px; font-weight: 700; }
.pb-rail-cap { font-size: 12px; color: #55636f; }
.pb-rail-cap.over { color: #c0392b; font-weight: 700; }
.pb-scale { display: flex; margin: 0 0 3px 8px; }
.pb-scale span { font-size: 9px; color: #8a94a0; text-align: center; border-left: 1px solid #cfc8ba; }
.pb-devices { display: flex; gap: 0; background: #f7f4ec; border: 1px dashed #c6bda9; border-radius: 6px; padding: 10px 8px; min-height: 170px; align-items: flex-start; flex-wrap: nowrap; overflow-x: auto; }
.pb-dev { flex: 0 0 auto; margin: 0; cursor: grab; display: flex; flex-direction: column; align-items: center; gap: 3px; user-select: none; border-radius: 4px; }
.pb-dev.pb-sel { outline: 2px solid #c2622c; outline-offset: 2px; }
.pb-dev-tag { font-size: 10px; font-weight: 800; padding: 0 5px; border-radius: 3px; background: #ffd200; color: #1b2430; border: 1px solid #caa500; }
.pb-free { flex: 0 0 auto; display: grid; place-items: center; border: 1.5px dashed #b9c2cc; border-radius: 5px; color: #8a94a0; font-size: 11px; background: repeating-linear-gradient(45deg, #f7f4ec 0 8px, #efe9dd 8px 16px); align-self: stretch; }
.pb-strips { display: flex; flex-direction: column; gap: 6mm; align-items: flex-start; }
.pb-strip-label { font-size: 10px; color: #55636f; margin-bottom: 1mm; }
.pb-strip svg { cursor: pointer; }
.pb-side-h { font-size: 11px; color: #c2622c; text-transform: uppercase; letter-spacing: .7px; font-weight: 700; margin: 10px 0 6px; }
.pb-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
.pb-photo-thumb { width: 44px; height: 60px; object-fit: contain; border: 1px solid #d9d2c4; border-radius: 4px; background: #fff; }
.props input[type=checkbox] { width: 16px; margin: 0; }
.props label.check { flex-direction: row; align-items: center; gap: 7px; }
.pb-page { background: #fff; border: 1px solid #d5dde6; box-shadow: 0 8px 30px rgba(20,26,33,.18); margin: 0 auto 18px; padding: 10mm; position: relative; }
.pb-page-h { font-size: 15px; font-weight: 700; border-bottom: 2px solid #c2622c; padding-bottom: 4px; margin-bottom: 6px; }
.pb-page-sub { font-size: 11px; color: #55636f; margin-bottom: 8px; }
.pb-frame { border: 1px solid #b9c6d2; padding: 4mm; background: #fff; display: flex; justify-content: center; }
.pb-stamp { display: flex; margin-top: 6mm; border: 1.5px solid #1b2430; font-size: 10px; color: #1b2430; }
.pb-stamp > div { padding: 2mm 3mm; border-right: 1px solid #1b2430; flex: 1; }
.pb-stamp > div:last-child { border-right: none; }
.pb-stamp b { display: block; font-size: 11px; }
.pb-only-print { display: none; }
.pb-cut { position: relative; }
.pb-cut::before, .pb-cut::after { content: ''; position: absolute; top: -2mm; width: 0; height: 2mm; border-left: 1px dashed #8a94a0; }
.pb-cut::before { left: 0; } .pb-cut::after { right: 0; }
@media print {
  body * { visibility: hidden !important; }
  .pb-print, .pb-print * { visibility: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .pb-print { position: absolute !important; left: 0; top: 0; width: 100%; background: #fff; }
  .pb-no-print { display: none !important; }
  .pb-only-screen { display: none !important; }
  .pb-only-print { display: block; }
  .pb-zoom { zoom: 1 !important; }
  .pb-page { box-shadow: none; border: none; margin: 0; padding: 10mm; width: auto !important; min-height: 0 !important; page-break-after: always; break-after: page; }
  .pb-page:last-child { page-break-after: auto; break-after: auto; }
  .pb-frame { border: 1px solid #999; }
  .pb-strip { break-inside: avoid; }
}
`;

function IconG({ id, cx, cy, s }: { id: string; cx: number; cy: number; s: number }) {
  const r = s / 2;
  const st = { fill: 'none', stroke: '#1b2430', strokeWidth: s * 0.07, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const x = cx - r, y = cy - r;
  switch (id) {
    case 'power': return (<g {...st}><circle cx={cx} cy={cy} r={r * 0.8} /><line x1={cx} y1={cy - r * 0.9} x2={cx} y2={cy - r * 0.1} /></g>);
    case 'socket': return (<g {...st}><circle cx={cx} cy={cy} r={r * 0.85} /><circle cx={cx - r * 0.3} cy={cy} r={s * 0.06} fill="#1b2430" /><circle cx={cx + r * 0.3} cy={cy} r={s * 0.06} fill="#1b2430" /></g>);
    case 'light': return (<g {...st}><circle cx={cx} cy={cy - r * 0.15} r={r * 0.6} /><line x1={cx - r * 0.3} y1={cy + r * 0.55} x2={cx + r * 0.3} y2={cy + r * 0.55} /><line x1={cx - r * 0.2} y1={cy + r * 0.8} x2={cx + r * 0.2} y2={cy + r * 0.8} /></g>);
    case 'stove': return (<g {...st}><rect x={x} y={y} width={s} height={s} rx={s * 0.1} /><circle cx={cx - r * 0.4} cy={cy - r * 0.4} r={r * 0.28} /><circle cx={cx + r * 0.4} cy={cy - r * 0.4} r={r * 0.28} /><circle cx={cx - r * 0.4} cy={cy + r * 0.4} r={r * 0.28} /><circle cx={cx + r * 0.4} cy={cy + r * 0.4} r={r * 0.28} /></g>);
    case 'oven': return (<g {...st}><rect x={x} y={y} width={s} height={s} rx={s * 0.1} /><line x1={x} y1={y + s * 0.28} x2={x + s} y2={y + s * 0.28} /><rect x={cx - r * 0.5} y={cy} width={s * 0.5} height={s * 0.32} /></g>);
    case 'washer': case 'dish': return (<g {...st}><rect x={x} y={y} width={s} height={s} rx={s * 0.1} /><circle cx={cx} cy={cy + r * 0.15} r={r * 0.55} /><circle cx={cx + r * 0.55} cy={y + s * 0.16} r={s * 0.05} fill="#1b2430" /></g>);
    case 'fridge': return (<g {...st}><rect x={cx - r * 0.6} y={y} width={s * 0.6} height={s} rx={s * 0.08} /><line x1={cx - r * 0.6} y1={cy - r * 0.2} x2={cx + r * 0.6} y2={cy - r * 0.2} /><line x1={cx + r * 0.35} y1={cy - r * 0.6} x2={cx + r * 0.35} y2={cy - r * 0.35} /></g>);
    case 'ac': return (<g {...st}><rect x={x} y={y + s * 0.15} width={s} height={s * 0.4} rx={s * 0.08} /><line x1={cx - r * 0.5} y1={cy + r * 0.5} x2={cx - r * 0.5} y2={cy + r * 0.85} /><line x1={cx} y1={cy + r * 0.5} x2={cx} y2={cy + r * 0.9} /><line x1={cx + r * 0.5} y1={cy + r * 0.5} x2={cx + r * 0.5} y2={cy + r * 0.85} /></g>);
    case 'boiler': return (<g {...st}><rect x={cx - r * 0.55} y={y} width={s * 0.55} height={s} rx={s * 0.2} /><line x1={cx} y1={cy + r * 0.2} x2={cx} y2={cy + r * 0.6} /></g>);
    case 'floor': return (<g {...st}><line x1={x} y1={y + s * 0.8} x2={x + s} y2={y + s * 0.8} /><path d={`M${x + s * 0.2} ${y + s * 0.55} q${s * 0.1} ${-s * 0.2} ${s * 0.2} 0 q${s * 0.1} ${s * 0.2} ${s * 0.2} 0 q${s * 0.1} ${-s * 0.2} ${s * 0.2} 0`} /></g>);
    case 'pump': return (<g {...st}><circle cx={cx} cy={cy} r={r * 0.7} /><path d={`M${cx} ${cy - r * 0.7} L${cx + r * 0.5} ${cy} L${cx} ${cy + r * 0.7}`} /></g>);
    case 'fan': return (<g {...st}><circle cx={cx} cy={cy} r={s * 0.1} fill="#1b2430" /><path d={`M${cx} ${cy} q${-r * 0.7} ${-r * 0.5} ${-r * 0.2} ${-r * 0.85}`} /><path d={`M${cx} ${cy} q${r * 0.85} ${-r * 0.2} ${r * 0.85} ${r * 0.35}`} /><path d={`M${cx} ${cy} q${-r * 0.2} ${r * 0.85} ${-r * 0.65} ${r * 0.55}`} /></g>);
    case 'micro': return (<g {...st}><rect x={x} y={y + s * 0.15} width={s} height={s * 0.7} rx={s * 0.08} /><rect x={x + s * 0.1} y={y + s * 0.28} width={s * 0.5} height={s * 0.44} /><circle cx={x + s * 0.8} cy={cy} r={s * 0.07} fill="#1b2430" /></g>);
    case 'tv': return (<g {...st}><rect x={x} y={y + s * 0.1} width={s} height={s * 0.62} rx={s * 0.06} /><line x1={cx - r * 0.4} y1={y + s * 0.9} x2={cx + r * 0.4} y2={y + s * 0.9} /></g>);
    case 'bell': return (<g {...st}><path d={`M${cx - r * 0.6} ${cy + r * 0.4} q0 ${-r * 0.9} ${r * 0.6} ${-r * 0.9} q${r * 0.6} 0 ${r * 0.6} ${r * 0.9} z`} /><line x1={cx - r * 0.75} y1={cy + r * 0.4} x2={cx + r * 0.75} y2={cy + r * 0.4} /></g>);
    case 'shield': return (<g {...st}><path d={`M${cx} ${y} L${x + s} ${y + s * 0.25} L${x + s} ${cy} q0 ${r * 0.7} ${-r} ${r} q${-r} ${-r * 0.3} ${-r} ${-r} L${x} ${y + s * 0.25} z`} /><line x1={cx} y1={cy - r * 0.3} x2={cx} y2={cy + r * 0.3} /></g>);
    case 'bolt': return (<g {...st}><path d={`M${cx + r * 0.2} ${y} L${cx - r * 0.4} ${cy + r * 0.1} L${cx} ${cy + r * 0.1} L${cx - r * 0.2} ${y + s} L${cx + r * 0.4} ${cy - r * 0.1} L${cx} ${cy - r * 0.1} z`} /></g>);
    case 'gauge': return (<g {...st}><circle cx={cx} cy={cy} r={r * 0.8} /><line x1={cx} y1={cy} x2={cx + r * 0.4} y2={cy - r * 0.4} /></g>);
    case 'meter': return (<g {...st}><rect x={x} y={y} width={s} height={s} rx={s * 0.1} /><rect x={cx - r * 0.55} y={cy - r * 0.35} width={s * 0.55} height={s * 0.28} /></g>);
    default: return null;
  }
}

function FrontG({ d, w, h, photo }: { d: PanelDevice; w: number; h: number; photo?: string }) {
  const kind = d.kind;
  if (kind === 'space') {
    return (<g><rect x={0.3} y={0.3} width={w - 0.6} height={h - 0.6} fill="none" stroke="#b9c2cc" strokeWidth={0.3} strokeDasharray="1.2 1" rx={0.8} /><text x={w / 2} y={h / 2} fontSize={2.2} fill="#8a94a0" textAnchor="middle">резерв</text></g>);
  }
  if (photo) {
    return (<g><rect x={0} y={0} width={w} height={h} fill="#fff" stroke="#c9c2b4" strokeWidth={0.2} rx={0.6} /><image href={photo} x={0.5} y={0.5} width={w - 1} height={h - 1} preserveAspectRatio="xMidYMid meet" /></g>);
  }
  const isRcd = kind === 'rcd' || kind === 'diff';
  const model = kind === 'main' || kind === 'breaker' ? 'City9 Set MCB' : kind === 'diff' ? 'City9 Set RCBO' : kind === 'rcd' ? 'City9 Set RCCB' : kind === 'spd' ? 'City9 Set SPD' : kind === 'relay' ? 'City9 U-Relay' : kind === 'meter' ? 'City9 Meter' : 'City9';
  const rating = kind === 'rcd' ? `${d.amps}A` : kind === 'main' || kind === 'breaker' || kind === 'diff' ? `C${d.amps}` : '';
  const multi = d.poles > 1 || kind === 'main' || isRcd;
  const faceTop = h * 0.10, faceBot = h * 0.60;
  const winY = h * 0.63, winH = h * 0.24;
  const winW = multi ? Math.min(w - 4, w * 0.66) : Math.min(w * 0.42, 5.6);
  const winX = (w - winW) / 2;
  const leverW = multi ? winW - (isRcd ? 5.5 : 2.5) : 3.0;
  const leverH = winH * 0.74;
  const leverX = w / 2 - leverW / 2 - (isRcd ? winW * 0.15 : 0);
  const leverY = winY + (winH - leverH) / 2;
  const screw = (cx: number, cy: number, k: string) => (
    <g key={k}><circle cx={cx} cy={cy} r={1.5} fill="#b9bab5" stroke="#8a8b86" strokeWidth={0.2} /><line x1={cx - 1} y1={cy} x2={cx + 1} y2={cy} stroke="#6a6e75" strokeWidth={0.3} /></g>
  );
  let ty = faceTop + 3;
  const brandY = ty; ty += 2.2;
  const elecY = ty; ty += 2.6;
  const modelY = ty; ty += 2.8;
  const ratingY = ty; ty += 2.4;
  const maY = ty;
  return (
    <g>
      <rect x={0} y={0} width={w} height={h} fill="url(#pb-body)" stroke="#9a9b96" strokeWidth={0.3} rx={0.7} />
      <rect x={0.5} y={0.4} width={w - 1} height={h * 0.07} fill="#c9cac5" />
      <rect x={0.5} y={h - h * 0.07 - 0.4} width={w - 1} height={h * 0.07} fill="#c9cac5" />
      {screw(w * 0.3, h * 0.035, 't1')}{screw(w * 0.7, h * 0.035, 't2')}
      {screw(w * 0.3, h - h * 0.035, 'b1')}{screw(w * 0.7, h - h * 0.035, 'b2')}
      <rect x={1} y={faceTop} width={w - 2} height={faceBot - faceTop} fill="url(#pb-face)" stroke="#cfcfc9" strokeWidth={0.2} rx={0.4} />
      <text x={1.7} y={brandY} fontSize={2.4} fontWeight={700} fill="#009530" fontFamily="Arial, sans-serif">Système</text>
      <text x={1.7} y={elecY} fontSize={1.4} fill="#009530">electric</text>
      <text x={1.7} y={modelY} fontSize={1.6} fill="#3a3d42">{model}</text>
      {rating && <text x={1.7} y={ratingY} fontSize={2.2} fontWeight={700} fill="#1b2430">{rating}</text>}
      {isRcd && <text x={1.7} y={maY} fontSize={1.5} fill="#3a3d42">{d.ma}mA</text>}
      <text x={1.7} y={faceBot - 1.2} fontSize={1.1} fill="#6a6e75">230/400V~ 6000</text>
      {[0, 1, 2].map((i) => (<line key={'v' + i} x1={1.4} y1={faceBot - 4 - i * 1.2} x2={3.4} y2={faceBot - 4 - i * 1.2} stroke="#c9c2b4" strokeWidth={0.3} />))}
      <rect x={winX - 0.6} y={winY - 0.6} width={winW + 1.2} height={winH + 1.2} fill="#a9aaa5" rx={0.8} />
      <rect x={winX} y={winY} width={winW} height={winH} fill="url(#pb-win)" stroke="#8a8b86" strokeWidth={0.2} rx={0.6} />
      <rect x={leverX} y={leverY} width={leverW} height={leverH} fill="url(#pb-lever)" stroke="#26282c" strokeWidth={0.25} rx={1} />
      <rect x={leverX + 0.5} y={leverY + 0.5} width={Math.max(0.5, leverW - 1)} height={1.1} fill="#9aa0a8" opacity={0.8} rx={0.5} />
      {[0.35, 0.55].map((f, i) => (<line key={'g' + i} x1={leverX + 0.7} y1={leverY + leverH * f} x2={leverX + leverW - 0.7} y2={leverY + leverH * f} stroke="#26282c" strokeWidth={0.25} />))}
      <rect x={leverX + 0.5} y={leverY + leverH - 1.4} width={Math.max(0.5, leverW - 1)} height={0.9} fill="#1d1f23" opacity={0.6} rx={0.4} />
      {isRcd && (<g><circle cx={winX + winW - 2.3} cy={winY + winH / 2} r={1.6} fill="#e8e8e4" stroke="#8a8b86" strokeWidth={0.25} /><text x={winX + winW - 2.3} y={winY + winH / 2 + 0.55} fontSize={1.5} fill="#3a3d42" textAnchor="middle">T</text></g>)}
      {kind === 'spd' && <rect x={winX + winW - 3} y={winY + 1} width={2} height={3} fill="#3f8f3f" stroke="#2c6b2c" strokeWidth={0.2} />}
      {(kind === 'relay' || kind === 'meter') && <text x={w / 2} y={winY - 1.2} fontSize={1.6} fill="#3a3d42" textAnchor="middle">{kind === 'meter' ? 'kWh' : 'U>'}</text>}
      {kind === 'terminal' && Array.from({ length: Math.max(2, Math.round(w / 3)) }, (_, i) => (<rect key={i} x={2 + i * 3} y={winY + 1} width={2} height={2.4} fill="#9a9b96" stroke="#6a6e75" strokeWidth={0.15} />))}
    </g>
  );
}

export default function PanelBoard({ data, onBack }: { data: PlanData; onBack: () => void }) {
  const updateCurrent = useAppStore((s) => s.updateCurrent);
  const current = useAppStore((s) => s.current);
  const [tab, setTab] = useState<'board' | 'scheme' | 'labels'>('board');
  const [selId, setSelId] = useState<string | null>(null);
  const [addKind, setAddKind] = useState<PanelDeviceKind>('breaker');
  const [zoom, setZoom] = useState(1);
  const [paperId, setPaperId] = useState('a4');
  const [moduleW, setModuleW] = useState(17.5);
  const [showFronts, setShowFronts] = useState(true);
  const [showTags, setShowTags] = useState(true);
  const [showAmps, setShowAmps] = useState(true);
  const [showIcons, setShowIcons] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const [nameFont, setNameFont] = useState(2.4);
  const [photos, setPhotos] = useState<Record<string, string>>(loadPhotos);
  const [loaded, setLoaded] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [photoKey, setPhotoKey] = useState('mcb1');
  const [photoUrl, setPhotoUrl] = useState('');
  const dragId = useRef<string | null>(null);
  const photoFileRef = useRef<HTMLInputElement>(null);

  const calcs = useMemo(() => calcAll(data), [data]);
  const panel = data.panel ?? null;

  useEffect(() => {
    if (!data.panel) updateCurrent((p) => ({ ...p, data: { ...p.data, panel: autoPanel(p.data, calcAll(p.data)) } }));
  }, [data.panel, updateCurrent]);

  useEffect(() => {
    let alive = true;
    Object.entries(photos).forEach(([k, url]) => {
      if (!url) return;
      const img = new Image();
      img.onload = () => { if (alive) setLoaded((s) => new Set(s).add(k)); };
      img.onerror = () => { if (alive) setFailed((s) => new Set(s).add(k)); };
      img.src = url;
    });
    return () => { alive = false; };
  }, [photos]);

  const spec = useMemo(() => (panel ? panelSpec(data, calcs, panel) : null), [data, calcs, panel]);
  const flat = useMemo(() => (panel ? allDevices(panel) : []), [panel]);
  const sel = selId ? flat.find((d) => d.id === selId) ?? null : null;
  const paper = PAPERS.find((p) => p.id === paperId) ?? PAPERS[0];

  if (!panel || !spec) return null;

  const setPhoto = (k: string, url: string) => {
    setPhotos((p) => {
      const n = { ...p };
      if (url) n[k] = url; else delete n[k];
      try { localStorage.setItem(PHOTOS_KEY, JSON.stringify(n)); } catch { /* quota */ }
      return n;
    });
    setLoaded((s) => { const n = new Set(s); n.delete(k); return n; });
    setFailed((s) => { const n = new Set(s); n.delete(k); return n; });
  };
  const photoFor = (d: PanelDevice): string | undefined => {
    const k = photoKeyOf(d);
    return loaded.has(k) ? photos[k] : undefined;
  };
  const onPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setPhoto(photoKey, String(r.result));
    r.readAsDataURL(f);
    e.target.value = '';
  };

  const setPanel = (patch: Partial<PanelConfig>) => updateCurrent((p) => ({
    ...p, data: { ...p.data, panel: { ...(p.data.panel ?? autoPanel(p.data, calcAll(p.data))), ...patch, updatedAt: Date.now() } },
  }));
  const setRails = (rails: PanelRail[]) => setPanel({ rails });
  const patchDevice = (id: string, patch: Partial<PanelDevice>) =>
    setRails(panel.rails.map((r) => ({ ...r, devices: r.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) })));
  const removeDevice = (id: string) => {
    setRails(panel.rails.map((r) => ({ ...r, devices: r.devices.filter((d) => d.id !== id).map((d) => (d.groupId === id ? { ...d, groupId: '' } : d)) })));
    if (selId === id) setSelId(null);
  };
  const moveDevice = (id: string, dir: -1 | 1) => setRails(panel.rails.map((r) => {
    const i = r.devices.findIndex((d) => d.id === id);
    if (i < 0) return r;
    const j = i + dir;
    if (j < 0 || j >= r.devices.length) return r;
    const ds = [...r.devices];
    [ds[i], ds[j]] = [ds[j], ds[i]];
    return { ...r, devices: ds };
  }));
  const moveToRail = (id: string, railId: string) => {
    const d = flat.find((x) => x.id === id);
    if (!d) return;
    setRails(panel.rails.map((r) => ({ ...r, devices: r.id === railId ? [...r.devices.filter((x) => x.id !== id), d] : r.devices.filter((x) => x.id !== id) })));
  };
  const dropBefore = (targetId: string, railId: string) => {
    const id = dragId.current; dragId.current = null;
    if (!id || id === targetId) return;
    const d = flat.find((x) => x.id === id);
    if (!d) return;
    setRails(panel.rails.map((r) => {
      const without = r.devices.filter((x) => x.id !== id);
      if (r.id !== railId) return { ...r, devices: without };
      const i = without.findIndex((x) => x.id === targetId);
      const ds = [...without];
      ds.splice(i < 0 ? ds.length : i, 0, d);
      return { ...r, devices: ds };
    }));
  };
  const dropToEnd = (railId: string) => {
    const id = dragId.current; dragId.current = null;
    if (!id) return;
    const d = flat.find((x) => x.id === id);
    if (!d) return;
    setRails(panel.rails.map((r) => (r.id === railId
      ? { ...r, devices: [...r.devices.filter((x) => x.id !== id), d] }
      : { ...r, devices: r.devices.filter((x) => x.id !== id) })));
  };
  const moveRail = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= panel.rails.length) return;
    const rs = [...panel.rails];
    [rs[i], rs[j]] = [rs[j], rs[i]];
    setRails(rs);
  };
  const addRail = () => setRails([...panel.rails, { id: newId(), name: `Рейка ${panel.rails.length + 1}`, devices: [] }]);
  const removeRail = (id: string) => {
    const r = panel.rails.find((x) => x.id === id);
    if (!r) return;
    if (r.devices.length && !confirm(`Удалить «${r.name}» вместе с устройствами (${r.devices.length} шт)?`)) return;
    setRails(panel.rails.filter((x) => x.id !== id));
  };
  const nextTag = (kind: PanelDeviceKind): string => {
    const pref = kind === 'main' ? 'VA' : kind === 'breaker' ? 'QF' : kind === 'rcd' ? 'WD' : kind === 'diff' ? 'AD' : kind === 'spd' ? 'SP' : kind === 'relay' ? 'RN' : kind === 'meter' ? 'SC' : 'SL';
    const used = new Set(flat.map((d) => d.tag));
    let i = 1;
    while (used.has(`${pref}${i}`)) i++;
    return `${pref}${i}`;
  };
  const addDevice = (railId: string) => {
    const d = makeDevice(addKind, addKind === 'space' ? { name: 'Резерв' } : { tag: nextTag(addKind) });
    setRails(panel.rails.map((r) => (r.id === railId ? { ...r, devices: [...r.devices, d] } : r)));
    setSelId(d.id);
  };
  const rebuild = () => {
    if (!confirm('Пересобрать щит из линий? Ручная расстановка и добавленные устройства будут заменены.')) return;
    updateCurrent((p) => ({ ...p, data: { ...p.data, panel: autoPanel(p.data, calcAll(p.data)) } }));
    setSelId(null);
  };
  const linkCircuit = (d: PanelDevice, cid: string) => {
    const c = calcs.find((x) => x.circuit.id === cid);
    if (!c) { patchDevice(d.id, { circuitId: cid }); return; }
    const patch: Partial<PanelDevice> = { circuitId: cid, name: c.circuit.name, note: c.cable };
    if (d.kind === 'breaker' || d.kind === 'diff') patch.amps = c.breaker || d.amps;
    if (d.kind === 'diff') patch.ma = c.rcdMa || 30;
    patchDevice(d.id, patch);
  };
  const setMainAmps = (d: PanelDevice, a: number) => {
    patchDevice(d.id, { amps: a });
    setPanel({ mainA: a, mainManual: true });
  };
  const exportCsv = () => saveFile('panel.csv', csv([
    ['Обозначение', 'Устройство', 'Номинал', 'Модули', 'Рейка', 'Кабель/примечание', 'Вт', 'А'],
    ...spec.rows.map((r) => [r.device.tag, r.device.name, deviceRating(r.device), r.device.modules, r.rail, r.cable || r.device.note, r.watts, r.amps.toFixed(1)]),
    ['Итого', '', '', spec.totalModules, `Корпус ≥ ${spec.enclosure} мод.`, `N: ${spec.nCount}`, `PE: ${spec.peCount}`, ''],
  ]), 'text/csv;charset=utf-8');

  const ciOf = (cid: string) => data.circuits.findIndex((c) => c.id === cid);
  const devColor = (d: PanelDevice) => (d.circuitId && ciOf(d.circuitId) >= 0 ? circuitColor(ciOf(d.circuitId)) : KIND_COLOR[d.kind]);
  const groups = flat.filter((d) => d.kind === 'rcd' || d.kind === 'diff');
  const mainDev = flat.find((d) => d.kind === 'main');
  const selCalc = sel?.circuitId ? calcs.find((c) => c.circuit.id === sel.circuitId) : undefined;
  const modPx = moduleW * PXM;
  const project = current?.name ?? 'Проект';
  const address = current?.address ?? '';
  const dateStr = new Date().toLocaleDateString('ru-RU');

  const Sheet = ({ title, sub, scale, no, count, children }: { title: string; sub: string; scale: string; no: number; count: number; children: React.ReactNode }) => (
    <div className="pb-page" style={{ width: `${paper.w}mm`, minHeight: `${paper.h}mm` }}>
      <div className="pb-page-h">{project} — {title}</div>
      <div className="pb-page-sub">{address ? address + ' · ' : ''}{dateStr} · {sub}</div>
      <div className="pb-frame">{children}</div>
      <div className="pb-stamp">
        <div><b>{project}</b>{address || 'объект не указан'}</div>
        <div><b>Щиток</b>{spec.totalModules} мод. · корпус ≥ {spec.enclosure}</div>
        <div><b>Масштаб</b>{scale}</div>
        <div><b>Лист</b>{no} / {count}</div>
        <div><b>ElectroCalc</b>{BUILD}</div>
      </div>
    </div>
  );

  const boardDevice = (d: PanelDevice, railId: string) => {
    const w = d.modules * moduleW;
    return (
      <div key={d.id} className={selId === d.id ? 'pb-dev pb-sel' : 'pb-dev'} style={{ width: d.modules * modPx }}
        draggable
        onDragStart={(e) => { dragId.current = d.id; e.dataTransfer.setData('text/plain', d.id); e.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropBefore(d.id, railId); }}
        onClick={() => setSelId(d.id)} title={`${d.tag} ${displayName(d)} · ${deviceRating(d)}`}>
        <svg viewBox={`0 0 ${w} ${FRONT_H}`} width={d.modules * modPx} height={FRONT_H * PXM} style={{ display: 'block' }}>
          <FrontG d={d} w={w} h={FRONT_H} photo={photoFor(d)} />
        </svg>
        {d.kind !== 'space' && <span className="pb-dev-tag" style={{ borderColor: devColor(d) }}>{d.tag || '—'}</span>}
      </div>
    );
  };

  const board = (
    <div className="pb-board pb-only-screen">
      {panel.rails.map((r, ri) => {
        const used = r.devices.reduce((s, d) => s + d.modules, 0);
        const free = Math.max(0, panel.rowModules - used);
        return (
          <div key={r.id} className="pb-rail" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); dropToEnd(r.id); }}>
            <div className="pb-rail-head pb-no-print">
              <input className="pb-rail-name" value={r.name} onChange={(e) => setRails(panel.rails.map((q) => (q.id === r.id ? { ...q, name: e.target.value } : q)))} />
              <span className={used > panel.rowModules ? 'pb-rail-cap over' : 'pb-rail-cap'}>{used}/{panel.rowModules} мод.</span>
              <button className="btn mini" onClick={() => addDevice(r.id)}>+ устройство</button>
              <button className="btn mini" onClick={() => moveRail(ri, -1)} disabled={ri === 0}>↑</button>
              <button className="btn mini" onClick={() => moveRail(ri, 1)} disabled={ri === panel.rails.length - 1}>↓</button>
              <button className="btn mini danger" onClick={() => removeRail(r.id)}>✕</button>
            </div>
            <div className="pb-scale">{Array.from({ length: panel.rowModules }, (_, i) => <span key={i} style={{ width: modPx }}>{i + 1}</span>)}</div>
            <div className="pb-devices" style={{ width: panel.rowModules * modPx + 16 }}>
              {r.devices.map((d) => boardDevice(d, r.id))}
              {free > 0 && <div className="pb-free" style={{ width: free * modPx }}>резерв {free} мод.</div>}
            </div>
          </div>
        );
      })}
    </div>
  );

  const elevation = () => {
    const margin = 12, rowBlock = FRONT_H + 18;
    const panelW = panel.rowModules * moduleW + margin * 2;
    const panelH = panel.rails.length * rowBlock + margin * 2;
    const availW = paper.w - 28, availH = paper.h - 70;
    const scale = Math.min(1, availW / panelW, availH / panelH);
    const den = Math.max(1, Math.round(1 / scale));
    return { scale, den, node: (
      <svg viewBox={`0 0 ${panelW} ${panelH}`} width={`${panelW * scale}mm`} height={`${panelH * scale}mm`} style={{ display: 'block' }}>
        <rect x={0} y={0} width={panelW} height={panelH} fill="#f4f2ec" stroke="#1b2430" strokeWidth={0.8} rx={2} />
        <rect x={3} y={3} width={panelW - 6} height={panelH - 6} fill="none" stroke="#8a94a0" strokeWidth={0.3} rx={1.5} />
        {[[4, 4], [panelW - 4, 4], [4, panelH - 4], [panelW - 4, panelH - 4]].map(([cx, cy], i) => (<circle key={i} cx={cx} cy={cy} r={1.4} fill="#c9c2b4" stroke="#6a6e75" strokeWidth={0.3} />))}
        {panel.rails.map((r, ri) => {
          const rowTop = margin + ri * rowBlock + 8;
          let x = margin;
          return (
            <g key={r.id}>
              <text x={margin} y={rowTop - 2.5} fontSize={3} fontWeight={700} fill="#33404d">{r.name}</text>
              <rect x={margin - 2} y={rowTop + FRONT_H * 0.42} width={panel.rowModules * moduleW + 4} height={7} fill="#d3d4cf" stroke="#9a9b96" strokeWidth={0.3} />
              {Array.from({ length: panel.rowModules }, (_, i) => (<text key={i} x={margin + i * moduleW + moduleW / 2} y={margin - 3} fontSize={2.4} fill="#8a94a0" textAnchor="middle">{i + 1}</text>))}
              {r.devices.map((d) => {
                const dw = d.modules * moduleW;
                const el = (
                  <g key={d.id}>
                    <g transform={`translate(${x} ${rowTop})`}><FrontG d={d} w={dw} h={FRONT_H} photo={photoFor(d)} /></g>
                    {d.kind !== 'space' && (
                      <g>
                        <rect x={x + 0.4} y={rowTop + FRONT_H + 1.5} width={dw - 0.8} height={4} fill="#ffd200" stroke="#caa500" strokeWidth={0.2} />
                        <text x={x + dw / 2} y={rowTop + FRONT_H + 4.3} fontSize={2.4} fontWeight={700} fill="#1b2430" textAnchor="middle">{d.tag || '—'}</text>
                      </g>
                    )}
                  </g>
                );
                x += dw;
                return el;
              })}
            </g>
          );
        })}
      </svg>
    ) };
  };

  const specTable = (
    <table className="table" style={{ marginTop: 0 }}>
      <thead><tr><th>Обозн.</th><th>Устройство</th><th>Номинал</th><th>Мод.</th><th>Рейка</th><th>Кабель / примечание</th><th>Нагрузка</th></tr></thead>
      <tbody>
        {spec.rows.map((r) => (
          <tr key={r.device.id}>
            <td><b>{r.device.tag || '—'}</b></td>
            <td>{r.device.name}</td>
            <td>{deviceRating(r.device)}</td>
            <td className="num">{r.device.modules}</td>
            <td>{r.rail}</td>
            <td>{r.cable || r.device.note || '—'}</td>
            <td className="num">{r.watts ? `${r.watts} Вт · ${r.amps.toFixed(1)} А` : '—'}</td>
          </tr>
        ))}
        <tr>
          <td colSpan={3}><b>Итого</b></td>
          <td className="num"><b>{spec.totalModules}</b></td>
          <td colSpan={3}>Корпус ≥ {spec.enclosure} мод. · резерв {spec.reserve} · шина N: {spec.nCount} · шина PE: {spec.peCount}</td>
        </tr>
      </tbody>
    </table>
  );

  const scheme = () => {
    const branches: { head: PanelDevice; kids: PanelDevice[] }[] = groups.map((g) => ({ head: g, kids: flat.filter((b) => b.kind === 'breaker' && b.groupId === g.id) }));
    flat.filter((b) => b.kind === 'breaker' && (!b.groupId || !groups.some((g) => g.id === b.groupId))).forEach((b) => branches.push({ head: b, kids: [] }));
    const inline = flat.filter((d) => d.kind === 'spd' || d.kind === 'relay' || d.kind === 'meter');
    const terms = flat.filter((d) => d.kind === 'terminal');
    const X0 = 24, BW = 140, mainY = 40, mainH = 34, boxW = 120;
    const busY = mainY + mainH + 16 + inline.length * 44;
    const topY = busY + 16, headH = 34, kidH = 56, gap = 4;
    const maxKids = Math.max(1, ...branches.map((b) => b.kids.length));
    const W = Math.max(460, X0 * 2 + Math.max(1, branches.length) * BW);
    const H = topY + headH + 14 + maxKids * (kidH + gap) + 70;
    const cx = (i: number) => X0 + i * BW + BW / 2;
    const feedY = inline.length ? mainY + mainH + 8 + (inline.length - 1) * 44 + 30 : mainY + mainH;
    const calcOf = (d: PanelDevice) => calcs.find((c) => c.circuit.id === d.circuitId);
    const box = (d: PanelDevice, x: number, y: number, w: number, h: number) => (
      <g>
        <rect x={x} y={y} width={w} height={h} fill="#fff" stroke="#1b2430" strokeWidth={1.2} rx={3} />
        <rect x={x} y={y} width={4} height={h} fill={devColor(d)} rx={2} />
        <text x={x + 10} y={y + 14} fontSize={11} fontWeight={700} fill="#1b2430">{d.tag || cut(displayName(d), 14)}</text>
        <text x={x + 10} y={y + 27} fontSize={9.5} fill="#33404d">{deviceRating(d)}</text>
      </g>
    );
    const leafInfo = (d: PanelDevice, x: number, y: number) => {
      const c = calcOf(d);
      return (
        <g>
          <text x={x} y={y} fontSize={9} fill="#1b2430">{cut(displayName(d), 24)}</text>
          {c && <text x={x} y={y + 11} fontSize={8} fill="#55636f">{cut(c.cable, 22)} · {c.totalW} Вт · {c.currentA.toFixed(1)} А</text>}
        </g>
      );
    };
    return (
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ maxWidth: '100%', height: 'auto', display: 'block', margin: '0 auto', background: '#fff' }}>
        <text x={X0} y={16} fontSize={12} fontWeight={700} fill="#1b2430">Однолинейная схема · {project}</text>
        <text x={W - X0} y={16} fontSize={9} textAnchor="end" fill="#55636f">{dateStr}</text>
        <text x={cx(0) - boxW / 2} y={mainY - 6} fontSize={9} fill="#55636f">Ввод 230 В · L, N</text>
        {mainDev ? box(mainDev, cx(0) - boxW / 2, mainY, boxW, mainH) : <text x={cx(0) - boxW / 2} y={mainY + 18} fontSize={10} fill="#c0392b">Вводной автомат не задан</text>}
        {inline.map((d, i) => {
          const y = mainY + mainH + 8 + i * 44;
          return (<g key={d.id}><line x1={cx(0)} y1={y - 14} x2={cx(0)} y2={y} stroke="#1b2430" strokeWidth={1.4} />{box(d, cx(0) - boxW / 2, y, boxW, 30)}</g>);
        })}
        <line x1={cx(0)} y1={feedY} x2={cx(0)} y2={busY} stroke="#1b2430" strokeWidth={1.4} />
        {branches.length > 0 && <line x1={cx(0)} y1={busY} x2={cx(branches.length - 1)} y2={busY} stroke="#1b2430" strokeWidth={2} />}
        {branches.map((b, i) => {
          const x = cx(i);
          return (
            <g key={b.head.id}>
              <line x1={x} y1={busY} x2={x} y2={topY} stroke="#1b2430" strokeWidth={1.4} />
              {box(b.head, x - boxW / 2, topY, boxW, headH)}
              {b.kids.length === 0 && leafInfo(b.head, x - boxW / 2, topY + headH + 13)}
              {b.kids.map((k, j) => {
                const y = topY + headH + 14 + j * (kidH + gap);
                return (
                  <g key={k.id}>
                    <line x1={x} y1={y - 14} x2={x} y2={y} stroke="#1b2430" strokeWidth={1.2} />
                    {box(k, x - boxW / 2, y, boxW, 30)}
                    {leafInfo(k, x - boxW / 2, y + 42)}
                  </g>
                );
              })}
            </g>
          );
        })}
        <text x={X0} y={H - 52} fontSize={10} fontWeight={700} fill="#1f6fb2">Шина N · {spec.nCount} зажимов</text>
        <line x1={X0} y1={H - 46} x2={W - X0} y2={H - 46} stroke="#1f6fb2" strokeWidth={2.5} />
        <text x={X0} y={H - 28} fontSize={10} fontWeight={700} fill="#3f8f3f">Шина PE · {spec.peCount} зажимов</text>
        <line x1={X0} y1={H - 22} x2={W - X0} y2={H - 22} stroke="#3f8f3f" strokeWidth={2.5} />
        {terms.length > 0 && <text x={X0} y={H - 6} fontSize={9} fill="#55636f">Слаботочка: {terms.map((t) => `${t.tag} ${t.name}`).join(' · ')}</text>}
      </svg>
    );
  };

  const feedTag = (d: PanelDevice): string => {
    const g = d.groupId ? flat.find((x) => x.id === d.groupId) : undefined;
    if (g) return `${g.tag || g.name} (выход)`;
    return mainDev ? `${mainDev.tag || mainDev.name} (шина)` : 'ввод';
  };
  const connRows = flat.filter((d) => d.kind === 'breaker' || d.kind === 'diff' || d.kind === 'rcd' || d.kind === 'terminal');
  const connTable = (
    <table className="table" style={{ marginTop: 12 }}>
      <thead><tr><th>Устройство</th><th>Фаза L от</th><th>N</th><th>PE</th><th>Кабель / назначение</th></tr></thead>
      <tbody>
        {connRows.map((d) => {
          const c = calcs.find((x) => x.circuit.id === d.circuitId);
          return (
            <tr key={d.id}>
              <td><b>{d.tag || d.name}</b> · {d.name}</td>
              <td>{d.kind === 'rcd' ? (mainDev?.tag ?? 'ввод') : feedTag(d)}</td>
              <td>{d.kind === 'terminal' ? '—' : 'шина N'}</td>
              <td>{d.kind === 'rcd' || d.kind === 'terminal' ? '—' : 'шина PE'}</td>
              <td>{c ? `${c.cable} → «${c.circuit.name}»` : d.note || '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const rowFront = showFronts ? STRIP_FRONT : 0;
  const rowTag = showTags ? 4.2 : 0;
  const rowAmp = showAmps ? 4.6 : 0;
  const rowIcon = showIcons ? 7.5 : 0;
  const rowName = showNames ? 8.5 : 0;
  const stripH = rowFront + rowTag + rowAmp + rowIcon + rowName + 1;
  const maxStripW = paper.w - 28;

  const stripDev = (d: PanelDevice, x: number) => {
    const dw = d.modules * moduleW;
    const col = ampColor(d.amps);
    const nameLines = wrap2(displayName(d), Math.max(6, Math.floor(dw / (nameFont * 0.62))));
    const yTag = rowFront, yAmp = rowFront + rowTag, yIcon = rowFront + rowTag + rowAmp, yName = rowFront + rowTag + rowAmp + rowIcon;
    return (
      <g key={d.id} onClick={() => setSelId(d.id)}>
        {showFronts && <g transform={`translate(${x} 0)`}><FrontG d={d} w={dw} h={STRIP_FRONT} photo={photoFor(d)} /></g>}
        {showTags && d.kind !== 'space' && (
          <g><rect x={x + 0.4} y={yTag + 0.3} width={dw - 0.8} height={rowTag - 0.6} fill="#ffd200" stroke="#caa500" strokeWidth={0.2} /><text x={x + dw / 2} y={yTag + rowTag / 2 + 0.9} fontSize={2.4} fontWeight={700} fill="#1b2430" textAnchor="middle">{d.tag || '—'}</text></g>
        )}
        {showAmps && d.kind !== 'space' && (
          <g><rect x={x + 0.4} y={yAmp + 0.3} width={dw - 0.8} height={rowAmp - 0.6} fill={col} /><text x={x + dw / 2} y={yAmp + rowAmp / 2 + 0.9} fontSize={d.kind === 'rcd' || d.kind === 'diff' ? 1.9 : 2.4} fontWeight={700} fill={ampText(d.amps)} textAnchor="middle">{d.kind === 'rcd' || d.kind === 'diff' ? `${d.amps}A · ${d.ma}mA` : `${d.amps} A`}</text></g>
        )}
        {showIcons && <IconG id={iconOf(d)} cx={x + dw / 2} cy={yIcon + rowIcon / 2} s={rowIcon * 0.78} />}
        {showNames && nameLines.map((ln, i) => (
          <text key={i} x={x + dw / 2} y={yName + 3 + i * (nameFont + 0.6)} fontSize={nameFont} fill="#1b2430" textAnchor="middle">{ln}</text>
        ))}
        <line x1={x + dw} y1={0} x2={x + dw} y2={stripH} stroke="#c9c2b4" strokeWidth={0.15} />
      </g>
    );
  };

  const strips = () => {
    const out: { key: string; label: string; w: number; devs: PanelDevice[] }[] = [];
    panel.rails.forEach((r) => {
      let chunk: PanelDevice[] = [], cw = 0, part = 1;
      const flush = () => { if (chunk.length) { out.push({ key: `${r.id}-${part}`, label: `${r.name}${part > 1 ? ` · часть ${part}` : ''}`, w: cw, devs: chunk }); chunk = []; cw = 0; part++; } };
      for (const d of r.devices) {
        const dw = d.modules * moduleW;
        if (cw + dw > maxStripW && chunk.length) flush();
        chunk.push(d); cw += dw;
      }
      flush();
    });
    return out;
  };

  const stripPages = () => {
    const all = strips();
    const budget = paper.h - 62;
    const blockH = stripH + 8;
    const pages: { key: string; label: string; w: number; devs: PanelDevice[] }[][] = [];
    let cur: typeof all = [], used = 0;
    for (const s of all) {
      if (used + blockH > budget && cur.length) { pages.push(cur); cur = []; used = 0; }
      cur.push(s); used += blockH;
    }
    if (cur.length) pages.push(cur);
    if (!pages.length) pages.push([]);
    return pages;
  };

  const stripSvg = (s: { key: string; label: string; w: number; devs: PanelDevice[] }) => {
    let x = 0;
    return (
      <div key={s.key} className="pb-strip pb-cut">
        <div className="pb-strip-label pb-no-print">{s.label} · {s.w.toFixed(0)} мм · клик по прибору — выбрать</div>
        <svg viewBox={`0 0 ${s.w} ${stripH}`} width={`${s.w}mm`} height={`${stripH}mm`} style={{ display: 'block' }}>
          <rect x={0} y={0} width={s.w} height={stripH} fill="#fff" stroke="#1b2430" strokeWidth={0.25} strokeDasharray="1.5 1" />
          {s.devs.map((d) => { const el = stripDev(d, x); x += d.modules * moduleW; return el; })}
        </svg>
      </div>
    );
  };

  const pages = stripPages();
  const elev = elevation();
  const boardSheetCount = 2;
  const schemeSheetCount = 1;

  const ampOptions = sel ? (sel.kind === 'rcd' ? RCDS : BREAKER_OPTIONS) : BREAKER_OPTIONS;
  const ampsList = sel && !ampOptions.includes(sel.amps) ? [sel.amps, ...ampOptions] : ampOptions;
  const curPhoto = photos[photoKey];

  return (
    <div className="calc-page">
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <linearGradient id="pb-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f2f2ef" /><stop offset="0.5" stopColor="#e6e7e2" /><stop offset="1" stopColor="#d3d4cf" /></linearGradient>
          <linearGradient id="pb-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fdfdfb" /><stop offset="1" stopColor="#ecece7" /></linearGradient>
          <linearGradient id="pb-win" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b9bab5" /><stop offset="1" stopColor="#9a9b96" /></linearGradient>
          <linearGradient id="pb-lever" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7a7e85" /><stop offset="0.45" stopColor="#4a4d53" /><stop offset="1" stopColor="#2c2f34" /></linearGradient>
        </defs>
      </svg>
      <style>{CSS + `@media print { @page { size: ${paper.w}mm ${paper.h}mm; margin: 0; } }`}</style>
      <div className="topbar pb-no-print">
        <button className="btn" onClick={onBack}>← Редактор</button>
        <div className="title">Щит · {project}</div>
        <div className="spacer" />
        <button className={tab === 'board' ? 'btn mini active' : 'btn mini'} onClick={() => setTab('board')}>Щиток</button>
        <button className={tab === 'scheme' ? 'btn mini active' : 'btn mini'} onClick={() => setTab('scheme')}>Схема расключения</button>
        <button className={tab === 'labels' ? 'btn mini active' : 'btn mini'} onClick={() => setTab('labels')}>Маркировка</button>
        <button className="btn primary" onClick={() => window.print()}>Печать</button>
      </div>
      <div className="editor-body">
        <div className="calc-body" style={{ flex: 1 }}>
          {tab === 'board' && (
            <div className="pb-print">
              <div className="pb-only-screen">
                {board}
                <div className="pb-print-h" style={{ marginTop: 16 }}>Спецификация и расключение</div>
                {specTable}
                {connTable}
              </div>
              <div className="pb-only-print">
                <Sheet title="Щиток · фасад" sub={`${spec.totalModules} мод. · корпус ≥ ${spec.enclosure} мод. · реек ${panel.rails.length}`} scale={`1:${elev.den}`} no={1} count={boardSheetCount}>{elev.node}</Sheet>
                <Sheet title="Щиток · спецификация и расключение" sub={`N: ${spec.nCount} · PE: ${spec.peCount} · резерв ${spec.reserve}`} scale="—" no={2} count={boardSheetCount}>
                  <div style={{ width: '100%' }}>{specTable}{connTable}</div>
                </Sheet>
              </div>
              {spec.warnings.length > 0 && (
                <div className="card warn-card pb-no-print" style={{ marginTop: 14 }}>
                  <h2>Предупреждения щита ({spec.warnings.length})</h2>
                  <ul>{spec.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </div>
              )}
            </div>
          )}
          {tab === 'scheme' && (
            <div className="pb-print">
              <div className="pb-only-screen">
                <div className="pb-print-h">{project} · Схема расключения</div>
                {scheme()}
                {connTable}
              </div>
              <div className="pb-only-print">
                <Sheet title="Схема расключения" sub={`линий ${calcs.length} · УЗО ${groups.length}`} scale="б/м" no={1} count={schemeSheetCount}>
                  <div style={{ width: '100%' }}>{scheme()}{connTable}</div>
                </Sheet>
              </div>
            </div>
          )}
          {tab === 'labels' && (
            <div className="pb-print">
              <div className="pb-zoom" style={{ zoom }}>
                {pages.map((pg, pi) => (
                  <Sheet key={pi} title="Маркировка · лента" sub={`${paper.label} · модуль ${moduleW} мм · печать 1:1 · лист ${pi + 1}/${pages.length}`} scale="1:1" no={pi + 1} count={pages.length}>
                    <div className="pb-strips" style={{ width: '100%' }}>
                      {pg.map(stripSvg)}
                      {pg.length === 0 && <p className="muted">Нет устройств — добавьте их на вкладке «Щиток».</p>}
                    </div>
                  </Sheet>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="props pb-no-print">
          {tab === 'board' && (
            <>
              <h3>Конструктор щита</h3>
              <div className="pb-side-h">Корпус и рейки</div>
              <label>Модулей на рейке
                <select value={panel.rowModules} onChange={(e) => setPanel({ rowModules: Number(e.target.value) })}>
                  {[12, 18, 24, 36].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label>Ширина модуля, мм
                <select value={moduleW} onChange={(e) => setModuleW(Number(e.target.value))}>
                  <option value={17.5}>17.5 (Systeme / Schneider)</option>
                  <option value={18}>18 (универсальный)</option>
                </select>
              </label>
              <div className="muted small">Занято {spec.totalModules} из {spec.capacity} · корпус ≥ {spec.enclosure} мод. · реек с устройствами: {spec.usedRails}</div>
              <div className="pb-row" style={{ marginTop: 6 }}>
                <button className="btn mini" onClick={addRail}>+ Рейка</button>
                <button className="btn mini" onClick={() => setRails(packRails(flat, panel.rowModules))}>Упаковать по рейкам</button>
              </div>
              <button className="btn" onClick={rebuild}>Пересобрать из линий</button>
              <button className="btn" onClick={exportCsv}>CSV: спецификация щита</button>

              <div className="pb-side-h">Фото приборов</div>
              <label>Тип прибора
                <select value={photoKey} onChange={(e) => { setPhotoKey(e.target.value); setPhotoUrl(''); }}>
                  {IMAGE_KEYS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
              </label>
              <div className="pb-row">
                {curPhoto && loaded.has(photoKey) && <img className="pb-photo-thumb" src={curPhoto} alt="" />}
                <div className="muted small">{curPhoto ? (loaded.has(photoKey) ? 'фото загружено' : failed.has(photoKey) ? 'не удалось загрузить — будет схема' : 'загрузка…') : 'нет фото — используется схема'}</div>
              </div>
              <input placeholder="https://… ссылка на картинку" value={photoUrl} onChange={(e) => setPhotoUrl(e.target.value)} />
              <div className="pb-row">
                <button className="btn mini" onClick={() => { if (photoUrl.trim()) setPhoto(photoKey, photoUrl.trim()); }}>Применить URL</button>
                <button className="btn mini" onClick={() => photoFileRef.current?.click()}>Загрузить файл</button>
                <button className="btn mini danger" onClick={() => setPhoto(photoKey, '')}>Убрать</button>
              </div>
              <input ref={photoFileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onPhotoFile} />
              <div className="muted small">Фото с сайта производителя подставляется вместо схемы и печатается 1:1. Хранится в библиотеке браузера.</div>

              <div className="pb-side-h">Новое устройство</div>
              <select value={addKind} onChange={(e) => setAddKind(e.target.value as PanelDeviceKind)}>
                {PANEL_KIND_INFO.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
              </select>
              <div className="muted small">{panelKindInfo(addKind).modules} мод. · добавляется кнопкой «+ устройство» на рейке.</div>
              {sel ? (
                <div className="form-col" key={sel.id} style={{ marginTop: 10 }}>
                  <div className="pb-side-h">Устройство · {deviceRating(sel)}</div>
                  <label>Обозначение<input value={sel.tag} onChange={(e) => patchDevice(sel.id, { tag: e.target.value })} /></label>
                  <label>Название<input value={sel.name} onChange={(e) => patchDevice(sel.id, { name: e.target.value })} /></label>
                  <label>Надпись на ленте/схеме<input value={sel.label} onChange={(e) => patchDevice(sel.id, { label: e.target.value })} placeholder={sel.name} /></label>
                  <label>Модулей (18 мм)<input type="number" min={1} max={6} value={sel.modules} onChange={(e) => patchDevice(sel.id, { modules: Math.min(6, Math.max(1, Number(e.target.value) || 1)) })} /></label>
                  {(sel.kind === 'main' || sel.kind === 'breaker' || sel.kind === 'rcd' || sel.kind === 'diff' || sel.kind === 'relay') && (
                    <label>Номинал, А
                      <select value={sel.amps} onChange={(e) => { const a = Number(e.target.value); if (sel.kind === 'main') setMainAmps(sel, a); else patchDevice(sel.id, { amps: a }); }}>
                        {ampsList.map((a) => <option key={a} value={a}>{a} А</option>)}
                      </select>
                    </label>
                  )}
                  {(sel.kind === 'rcd' || sel.kind === 'diff') && (
                    <label>Ток утечки, мА
                      <select value={sel.ma} onChange={(e) => patchDevice(sel.id, { ma: Number(e.target.value) })}>
                        {MAS.map((m) => <option key={m} value={m}>{m} мА</option>)}
                      </select>
                    </label>
                  )}
                  {(sel.kind === 'main' || sel.kind === 'breaker') && (
                    <label>Полюсов
                      <select value={sel.poles} onChange={(e) => patchDevice(sel.id, { poles: Number(e.target.value) })}>
                        {(sel.kind === 'main' ? [1, 2, 3, 4] : [1, 2]).map((p) => <option key={p} value={p}>{p}P</option>)}
                      </select>
                    </label>
                  )}
                  {(sel.kind === 'breaker' || sel.kind === 'diff' || sel.kind === 'terminal') && (
                    <label>Линия
                      <select value={sel.circuitId} onChange={(e) => linkCircuit(sel, e.target.value)}>
                        <option value="">— нет —</option>
                        {data.circuits.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </label>
                  )}
                  {sel.kind === 'breaker' && (
                    <label>Питание через УЗО
                      <select value={sel.groupId} onChange={(e) => patchDevice(sel.id, { groupId: e.target.value })}>
                        <option value="">напрямую от ввода</option>
                        {groups.map((g) => <option key={g.id} value={g.id}>{g.tag || g.name} · {deviceRating(g)}</option>)}
                      </select>
                    </label>
                  )}
                  <label>Иконка на ленте
                    <select value={sel.icon || 'auto'} onChange={(e) => patchDevice(sel.id, { icon: e.target.value })}>
                      {PANEL_ICONS.map((ic) => <option key={ic.id} value={ic.id}>{ic.label}</option>)}
                    </select>
                  </label>
                  {selCalc && <div className="muted small">{circuitInfo(selCalc.circuit.type).label} · {selCalc.currentA.toFixed(1)} А · {selCalc.cable} · расчётный автомат {selCalc.breakerAuto} А</div>}
                  <label>Примечание<input value={sel.note} onChange={(e) => patchDevice(sel.id, { note: e.target.value })} /></label>
                  <div className="pb-row">
                    <button className="btn mini" onClick={() => moveDevice(sel.id, -1)}>◀ влево</button>
                    <button className="btn mini" onClick={() => moveDevice(sel.id, 1)}>вправо ▶</button>
                  </div>
                  <label>Перенести на рейку
                    <select value={panel.rails.find((r) => r.devices.some((d) => d.id === sel.id))?.id ?? ''} onChange={(e) => moveToRail(sel.id, e.target.value)}>
                      {panel.rails.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                  <button className="btn danger" onClick={() => removeDevice(sel.id)}>Удалить устройство</button>
                </div>
              ) : <p className="muted" style={{ marginTop: 10 }}>Кликните устройство на рейке или на ленте, чтобы изменить параметры и надпись.</p>}
            </>
          )}
          {tab === 'scheme' && (
            <>
              <h3>Схема расключения</h3>
              <div className="muted small">Однолинейная схема по расстановке щитка: ввод → УЗИП/реле/счётчик → УЗО и дифавтоматы → автоматы линий. Таблица — что откуда подключать (L, N, PE).</div>
              <div className="pb-side-h">Группировка</div>
              <div className="muted small">Несколько автоматов под одно УЗО: на «Щиток» удалите лишние УЗО и у каждого автомата выберите общее «Питание через УЗО».</div>
            </>
          )}
          {tab === 'labels' && (
            <>
              <h3>Маркировка · лента</h3>
              <label>Бумага
                <select value={paperId} onChange={(e) => setPaperId(e.target.value)}>
                  {PAPERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
              <label>Ширина модуля, мм
                <select value={moduleW} onChange={(e) => setModuleW(Number(e.target.value))}>
                  <option value={17.5}>17.5 (Systeme / Schneider)</option>
                  <option value={18}>18 (универсальный)</option>
                </select>
              </label>
              <div className="pb-side-h">Ряды ленты</div>
              <label className="check"><input type="checkbox" checked={showFronts} onChange={(e) => setShowFronts(e.target.checked)} />фронты приборов</label>
              <label className="check"><input type="checkbox" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} />жёлтые бирки (QF…)</label>
              <label className="check"><input type="checkbox" checked={showAmps} onChange={(e) => setShowAmps(e.target.checked)} />полоса номинала</label>
              <label className="check"><input type="checkbox" checked={showIcons} onChange={(e) => setShowIcons(e.target.checked)} />иконки</label>
              <label className="check"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} />названия</label>
              <label>Шрифт названий, мм
                <input type="number" step="0.2" min={1.8} max={3.6} value={nameFont} onChange={(e) => setNameFont(Math.min(3.6, Math.max(1.8, Number(e.target.value) || 2.4)))} />
              </label>
              <label>Масштаб просмотра
                <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                  {[1, 2, 3].map((z) => <option key={z} value={z}>×{z}</option>)}
                </select>
              </label>
              <div className="muted small">Лента 1:1 в мм, режется по листам с метками реза. Поля листа 10 мм заданы самим листом. В диалоге печати: масштаб 100%, поля «нет» (отступ уже в листе). Клик по прибору — выбрать и переименовать.</div>
            </>
          )}
        </div>
      </div>
      <div className="statusbar pb-no-print">
        Устройств: {flat.length} · модулей: {spec.totalModules}/{spec.capacity} · корпус ≥ {spec.enclosure} мод. · N: {spec.nCount} · PE: {spec.peCount} · предупреждений: {spec.warnings.length}
      </div>
    </div>
  );
}
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PanelConfig, PanelDevice, PanelDeviceKind, PanelRail, PlanData } from '../model/types';
import { BREAKER_OPTIONS, circuitColor, circuitInfo } from '../model/constants';
import { newId } from '../model/helpers';
import { calcAll } from '../calc/electric';
import { allDevices, autoPanel, deviceRating, makeDevice, PANEL_KIND_INFO, packRails, panelKindInfo, panelLabels, panelSpec } from '../calc/panel';
import { useAppStore } from '../state/store';

const MOD = 34; // px на модуль на экране (реальный модуль — 18 мм)
const RCDS = [16, 25, 40, 63, 80];
const MAS = [10, 30, 100, 300];
const KIND_COLOR: Record<PanelDeviceKind, string> = {
  main: '#8e44ad', breaker: '#c2622c', rcd: '#2980b9', diff: '#16a085', spd: '#d35400',
  relay: '#c0392b', meter: '#2c3e50', terminal: '#7f8c8d', space: '#b9c2cc',
};
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
const saveFile = (name: string, text: string, mime: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

const CSS = `
.pb-print-h { font-size: 15px; font-weight: 700; border-bottom: 2px solid #c2622c; padding-bottom: 4px; margin-bottom: 10px; }
.pb-board { display: flex; flex-direction: column; gap: 14px; }
.pb-rail { background: #ece7db; border: 1px solid #c6bda9; border-radius: 10px; padding: 10px 12px 12px; }
.pb-rail-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
.pb-rail-name { width: 150px; padding: 3px 6px; font-size: 12px; font-weight: 700; }
.pb-rail-cap { font-size: 12px; color: #55636f; }
.pb-rail-cap.over { color: #c0392b; font-weight: 700; }
.pb-scale { display: flex; margin-bottom: 2px; }
.pb-scale span { width: 34px; font-size: 9px; color: #8a94a0; text-align: center; border-left: 1px solid #d9d2c4; }
.pb-devices { display: flex; gap: 6px; background: #f7f4ec; border: 1px dashed #c6bda9; border-radius: 6px; padding: 8px 6px; min-height: 118px; align-items: stretch; flex-wrap: nowrap; overflow-x: auto; }
.pb-dev { flex: 0 0 auto; background: #fff; border: 1.5px solid #b9c2cc; border-top: 4px solid #c2622c; border-radius: 5px; padding: 4px 3px; cursor: grab; display: flex; flex-direction: column; align-items: center; gap: 3px; user-select: none; }
.pb-dev.pb-sel { outline: 2px solid #c2622c; outline-offset: 1px; }
.pb-tag { font-size: 11px; font-weight: 800; }
.pb-face { position: relative; width: 100%; height: 44px; background: #f1ede3; border: 1px solid #d9d2c4; border-radius: 3px; display: flex; align-items: center; justify-content: center; gap: 4px; }
.pb-lever { width: 10px; height: 26px; border-radius: 2px; transform: rotate(-18deg); }
.pb-test { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid #33404d; font-size: 9px; display: grid; place-items: center; color: #33404d; background: #fff; }
.pb-window { width: 18px; height: 22px; background: #3f8f3f; border: 1px solid #2c6b2c; border-radius: 2px; }
.pb-lcd { font-size: 10px; font-family: monospace; background: #dfe9df; border: 1px solid #9ab09a; padding: 2px 4px; border-radius: 2px; }
.pb-term { font-size: 16px; color: #55636f; letter-spacing: 2px; }
.pb-empty { font-size: 10px; color: #8a94a0; }
.pb-rating { font-size: 10.5px; font-weight: 700; color: #1b2430; white-space: nowrap; }
.pb-name { font-size: 9.5px; color: #55636f; text-align: center; line-height: 1.15; overflow: hidden; max-height: 22px; }
.pb-free { flex: 0 0 auto; display: grid; place-items: center; border: 1.5px dashed #b9c2cc; border-radius: 5px; color: #8a94a0; font-size: 11px; background: repeating-linear-gradient(45deg, #f7f4ec 0 8px, #efe9dd 8px 16px); }
.pb-labels { display: flex; flex-wrap: wrap; gap: 2mm; align-content: flex-start; }
.pb-label { border: 1px solid #1b2430; border-radius: 1mm; padding: 1mm 1.2mm; overflow: hidden; display: flex; flex-direction: column; gap: 0.3mm; background: #fff; line-height: 1.15; }
.pb-label-top { display: flex; justify-content: space-between; gap: 1mm; font-weight: 700; }
.pb-label-name { font-weight: 600; }
.pb-label-sub { color: #33404d; font-size: 0.85em; }
.pb-rail-title { display: none; }
.pb-side-h { font-size: 11px; color: #c2622c; text-transform: uppercase; letter-spacing: .7px; font-weight: 700; margin: 10px 0 6px; }
.pb-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
@media print {
  body * { visibility: hidden !important; }
  .pb-print, .pb-print * { visibility: visible !important; }
  .pb-print { position: absolute !important; left: 0; top: 0; width: 100%; background: #fff; }
  .pb-no-print { display: none !important; }
  .pb-zoom { zoom: 1 !important; }
  .pb-rail, .pb-label { break-inside: avoid; }
  .pb-rail-title { display: block; font-weight: 700; font-size: 12px; margin-bottom: 4px; color: #1b2430; }
}
`;

export default function PanelBoard({ data, onBack }: { data: PlanData; onBack: () => void }) {
  const updateCurrent = useAppStore((s) => s.updateCurrent);
  const current = useAppStore((s) => s.current);
  const [tab, setTab] = useState<'board' | 'scheme' | 'labels'>('board');
  const [selId, setSelId] = useState<string | null>(null);
  const [addKind, setAddKind] = useState<PanelDeviceKind>('breaker');
  const [zoom, setZoom] = useState(2);
  const dragId = useRef<string | null>(null);

  const calcs = useMemo(() => calcAll(data), [data]);
  const panel = data.panel ?? null;

  // первое открытие: собираем щит из линий автоматически
  useEffect(() => {
    if (!data.panel) updateCurrent((p) => ({ ...p, data: { ...p.data, panel: autoPanel(p.data, calcAll(p.data)) } }));
  }, [data.panel, updateCurrent]);

  const spec = useMemo(() => (panel ? panelSpec(data, calcs, panel) : null), [data, calcs, panel]);
  const labels = useMemo(() => (panel ? panelLabels(calcs, panel) : []), [calcs, panel]);
  const flat = useMemo(() => (panel ? allDevices(panel) : []), [panel]);
  const sel = selId ? flat.find((d) => d.id === selId) ?? null : null;

  if (!panel || !spec) return null;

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

  const deviceBox = (d: PanelDevice, railId: string) => (
    <div key={d.id} className={selId === d.id ? 'pb-dev pb-sel' : 'pb-dev'}
      style={{ width: d.modules * MOD - 6, borderTopColor: devColor(d), borderStyle: d.kind === 'space' ? 'dashed' : 'solid' }}
      draggable
      onDragStart={(e) => { dragId.current = d.id; e.dataTransfer.setData('text/plain', d.id); e.dataTransfer.effectAllowed = 'move'; }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropBefore(d.id, railId); }}
      onClick={() => setSelId(d.id)} title={`${d.tag} ${d.name} · ${deviceRating(d)}`}>
      <div className="pb-tag" style={{ color: devColor(d) }}>{d.tag || '—'}</div>
      <div className="pb-face">
        {d.kind === 'space' ? <div className="pb-empty">резерв</div> : (
          <>
            {(d.kind === 'main' || d.kind === 'breaker' || d.kind === 'rcd' || d.kind === 'diff') && <div className="pb-lever" style={{ background: devColor(d) }} />}
            {(d.kind === 'rcd' || d.kind === 'diff') && <div className="pb-test">T</div>}
            {d.kind === 'spd' && <div className="pb-window" />}
            {d.kind === 'relay' && <div className="pb-lcd">{'U>'}</div>}
            {d.kind === 'meter' && <div className="pb-lcd">kWh</div>}
            {d.kind === 'terminal' && <div className="pb-term">≡≡</div>}
          </>
        )}
      </div>
      <div className="pb-rating">{deviceRating(d)}</div>
      <div className="pb-name">{cut(d.name, d.modules * 9 + 6)}</div>
    </div>
  );

  const board = (
    <div className="pb-board">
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
            <div className="pb-rail-title">{r.name} · {used}/{panel.rowModules} мод.</div>
            <div className="pb-scale">{Array.from({ length: panel.rowModules }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
            <div className="pb-devices" style={{ width: panel.rowModules * MOD + 14 }}>
              {r.devices.map((d) => deviceBox(d, r.id))}
              {free > 0 && <div className="pb-free" style={{ width: free * MOD - 6 }}>резерв {free} мод.</div>}
            </div>
          </div>
        );
      })}
    </div>
  );

  const specTable = (
    <>
      <table className="table" style={{ marginTop: 14 }}>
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
      {spec.busbars.length > 0 && (
        <div className="muted small" style={{ marginTop: 6 }}>
          Гребёнка (шина-расчёска) 1P: {spec.busbars.map((b) => `${b.rail}: ${b.from}…${b.to} (${b.count} шт)`).join(' · ')}
        </div>
      )}
    </>
  );

  const scheme = () => {
    const branches: { head: PanelDevice; kids: PanelDevice[] }[] = groups.map((g) => ({ head: g, kids: flat.filter((b) => b.kind === 'breaker' && b.groupId === g.id) }));
    flat.filter((b) => b.kind === 'breaker' && (!b.groupId || !groups.some((g) => g.id === b.groupId))).forEach((b) => branches.push({ head: b, kids: [] }));
    const inline = flat.filter((d) => d.kind === 'spd' || d.kind === 'relay' || d.kind === 'meter');
    const terms = flat.filter((d) => d.kind === 'terminal');
    const BW = 178, X0 = 30, mainY = 30, mainH = 44;
    const busY = mainY + mainH + 26 + inline.length * 54;
    const topY = busY + 24, headH = 44, kidH = 78, gap = 6;
    const maxKids = Math.max(1, ...branches.map((b) => b.kids.length));
    const W = Math.max(560, X0 * 2 + Math.max(1, branches.length) * BW);
    const H = topY + headH + 16 + maxKids * (kidH + gap) + 110;
    const cx = (i: number) => X0 + i * BW + BW / 2;
    const feedY = inline.length ? mainY + mainH + 8 + (inline.length - 1) * 54 + 40 : mainY + mainH;
    const calcOf = (d: PanelDevice) => calcs.find((c) => c.circuit.id === d.circuitId);
    const box = (d: PanelDevice, x: number, y: number, w: number, h: number) => (
      <g>
        <rect x={x} y={y} width={w} height={h} fill="#fff" stroke="#1b2430" strokeWidth={1.4} rx={4} />
        <rect x={x} y={y} width={5} height={h} fill={devColor(d)} rx={2} />
        <text x={x + 12} y={y + 17} fontSize={12} fontWeight={700} fill="#1b2430">{d.tag || cut(d.name, 16)}</text>
        <text x={x + 12} y={y + 33} fontSize={11} fill="#33404d">{deviceRating(d)}</text>
      </g>
    );
    const leafInfo = (d: PanelDevice, x: number, y: number) => {
      const c = calcOf(d);
      return (
        <g>
          <text x={x} y={y} fontSize={10.5} fill="#1b2430">{cut(d.name, 26)}</text>
          {c && <text x={x} y={y + 13} fontSize={9.5} fill="#55636f">{cut(c.cable, 24)} · {c.totalW} Вт · {c.currentA.toFixed(1)} А</text>}
        </g>
      );
    };
    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', background: '#fff', border: '1px solid #d5dde6' }}>
        <text x={X0} y={16} fontSize={13} fontWeight={700} fill="#1b2430">Однолинейная схема · {current?.name ?? 'Проект'}</text>
        <text x={W - X0} y={16} fontSize={10} textAnchor="end" fill="#55636f">{new Date().toLocaleDateString('ru-RU')}</text>
        <text x={cx(0) - 70} y={mainY - 8} fontSize={10} fill="#55636f">Ввод 230 В · L, N</text>
        {mainDev ? box(mainDev, cx(0) - 70, mainY, 140, mainH) : <text x={cx(0) - 70} y={mainY + 20} fontSize={11} fill="#c0392b">Вводной автомат не задан</text>}
        {inline.map((d, i) => {
          const y = mainY + mainH + 8 + i * 54;
          return (<g key={d.id}><line x1={cx(0)} y1={y - 14} x2={cx(0)} y2={y} stroke="#1b2430" strokeWidth={1.6} />{box(d, cx(0) - 70, y, 140, 40)}</g>);
        })}
        <line x1={cx(0)} y1={feedY} x2={cx(0)} y2={busY} stroke="#1b2430" strokeWidth={1.6} />
        {branches.length > 0 && <line x1={cx(0)} y1={busY} x2={cx(branches.length - 1)} y2={busY} stroke="#1b2430" strokeWidth={2.4} />}
        {branches.map((b, i) => {
          const x = cx(i);
          return (
            <g key={b.head.id}>
              <line x1={x} y1={busY} x2={x} y2={topY} stroke="#1b2430" strokeWidth={1.6} />
              {box(b.head, x - 74, topY, 148, headH)}
              {b.kids.length === 0 && leafInfo(b.head, x - 74, topY + headH + 16)}
              {b.kids.map((k, j) => {
                const y = topY + headH + 16 + j * (kidH + gap);
                return (
                  <g key={k.id}>
                    <line x1={x} y1={y - 16} x2={x} y2={y} stroke="#1b2430" strokeWidth={1.4} />
                    {box(k, x - 74, y, 148, 40)}
                    {leafInfo(k, x - 74, y + 52)}
                  </g>
                );
              })}
            </g>
          );
        })}
        <text x={X0} y={H - 70} fontSize={11} fontWeight={700} fill="#1f6fb2">Шина N · {spec.nCount} зажимов</text>
        <line x1={X0} y1={H - 64} x2={W - X0} y2={H - 64} stroke="#1f6fb2" strokeWidth={3} />
        <text x={X0} y={H - 40} fontSize={11} fontWeight={700} fill="#3f8f3f">Шина PE · {spec.peCount} зажимов</text>
        <line x1={X0} y1={H - 34} x2={W - X0} y2={H - 34} stroke="#3f8f3f" strokeWidth={3} />
        {terms.length > 0 && <text x={X0} y={H - 8} fontSize={10} fill="#55636f">Слаботочка: {terms.map((t) => `${t.tag} ${t.name}`).join(' · ')}</text>}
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

  const labelsGrid = (
    <div className="pb-zoom" style={{ zoom }}>
      <div className="pb-labels">
        {labels.map((l) => (
          <div key={l.id} className="pb-label" style={{ width: `${panel.labelW}mm`, height: `${panel.labelH}mm`, fontSize: `${panel.labelFont}pt` }}>
            <div className="pb-label-top"><b>{l.tag}</b><span>{l.rating}</span></div>
            <div className="pb-label-name">{l.name}</div>
            {panel.labelCable && l.cable && <div className="pb-label-sub">{l.cable}</div>}
            {panel.labelLoad && l.load && <div className="pb-label-sub">{l.load}</div>}
          </div>
        ))}
      </div>
    </div>
  );

  const ampOptions = sel ? (sel.kind === 'rcd' ? RCDS : BREAKER_OPTIONS) : BREAKER_OPTIONS;
  const ampsList = sel && !ampOptions.includes(sel.amps) ? [sel.amps, ...ampOptions] : ampOptions;

  return (
    <div className="calc-page">
      <style>{CSS + `@media print { @page { size: A4 ${tab === 'scheme' ? 'landscape' : 'portrait'}; margin: 10mm; } }`}</style>
      <div className="topbar pb-no-print">
        <button className="btn" onClick={onBack}>← Редактор</button>
        <div className="title">Щит · {current?.name ?? 'Проект'}</div>
        <div className="spacer" />
        <button className={tab === 'board' ? 'btn mini active' : 'btn mini'} onClick={() => setTab('board')}>Щиток</button>
        <button className={tab === 'scheme' ? 'btn mini active' : 'btn mini'} onClick={() => setTab('scheme')}>Схема расключения</button>
        <button className={tab === 'labels' ? 'btn mini active' : 'btn mini'} onClick={() => setTab('labels')}>Подписи</button>
        <button className="btn primary" onClick={() => window.print()}>Печать</button>
      </div>
      <div className="editor-body">
        <div className="calc-body" style={{ flex: 1 }}>
          {tab === 'board' && (
            <div className="pb-print">
              <div className="pb-print-h">{current?.name ?? 'Проект'} · Щиток · {spec.totalModules} мод. · корпус ≥ {spec.enclosure} мод.</div>
              {board}
              {specTable}
            </div>
          )}
          {tab === 'scheme' && (
            <div className="pb-print">
              <div className="pb-print-h">{current?.name ?? 'Проект'} · Схема расключения</div>
              {scheme()}
              {connTable}
            </div>
          )}
          {tab === 'labels' && (
            <div className="pb-print">
              <div className="pb-print-h">Подписи · {labels.length} шт · {panel.labelW}×{panel.labelH} мм · печать 1:1</div>
              {labelsGrid}
            </div>
          )}
          {spec.warnings.length > 0 && (
            <div className="card warn-card pb-no-print" style={{ marginTop: 14 }}>
              <h2>Предупреждения щита ({spec.warnings.length})</h2>
              <ul>{spec.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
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
              <div className="muted small">Занято {spec.totalModules} из {spec.capacity} · корпус ≥ {spec.enclosure} мод. · реек с устройствами: {spec.usedRails}</div>
              <div className="pb-row" style={{ marginTop: 6 }}>
                <button className="btn mini" onClick={addRail}>+ Рейка</button>
                <button className="btn mini" onClick={() => setRails(packRails(flat, panel.rowModules))}>Упаковать по рейкам</button>
              </div>
              <button className="btn" onClick={rebuild}>Пересобрать из линий</button>
              <button className="btn" onClick={exportCsv}>CSV: спецификация щита</button>
              <div className="pb-side-h">Новое устройство</div>
              <select value={addKind} onChange={(e) => setAddKind(e.target.value as PanelDeviceKind)}>
                {PANEL_KIND_INFO.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
              </select>
              <div className="muted small">{panelKindInfo(addKind).modules} мод. · добавляется кнопкой «+ устройство» на рейке. Перетаскивайте устройства мышью между рейками.</div>
              {sel ? (
                <div className="form-col" key={sel.id} style={{ marginTop: 10 }}>
                  <div className="pb-side-h">Устройство · {deviceRating(sel)}</div>
                  <label>Обозначение<input value={sel.tag} onChange={(e) => patchDevice(sel.id, { tag: e.target.value })} /></label>
                  <label>Название<input value={sel.name} onChange={(e) => patchDevice(sel.id, { name: e.target.value })} /></label>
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
              ) : <p className="muted" style={{ marginTop: 10 }}>Кликните устройство на рейке, чтобы изменить его параметры.</p>}
            </>
          )}
          {tab === 'scheme' && (
            <>
              <h3>Схема расключения</h3>
              <div className="muted small">Однолинейная схема строится по расстановке щитка: ввод → УЗИП/реле/счётчик (если есть) → УЗО и дифавтоматы → автоматы линий. Таблица ниже — что откуда подключать (L, N, PE).</div>
              <div className="pb-side-h">Как читать</div>
              <div className="muted small">Цветная полоса устройства = цвет линии на плане. Под каждым автоматом — имя линии, кабель, мощность и ток. Печать — альбомный A4.</div>
              <div className="pb-side-h">Группировка</div>
              <div className="muted small">Чтобы посадить несколько автоматов под одно УЗО: на вкладке «Щиток» удалите лишние УЗО и у каждого автомата выберите общее «Питание через УЗО».</div>
            </>
          )}
          {tab === 'labels' && (
            <>
              <h3>Подписи для печати</h3>
              <label>Ширина, мм<input type="number" min={10} max={60} value={panel.labelW} onChange={(e) => setPanel({ labelW: Math.min(60, Math.max(10, Number(e.target.value) || 18)) })} /></label>
              <label>Высота, мм<input type="number" min={6} max={40} value={panel.labelH} onChange={(e) => setPanel({ labelH: Math.min(40, Math.max(6, Number(e.target.value) || 12)) })} /></label>
              <label>Шрифт, pt<input type="number" min={5} max={14} value={panel.labelFont} onChange={(e) => setPanel({ labelFont: Math.min(14, Math.max(5, Number(e.target.value) || 7)) })} /></label>
              <label className="check"><input type="checkbox" checked={panel.labelCable} onChange={(e) => setPanel({ labelCable: e.target.checked })} />кабель на подписи</label>
              <label className="check"><input type="checkbox" checked={panel.labelLoad} onChange={(e) => setPanel({ labelLoad: e.target.checked })} />нагрузка на подписи</label>
              <label>Масштаб просмотра
                <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                  {[1, 2, 3].map((z) => <option key={z} value={z}>×{z}</option>)}
                </select>
              </label>
              <div className="muted small">Размеры — в реальных миллиметрах: при печати выйдет 1:1 (масштаб просмотра на печать не влияет). 18×12 мм — под стандартную рамку модуля; для наклейки на корпус возьмите 36×18 мм.</div>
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
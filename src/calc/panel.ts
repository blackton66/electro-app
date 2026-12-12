import type { PanelConfig, PanelDevice, PanelDeviceKind, PanelRail, PlanData } from '../model/types';
import { BREAKER_OPTIONS } from '../model/constants';
import { newId } from '../model/helpers';
import type { CircuitCalc } from './electric';

export const nextBreaker = (a: number) => BREAKER_OPTIONS.find((b) => b >= a) ?? 63;

export const PANEL_KIND_INFO: { kind: PanelDeviceKind; label: string; modules: number; amps: number; poles: number; ma: number }[] = [
  { kind: 'main', label: 'Вводной автомат 2P', modules: 2, amps: 40, poles: 2, ma: 0 },
  { kind: 'breaker', label: 'Автомат 1P', modules: 1, amps: 16, poles: 1, ma: 0 },
  { kind: 'rcd', label: 'УЗО 2P', modules: 2, amps: 40, poles: 2, ma: 30 },
  { kind: 'diff', label: 'Дифавтомат (АВДТ)', modules: 2, amps: 16, poles: 2, ma: 30 },
  { kind: 'spd', label: 'УЗИП', modules: 2, amps: 0, poles: 2, ma: 0 },
  { kind: 'relay', label: 'Реле напряжения', modules: 2, amps: 63, poles: 2, ma: 0 },
  { kind: 'meter', label: 'Счётчик', modules: 4, amps: 0, poles: 2, ma: 0 },
  { kind: 'terminal', label: 'Клеммы / слаботочка', modules: 2, amps: 0, poles: 1, ma: 0 },
  { kind: 'space', label: 'Резерв (пусто)', modules: 1, amps: 0, poles: 1, ma: 0 },
];
export const panelKindInfo = (k: PanelDeviceKind) => PANEL_KIND_INFO.find((x) => x.kind === k) ?? PANEL_KIND_INFO[1];

export function makeDevice(kind: PanelDeviceKind, patch: Partial<PanelDevice> = {}): PanelDevice {
  const info = panelKindInfo(kind);
  return { id: newId(), kind, tag: '', name: info.label, modules: info.modules, amps: info.amps, poles: info.poles, ma: info.ma, circuitId: '', groupId: '', note: '', ...patch };
}

export const deviceRating = (d: PanelDevice): string => {
  if (d.kind === 'space') return '—';
  if (d.kind === 'terminal') return 'клеммы';
  if (d.kind === 'rcd') return `${d.amps} А / ${d.ma} мА`;
  if (d.kind === 'diff') return `C${d.amps} / ${d.ma} мА`;
  if (d.kind === 'main') return `${d.amps} А · ${d.poles}P`;
  if (d.kind === 'breaker') return `C${d.amps}${d.poles > 1 ? ` · ${d.poles}P` : ''}`;
  if (d.kind === 'relay') return `${d.amps} А`;
  return panelKindInfo(d.kind).label;
};

export const allDevices = (panel: PanelConfig): PanelDevice[] => panel.rails.flatMap((r) => r.devices);

export function packRails(devices: PanelDevice[], rowModules: number): PanelRail[] {
  const rails: PanelRail[] = [];
  let cur: PanelDevice[] = [], used = 0;
  const flush = () => { if (cur.length) { rails.push({ id: newId(), name: `Рейка ${rails.length + 1}`, devices: cur }); cur = []; used = 0; } };
  for (const d of devices) {
    if (used + d.modules > rowModules && cur.length) flush();
    cur.push(d); used += d.modules;
  }
  flush();
  if (!rails.length) rails.push({ id: newId(), name: 'Рейка 1', devices: [] });
  return rails;
}

export function autoPanel(data: PlanData, calcs: CircuitCalc[]): PanelConfig {
  const prev = data.panel;
  const demand = Math.ceil(calcs.reduce((s, c) => s + c.currentA, 0) * 0.8);
  const mainAuto = nextBreaker(demand);
  const mainA = prev?.mainManual && prev.mainA > 0 ? prev.mainA : mainAuto;
  const devices: PanelDevice[] = [makeDevice('main', { tag: 'VA1', name: 'Ввод', amps: mainA })];
  let qf = 0, wd = 0, sl = 0;
  for (const c of calcs) {
    if (c.circuit.type === 'weak') {
      sl++;
      devices.push(makeDevice('terminal', { tag: `SL${sl}`, name: c.circuit.name, circuitId: c.circuit.id, note: c.cable }));
      continue;
    }
    qf++;
    let groupId = '';
    if (c.rcd) {
      wd++;
      const rcd = makeDevice('rcd', { tag: `WD${wd}`, name: `УЗО · ${c.circuit.name}`, amps: nextBreaker(c.breaker), ma: c.rcdMa });
      devices.push(rcd);
      groupId = rcd.id;
    }
    devices.push(makeDevice('breaker', { tag: `QF${qf}`, name: c.circuit.name, amps: c.breaker, circuitId: c.circuit.id, groupId, note: `${c.cable} · ${c.totalW} Вт` }));
  }
  const rowModules = prev?.rowModules ?? 12;
  return {
    rowModules, rails: packRails(devices, rowModules), mainA, mainManual: prev?.mainManual ?? false,
    labelW: prev?.labelW ?? 18, labelH: prev?.labelH ?? 12, labelFont: prev?.labelFont ?? 7,
    labelCable: prev?.labelCable ?? true, labelLoad: prev?.labelLoad ?? true,
    updatedAt: Date.now(),
  };
}

export interface PanelSpecRow { device: PanelDevice; rail: string; cable: string; watts: number; amps: number; }
export interface PanelSpec {
  rows: PanelSpecRow[]; totalModules: number; usedRails: number; capacity: number;
  enclosure: number; reserve: number; nCount: number; peCount: number;
  busbars: { rail: string; from: string; to: string; count: number }[];
  warnings: string[];
}

export function panelSpec(data: PlanData, calcs: CircuitCalc[], panel: PanelConfig): PanelSpec {
  const flat = allDevices(panel);
  const byCircuit = new Map(calcs.map((c) => [c.circuit.id, c]));
  const rows: PanelSpecRow[] = [];
  for (const r of panel.rails) for (const d of r.devices) {
    const c = d.circuitId ? byCircuit.get(d.circuitId) : undefined;
    rows.push({ device: d, rail: r.name, cable: c?.cable ?? '', watts: c?.totalW ?? 0, amps: c?.currentA ?? 0 });
  }
  const totalModules = flat.reduce((s, d) => s + d.modules, 0);
  const capacity = panel.rails.length * panel.rowModules;
  const enclosure = [12, 18, 24, 36, 54, 72].find((m) => m >= totalModules + 4) ?? 72;
  const warnings: string[] = [];
  panel.rails.forEach((r, i) => {
    const u = r.devices.reduce((s, d) => s + d.modules, 0);
    if (u > panel.rowModules) warnings.push(`Рейка ${i + 1} (${r.name}): ${u} модулей при ёмкости ${panel.rowModules} — переполнение.`);
  });
  const main = flat.find((d) => d.kind === 'main');
  const demand = Math.ceil(calcs.reduce((s, c) => s + c.currentA, 0) * 0.8);
  if (!main) warnings.push('В щите нет вводного автомата (VA1).');
  else if (main.amps < demand) warnings.push(`Вводной автомат ${main.amps} А меньше расчётного спроса ${demand} А.`);
  const ids = new Set(data.circuits.map((c) => c.id));
  const devIds = new Set(flat.map((d) => d.id));
  for (const d of flat) {
    if (d.circuitId && !ids.has(d.circuitId)) warnings.push(`${d.tag || d.name}: ссылка на удалённую линию.`);
    if (d.groupId && !devIds.has(d.groupId)) warnings.push(`${d.tag || d.name}: группа УЗО не найдена — питание считается напрямую.`);
  }
  for (const c of calcs) {
    const dev = flat.find((d) => d.circuitId === c.circuit.id && (d.kind === 'breaker' || d.kind === 'diff' || d.kind === 'terminal'));
    if (!dev) { warnings.push(`Линия «${c.circuit.name}»: нет устройства в щите — нажмите «Пересобрать из линий».`); continue; }
    if (c.circuit.type === 'weak') continue;
    if (c.rcd) {
      const grp = dev.groupId ? flat.find((d) => d.id === dev.groupId && (d.kind === 'rcd' || d.kind === 'diff')) : undefined;
      if (dev.kind !== 'diff' && !grp) warnings.push(`Линия «${c.circuit.name}»: включено УЗО, но автомат стоит не под УЗО/дифавтоматом.`);
    }
    if (c.overload) warnings.push(`Линия «${c.circuit.name}»: ток ${c.currentA.toFixed(1)} А выше допуска кабеля (${c.allowA} А).`);
    if (c.breakerManual && c.breaker > c.allowA) warnings.push(`Линия «${c.circuit.name}»: автомат ${c.breaker} А выше допустимого (${c.allowA} А).`);
    if (dev.kind === 'breaker' && dev.amps !== c.breaker) warnings.push(`Линия «${c.circuit.name}»: в щите ${dev.amps} А, расчёт даёт ${c.breaker} А.`);
  }
  const nCount = flat.filter((d) => (d.kind === 'breaker' || d.kind === 'diff') && d.circuitId).length + flat.filter((d) => d.kind === 'rcd').length;
  const peCount = flat.filter((d) => d.circuitId && d.kind !== 'rcd').length + 1;
  const busbars: PanelSpec['busbars'] = [];
  for (const r of panel.rails) {
    let run: PanelDevice[] = [];
    const flush = () => {
      if (run.length >= 2) busbars.push({ rail: r.name, from: run[0].tag || run[0].name, to: run[run.length - 1].tag || run[run.length - 1].name, count: run.length });
      run = [];
    };
    for (const d of r.devices) {
      if (d.kind === 'breaker' && d.poles === 1) {
        if (run.length && run[0].groupId !== d.groupId) flush();
        run.push(d);
      } else flush();
    }
    flush();
  }
  return { rows, totalModules, usedRails: panel.rails.filter((r) => r.devices.length).length, capacity, enclosure, reserve: capacity - totalModules, nCount, peCount, busbars, warnings };
}

export interface PanelLabel { id: string; tag: string; name: string; rating: string; cable: string; load: string; }
export function panelLabels(calcs: CircuitCalc[], panel: PanelConfig): PanelLabel[] {
  const byCircuit = new Map(calcs.map((c) => [c.circuit.id, c]));
  const out: PanelLabel[] = [];
  for (const r of panel.rails) for (const d of r.devices) {
    if (d.kind === 'space') continue;
    const c = d.circuitId ? byCircuit.get(d.circuitId) : undefined;
    out.push({
      id: d.id, tag: d.tag || d.name, name: d.name, rating: deviceRating(d),
      cable: c?.cable ?? (d.kind === 'terminal' ? d.note : ''),
      load: c ? `${c.totalW} Вт · ${c.currentA.toFixed(1)} А` : '',
    });
  }
  return out;
}
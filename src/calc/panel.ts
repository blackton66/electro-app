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

export const expectedModules = (kind: PanelDeviceKind, poles: number): number => {
  const p = Math.max(1, Math.round(poles || 1));
  if (kind === 'main' || kind === 'breaker') return p;
  if (kind === 'rcd') return Math.max(2, p);
  if (kind === 'diff') return Math.max(1, p);
  if (kind === 'spd') return Math.max(1, p);
  if (kind === 'relay') return 2;
  if (kind === 'meter') return 4;
  if (kind === 'terminal') return 2;
  return 1;
};

export const PANEL_ICONS: { id: string; label: string }[] = [
  { id: 'auto', label: 'Авто (по имени)' },
  { id: 'power', label: 'Ввод / питание' },
  { id: 'socket', label: 'Розетка' },
  { id: 'light', label: 'Свет / лампа' },
  { id: 'stove', label: 'Варочная панель' },
  { id: 'oven', label: 'Духовка' },
  { id: 'washer', label: 'Стиральная машина' },
  { id: 'dish', label: 'Посудомойка' },
  { id: 'fridge', label: 'Холодильник' },
  { id: 'ac', label: 'Кондиционер' },
  { id: 'boiler', label: 'Бойлер / котёл' },
  { id: 'floor', label: 'Тёплый пол' },
  { id: 'pump', label: 'Насос' },
  { id: 'fan', label: 'Вытяжка / вентиляция' },
  { id: 'micro', label: 'Микроволновка' },
  { id: 'tv', label: 'ТВ / слаботочка' },
  { id: 'bell', label: 'Звонок / домофон' },
  { id: 'shield', label: 'УЗО / защита' },
  { id: 'bolt', label: 'УЗИП / молния' },
  { id: 'gauge', label: 'Реле / прибор' },
  { id: 'meter', label: 'Счётчик' },
  { id: 'none', label: 'Без иконки' },
];

export function guessIcon(name: string, kind: PanelDeviceKind): string {
  if (kind === 'main') return 'power';
  if (kind === 'rcd' || kind === 'diff') return 'shield';
  if (kind === 'terminal') return 'tv';
  if (kind === 'spd') return 'bolt';
  if (kind === 'relay') return 'gauge';
  if (kind === 'meter') return 'meter';
  if (kind === 'space') return 'none';
  const n = name.toLowerCase();
  if (/вароч|плит/.test(n)) return 'stove';
  if (/духов/.test(n)) return 'oven';
  if (/стирал/.test(n)) return 'washer';
  if (/посудом/.test(n)) return 'dish';
  if (/холодиль/.test(n)) return 'fridge';
  if (/кондицион|сплит/.test(n)) return 'ac';
  if (/бойлер|котел|котёл|водонагр/.test(n)) return 'boiler';
  if (/тёплый пол|теплый пол|подогрев/.test(n)) return 'floor';
  if (/насос/.test(n)) return 'pump';
  if (/вытяж|вентиля/.test(n)) return 'fan';
  if (/микроволн|свч/.test(n)) return 'micro';
  if (/тв|телев|слаботоч|интернет|утп|utp/.test(n)) return 'tv';
  if (/свет|люстр|освещ|ламп|бра/.test(n)) return 'light';
  if (/звонок|домофон/.test(n)) return 'bell';
  if (/розетк/.test(n)) return 'socket';
  return 'socket';
}
export const iconOf = (d: PanelDevice): string => (d.icon && d.icon !== 'auto' ? d.icon : guessIcon(d.name, d.kind));
export const displayName = (d: PanelDevice): string => (d.label && d.label.trim() ? d.label.trim() : d.name);

export function makeDevice(kind: PanelDeviceKind, patch: Partial<PanelDevice> = {}): PanelDevice {
  const info = panelKindInfo(kind);
  return {
    id: newId(), kind, tag: '', name: info.label, label: '',
    modules: expectedModules(kind, info.poles), amps: info.amps, poles: info.poles, ma: info.ma,
    circuitId: '', groupId: '', note: '', icon: '', manualAmps: false, managed: true, ...patch,
  };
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

export const orphanRcdIds = (panel: PanelConfig): Set<string> => {
  const flat = allDevices(panel);
  const ref = new Set(flat.filter((d) => d.kind === 'breaker' || d.kind === 'diff').map((d) => d.groupId).filter(Boolean));
  return new Set(flat.filter((d) => d.kind === 'rcd' && d.managed !== false && !d.circuitId && !ref.has(d.id)).map((d) => d.id));
};
export const visibleDevices = (panel: PanelConfig): PanelDevice[] => {
  const orph = orphanRcdIds(panel);
  return allDevices(panel).filter((d) => !orph.has(d.id));
};

export const groupMembersOf = (panel: PanelConfig, gid: string): PanelDevice[] =>
  allDevices(panel).filter((d) => d.kind === 'breaker' && d.groupId === gid);
export interface GroupRecommend { count: number; maxA: number; sumA: number; amps: number; ma: number; mixedMa: boolean; }
export function groupRecommend(panel: PanelConfig, gid: string, calcs?: CircuitCalc[]): GroupRecommend {
  const members = groupMembersOf(panel, gid);
  const maxA = members.length ? Math.max(...members.map((m) => m.amps)) : 16;
  const sumA = members.reduce((s, m) => s + m.amps, 0);
  let ma = 30;
  let mixed = false;
  if (calcs) {
    const mas = members.map((m) => calcs.find((c) => c.circuit.id === m.circuitId)?.rcdMa).filter((v): v is number => typeof v === 'number' && v > 0);
    if (mas.length) { ma = Math.min(...mas); mixed = new Set(mas).size > 1; }
  }
  return { count: members.length, maxA, sumA, amps: nextBreaker(maxA), ma, mixedMa: mixed };
}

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

export function panelSig(data: PlanData, calcs: CircuitCalc[]): string {
  const panels = (data.points ?? []).filter((p) => p.kind === 'panel').map((p) => p.id).join(',');
  return calcs.map((c) => [c.circuit.id, c.circuit.name, c.circuit.type, c.breaker, c.rcd ? 1 : 0, c.rcdMa, c.cable, c.totalW, c.circuit.panelId].join(':')).join('|') + '#' + panels;
}

export function autoPanel(data: PlanData, calcs: CircuitCalc[]): PanelConfig {
  const prev = data.panel;
  const demand = Math.ceil(calcs.reduce((s, c) => s + c.currentA, 0) * 0.8);
  const mainAuto = nextBreaker(demand);
  const mainA = prev?.mainManual && prev.mainA > 0 ? prev.mainA : mainAuto;
  const devices: PanelDevice[] = [makeDevice('main', { tag: 'VA1', name: 'Ввод', amps: mainA, icon: 'power' })];
  let qf = 0, wd = 0, sl = 0;
  for (const c of calcs) {
    if (c.circuit.type === 'weak') {
      sl++;
      devices.push(makeDevice('terminal', { tag: `SL${sl}`, name: c.circuit.name, circuitId: c.circuit.id, note: c.cable, icon: 'tv' }));
      continue;
    }
    qf++;
    let groupId = '';
    if (c.rcd) {
      wd++;
      const rcd = makeDevice('rcd', { tag: `WD${wd}`, name: `УЗО · ${c.circuit.name}`, amps: nextBreaker(c.breaker), ma: c.rcdMa, icon: 'shield' });
      devices.push(rcd);
      groupId = rcd.id;
    }
    devices.push(makeDevice('breaker', { tag: `QF${qf}`, name: c.circuit.name, amps: c.breaker, circuitId: c.circuit.id, groupId, note: `${c.cable} · ${c.totalW} Вт`, icon: guessIcon(c.circuit.name, 'breaker') }));
  }
  const rowModules = prev?.rowModules ?? 12;
  return {
    rowModules, rails: packRails(devices, rowModules), mainA, mainManual: prev?.mainManual ?? false,
    labelW: prev?.labelW ?? 18, labelH: prev?.labelH ?? 12, labelFont: prev?.labelFont ?? 7,
    labelCable: prev?.labelCable ?? true, labelLoad: prev?.labelLoad ?? true,
    updatedAt: Date.now(), autoSync: prev?.autoSync !== false, sig: panelSig(data, calcs), syncedAt: Date.now(),
  };
}

export function syncPanel(data: PlanData, calcs: CircuitCalc[], prev: PanelConfig): PanelConfig {
  const sig = panelSig(data, calcs);
  const pool = new Map<string, PanelDevice>();
  prev.rails.forEach((r) => r.devices.forEach((d) => pool.set(d.id, { ...d })));
  const list = () => [...pool.values()];
  const usedTags = new Set(list().map((d) => d.tag).filter(Boolean));
  const nextTag = (pref: string) => { let i = 1; while (usedTags.has(pref + i)) i++; const t = pref + i; usedTags.add(t); return t; };
  const fresh: PanelDevice[] = [];
  const alive = new Set<string>();

  const demand = Math.ceil(calcs.reduce((s, c) => s + c.currentA, 0) * 0.8);
  const mainAuto = nextBreaker(demand);
  const mainA = prev.mainManual && prev.mainA > 0 ? prev.mainA : mainAuto;
  let main = list().find((d) => d.kind === 'main');
  if (!main) {
    main = makeDevice('main', { tag: nextTag('VA'), name: 'Ввод', amps: mainA, icon: 'power' });
    pool.set(main.id, main); fresh.push(main);
  } else if (!prev.mainManual) main.amps = mainA;
  alive.add(main.id);

  const groupMembers = new Map<string, { amps: number; ma: number }[]>();
  for (const c of calcs) {
    if (c.circuit.type === 'weak') {
      let t = list().find((d) => d.circuitId === c.circuit.id && d.kind === 'terminal');
      if (!t) {
        t = makeDevice('terminal', { tag: nextTag('SL'), name: c.circuit.name, circuitId: c.circuit.id, note: c.cable, icon: 'tv' });
        pool.set(t.id, t); fresh.push(t);
      } else { t.name = c.circuit.name; t.note = c.cable; }
      alive.add(t.id);
      continue;
    }
    let br = list().find((d) => d.circuitId === c.circuit.id && (d.kind === 'breaker' || d.kind === 'diff'));
    if (!br) {
      br = makeDevice('breaker', { tag: nextTag('QF'), name: c.circuit.name, amps: c.breaker, circuitId: c.circuit.id, note: `${c.cable} · ${c.totalW} Вт`, icon: guessIcon(c.circuit.name, 'breaker') });
      pool.set(br.id, br); fresh.push(br);
    } else {
      br.name = c.circuit.name;
      br.note = `${c.cable} · ${c.totalW} Вт`;
      if (!br.manualAmps) br.amps = c.breaker;
    }
    alive.add(br.id);
    if (!c.rcd && br.kind === 'diff') { br.kind = 'breaker'; br.poles = 1; br.modules = expectedModules('breaker', 1); br.ma = 0; br.groupId = ''; }
    if (c.rcd && br.kind !== 'diff') {
      let grp = br.groupId ? pool.get(br.groupId) : undefined;
      if (!grp || (grp.kind !== 'rcd' && grp.kind !== 'diff')) {
        grp = makeDevice('rcd', { tag: nextTag('WD'), name: `УЗО · ${c.circuit.name}`, amps: nextBreaker(c.breaker), ma: c.rcdMa, icon: 'shield' });
        pool.set(grp.id, grp); fresh.push(grp); br.groupId = grp.id;
      }
      alive.add(grp.id);
      const arr = groupMembers.get(grp.id) ?? [];
      arr.push({ amps: c.breaker, ma: c.rcdMa });
      groupMembers.set(grp.id, arr);
    } else if (!c.rcd && br.groupId) {
      br.groupId = '';
    }
  }
  groupMembers.forEach((arr, gid) => {
    const g = pool.get(gid);
    if (!g) return;
    if (!g.manualAmps) g.amps = nextBreaker(Math.max(...arr.map((x) => x.amps)));
    g.ma = Math.min(...arr.map((x) => x.ma));
  });

  const referencedGroups = new Set(list().filter((d) => d.kind === 'breaker' || d.kind === 'diff').map((d) => d.groupId).filter(Boolean));
  const keep = new Set<string>();
  pool.forEach((d, id) => {
    if (d.kind === 'main') { keep.add(id); return; }
    if (d.managed === false) { keep.add(id); return; }
    if (d.circuitId) { if (alive.has(id)) keep.add(id); return; }
    if (referencedGroups.has(id)) keep.add(id);
  });
  const rails: PanelRail[] = prev.rails.map((r) => ({
    ...r,
    devices: r.devices.map((d) => pool.get(d.id)).filter((d): d is PanelDevice => !!d && keep.has(d.id)),
  }));
  const cap = prev.rowModules;
  const usedOf = (r: PanelRail) => r.devices.reduce((s, d) => s + d.modules, 0);
  let ri = 0;
  for (const d of fresh) {
    if (!keep.has(d.id)) continue;
    while (ri < rails.length && usedOf(rails[ri]) + d.modules > cap) ri++;
    if (ri >= rails.length) rails.push({ id: newId(), name: `Рейка ${rails.length + 1}`, devices: [] });
    rails[ri].devices.push(d);
  }
  if (!rails.length) rails.push({ id: newId(), name: 'Рейка 1', devices: [] });

  return { ...prev, rails, mainA, sig, syncedAt: Date.now(), updatedAt: Date.now() };
}

export interface PanelSpecRow { device: PanelDevice; rail: string; cable: string; watts: number; amps: number; groupTag: string; }
export interface PanelSpec {
  rows: PanelSpecRow[]; totalModules: number; usedRails: number; capacity: number;
  enclosure: number; reserve: number; nCount: number; peCount: number;
  busbars: { rail: string; from: string; to: string; count: number }[];
  warnings: string[];
}

export function panelSpec(_data: PlanData, calcs: CircuitCalc[], panel: PanelConfig): PanelSpec {
  const orph = orphanRcdIds(panel);
  const flat = allDevices(panel).filter((d) => !orph.has(d.id));
  const byId = new Map(flat.map((d) => [d.id, d]));
  const byCircuit = new Map(calcs.map((c) => [c.circuit.id, c]));
  const rows: PanelSpecRow[] = [];
  for (const r of panel.rails) for (const d of r.devices) {
    if (orph.has(d.id)) continue;
    const c = d.circuitId ? byCircuit.get(d.circuitId) : undefined;
    const g = d.groupId ? byId.get(d.groupId) : undefined;
    rows.push({ device: d, rail: r.name, cable: c?.cable ?? '', watts: c?.totalW ?? 0, amps: c?.currentA ?? 0, groupTag: g ? (g.tag || g.name) : '' });
  }
  const totalModules = flat.reduce((s, d) => s + d.modules, 0);
  const capacity = panel.rails.length * panel.rowModules;
  const enclosure = [12, 18, 24, 36, 54, 72].find((m) => m >= totalModules + 4) ?? 72;
  const warnings: string[] = [];

  panel.rails.forEach((r, i) => {
    const u = r.devices.filter((d) => !orph.has(d.id)).reduce((s, d) => s + d.modules, 0);
    if (u > panel.rowModules) warnings.push(`Рейка ${i + 1} (${r.name}): ${u} модулей при ёмкости ${panel.rowModules} — переполнение.`);
  });
  const main = flat.find((d) => d.kind === 'main');
  const demand = Math.ceil(calcs.reduce((s, c) => s + c.currentA, 0) * 0.8);
  if (!main) warnings.push('В щите нет вводного автомата (VA1).');
  else if (main.amps < demand) warnings.push(`Вводной автомат ${main.amps} А меньше расчётного спроса ${demand} А.`);

  for (const d of flat) {
    const exp = expectedModules(d.kind, d.poles);
    if (d.kind !== 'space' && d.modules !== exp) warnings.push(`${d.tag || d.name}: ${d.modules} мод. при ${d.poles}P — ожидается ${exp}. Нажмите «↺ авто» в свойствах.`);
    if (d.circuitId && !byCircuit.has(d.circuitId)) warnings.push(`${d.tag || d.name}: ссылка на удалённую линию.`);
    if (d.groupId && !byId.has(d.groupId)) warnings.push(`${d.tag || d.name}: питающее УЗО не найдено — питание считается напрямую.`);
  }
  for (const g of flat.filter((d) => d.kind === 'rcd' || d.kind === 'diff')) {
    const members = flat.filter((d) => d.kind === 'breaker' && d.groupId === g.id);
    if (g.kind === 'rcd' && !members.length) { warnings.push(`${g.tag || g.name}: в группе нет автоматов — отметьте автоматы в свойствах УЗО или удалите его.`); continue; }
    if (!members.length) continue;
    const maxA = Math.max(...members.map((m) => m.amps));
    if (g.amps < maxA) warnings.push(`${g.tag || g.name}: номинал ${g.amps} А меньше автомата ${maxA} А в группе.`);
    const mas = members.map((m) => byCircuit.get(m.circuitId)?.rcdMa).filter((v): v is number => typeof v === 'number' && v > 0);
    if (new Set(mas).size > 1) warnings.push(`${g.tag || g.name}: в группе смешаны 10 и 30 мА — выделите мокрые зоны в отдельное УЗО.`);
    if (g.kind === 'rcd' && g.ma && mas.length && g.ma > Math.min(...mas)) warnings.push(`${g.tag || g.name}: ${g.ma} мА грубее требуемых ${Math.min(...mas)} мА для линий группы.`);
  }
  for (const c of calcs) {
    const dev = flat.find((d) => d.circuitId === c.circuit.id && (d.kind === 'breaker' || d.kind === 'diff' || d.kind === 'terminal'));
    if (!dev) { warnings.push(`Линия «${c.circuit.name}»: нет устройства в щите — нажмите «Обновить сейчас».`); continue; }
    if (c.circuit.type === 'weak') continue;
    if (c.rcd) {
      const grp = dev.groupId ? byId.get(dev.groupId) : undefined;
      if (dev.kind !== 'diff' && (!grp || (grp.kind !== 'rcd' && grp.kind !== 'diff'))) warnings.push(`Линия «${c.circuit.name}»: включено УЗО, но автомат не отнесён ни к одному УЗО.`);
    }
    if (c.overload) warnings.push(`Линия «${c.circuit.name}»: ток ${c.currentA.toFixed(1)} А выше допуска кабеля (${c.allowA} А).`);
    if (c.breakerManual && c.breaker > c.allowA) warnings.push(`Линия «${c.circuit.name}»: автомат ${c.breaker} А выше допустимого (${c.allowA} А).`);
    if (dev.kind === 'breaker' && !dev.manualAmps && dev.amps !== c.breaker) warnings.push(`Линия «${c.circuit.name}»: в щите ${dev.amps} А, расчёт даёт ${c.breaker} А.`);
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
      if (orph.has(d.id)) { flush(); continue; }
      if (d.kind === 'breaker' && d.poles === 1) {
        if (run.length && run[0].groupId !== d.groupId) flush();
        run.push(d);
      } else flush();
    }
    flush();
  }
  return { rows, totalModules, usedRails: panel.rails.filter((r) => r.devices.some((d) => !orph.has(d.id))).length, capacity, enclosure, reserve: capacity - totalModules, nCount, peCount, busbars, warnings };
}
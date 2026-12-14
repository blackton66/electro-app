import { create } from 'zustand';
import type { Estimate, EstimateRow } from '../model/types';
import { DEFAULT_MATERIAL_PRICES, DEFAULT_WORK_PRICES, MATERIAL_CATALOG, WORK_CATALOG, type Effective, type ExtraWork, type Src } from '../calc/prices';

export interface EstimateConfig {
  prices: Record<string, number>;
  workPrices: Record<string, number>;
  buy: Record<string, number>;
  workBuy: Record<string, number>;
  hidden: string[];
  custom: EstimateRow[];
  extraMaterials: string[];
  extraWorks: ExtraWork[];
  renames: Record<string, string>;
  favorites: string[];
  markupPercent: number;
  laborK: number;
  vatPercent: number;
  roundQty: number;
  /* Значения групп могут быть с префиксом раздела: "mat::Имя", "work::Имя / Подгруппа".
     Записи без префикса — наследие, нормализуются на чтении по разделу позиции. */
  groups: Record<string, string>;
  groupOrder: string[];
  posOrder: string[];
  source: string;
  updatedAt: number;
}

export const DEFAULT_ESTIMATE_CONFIG: EstimateConfig = {
  prices: {}, workPrices: {}, buy: {}, workBuy: {}, hidden: [], custom: [], extraMaterials: [], extraWorks: [], renames: {}, favorites: [],
  markupPercent: 0, laborK: 1, vatPercent: 0, roundQty: 0,
  groups: {}, groupOrder: [], posOrder: [], source: '', updatedAt: 0,
};

const KEY = 'electrocalc.estimate.global.v1';

function load(): EstimateConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<EstimateConfig>;
    return {
      ...DEFAULT_ESTIMATE_CONFIG,
      ...raw,
      prices: { ...(raw.prices ?? {}) },
      workPrices: { ...(raw.workPrices ?? {}) },
      buy: { ...(raw.buy ?? {}) },
      workBuy: { ...(raw.workBuy ?? {}) },
      hidden: [...(raw.hidden ?? [])],
      custom: [...(raw.custom ?? [])],
      extraMaterials: [...(raw.extraMaterials ?? [])],
      extraWorks: Array.isArray(raw.extraWorks) ? raw.extraWorks.map((w) => ({ ...w })) : [],
      renames: { ...(raw.renames ?? {}) },
      favorites: [...(raw.favorites ?? [])],
      groups: { ...(raw.groups ?? {}) },
      groupOrder: [...(raw.groupOrder ?? [])],
      posOrder: [...(raw.posOrder ?? [])],
      source: typeof raw.source === 'string' ? raw.source : '',
      updatedAt: Number(raw.updatedAt) || 0,
    };
  } catch { return { ...DEFAULT_ESTIMATE_CONFIG }; }
}
const persist = (c: EstimateConfig) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* quota */ } };

/* Раздел по ключу позиции и нормализация пути группы к виду "sec::Путь". */
export const secOfKey = (k: string): 'mat' | 'work' | 'custom' => (k.startsWith('m:') ? 'mat' : k.startsWith('w:') ? 'work' : 'custom');
export const normGroup = (raw: string, sec: string): string => (raw.includes('::') ? raw : sec + '::' + raw);
export const dispGroup = (p: string): string => (p.includes('::') ? p.slice(p.indexOf('::') + 2) : p);

interface CfgState {
  cfg: EstimateConfig;
  patch: (p: Partial<EstimateConfig>) => void;
  setPrice: (name: string, v: number | null) => void;
  setWorkPrice: (code: string, v: number | null) => void;
  setRename: (key: string, name: string | null) => void;
  addMaterial: (name: string) => void;
  removeMaterial: (name: string) => void;
  addWork: (w: ExtraWork) => void;
  removeWork: (code: string) => void;
  addCustom: (r: EstimateRow) => void;
  patchCustom: (id: string, p: Partial<EstimateRow>) => void;
  removeCustom: (id: string) => void;
  toggleHidden: (key: string) => void;
  toggleFavorite: (key: string) => void;
  setGroup: (key: string, group: string) => void;
  setGroups: (map: Record<string, string>) => void;
  renameGroup: (oldNorm: string, newNorm: string) => void;
  deleteGroup: (norm: string) => void;
  setPosOrder: (keys: string[]) => void;
  replace: (c: EstimateConfig) => void;
  resetAll: () => void;
  resetCoefs: () => void;
}

export const useEstimateConfig = create<CfgState>((set, get) => ({
  cfg: load(),
  patch: (p) => { const c = { ...get().cfg, ...p, updatedAt: Date.now() }; persist(c); set({ cfg: c }); },
  setPrice: (name, v) => {
    const prices = { ...get().cfg.prices };
    if (v === null) delete prices[name]; else prices[name] = v;
    get().patch({ prices });
  },
  setWorkPrice: (code, v) => {
    const workPrices = { ...get().cfg.workPrices };
    if (v === null) delete workPrices[code]; else workPrices[code] = v;
    get().patch({ workPrices });
  },
  setRename: (key, name) => {
    const renames = { ...get().cfg.renames };
    if (name === null || name.trim() === '') delete renames[key]; else renames[key] = name;
    get().patch({ renames });
  },
  addMaterial: (name) => {
    const n = name.trim();
    if (!n) return;
    const c = get().cfg;
    if (MATERIAL_CATALOG.includes(n) || c.extraMaterials.includes(n)) return;
    get().patch({ extraMaterials: [...c.extraMaterials, n] });
  },
  removeMaterial: (name) => {
    const c = get().cfg;
    const prices = { ...c.prices }; delete prices[name];
    const buy = { ...c.buy }; delete buy[name];
    const groups = { ...c.groups }; delete groups['m:' + name];
    const renames = { ...c.renames }; delete renames['m:' + name];
    get().patch({ extraMaterials: c.extraMaterials.filter((x) => x !== name), prices, buy, groups, renames, hidden: c.hidden.filter((k) => k !== 'm:' + name), favorites: c.favorites.filter((k) => k !== 'm:' + name) });
  },
  addWork: (w) => {
    const code = w.code.trim();
    if (!code) return;
    const c = get().cfg;
    if (WORK_CATALOG.some((x) => x.code === code) || c.extraWorks.some((x) => x.code === code)) return;
    const workPrices = { ...c.workPrices };
    if (workPrices[code] === undefined) workPrices[code] = w.price;
    get().patch({ extraWorks: [...c.extraWorks, { ...w, code }], workPrices });
  },
  removeWork: (code) => {
    const c = get().cfg;
    const workPrices = { ...c.workPrices }; delete workPrices[code];
    const workBuy = { ...c.workBuy }; delete workBuy[code];
    const groups = { ...c.groups }; delete groups['w:' + code];
    const renames = { ...c.renames }; delete renames['w:' + code];
    get().patch({ extraWorks: c.extraWorks.filter((x) => x.code !== code), workPrices, workBuy, groups, renames, hidden: c.hidden.filter((k) => k !== 'w:' + code), favorites: c.favorites.filter((k) => k !== 'w:' + code) });
  },
  addCustom: (r) => get().patch({ custom: [...get().cfg.custom, r] }),
  patchCustom: (id, p) => get().patch({ custom: get().cfg.custom.map((r) => (r.id === id ? { ...r, ...p } : r)) }),
  removeCustom: (id) => get().patch({ custom: get().cfg.custom.filter((r) => r.id !== id), hidden: get().cfg.hidden.filter((k) => k !== 'c:' + id), favorites: get().cfg.favorites.filter((k) => k !== 'c:' + id) }),
  toggleHidden: (key) => {
    const h = get().cfg.hidden;
    get().patch({ hidden: h.includes(key) ? h.filter((k) => k !== key) : [...h, key] });
  },
  toggleFavorite: (key) => {
    const f = get().cfg.favorites;
    get().patch({ favorites: f.includes(key) ? f.filter((k) => k !== key) : [...f, key] });
  },
  setGroup: (key, group) => get().patch({ groups: { ...get().cfg.groups, [key]: group } }),
  setGroups: (map) => get().patch({ groups: { ...get().cfg.groups, ...map } }),
  /* Переименование группы внутри её раздела (пути sec::), вместе с подгруппами;
     legacy-дерево с тем же именем убирается из groupOrder, чтобы не воскресать пустой мишенью. */
  renameGroup: (oldNorm, newNorm) => {
    const n = newNorm.trim();
    if (!n || n === oldNorm) return;
    const c = get().cfg;
    const oldDisp = dispGroup(oldNorm);
    const groups: Record<string, string> = {};
    Object.entries(c.groups).forEach(([k, v]) => {
      const cur = normGroup(v, secOfKey(k));
      if (cur === oldNorm) groups[k] = n;
      else if (cur.startsWith(oldNorm + ' / ')) groups[k] = n + cur.slice(oldNorm.length);
      else groups[k] = v;
    });
    const groupOrder = c.groupOrder
      .filter((g) => !(g === oldDisp || g.startsWith(oldDisp + ' / ')))
      .map((g) => (g === oldNorm ? n : g.startsWith(oldNorm + ' / ') ? n + g.slice(oldNorm.length) : g));
    get().patch({ groups, groupOrder });
  },
  /* Удаление группы раздела: позиции уходят в родительскую (или «Прочее» того же раздела);
     из groupOrder убираются и нормализованное дерево раздела, и legacy-дерево с тем же именем. */
  deleteGroup: (norm) => {
    const c = get().cfg;
    const sec = norm.slice(0, norm.indexOf('::') + 2);
    const disp = dispGroup(norm);
    const parent = norm.includes(' / ') ? norm.slice(0, norm.lastIndexOf(' / ')) : sec + 'Прочее';
    const groups: Record<string, string> = {};
    Object.entries(c.groups).forEach(([k, v]) => {
      const cur = normGroup(v, secOfKey(k));
      if (cur === norm || cur.startsWith(norm + ' / ')) groups[k] = parent;
      else groups[k] = v;
    });
    const groupOrder = c.groupOrder.filter((g) =>
      !(g === norm || g.startsWith(norm + ' / ') || g === disp || g.startsWith(disp + ' / ')));
    get().patch({ groups, groupOrder });
  },
  setPosOrder: (keys) => get().patch({ posOrder: keys }),
  replace: (c) => { const n = { ...DEFAULT_ESTIMATE_CONFIG, ...c, renames: { ...(c.renames ?? {}) }, groups: { ...(c.groups ?? {}) }, extraWorks: [...(c.extraWorks ?? [])], favorites: [...(c.favorites ?? [])] }; persist(n); set({ cfg: n }); },
  resetAll: () => { persist(DEFAULT_ESTIMATE_CONFIG); set({ cfg: { ...DEFAULT_ESTIMATE_CONFIG } }); },
  resetCoefs: () => get().patch({ markupPercent: 0, laborK: 1, vatPercent: 0, roundQty: 0 }),
}));

export function materialCatalog(cfg: EstimateConfig): string[] {
  return [...MATERIAL_CATALOG, ...cfg.extraMaterials.filter((n) => !MATERIAL_CATALOG.includes(n))];
}
export function workCatalog(cfg: EstimateConfig): { code: string; name: string; unit: string; price: number }[] {
  return [...WORK_CATALOG, ...cfg.extraWorks.map((w) => ({ code: w.code, name: w.name, unit: w.unit, price: cfg.workPrices[w.code] ?? w.price }))];
}

export function resolveEstimate(local: Estimate | undefined, cfg: EstimateConfig): Effective {
  const L = local ?? {};
  const prices: Record<string, number> = { ...DEFAULT_MATERIAL_PRICES, ...cfg.prices, ...(L.prices ?? {}) };
  const workPrices: Record<string, number> = { ...DEFAULT_WORK_PRICES, ...cfg.workPrices, ...(L.workPrices ?? {}) };
  const buy: Record<string, number> = { ...cfg.buy, ...(L.buy ?? {}) };
  const workBuy: Record<string, number> = { ...cfg.workBuy, ...(L.workBuy ?? {}) };
  const src = (name: string, def: Record<string, number>, g: Record<string, number>, l: Record<string, number> | undefined): Src =>
    l && l[name] !== undefined ? 'local' : g[name] !== undefined ? 'global' : def[name] !== undefined ? 'default' : 'default';
  const priceSrc: Record<string, Src> = {};
  Object.keys(prices).forEach((k) => { priceSrc[k] = src(k, DEFAULT_MATERIAL_PRICES, cfg.prices, L.prices); });
  const workPriceSrc: Record<string, Src> = {};
  Object.keys(workPrices).forEach((k) => { workPriceSrc[k] = src(k, DEFAULT_WORK_PRICES, cfg.workPrices, L.workPrices); });
  const buySrc: Record<string, Src> = {};
  Object.keys(buy).forEach((k) => { buySrc[k] = L.buy?.[k] !== undefined ? 'local' : 'global'; });
  const workBuySrc: Record<string, Src> = {};
  Object.keys(workBuy).forEach((k) => { workBuySrc[k] = L.workBuy?.[k] !== undefined ? 'local' : 'global'; });
  const hidden = Array.from(new Set([...(cfg.hidden ?? []), ...(L.hidden ?? [])]));
  const renames = { ...(cfg.renames ?? {}), ...(L.renames ?? {}) };
  const coef = (lv: number | undefined, gv: number, dv: number): { v: number; s: Src } =>
    lv !== undefined ? { v: lv, s: 'local' } : gv !== dv ? { v: gv, s: 'global' } : { v: gv, s: 'default' };
  const mk = coef(L.markupPercent, cfg.markupPercent, 0);
  const lk = coef(L.laborK, cfg.laborK, 1);
  const vt = coef(L.vatPercent, cfg.vatPercent, 0);
  const rq = coef(L.roundQty, cfg.roundQty, 0);
  return {
    prices, workPrices, buy, workBuy, hidden, renames,
    globalCustom: cfg.custom ?? [], localCustom: L.custom ?? [],
    markupPercent: mk.v, laborK: lk.v, vatPercent: vt.v, roundQty: rq.v,
    extraWorks: [...(cfg.extraWorks ?? [])],
    favorites: [...(cfg.favorites ?? [])],
    priceSrc, workPriceSrc, buySrc, workBuySrc,
    coefSrc: { markup: mk.s, labor: lk.s, vat: vt.s, round: rq.s },
  };
}
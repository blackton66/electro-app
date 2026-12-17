import { create } from 'zustand';

/* Настройки закупки: кратность упаковки по материалу и дефолты по единице измерения,
   плюс переопределение закупочной цены. Хранятся в localStorage. */
export interface PurchaseConfig {
  packs: Record<string, number>;        // имя материала -> кратность упаковки
  unitDefaults: Record<string, number>; // единица -> кратность по умолчанию
  buyOverride: Record<string, number>;  // имя материала -> закупочная цена за единицу
}

export const DEFAULT_UNIT_PACKS: Record<string, number> = {
  'м': 100, 'м2': 10, 'м²': 10, 'шт': 100, 'кг': 25, 'л': 10, 'компл': 1, 'уп': 1,
};

const KEY = 'electrocalc.purchase.v1';

function load(): PurchaseConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<PurchaseConfig>;
    return {
      packs: { ...(raw.packs ?? {}) },
      unitDefaults: { ...DEFAULT_UNIT_PACKS, ...(raw.unitDefaults ?? {}) },
      buyOverride: { ...(raw.buyOverride ?? {}) },
    };
  } catch {
    return { packs: {}, unitDefaults: { ...DEFAULT_UNIT_PACKS }, buyOverride: {} };
  }
}
const persist = (c: PurchaseConfig) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* quota */ } };

interface State {
  cfg: PurchaseConfig;
  setPack: (name: string, per: number) => void;
  setUnitDefault: (unit: string, per: number) => void;
  setBuy: (name: string, price: number) => void;
  reset: () => void;
}

export const usePurchase = create<State>((set, get) => ({
  cfg: load(),
  setPack: (name, per) => {
    const c = { ...get().cfg, packs: { ...get().cfg.packs } };
    if (per > 0) c.packs[name] = per; else delete c.packs[name];
    persist(c); set({ cfg: c });
  },
  setUnitDefault: (unit, per) => {
    const c = { ...get().cfg, unitDefaults: { ...get().cfg.unitDefaults, [unit]: per > 0 ? per : 1 } };
    persist(c); set({ cfg: c });
  },
  setBuy: (name, price) => {
    const c = { ...get().cfg, buyOverride: { ...get().cfg.buyOverride } };
    if (price >= 0) c.buyOverride[name] = price; else delete c.buyOverride[name];
    persist(c); set({ cfg: c });
  },
  reset: () => {
    const c = { packs: {}, unitDefaults: { ...DEFAULT_UNIT_PACKS }, buyOverride: {} };
    persist(c); set({ cfg: c });
  },
}));

export const packFor = (cfg: PurchaseConfig, name: string, unit: string): number =>
  cfg.packs[name] ?? cfg.unitDefaults[unit] ?? 1;
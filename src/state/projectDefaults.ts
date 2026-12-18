import { create } from 'zustand';
import type { RouteMode, WallType } from '../model/types';

export type LenUnit = 'mm' | 'cm' | 'm';

/* Глобальные значения для НОВЫХ проектов и для отображения длин.
   Хранятся в localStorage, как настройки сметы. */
export interface ProjectDefaults {
  ceilingMm: number;
  wallOffsetMm: number;
  voltage: number;
  reservePercent: number;
  routeMode: RouteMode;
  newWallThicknessMm: number;
  newWallType: WallType;
  minRoomAreaM2: number;
  displayUnit: LenUnit;
}

export const DEFAULT_PROJECT_DEFAULTS: ProjectDefaults = {
  ceilingMm: 2700,
  wallOffsetMm: 200,
  voltage: 230,
  reservePercent: 10,
  routeMode: 'boxes',
  newWallThicknessMm: 100,
  newWallType: 'partition',
  minRoomAreaM2: 1.5,
  displayUnit: 'mm',
};

const KEY = 'electrocalc.project.defaults.v1';

function load(): ProjectDefaults {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ProjectDefaults>;
    const d = { ...DEFAULT_PROJECT_DEFAULTS, ...raw };
    if (d.displayUnit !== 'mm' && d.displayUnit !== 'cm' && d.displayUnit !== 'm') d.displayUnit = 'mm';
    return d;
  } catch {
    return { ...DEFAULT_PROJECT_DEFAULTS };
  }
}
const persist = (d: ProjectDefaults) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* quota */ } };

interface State {
  def: ProjectDefaults;
  patch: (p: Partial<ProjectDefaults>) => void;
  reset: () => void;
}

export const useProjectDefaults = create<State>((set, get) => ({
  def: load(),
  patch: (p) => { const d = { ...get().def, ...p }; persist(d); set({ def: d }); },
  reset: () => { persist(DEFAULT_PROJECT_DEFAULTS); set({ def: { ...DEFAULT_PROJECT_DEFAULTS } }); },
}));

export const getProjectDefaults = (): ProjectDefaults => useProjectDefaults.getState().def;
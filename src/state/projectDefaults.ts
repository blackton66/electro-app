import { create } from 'zustand';
import type { RouteMode, WallType } from '../model/types';

/* Глобальные значения для НОВЫХ проектов (и для полей, отсутствующих в импорте).
   Хранятся в localStorage, как настройки сметы. Закрывает боль «поставил 2500 — снова 2700». */
export interface ProjectDefaults {
  ceilingMm: number;
  wallOffsetMm: number;
  voltage: number;
  reservePercent: number;
  routeMode: RouteMode;
  newWallThicknessMm: number;
  newWallType: WallType;
  minRoomAreaM2: number;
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
};

const KEY = 'electrocalc.project.defaults.v1';

function load(): ProjectDefaults {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ProjectDefaults>;
    return { ...DEFAULT_PROJECT_DEFAULTS, ...raw };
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

/* Для не-React кода (normalizePlanData). */
export const getProjectDefaults = (): ProjectDefaults => useProjectDefaults.getState().def;
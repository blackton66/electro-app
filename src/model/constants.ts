import type { CircuitType, PointKind, RoomKind, RouteMode, WallType } from './types';
export const BUILD = 'v72-point-dims';
export const WALL_KINDS: PointKind[] = ['socket', 'switch', 'weak', 'bra', 'panel'];
export const WET_KINDS: RoomKind[] = ['bath', 'wc'];
export const BREAKER_OPTIONS = [6, 10, 16, 20, 25, 32, 40, 50, 63];
export const ROUTE_MODES: { mode: RouteMode; label: string; hint: string }[] = [
  { mode: 'boxes', label: 'Авто · с коробками', hint: 'Коробка ставится на трассовую линию той стены, где стоят точки (200 мм от поверхности), над группой точек. Каждая розетка — своим кабелем из коробки. Светильники потолка — шлейфом от выключателя, бра — своим кабелем. Лимит кабелей в коробке соблюдается, при переполнении добавляется коробка.' },
  { mode: 'direct', label: 'Авто · без коробок', hint: 'Шлейф от щита по точкам без коробок. Отступление от правила «розетка только через коробку».' },
  { mode: 'manual', label: 'Коробки мои, питание авто', hint: 'Коробки ставите вы над точками (200 мм от стены) и назначаете им линию. Питание точек строится автоматически через ближайшую вашу коробку со свободным местом. Связи «Питание от» и ручные трассы имеют приоритет.' },
];
export const routeModeInfo = (m: RouteMode) => ROUTE_MODES.find((x) => x.mode === m) ?? ROUTE_MODES[0];
export const WALL_PRESETS: { label: string; thickness: number; type: WallType }[] = [
  { label: 'Несущая 380', thickness: 380, type: 'bearing' },
  { label: 'Несущая 250', thickness: 250, type: 'bearing' },
  { label: 'Перегородка 150', thickness: 150, type: 'partition' },
  { label: 'Перегородка 100', thickness: 100, type: 'partition' },
  { label: 'Перегородка 80', thickness: 80, type: 'partition' },
];
export const ROUTE_OFFSETS = [100, 150, 200, 250, 300];
export const ROUTE_QUALITY: { label: string; cell: number }[] = [
  { label: 'Быстро · 150 мм', cell: 150 },
  { label: 'Стандарт · 100 мм', cell: 100 },
  { label: 'Точно · 60 мм', cell: 60 },
];
export const POINT_KINDS: { kind: PointKind; label: string; color: string; power: number; height: number }[] = [
  { kind: 'socket', label: 'Розетка', color: '#e74c3c', power: 100, height: 300 },
  { kind: 'switch', label: 'Выключатель', color: '#f39c12', power: 0, height: 900 },
  { kind: 'light', label: 'Светильник', color: '#f1c40f', power: 50, height: 2700 },
  { kind: 'bra', label: 'Бра', color: '#e91e63', power: 40, height: 1800 },
  { kind: 'panel', label: 'Щит', color: '#8e44ad', power: 0, height: 1500 },
  { kind: 'junction', label: 'Коробка', color: '#16a085', power: 0, height: 2700 },
  { kind: 'weak', label: 'Слаботочка', color: '#2980b9', power: 0, height: 300 },
];
export const kindInfo = (k: PointKind) => POINT_KINDS.find((i) => i.kind === k) ?? POINT_KINDS[0];
/* Силовая линия приборов: базовое сечение 2,5 мм²; варочная (≥6 кВт) форсируется до 6 мм² в расчёте. */
export const CIRCUIT_TYPES: { type: CircuitType; label: string; ks: number; rcd: boolean; weak: boolean; minSec: number }[] = [
  { type: 'light', label: 'Освещение', ks: 0.9, rcd: false, weak: false, minSec: 1.5 },
  { type: 'socket', label: 'Розетки', ks: 0.7, rcd: true, weak: false, minSec: 2.5 },
  { type: 'dedicated', label: 'Силовая линия (приборы)', ks: 1, rcd: true, weak: false, minSec: 2.5 },
  { type: 'weak', label: 'Слаботочка', ks: 1, rcd: false, weak: true, minSec: 0 },
];
export const circuitInfo = (t: CircuitType) => CIRCUIT_TYPES.find((i) => i.type === t) ?? CIRCUIT_TYPES[1];
export const CIRCUIT_COLORS = ['#e74c3c', '#2980b9', '#27ae60', '#8e44ad', '#f39c12', '#16a085', '#c0392b', '#2c3e50', '#d35400', '#7f8c8d'];
export const circuitColor = (i: number) => CIRCUIT_COLORS[((i % CIRCUIT_COLORS.length) + CIRCUIT_COLORS.length) % CIRCUIT_COLORS.length];
export const ROOM_COLORS = ['#2980b9', '#27ae60', '#8e44ad', '#d35400', '#16a085', '#c0392b', '#2c3e50', '#f39c12', '#7f8c8d', '#e91e63'];
export const roomColor = (i: number) => ROOM_COLORS[((i % ROOM_COLORS.length) + ROOM_COLORS.length) % ROOM_COLORS.length];
export const ROOM_KINDS: RoomKind[] = ['living', 'kitchen', 'corridor', 'bath', 'wc', 'storage', 'balcony', 'office', 'other'];
export const KIND_LABEL: Record<RoomKind, string> = {
  living: 'жилая', kitchen: 'кухня', corridor: 'коридор', bath: 'ванная', wc: 'с/у',
  storage: 'кладовая', balcony: 'балкон', office: 'кабинет', other: 'прочее',
};

/* Пресеты силовых приборов: мощность и высота установки.
   Варочная (7 кВт) получает 6 мм², остальные приборы — 2,5 мм². */
export const APPLIANCE_PRESETS: { id: string; label: string; powerW: number; heightMm: number }[] = [
  { id: 'hob', label: 'Варочная поверхность', powerW: 7000, heightMm: 300 },
  { id: 'oven', label: 'Духовой шкаф', powerW: 3500, heightMm: 600 },
  { id: 'water', label: 'Водонагреватель', powerW: 2000, heightMm: 300 },
  { id: 'washer', label: 'Стиральная машина', powerW: 2000, heightMm: 300 },
  { id: 'dish', label: 'Посудомоечная машина', powerW: 2000, heightMm: 300 },
  { id: 'ac', label: 'Кондиционер', powerW: 1500, heightMm: 2000 },
  { id: 'dryer', label: 'Сушильная машина', powerW: 2500, heightMm: 300 },
  { id: 'floorheat', label: 'Тёплый пол (терморегулятор)', powerW: 1500, heightMm: 900 },
];
export const appliancePreset = (id: string) => APPLIANCE_PRESETS.find((a) => a.id === id);
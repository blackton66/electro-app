import { useProjectDefaults, type LenUnit } from './projectDefaults';

export type { LenUnit };

export const unitLabel = (u: LenUnit): string => (u === 'mm' ? 'мм' : u === 'cm' ? 'см' : 'м');

export const toUnit = (mm: number, u: LenUnit): number => (u === 'mm' ? mm : u === 'cm' ? mm / 10 : mm / 1000);

const trim = (s: string) => s.replace(/\.?0+$/, '');

/** Формат длины: вход в мм, вывод в текущей единице отображения без хвостовых нулей. */
export function fmtLen(mm: number, u?: LenUnit): string {
  const unit = u ?? useProjectDefaults.getState().def.displayUnit;
  const v = toUnit(mm, unit);
  const d = unit === 'mm' ? 0 : unit === 'cm' ? 1 : 2;
  const r = Math.round(v * 10 ** d) / 10 ** d;
  return trim(r.toFixed(d));
}

/** То же + подпись единицы. */
export const fmtLenU = (mm: number, u?: LenUnit): string => {
  const unit = u ?? useProjectDefaults.getState().def.displayUnit;
  return fmtLen(mm, unit) + ' ' + unitLabel(unit);
};

/** Перевод метров (из расчётов calcAll) в мм для fmtLen. */
export const fmtLenM = (m: number, u?: LenUnit): string => fmtLen(m * 1000, u);

export const useDisplayUnit = (): LenUnit => useProjectDefaults((s) => s.def.displayUnit);
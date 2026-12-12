import type { PlanData } from '../model/types';
import { blockKinds, blockPosts, isBlockKind, resizeKeys } from '../model/helpers';
import { countAll } from './prices';
import type { CircuitCalc } from './electric';
export interface MaterialRow { name: string; unit: string; qty: number; }

export function buildMaterials(data: PlanData, calcs: CircuitCalc[]): MaterialRow[] {
  const map = new Map<string, { unit: string; qty: number }>();
  const add = (n: string, u: string, q: number) => { if (!n || q <= 0) return; const c = map.get(n); if (c) c.qty += q; else map.set(n, { unit: u, qty: q }); };
  calcs.forEach((c) => add(c.cable, 'м', c.meters));
  const cnt = countAll(data, calcs);
  add('Коробка распределительная (авто)', 'шт', data.points.filter((b) => b.kind === 'junction' && b.auto).length);
  add('Коробка распределительная (ручная)', 'шт', data.points.filter((b) => b.kind === 'junction' && !b.auto).length);
  // сварка вместо клемм: 1 сварка = 1 колпачок
  add('Колпачок защитный (СК)', 'шт', cnt.welds);
  add('Подрозетник (лунка)', 'шт', cnt.holes);
  const frames = new Map<number, number>();
  const swm = new Map<number, number>();
  data.points.forEach((p) => {
    if (p.kind === 'light') add('Вывод светильника', 'шт', 1);
    if (p.kind === 'bra') add('Вывод бра', 'шт', blockPosts(p));
    if (isBlockKind(p.kind) || blockKinds(p).some(isBlockKind)) {
      const n = blockPosts(p);
      frames.set(n, (frames.get(n) ?? 0) + 1);
      const ks = resizeKeys(p.postKeys ?? [1], n);
      blockKinds(p).forEach((k, i) => { if (k === 'switch') swm.set(ks[i], (swm.get(ks[i]) ?? 0) + 1); });
    }
  });
  frames.forEach((q, n) => add(`Рамка ${n} пост.`, 'шт', q));
  add('Механизм розетки', 'шт', cnt.sock);
  add('Механизм слаботочки', 'шт', cnt.weak);
  swm.forEach((q, k) => add(`Выключатель ${k}-кл`, 'шт', q));
  calcs.forEach((c) => { if (c.breaker) add(`Автомат ${c.breaker} А`, 'шт', 1); if (c.rcd) add(`УЗО ${c.rcd}`, 'шт', 1); });
  if (cnt.planM > 0) add('Клипса/хомут крепления (шаг 400 мм)', 'шт', Math.ceil(cnt.planM / 0.4));
  if (cnt.dropM > 0) add('Гофра ПВХ 16 мм (опуски)', 'м', cnt.dropM);
  return [...map.entries()].map(([name, v]) => ({ name, unit: v.unit, qty: Math.round(v.qty * 100) / 100 })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}
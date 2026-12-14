import type { EstimateRow, PlanData } from '../model/types';
import { blockKinds, blockPosts, isBlockKind } from '../model/helpers';
import { buildMaterials } from './materials';
import type { CircuitCalc } from './electric';

export interface WorkRow { code: string; name: string; unit: string; qty: number; }
/* Пользовательская позиция каталога работ (создаётся в «Смете по умолчанию»). */
export interface ExtraWork { code: string; name: string; unit: string; price: number; }
export interface Counters {
  holes: number; sock: number; weak: number; swm: number; lights: number; bras: number;
  boxes: number; welds: number; planM: number; dropM: number; chaseM: number; lines: number; frames: number;
}
export function countAll(data: PlanData, calcs: CircuitCalc[]): Counters {
  let holes = 0, sock = 0, weak = 0, swm = 0, lights = 0, bras = 0, frames = 0;
  data.points.forEach((p) => {
    if (p.kind === 'light') lights += 1;
    if (p.kind === 'bra') bras += blockPosts(p);
    if (isBlockKind(p.kind) || blockKinds(p).some(isBlockKind)) {
      const n = blockPosts(p);
      holes += n; frames += 1;
      blockKinds(p).forEach((k) => {
        if (k === 'socket') sock += 1;
        if (k === 'weak') weak += 1;
        if (k === 'switch') swm += 1;
      });
    }
  });
  const boxes = data.points.filter((p) => p.kind === 'junction').length;
  const jumps = data.points.reduce((s, p) => s + (isBlockKind(p.kind) || blockKinds(p).some(isBlockKind) ? Math.max(0, blockPosts(p) - 1) : 0), 0);
  return {
    holes, sock, weak, swm, lights, bras, boxes, frames,
    welds: boxes * 3 + jumps * 3,
    planM: calcs.reduce((s, c) => s + c.planMeters, 0),
    dropM: calcs.reduce((s, c) => s + c.dropMeters, 0),
    chaseM: calcs.reduce((s, c) => s + c.chaseMeters, 0),
    lines: calcs.length,
  };
}

/* Прокладка считается сразу «план + опуски» по сечению кабеля; штробление и заделка — две строки. */
export const WORK_CATALOG: { code: string; name: string; unit: string; price: number }[] = [
  { code: 'W-CAB-WEAK', name: 'Прокладка слаботочного кабеля (план + опуски)', unit: 'м', price: 50 },
  { code: 'W-CAB-CEIL', name: 'Прокладка кабеля до 2,5 мм² (план + опуски)', unit: 'м', price: 60 },
  { code: 'W-CAB-4', name: 'Прокладка кабеля 4 мм² (план + опуски)', unit: 'м', price: 75 },
  { code: 'W-CAB-6', name: 'Прокладка кабеля от 6 мм² (план + опуски)', unit: 'м', price: 100 },
  { code: 'W-SHTROB', name: 'Штробление стен под опуски', unit: 'м', price: 350 },
  { code: 'W-ZADEL', name: 'Заделка штроб', unit: 'м', price: 150 },
  { code: 'W-BOX-MNT', name: 'Монтаж распаячной коробки', unit: 'шт', price: 250 },
  { code: 'W-WELD', name: 'Сварка стыков жил в коробках и блоках', unit: 'шт', price: 35 },
  { code: 'W-POD', name: 'Установка подрозетника (лунка)', unit: 'шт', price: 120 },
  { code: 'W-SOCK', name: 'Монтаж механизма розетки с рамкой', unit: 'шт', price: 250 },
  { code: 'W-SW', name: 'Монтаж выключателя', unit: 'шт', price: 250 },
  { code: 'W-WEAK', name: 'Монтаж слаботочной розетки', unit: 'шт', price: 300 },
  { code: 'W-LIGHT', name: 'Монтаж светильника потолочного', unit: 'шт', price: 450 },
  { code: 'W-BRA', name: 'Монтаж бра', unit: 'шт', price: 400 },
  { code: 'W-PANEL', name: 'Сборка и маркировка щита', unit: 'компл', price: 4500 },
  { code: 'W-LINE', name: 'Прозвонка и маркировка линий', unit: 'линия', price: 150 },
];
/* Ручная строка ввода: подъездный щит → квартирный, кабель всегда 6 мм². */
export const INPUT_WORK_CODE = 'W-INPUT';
export const INPUT_WORK_NAME = 'Прокладка вводного кабеля 6 мм² (подъездный щит → квартирный)';
export const INPUT_MAT_KEY = 'm:INPUT-CABLE';
export const INPUT_MAT_NAME = 'Кабель вводной ВВГнг(А)-LS 3×6';
export const INPUT_MAT_BASE = 'ВВГнг(А)-LS 3×6';
export const DEFAULT_WORK_PRICES: Record<string, number> = {
  ...Object.fromEntries(WORK_CATALOG.map((w) => [w.code, w.price])),
  [INPUT_WORK_CODE]: 100,
};

/* Сечение из марки кабеля («ВВГнг(А)-LS 3×2.5» → 2.5) без регулярных выражений. */
export const cableSec = (cable: string): number => {
  const tail = cable.split('×')[1] ?? cable.split('x')[1] ?? cable.split('х')[1] ?? '';
  return Number(tail.replace(',', '.')) || 0;
};

export function buildWorks(data: PlanData, calcs: CircuitCalc[], extra: ExtraWork[] = []): WorkRow[] {
  const c = countAll(data, calcs);
  let mWeak = 0, m25 = 0, m4 = 0, m6 = 0;
  calcs.forEach((cc) => {
    const m = cc.planMeters + cc.dropMeters;
    if (cc.circuit.type === 'weak') { mWeak += m; return; }
    const sec = cableSec(cc.cable);
    if (sec >= 6) m6 += m;
    else if (sec >= 4) m4 += m;
    else m25 += m;
  });
  const q: Record<string, number> = {
    'W-CAB-WEAK': mWeak, 'W-CAB-CEIL': m25, 'W-CAB-4': m4, 'W-CAB-6': m6,
    'W-SHTROB': c.chaseM, 'W-ZADEL': c.chaseM,
    'W-BOX-MNT': c.boxes, 'W-WELD': c.welds,
    'W-POD': c.holes, 'W-SOCK': c.sock, 'W-SW': c.swm, 'W-WEAK': c.weak,
    'W-LIGHT': c.lights, 'W-BRA': c.bras, 'W-PANEL': 1, 'W-LINE': c.lines,
  };
  const base = WORK_CATALOG.map((w) => ({ code: w.code, name: w.name, unit: w.unit, qty: q[w.code] ?? 0 }));
  /* Пользовательские работы: объём по плану не считается, количество задаётся в заказе. */
  extra.forEach((w) => base.push({ code: w.code, name: w.name, unit: w.unit, qty: 0 }));
  return base;
}

const RCDS = [16, 25, 40, 63, 80];
export const MATERIAL_CATALOG: string[] = [
  'ВВГнг(А)-LS 3×1.5', 'ВВГнг(А)-LS 3×2.5', 'ВВГнг(А)-LS 3×4', 'ВВГнг(А)-LS 3×6', 'ВВГнг(А)-LS 3×10', 'UTP cat5e',
  'Коробка распределительная (авто)', 'Коробка распределительная (ручная)', 'Колпачок защитный (СК)',
  'Подрозетник (лунка)', 'Механизм розетки', 'Механизм слаботочки',
  'Рамка 1 пост.', 'Рамка 2 пост.', 'Рамка 3 пост.', 'Рамка 4 пост.', 'Рамка 5 пост.', 'Рамка 6 пост.',
  'Выключатель 1-кл', 'Выключатель 2-кл', 'Выключатель 3-кл',
  'Клипса/хомут крепления (шаг 400 мм)', 'Гофра ПВХ 16 мм (опуски)',
  ...[6, 10, 16, 20, 25, 32, 40, 50, 63].map((a) => `Автомат ${a} А`),
  ...RCDS.flatMap((r) => [10, 30].map((ma) => `УЗО ${r} А ${ma} мА`)),
];
export const DEFAULT_MATERIAL_PRICES: Record<string, number> = {
  'ВВГнг(А)-LS 3×1.5': 62, 'ВВГнг(А)-LS 3×2.5': 88, 'ВВГнг(А)-LS 3×4': 132, 'ВВГнг(А)-LS 3×6': 195, 'ВВГнг(А)-LS 3×10': 320,
  'UTP cat5e': 35,
  'Коробка распределительная (авто)': 45, 'Коробка распределительная (ручная)': 45,
  'Колпачок защитный (СК)': 6, 'Подрозетник (лунка)': 18,
  'Механизм розетки': 260, 'Механизм слаботочки': 380,
  'Рамка 1 пост.': 110, 'Рамка 2 пост.': 160, 'Рамка 3 пост.': 210, 'Рамка 4 пост.': 260, 'Рамка 5 пост.': 320, 'Рамка 6 пост.': 380,
  'Выключатель 1-кл': 300, 'Выключатель 2-кл': 380, 'Выключатель 3-кл': 460,
  'Клипса/хомут крепления (шаг 400 мм)': 4, 'Гофра ПВХ 16 мм (опуски)': 14,
  'Автомат 6 А': 320, 'Автомат 10 А': 320, 'Автомат 16 А': 320, 'Автомат 20 А': 340, 'Автомат 25 А': 340,
  'Автомат 32 А': 380, 'Автомат 40 А': 450, 'Автомат 50 А': 520, 'Автомат 63 А': 620,
  ...Object.fromEntries(RCDS.flatMap((r) => [10, 30].map((ma) => [`УЗО ${r} А ${ma} мА`, 1600 + r * 12 + (ma === 10 ? 400 : 0)]))),
};

export interface TemplateRow { section: 'mat' | 'work'; name: string; unit: string; qty: number; price: number; }
export const ESTIMATE_TEMPLATES: { id: string; name: string; rows: TemplateRow[] }[] = [
  { id: 'consum', name: 'Расходные материалы (комплект)', rows: [{ section: 'mat', name: 'Расходные материалы: крепёж, гофра, изоляция, колпачки, маркировка', unit: 'компл', qty: 1, price: 3500 }] },
  { id: 'turnkey', name: 'Электромонтаж под ключ (укрупнённо)', rows: [{ section: 'work', name: 'Электромонтажные работы по проекту (комплекс)', unit: 'компл', qty: 1, price: 45000 }] },
  { id: 'delivery', name: 'Доставка и подъём материалов', rows: [{ section: 'mat', name: 'Доставка и подъём материалов', unit: 'рейс', qty: 1, price: 1500 }] },
  { id: 'demo', name: 'Демонтаж старой электрики', rows: [{ section: 'work', name: 'Демонтаж существующей проводки и точек', unit: 'точка', qty: 10, price: 250 }] },
  { id: 'design', name: 'Проект и исполнительная документация', rows: [{ section: 'work', name: 'Рабочий проект, схемы, исполнительная документация', unit: 'компл', qty: 1, price: 12000 }] },
  { id: 'shtrob', name: 'Штробление и заделка (доп. объём)', rows: [{ section: 'work', name: 'Штробление стен и заделка штроб (доп. объём)', unit: 'м', qty: 20, price: 350 }] },
];

export const roundUp = (q: number, step: number) => (step > 0 ? Math.ceil(q / step) * step : Math.round(q * 100) / 100);

export type Src = 'local' | 'global' | 'default';
export interface Effective {
  prices: Record<string, number>; workPrices: Record<string, number>;
  buy: Record<string, number>; workBuy: Record<string, number>;
  hidden: string[]; globalCustom: EstimateRow[]; localCustom: EstimateRow[];
  renames: Record<string, string>;
  markupPercent: number; laborK: number; vatPercent: number; roundQty: number;
  extraWorks: ExtraWork[];
  priceSrc: Record<string, Src>; workPriceSrc: Record<string, Src>;
  buySrc: Record<string, Src>; workBuySrc: Record<string, Src>;
  coefSrc: { markup: Src; labor: Src; vat: Src; round: Src };
}
export interface EstLine {
  key: string; section: 'mat' | 'work'; name: string; baseName: string; unit: string;
  calcQty: number; qty: number; price: number; sum: number;
  priceSrc: Src; qtySrc: Src | 'calc'; custom: boolean; globalRow: boolean; rowId?: string; renamed: boolean;
}
export interface EstTotals { mat: number; work: number; markup: number; laborAdj: number; vat: number; total: number; }

export const isInputLine = (key: string) => key === 'w:' + INPUT_WORK_CODE || key === INPUT_MAT_KEY;

export function buildEstimate(data: PlanData, calcs: CircuitCalc[], eff: Effective): { lines: EstLine[]; totals: EstTotals } {
  const lines: EstLine[] = [];
  const disp = (key: string, base: string) => { const r = eff.renames[key]; return r && r.trim() ? r : base; };
  for (const m of buildMaterials(data, calcs)) {
    const key = 'm:' + m.name;
    if (eff.hidden.includes(key)) continue;
    const ov = eff.buy[m.name];
    const qty = ov ?? roundUp(m.qty, eff.roundQty);
    const price = eff.prices[m.name] ?? 0;
    lines.push({
      key, section: 'mat', name: disp(key, m.name), baseName: m.name, unit: m.unit, calcQty: m.qty, qty, price, sum: qty * price,
      priceSrc: eff.priceSrc[m.name] ?? 'default', qtySrc: ov === undefined ? 'calc' : (eff.buySrc[m.name] ?? 'global'), custom: false, globalRow: false, renamed: !!eff.renames[key],
    });
  }
  for (const w of buildWorks(data, calcs, eff.extraWorks)) {
    const key = 'w:' + w.code;
    if (eff.hidden.includes(key)) continue;
    const ov = eff.workBuy[w.code];
    const qty = ov ?? roundUp(w.qty, eff.roundQty);
    const price = eff.workPrices[w.code] ?? 0;
    lines.push({
      key, section: 'work', name: disp(key, w.name), baseName: w.name, unit: w.unit, calcQty: w.qty, qty, price, sum: qty * price,
      priceSrc: eff.workPriceSrc[w.code] ?? 'default', qtySrc: ov === undefined ? 'calc' : (eff.workBuySrc[w.code] ?? 'global'), custom: false, globalRow: false, renamed: !!eff.renames[key],
    });
  }
  /* Ручной ввод: подъездный щит → квартирный, кабель 6 мм². Две строки: работа и кабель. */
  const inputM = Math.max(0, data.estimate?.inputM ?? 0);
  if (inputM > 0) {
    const wKey = 'w:' + INPUT_WORK_CODE;
    const wOv = eff.workBuy[INPUT_WORK_CODE];
    const wQty = wOv ?? roundUp(inputM, eff.roundQty);
    const wPrice = eff.workPrices[INPUT_WORK_CODE] ?? DEFAULT_WORK_PRICES[INPUT_WORK_CODE];
    lines.push({
      key: wKey, section: 'work', name: disp(wKey, INPUT_WORK_NAME), baseName: INPUT_WORK_NAME, unit: 'м', calcQty: inputM, qty: wQty, price: wPrice, sum: wQty * wPrice,
      priceSrc: eff.workPriceSrc[INPUT_WORK_CODE] ?? 'default', qtySrc: wOv === undefined ? 'calc' : (eff.workBuySrc[INPUT_WORK_CODE] ?? 'global'), custom: false, globalRow: false, renamed: !!eff.renames[wKey],
    });
    const mOv = eff.buy['INPUT-CABLE'];
    const mQty = mOv ?? roundUp(inputM, eff.roundQty);
    const mPrice = eff.prices[INPUT_MAT_BASE] ?? DEFAULT_MATERIAL_PRICES[INPUT_MAT_BASE] ?? 0;
    lines.push({
      key: INPUT_MAT_KEY, section: 'mat', name: disp(INPUT_MAT_KEY, INPUT_MAT_NAME), baseName: INPUT_MAT_BASE, unit: 'м', calcQty: inputM, qty: mQty, price: mPrice, sum: mQty * mPrice,
      priceSrc: eff.priceSrc[INPUT_MAT_BASE] ?? 'default', qtySrc: mOv === undefined ? 'calc' : (eff.buySrc['INPUT-CABLE'] ?? 'global'), custom: false, globalRow: false, renamed: !!eff.renames[INPUT_MAT_KEY],
    });
  }
  const pushCustom = (r: EstimateRow, globalRow: boolean) => {
    const key = 'c:' + r.id;
    if (eff.hidden.includes(key)) return;
    lines.push({
      key, section: r.section, name: disp(key, r.name), baseName: r.name, unit: r.unit, calcQty: r.qty, qty: r.qty, price: r.price,
      sum: r.qty * r.price, priceSrc: globalRow ? 'global' : 'local', qtySrc: globalRow ? 'global' : 'local',
      custom: true, globalRow, rowId: r.id, renamed: !!eff.renames[key],
    });
  };
  eff.globalCustom.forEach((r) => pushCustom(r, true));
  eff.localCustom.forEach((r) => pushCustom(r, false));

  const mat = lines.filter((l) => l.section === 'mat').reduce((s, l) => s + l.sum, 0);
  const workBase = lines.filter((l) => l.section === 'work').reduce((s, l) => s + l.sum, 0);
  const markup = mat * (eff.markupPercent / 100);
  const laborAdj = workBase * (eff.laborK - 1);
  const work = workBase + laborAdj;
  const vat = (mat + markup + work) * (eff.vatPercent / 100);
  return { lines, totals: { mat, work, markup, laborAdj, vat, total: mat + markup + work + vat } };
}

/* Состав сметы заказа: ручной режим (по умолчанию) — только добавленные строки расчёта + свои строки;
   авторежим — все строки расчёта кроме скрытых. Строки ввода присутствуют всегда, пока задана длина. */
export function composeEstimate(data: PlanData, calcs: CircuitCalc[], eff: Effective): { lines: EstLine[]; totals: EstTotals } {
  const full = buildEstimate(data, calcs, eff);
  const manual = data.estimate?.manual !== false;
  const picked = new Set(data.estimate?.picked ?? []);
  const lines = full.lines.filter((l) => (l.custom || isInputLine(l.key) ? true : manual ? picked.has(l.key) : true));
  const mat = lines.filter((l) => l.section === 'mat').reduce((s, l) => s + l.sum, 0);
  const workBase = lines.filter((l) => l.section === 'work').reduce((s, l) => s + l.sum, 0);
  const markup = mat * (eff.markupPercent / 100);
  const laborAdj = workBase * (eff.laborK - 1);
  const work = workBase + laborAdj;
  const vat = (mat + markup + work) * (eff.vatPercent / 100);
  return { lines, totals: { mat, work, markup, laborAdj, vat, total: mat + markup + work + vat } };
}
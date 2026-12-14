import * as XLSX from 'xlsx';

export interface PriceRow { idx: number; group: string; name: string; unit: string; price: number; pack: number; }
export interface WorkbookData { sheetNames: string[]; works: PriceRow[]; materials: PriceRow[]; }

const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '').replace(/[\s\u00A0]/g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  return s ? Number(s) || 0 : 0;
};
const str = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

export const normName = (s: string) =>
  s.toLowerCase().replace(/ё/g, 'е').replace(/×/g, 'x').replace(/х/g, 'x').replace(/,/g, '.').replace(/[^a-zа-я0-9.x]/gi, '');

export const packOfRow = (name: string, unit: string): number => {
  const m = name.match(/бухта\s*(\d+)\s*м/i) ?? name.match(/упак\.?\s*(\d+)\s*шт/i) ?? name.match(/\(\s*(\d+)\s*шт\s*\)/i);
  if (m) return Number(m[1]);
  if (/шт/i.test(unit) && /бухта/i.test(name)) return 100;
  return 1;
};

function parsePriceSheet(rows: unknown[][]): PriceRow[] {
  const out: PriceRow[] = [];
  let group = '';
  rows.forEach((r, i) => {
    const a = str(r[0]), b = str(r[1]), c = str(r[2]);
    if (!a) return;
    if (/^(Работа|Ед|Цена|№|Расходные материалы|Метизы|Примечание)/i.test(a) && !b && !c) return;
    if (!b && !c) { group = a; return; }
    const price = num(c);
    if (!price) return;
    out.push({ idx: i, group, name: a, unit: b || 'шт', price, pack: packOfRow(a, b) });
  });
  return out;
}

export async function readEstimateWorkbook(file: File): Promise<WorkbookData> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const pick = (re: RegExp) => wb.SheetNames.find((n) => re.test(n)) ?? '';
  const sheet = (n: string) => (n ? (XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, defval: '' }) as unknown[][]) : []);
  return {
    sheetNames: wb.SheetNames,
    works: parsePriceSheet(sheet(pick(/таблица.*электрик/i))),
    materials: parsePriceSheet(sheet(pick(/расходники.*электрик/i))),
  };
}

export const unitPriceOfRow = (r: PriceRow, packOverride: number) => {
  const pack = packOverride > 0 ? packOverride : r.pack;
  return pack > 0 ? Math.round((r.price / pack) * 100) / 100 : r.price;
};

export const DEFAULT_GROUPS = [
  'Кабели и провод', 'Автоматика и защита', 'Щиты и боксы', 'Коробки и стаканы',
  'Гофра и кабель-канал', 'Крепёж и хомуты', 'Клеммы, гильзы и изоляция',
  'Установочные изделия и свет', 'Расходники и инструмент', 'Прочие материалы',
  'Черновые и прокладка', 'Розетки и выключатели', 'Свет', 'Щит и автоматика',
  'Комплексные работы', 'Прочие работы', 'Общие строки', 'Прочее',
];

export function classifyItem(name: string, section: 'mat' | 'work' | 'custom'): string {
  if (section === 'custom') return 'Общие строки';
  const s = name.toLowerCase().replace(/ё/g, 'е');
  if (section === 'mat') {
    if (/кабель|провод|витая|utp|коаксиал|пугв/i.test(s)) return 'Кабели и провод';
    if (/автомат|узо|дифференциал|реле|ограничит|рн-/i.test(s)) return 'Автоматика и защита';
    if (/бокс|щит|ящик|корпус/i.test(s)) return 'Щиты и боксы';
    if (/коробк|стакан|подрозетник|установочная|лунка/i.test(s)) return 'Коробки и стаканы';
    if (/гофр|труба|кабель-канал|кабель канал/i.test(s)) return 'Гофра и кабель-канал';
    if (/хомут|стяжк|дюбель|саморез|анкер|гвозд|крепеж|крепёж|площадк|держатель|клипс|основание|база/i.test(s)) return 'Крепёж и хомуты';
    if (/клемм|гильз|ншви|наконечник|колпачок|сиз|киз|изолент|термоусаж|гси|гам|тмл|блок соединит/i.test(s)) return 'Клеммы, гильзы и изоляция';
    if (/розетк|выключатель|рамка|механизм|светильник|люстр|бра|лампа|лент|датчик/i.test(s)) return 'Установочные изделия и свет';
    if (/диск|коронк|бур|мешк|расходк|штукатур|газ|пена|скотч|ротбанд|инструмент/i.test(s)) return 'Расходники и инструмент';
    return 'Прочие материалы';
  }
  if (/замена электропроводки|под ключ|комплекс/i.test(s)) return 'Комплексные работы';
  if (/штроб|заделк|бурение|сверление|вырезание|ниша|прокладка|монтаж пвх|монтаж кабель|демонтаж|опуск/i.test(s)) return 'Черновые и прокладка';
  if (/розетк|выключател|переключател|вилк/i.test(s)) return 'Розетки и выключатели';
  if (/светильник|люстр|бра|ламп|лент|армстронг|точечн|свет/i.test(s)) return 'Свет';
  if (/щит|автомат|узо|дифф|счетчик|счётчик|реле|стабилиз|пускател|терморегулятор|датчик|коробк|сварк/i.test(s)) return 'Щит и автоматика';
  return 'Прочие работы';
}

export function matchMaterial(base: string, rows: PriceRow[]): number {
  let best = -1, bs = 0.6;
  const cable = base.match(/^ВВГнг\(А\)-LS (\d+)×([\d.]+)$/i);
  const auto = base.match(/^Автомат (\d+) А$/i);
  const rcd = base.match(/^УЗО (\d+) А (\d+) мА$/i);
  for (let i = 0; i < rows.length; i++) {
    const s = normName(rows[i].name);
    let sc = 0;
    if (cable) {
      const sec = cable[2].replace('.', '');
      if (s.includes('ввгнг') && s.includes('ls') && !s.includes('fr') && !s.includes('lsltx') && s.includes(cable[1] + 'x' + sec)) sc = 1;
    } else if (auto) {
      if (s.includes('автоматическийвыключатель') && s.includes('1полюсный') && s.includes(auto[1] + 'а') && s.includes('easy9')) sc = 1;
    } else if (rcd) {
      if (s.includes('дифференциального') && s.includes('2п') && s.includes(rcd[1] + 'а') && s.includes(rcd[2] + 'ма') && s.includes('easy9')) sc = 1;
    } else if (base.startsWith('UTP')) {
      if (s.includes('utp') && s.includes('5e')) sc = 0.9;
    } else if (base.startsWith('Коробка распределительная')) {
      if (s.includes('коробка') && s.includes('распределительная') && s.includes('100x100x50')) sc = 0.9;
    } else if (base.startsWith('Колпачок')) {
      if (s.includes('колпачок') && s.includes('к441')) sc = 0.8;
    } else if (base.startsWith('Подрозетник')) {
      if (s.includes('коробка') && s.includes('установочная') && s.includes('68') && s.includes('45')) sc = 0.8;
    } else if (base.startsWith('Клипса/хомут')) {
      if (s.includes('хомуткабельныйполиамид4.8x2')) sc = 0.8;
    } else if (base.startsWith('Гофра')) {
      if (s.includes('трубагибкая') && s.includes('ф16')) sc = 0.8;
    } else {
      const bt = normName(base);
      if (bt.length > 6 && s.includes(bt)) sc = 0.7;
    }
    if (sc > bs) { bs = sc; best = i; }
  }
  return best;
}

/* Алиасы работ под новый каталог: прокладка по сечениям, слаботочка, штробление и заделка раздельно. */
const WORK_ALIAS: [string, RegExp][] = [
  ['W-CAB-WEAK', /прокладкапроводателевизионного|витаяпара|телефонного/],
  ['W-CAB-CEIL', /прокладкапровода.{0,60}до2\.5/],
  ['W-CAB-4', /прокладкапровода.{0,80}до4/],
  ['W-CAB-6', /прокладкапровода.{0,60}от6/],
  ['W-SHTROB', /штроблениестендо20x20мм(?!гипс|кирпич)/],
  ['W-ZADEL', /заделкаштроб/],
  ['W-BOX-MNT', /монтажирасключениераспределительныхкоробок/],
  ['W-WELD', /сборкараспределительныхкоробок/],
  ['W-POD', /штроблениеотверстия.{0,80}диаметром68.{0,60}установкой$/],
  ['W-SOCK', /установкарозеткииливыключателявнутренниймонтаж/],
  ['W-SW', /установкарозеткииливыключателявнутренниймонтаж/],
  ['W-WEAK', /установкарозеткииливыключателявнутренниймонтаж/],
  ['W-LIGHT', /монтажпотолочныхмелкогабаритныхсветильников.{0,60}требующегосверления/],
  ['W-BRA', /монтажнастенныхсветильниковибра/],
  ['W-PANEL', /сборкарасключениещитка/],
];

export function matchWork(code: string, rows: PriceRow[]): number {
  const re = WORK_ALIAS.find((a) => a[0] === code)?.[1];
  if (!re) return -1;
  for (let i = 0; i < rows.length; i++) if (re.test(normName(rows[i].name))) return i;
  return -1;
}
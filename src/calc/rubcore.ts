export interface RubItem {
  id: string;
  name: string;
  code: string;
  unit: string;
  pack: number;
  price: number;
  club: number | null;
  retail: number | null;
  qty: number | null;
  sum: number | null;
  stock: number | null;
}

export const num = (s: string) => Number(s.replace(/[\s\u00A0]/g, '').replace(',', '.')) || 0;
export const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

export const JUNK = /^(Каталог|Корзина|Кабинет|Избранные|Сравнение|Акции|Магазины|Telegram|Войти|Ваш город|Екатеринбург|shop@|пер\. Мельковский|Заказать звонок|Задать вопрос|Контактная информация|Для бизнеса|Телефоны|Мой кабинет|Главная|Личный кабинет|Поиск|Найти|Закрыть|Очистить|Добавить в корзину|Заменить корзину|Общая стоимость|Готовы к заказу|Актуальные цены|Стоимость и количество|Чтобы увидеть|Активируйте|Для вас составили|Поделиться корзиной)/i;

/* Служебные подсказки магазина не являются наименованием товара. */
const INFO = /может отличаться|зависимости от|выбранного региона|группы пользователей|других условий|актуальные для вас|деактивируйте|активируйте эту|на момент составления/i;

const looksLikeCode = (s: string) => /function\s*\(|=>|\bvar\s|\bconst\s|\blet\s|className|document\.|window\.|navigator|\.test\(|[{};]/.test(s);

export const decodeEntities = (s: string) => s
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&laquo;/gi, '«')
  .replace(/&raquo;/gi, '»')
  .replace(/&mdash;/gi, '—')
  .replace(/&#(\d+);/g, (_m, d: string) => String.fromCharCode(Number(d)));

export const stripTags = (s: string) => decodeEntities(
  s
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|tr|td|th|h[1-6]|section|article|header|footer|ul|ol|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '),
).split('\n').map((x) => norm(x)).filter(Boolean).join('\n');

export const htmlToText = (html: string) => stripTags(html);

export const looksLikeShell = (html: string) => !/руб/i.test(htmlToText(html));

export const cleanName = (s: string) => norm(
  s.replace(/•/g, ' ')
    .replace(/В наличии:\s*[\d\s\u00A0]*/gi, ' ')
    .replace(/ЭМКод\s*:?\s*\d+/gi, ' ')
    .replace(/Арт\.?:?\s*[\w-]+/gi, ' '),
);

export const packFromUnit = (unit: string, name: string): number => {
  const u = unit.match(/^(\d+)\s*шт/i);
  if (u) return Number(u[1]);
  const bob = name.match(/(?:бухт\w*|боб\w*)\s*(\d+)\s*м/i) ?? name.match(/(\d+)\s*м\s*(?:бухт|боб)/i);
  if (bob) return Number(bob[1]);
  const up = name.match(/упак\.?\s*(\d+)\s*шт/i);
  if (up) return Number(up[1]);
  if (/^(боб|бухт)/i.test(unit)) return 0;
  return 1;
};

const PRICE_RE = /(\d[\d \u00A0]*(?:[.,]\d+)?)\s*руб/gi;
const looksLikePrice = (s: string) => /руб/i.test(s) || /^\d[\d\s\u00A0.,]*$/.test(s);
const wordCount = (s: string) => (s.match(/[а-яa-zё]+/gi) ?? []).length;

/* Наименование — последний текстовый блок перед ценой/наличием:
   служебные подсказки шапки остаются выше и не попадают в имя. */
export function itemFromText(raw: string): RubItem | null {
  if (!/руб/i.test(raw)) return null;
  const code = (raw.match(/ЭМКод\s*:?\s*(\d{6,})/i) ?? [])[1] ?? '';
  const t = raw
    .replace(/ЭМКод\s*:?\s*\d{6,}/gi, ' ')
    .replace(/Арт\.?:?\s*[\w-]+/gi, ' ');

  const uIdx = t.search(/цена за\s*1/i);
  const before = uIdx >= 0 ? t.slice(0, uIdx) : t;
  const after = uIdx >= 0 ? t.slice(uIdx) : '';

  const pb = [...before.matchAll(PRICE_RE)].map((m) => num(m[1])).filter((v) => v > 0);
  const pa = [...after.matchAll(PRICE_RE)].map((m) => num(m[1])).filter((v) => v > 0);
  const price = pb.length ? pb[pb.length - 1] : (pa.length ? pa[0] : 0);
  if (!price) return null;
  const sum = pa.length ? pa[0] : (pb.length > 1 ? pb[pb.length - 1] : null);

  const stockM = t.match(/В наличии:\s*([\d\s\u00A0]+)/i);
  const unitM = t.match(/цена за\s*1\s*([^\n]+)/i);
  let unit = unitM ? norm(unitM[1]) : 'шт';
  const cut = unit.match(/^(\d+\s*шт|шт|м|боб\w*|бухт\w*|упак\w*|компл\w*)/i);
  if (cut) unit = cut[1];

  const qtySrc = (uIdx >= 0 ? after : t).replace(/цена за\s*1\s*[^\n]+/gi, '');
  const qtyM = qtySrc.match(/(?:^|\n)\s*(\d+(?:[.,]\d+)?)\s*(шт|м|боб|бухт\w*|упак\w*|компл\w*)\s*(?:\n|$)/i);

  const candidates = before.split('\n').map(cleanName).filter(Boolean)
    .filter((s) => !looksLikePrice(s) && !looksLikeCode(s) && !JUNK.test(s) && !INFO.test(s) && s.length >= 15 && wordCount(s) >= 2);
  const name = candidates.length ? candidates[candidates.length - 1] : undefined;
  if (!name) return null;

  const clubM = t.match(/клубн\w*[^\n]*?(\d[\d \u00A0]*)\s*руб/i);
  const retailM = t.match(/Розничная[^\n]*?(\d[\d \u00A0]*)\s*руб/i);
  const club = clubM ? num(clubM[1]) : null;
  const retail = retailM ? num(retailM[1]) : null;

  return {
    id: code || name,
    name,
    code,
    unit: /^(боб|бухт)/i.test(unit) && packFromUnit(unit, name) > 0 ? 'м' : unit.replace(/^(\d+)\s*шт.*/i, 'шт'),
    pack: packFromUnit(unit, name),
    price: club ?? price,
    club,
    retail,
    qty: qtyM ? num(qtyM[1]) : null,
    sum,
    stock: stockM ? num(stockM[1]) : null,
  };
}

export const dedupe = (items: RubItem[]) => {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
};

export function parseRubText(text: string): RubItem[] {
  const out: RubItem[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) {
      const it = itemFromText(buf.join('\n'));
      if (it) out.push(it);
    }
    buf = [];
  };
  for (const line of text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
    const startsName = !looksLikePrice(line) && !looksLikeCode(line) && !JUNK.test(line) && !INFO.test(line) && line.length >= 15 && wordCount(line) >= 2
      && !/^(В наличии|ЭМКод|цена за|Цена по|Розничная|Арт)/i.test(line);
    if (startsName && buf.some((b) => /руб/i.test(b))) flush();
    buf.push(line);
  }
  flush();
  return dedupe(out);
}

export function parseRowsHtml(html: string): RubItem[] {
  const rows = html.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
  const texts = rows
    .map((r) => (r.match(/<td\b[\s\S]*?<\/td>/gi) ?? []).map(stripTags))
    .filter((c) => c.length >= 3)
    .map((c) => c.join('\n'));
  let items = texts.map(itemFromText).filter((x): x is RubItem => !!x);

  if (!items.length) {
    const anchors = [...html.matchAll(/цена за\s*1/gi)];
    if (anchors.length) {
      const chunks = anchors.map((m, i) => html.slice(
        i ? (anchors[i - 1].index ?? 0) + anchors[i - 1][0].length : 0,
        (m.index ?? 0) + m[0].length + 900,
      ));
      items = chunks.map((c) => itemFromText(stripTags(c))).filter((x): x is RubItem => !!x);
    }
  }
  if (!items.length) items = parseRubText(htmlToText(html));
  return dedupe(items);
}

const normName = (s: string) => s.toLowerCase().replace(/×/g, 'х').replace(/x/g, 'х').replace(/\./g, ',').replace(/\s+/g, ' ');

export function matchScore(baseName: string, item: RubItem): number {
  const n = normName(item.name);
  const b = normName(baseName);
  const cable = b.match(/^ввгнг\(а\)-ls (\d+)х([\d,]+)$/);
  if (cable) {
    if (!n.includes('ввг') || !n.includes('ls')) return 0;
    return n.includes(cable[1] + 'х' + cable[2]) ? 1 : 0;
  }
  const br = b.match(/^автомат (\d+) а$/);
  if (br) {
    if (!n.includes('автоматический выключатель')) return 0;
    if (!n.includes('1-пол')) return 0;
    return new RegExp('(^|[^\\d])' + br[1] + 'а').test(n) ? 1 : 0;
  }
  const rcd = b.match(/^узо (\d+) а (\d+) ма$/);
  if (rcd) {
    if (!n.includes('дифф')) return 0;
    return n.includes(rcd[1] + 'а') && n.includes(rcd[2] + 'ма') ? 1 : 0;
  }
  if (b.startsWith('коробка распределительная')) return n.includes('коробка') && n.includes('распределительная') ? 0.9 : 0;
  if (b.startsWith('клипса/хомут')) return n.includes('хомут') ? 0.9 : 0;
  if (b.startsWith('гофра')) return n.includes('гофр') && n.includes('16') ? 0.9 : 0;
  if (b.startsWith('колпачок')) return n.includes('колпачок') || n.includes('сиз') || n.includes('к-44') ? 0.9 : 0;
  if (b.startsWith('подрозетник')) return n.includes('подрозетник') || n.includes('коробка установочная') || n.includes('установочная') ? 0.9 : 0;
  if (b.startsWith('механизм розетки')) return n.includes('розетка') && !n.includes('слаботоч') && !n.includes('кабель') ? 0.8 : 0;
  if (b.startsWith('выключатель')) return n.includes('выключатель') && !n.includes('автоматический') ? 0.8 : 0;
  const bt = b.split(' ').filter((w) => w.length > 3);
  const hit = bt.filter((w) => n.includes(w)).length;
  return bt.length ? hit / bt.length : 0;
}

export function suggestMatches(items: RubItem[], lines: { key: string; baseName: string; section: string }[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const l of lines) {
    if (l.section !== 'mat') { out[l.key] = null; continue; }
    let best: string | null = null;
    let bs = 0.55;
    for (const it of items) {
      const s = matchScore(l.baseName, it);
      if (s > bs) { bs = s; best = it.id; }
    }
    out[l.key] = best;
  }
  return out;
}

export function unitPriceOf(item: RubItem, kind: 'club' | 'retail', packOverride: number): number | null {
  const base = kind === 'retail' ? (item.retail ?? item.price) : (item.club ?? item.price);
  const pack = packOverride > 0 ? packOverride : item.pack;
  if (!base || pack <= 0) return null;
  return Math.round((base / pack) * 100) / 100;
}
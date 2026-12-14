import type { EstimateLine, EstimateTotalsView } from './telegram';

export type DocTheme = 'paper' | 'light' | 'graphite';
export type DocDensity = 'compact' | 'normal' | 'wide';

export interface EstimateDocOptions {
  title: string;
  company: string;
  phone: string;
  email: string;
  site: string;
  logo: string;
  accent: string;
  theme: DocTheme;
  density: DocDensity;
  contractNo: string;
  docDate: string;
  validDays: number;
  intro: string;
  terms: string;
  signer: string;
  footerNote: string;
  discountPercent: number;
  showUnitPrice: boolean;
  showCalcQty: boolean;
  showMarkup: boolean;
  showVat: boolean;
  showWorkK: boolean;
  showKpis: boolean;
  groupSections: boolean;
}

const KEY = 'electrocalc.estimate.doc.v1';
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const today = () => new Date().toISOString().slice(0, 10);

export const DEFAULT_DOC_OPTIONS: EstimateDocOptions = {
  title: 'Смета на электромонтаж',
  company: 'Электромонтаж',
  phone: '',
  email: '',
  site: '',
  logo: '',
  accent: '#c2622c',
  theme: 'paper',
  density: 'normal',
  contractNo: '',
  docDate: today(),
  validDays: 14,
  intro: 'Направляю смету на электромонтажные работы по вашему объекту. Состав и объёмы рассчитаны по плану помещений: трассы кабелей, опуски к точкам, распаячные коробки и сборка щита.',
  terms: [
    'Сроки выполнения работ согласовываются после осмотра объекта и закупки материалов.',
    'Стоимость материалов указана по закупочным ценам на дату сметы; изменение цен согласовывается с заказчиком.',
    'Гарантия на выполненные работы — 12 месяцев.',
    'Оплата:',
    '- Аванс на материалы 100% или закупка силами заказчика.',
    '- Аванс на работу 50%, остаток — по факту приёмки работ.',
    'Скрытые работы (штробление, прокладка кабеля) принимаются до отделки.',
  ].join(NL),
  signer: '',
  footerNote: 'Смета сформирована в ElectroCalc по плану объекта.',
  discountPercent: 0,
  showUnitPrice: true,
  showCalcQty: false,
  showMarkup: true,
  showVat: true,
  showWorkK: true,
  showKpis: true,
  groupSections: true,
};

export function loadDocOptions(): EstimateDocOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<EstimateDocOptions>;
    return { ...DEFAULT_DOC_OPTIONS, ...raw, docDate: raw.docDate || today() };
  } catch { return { ...DEFAULT_DOC_OPTIONS }; }
}
export function saveDocOptions(o: EstimateDocOptions) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* quota */ }
}

export const ACCENTS = ['#c2622c', '#1f6fb2', '#0c6e5f', '#8e44ad', '#c0392b', '#b8860b', '#2c3e50', '#e08a3c'];

const esc = (s: string) => String(s ?? '')
  .split('&').join('&amp;')
  .split('<').join('&lt;')
  .split('>').join('&gt;')
  .split('"').join('&quot;');

/* Лёгкая разметка: **жирный**, *курсив*, _подчёркнутый_, # заголовок, ## подзаголовок. */
const rich = (s: string) => esc(s)
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\*([^*]+)\*/g, '<i>$1</i>')
  .replace(/_([^_]+)_/g, '<u>$1</u>');
const richBlock = (s: string) => {
  const t = clean(s);
  if (t.indexOf('## ') === 0) return '<span class="rl-h2">' + rich(t.slice(3)) + '</span>';
  if (t.indexOf('# ') === 0) return '<span class="rl-h">' + rich(t.slice(2)) + '</span>';
  return rich(t);
};
/* Для Telegram/plain: разметка снимается, текст остаётся читаемым. */
export const richToPlain = (s: string) => clean(s)
  .replace(/^#{1,2}\s+/gm, '')
  .replace(/\*\*([^*]+)\*\*/g, '$1')
  .replace(/\*([^*]+)\*/g, '$1')
  .replace(/_([^_]+)_/g, '$1');

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const docMoney = (n: number) => nf.format(Math.round((Number(n) || 0) * 100) / 100);
const rub = (n: number) => docMoney(n) + ' ₽';
const clean = (s: string) => String(s ?? '').split(CR).join('');
const textLines = (s: string) => clean(s).split(NL).map((x) => x.trim()).filter(Boolean);

const HEX = '0123456789abcdefABCDEF';
const isHex = (s: string) => s.length === 7 && s.charAt(0) === '#' && s.slice(1).split('').every((c) => HEX.indexOf(c) >= 0);
const hexRgb = (hex: string): [number, number, number] => {
  const h = hex.slice(1);
  const s = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(s.slice(0, 2), 16) || 0, parseInt(s.slice(2, 4), 16) || 0, parseInt(s.slice(4, 6), 16) || 0];
};
const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [16, 18, 22];
const mix = (hex: string, target: [number, number, number], t: number) => {
  const [r, g, b] = hexRgb(hex);
  const m = (a: number, z: number) => Math.round(a + (z - a) * t);
  return 'rgb(' + m(r, target[0]) + ',' + m(g, target[1]) + ',' + m(b, target[2]) + ')';
};

const parts = (iso: string): [number, number, number] => {
  const p = clean(iso).split('-');
  return [Number(p[0]) || 2026, Number(p[1]) || 1, Number(p[2]) || 1];
};
const ruDate = (iso: string) => {
  const [y, m, d] = parts(iso);
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
};
const addDays = (iso: string, days: number) => {
  const [y, m, d] = parts(iso);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + Math.max(0, Math.round(days)));
  return dt.toISOString().slice(0, 10);
};
const initials = (s: string) => clean(s).split(' ').filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || 'Э';

export interface DocTotals { mat: number; work: number; other: number; markup: number; laborAdj: number; vat: number; base: number; discount: number; grand: number; }
export function docTotals(t: EstimateTotalsView & { other?: number }, discountPercent: number): DocTotals {
  const base = Number(t.total) || 0;
  const pct = Math.max(0, Math.min(90, Number(discountPercent) || 0));
  const discount = Math.round(base * (pct / 100));
  return { mat: t.mat, work: t.work, other: Number(t.other) || 0, markup: t.markup, laborAdj: t.laborAdj, vat: t.vat, base, discount, grand: base - discount };
}

const BAD = '\\/:*?"<>|';
export function docFileName(project: string, o: EstimateDocOptions) {
  const no = o.contractNo.trim() ? ' №' + o.contractNo.trim() : '';
  const name = 'Смета — ' + project + no + '.html';
  return name.split('').map((c) => (BAD.indexOf(c) >= 0 ? '-' : c)).join('');
}

type Sec = 'mat' | 'work' | 'other';
const sectionOf = (s: string): Sec => {
  const v = clean(s).toLowerCase();
  if (v.indexOf('мат') === 0) return 'mat';
  if (v.indexOf('раб') === 0) return 'work';
  return 'other';
};

function rowsHtml(list: (EstimateLine & { calcQty?: number })[], o: EstimateDocOptions) {
  const cols = 5 + (o.showUnitPrice ? 1 : 0) + (o.showCalcQty ? 1 : 0);
  if (!list.length) return '<tr><td class="empty" colspan="' + cols + '">Позиции не выбраны</td></tr>';
  return list.map((l, i) => [
    '<td class="idx" data-l="№">' + (i + 1) + '</td>',
    '<td class="nm" data-l="Наименование">' + esc(l.name) + '</td>',
    '<td class="u" data-l="Ед.">' + esc(l.unit) + '</td>',
    o.showCalcQty ? '<td class="n dim" data-l="Расчёт (план)">' + docMoney(l.calcQty ?? l.qty) + '</td>' : '',
    '<td class="n" data-l="Кол-во (факт)" data-u="' + esc(l.unit) + '">' + docMoney(l.qty) + '</td>',
    o.showUnitPrice ? '<td class="n" data-l="Цена">' + docMoney(l.price) + '</td>' : '',
    '<td class="n sum" data-l="Сумма">' + docMoney(l.sum) + '</td>',
  ].join('')).map((r) => '<tr>' + r + '</tr>').join('');
}

function tableHtml(title: string, list: (EstimateLine & { calcQty?: number })[], o: EstimateDocOptions, kind: Sec, chipLabel: string) {
  const subtotal = list.reduce((s, l) => s + (Number(l.sum) || 0), 0);
  const head = [
    '<th class="idx" scope="col">№</th>',
    '<th class="nm" scope="col">Наименование</th>',
    '<th class="u" scope="col">Ед.</th>',
    o.showCalcQty ? '<th class="n" scope="col">Расчёт (план)</th>' : '',
    '<th class="n" scope="col">Кол-во (факт)</th>',
    o.showUnitPrice ? '<th class="n" scope="col">Цена, ₽</th>' : '',
    '<th class="n" scope="col">Сумма, ₽</th>',
  ].join('');
  const footCols = 3 + (o.showCalcQty ? 1 : 0) + (o.showUnitPrice ? 1 : 0);
  return '<section class="sec sec-' + kind + '">'
    + '<div class="sec-h"><span class="chip">' + esc(chipLabel) + '</span><h2>' + esc(title) + '</h2><span class="sec-sum">' + rub(subtotal) + '</span></div>'
    + '<table class="tbl"><thead><tr>' + head + '</tr></thead><tbody>' + rowsHtml(list, o) + '</tbody>'
    + '<tfoot><tr><td colspan="' + footCols + '" class="ft-l">Итого по разделу · ' + list.length + ' поз.</td><td class="n ft-v">' + docMoney(subtotal) + '</td></tr></tfoot></table></section>';
}

/* Условия: строка с ведущим тире — подпункт (тире с отступом, без точки). */
function termsHtml(text: string) {
  const list = textLines(text);
  if (!list.length) return '';
  const items = list.map((s) => {
    const first = s.charAt(0);
    if (first === '-' || first === '–' || first === '—') {
      return '<li class="tl-sub">' + rich(s.slice(1).trim()) + '</li>';
    }
    return '<li>' + richBlock(s) + '</li>';
  }).join('');
  return '<section class="terms"><h3>Условия и примечания</h3><ul>' + items + '</ul></section>';
}

export interface DocInput { project: string; address: string; lines: (EstimateLine & { calcQty?: number })[]; totals: EstimateTotalsView & { other?: number }; options: EstimateDocOptions; }

export function buildEstimateHtml(input: DocInput): string {
  const project = input.project;
  const address = input.address;
  const lines = input.lines;
  const o = input.options;
  const mats = lines.filter((l) => sectionOf(l.section) === 'mat');
  const works = lines.filter((l) => sectionOf(l.section) === 'work');
  const others = lines.filter((l) => sectionOf(l.section) === 'other');
  const t = docTotals(input.totals, o.discountPercent);
  const otherSum = others.reduce((s, l) => s + (Number(l.sum) || 0), 0);

  const accent = isHex(o.accent) ? o.accent : DEFAULT_DOC_OPTIONS.accent;
  const a08 = mix(accent, WHITE, 0.9);
  const a18 = mix(accent, WHITE, 0.78);
  const a45 = mix(accent, WHITE, 0.45);
  const aDark = mix(accent, BLACK, 0.35);
  const th = o.theme;
  const pageBg = th === 'paper' ? '#ece3d5' : th === 'light' ? '#e9eef4' : '#101418';
  const sheet = th === 'paper' ? '#fffdf8' : '#ffffff';
  const ink = th === 'paper' ? '#2b2620' : '#1d2733';
  const muted = th === 'paper' ? '#6f6455' : '#5b6672';
  const line = th === 'paper' ? '#e6dfd2' : '#dde3ea';
  const soft = th === 'paper' ? '#f7f2e8' : '#f4f7fa';
  const zebra = th === 'paper' ? '#fbf7ef' : '#fafcfe';
  const headBg = th === 'graphite'
    ? 'linear-gradient(120deg,#171b21 0%,#22282f 55%,' + aDark + ' 130%)'
    : 'linear-gradient(120deg,' + aDark + ' 0%,' + accent + ' 46%,' + a45 + ' 100%)';
  const headInk = th === 'graphite' ? '#f6f3ec' : '#fffdf8';
  const fs = o.density === 'compact' ? 12.5 : o.density === 'wide' ? 14.5 : 13.4;
  const pad = o.density === 'compact' ? '6px 8px' : o.density === 'wide' ? '12px 12px' : '9px 10px';
  const gap = o.density === 'compact' ? 14 : o.density === 'wide' ? 26 : 20;

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120">'
    + '<g fill="none" stroke="' + headInk + '" stroke-opacity=".26" stroke-width="1.4">'
    + '<path d="M8 96h56l18-18h58l16 16h72l20-20h64"/><path d="M20 34h44l20 20h64l18-18h70l18 18h58"/><path d="M8 64h34l14-14h48"/></g>'
    + '<g fill="' + headInk + '" fill-opacity=".34">'
    + '<circle cx="82" cy="78" r="3.4"/><circle cx="156" cy="94" r="3.4"/><circle cx="248" cy="74" r="3.4"/><circle cx="84" cy="54" r="3.4"/>'
    + '<circle cx="166" cy="36" r="3.4"/><circle cx="254" cy="54" r="3.4"/><circle cx="56" cy="50" r="3.4"/></g></svg>';
  const motif = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);

  const contacts = [o.phone.trim(), o.email.trim(), o.site.trim()].filter(Boolean).map(esc).join('<span class="dot">·</span>');
  const mark = o.logo
    ? '<img class="logo" src="' + esc(o.logo) + '" alt="' + esc(o.company) + '">'
    : '<span class="mono">' + esc(initials(o.company)) + '</span>';

  const css = [
    ':root{--a:' + accent + ';--a08:' + a08 + ';--a18:' + a18 + ';--a45:' + a45 + ';--ad:' + aDark + ';--ink:' + ink + ';--mut:' + muted + ';--line:' + line + ';--soft:' + soft + ';--fs:' + fs + 'px;--pad:' + pad + '}',
    '*{box-sizing:border-box}html,body{margin:0;padding:0}',
    'body{background:' + pageBg + ';color:var(--ink);font:var(--fs)/1.5 -apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;padding:22px 14px 40px}',
    '.sheet{max-width:900px;margin:0 auto;background:' + sheet + ';border:1px solid var(--line);border-radius:14px;overflow:hidden;box-shadow:0 24px 60px rgba(20,16,12,.18)}',
    '.head{position:relative;display:flex;gap:18px;align-items:flex-start;justify-content:space-between;padding:22px 26px;background:' + headBg + ';color:' + headInk + ';flex-wrap:wrap}',
    '.head::after{content:"";position:absolute;inset:0;background:url("' + motif + '") right -20px top -10px/340px auto no-repeat;pointer-events:none}',
    '.brand{display:flex;gap:14px;align-items:center;position:relative;z-index:1;min-width:240px}',
    '.mark{width:52px;height:52px;border-radius:13px;display:grid;place-items:center;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.34);overflow:hidden;flex:0 0 52px}',
    '.logo{width:100%;height:100%;object-fit:contain;background:#fff}.mono{font-weight:800;font-size:20px;letter-spacing:.5px}',
    '.co{font-size:19px;font-weight:800}.contacts{font-size:12.5px;opacity:.94;margin-top:3px;display:flex;gap:7px;flex-wrap:wrap;align-items:center}.contacts .dot{opacity:.6}',
    '.meta{position:relative;z-index:1;text-align:right;min-width:220px}.doc-title{font-size:15px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px}.meta-rows{font-size:12.5px;opacity:.94;margin-top:4px}',
    '.object{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:1px;background:var(--line);border-bottom:1px solid var(--line)}',
    '.object>div{background:' + sheet + ';padding:12px 26px}.lbl{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.9px;color:var(--mut);margin-bottom:3px}.object b{font-size:14.5px}',
    '.intro{margin:' + gap + 'px 26px 0;padding:12px 14px;background:var(--a08);border-left:3px solid var(--a);border-radius:0 9px 9px 0}',
    '.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;padding:' + gap + 'px 26px 0}',
    '.kpi{border:1px solid var(--line);border-radius:12px;padding:13px 15px;background:var(--soft);position:relative;overflow:hidden}',
    '.kpi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--a45)}',
    '.kpi-main{background:linear-gradient(135deg,var(--a08),var(--a18));border-color:var(--a18)}.kpi-main::before{background:var(--a)}',
    '.k-l{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.9px;color:var(--mut)}',
    '.k-v{display:block;font-size:22px;font-weight:800;font-variant-numeric:tabular-nums;margin-top:4px;color:var(--ad)}.kpi-main .k-v{font-size:26px}',
    '.k-s{display:block;font-size:11.5px;color:var(--mut);margin-top:2px}',
    '.sec{padding:' + gap + 'px 26px 0}.sec-h{display:flex;align-items:center;gap:10px;margin-bottom:9px;flex-wrap:wrap}',
    '.sec-h h2{margin:0;font-size:15px;font-weight:800;flex:1;min-width:160px}',
    '.chip{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.9px;padding:4px 10px;border-radius:20px;color:#fff;background:var(--a)}',
    '.sec-work .chip{background:#0c6e5f}.sec-other .chip{background:#1f6fb2}',
    '.sec-sum{font-size:13.5px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--ad);background:var(--a08);border:1px solid var(--a18);padding:4px 11px;border-radius:20px}',
    '.tbl{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}',
    '.tbl th{background:var(--soft);color:var(--mut);font-size:10.5px;text-transform:uppercase;letter-spacing:.7px;text-align:left;padding:var(--pad);border-bottom:2px solid var(--a18);white-space:nowrap}',
    '.tbl td{padding:var(--pad);border-bottom:1px solid var(--line);vertical-align:top}',
    '.tbl tbody tr:nth-child(even){background:' + zebra + '}',
    '.tbl .idx{width:34px;color:var(--mut)}.tbl .u{width:56px;color:var(--mut);white-space:nowrap}.tbl .n{text-align:right;white-space:nowrap}',
    '.tbl .nm{font-weight:600}.tbl .dim{color:var(--mut)}.tbl .sum{font-weight:800}',
    '.tbl tfoot td{border-top:2px solid var(--a18);border-bottom:none;background:var(--a08);font-weight:800}',
    '.ft-l{text-align:right;color:var(--mut);font-weight:600;font-size:12px}.ft-v{text-align:right;color:var(--ad)}.empty{text-align:center;color:var(--mut);padding:18px}',
    '.totals{margin:' + gap + 'px 26px 0;border:1px solid var(--line);border-radius:12px;overflow:hidden}',
    '.totals table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}',
    '.totals td{padding:9px 15px;border-bottom:1px solid var(--line)}.totals td.n{text-align:right;white-space:nowrap;font-weight:700}',
    '.totals .sub{display:block;font-size:11.5px;color:var(--mut);font-weight:500}.totals tr.disc td{color:#1c7a4a}',
    '.grand{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px;background:linear-gradient(120deg,var(--ad),var(--a) 70%,var(--a45));color:#fffdf8;flex-wrap:wrap}',
    '.grand span{font-size:12px;text-transform:uppercase;letter-spacing:1.1px;font-weight:700;opacity:.95}.grand b{font-size:28px;font-weight:800;font-variant-numeric:tabular-nums}',
    '.terms{padding:' + gap + 'px 26px 0}.terms h3{margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.9px;color:var(--ad)}',
    '.terms ul{margin:0;padding-left:18px}.terms li{margin-bottom:5px}',
    '.terms li.tl-sub{list-style:none;margin-left:16px;color:var(--ink)}',
    '.terms li.tl-sub::before{content:"— ";color:var(--mut)}',
    '.rl-h{display:block;font-size:1.18em;font-weight:800;margin:2px 0;color:var(--ad)}',
    '.rl-h2{display:block;font-size:1.06em;font-weight:700;margin:2px 0}',
    '.sign{display:grid;grid-template-columns:1fr 1fr;gap:22px;padding:' + gap + 'px 26px 0}',
    '.sign .box{border-top:1px solid var(--line);padding-top:9px}.sign .who{font-size:10.5px;text-transform:uppercase;letter-spacing:.9px;color:var(--mut)}',
    '.sign .name{font-weight:700;margin-top:3px}.sign .line{margin-top:22px;border-bottom:1px solid var(--ink);height:1px}.sign .hint{font-size:11px;color:var(--mut);margin-top:4px}',
    'footer{margin-top:' + gap + 'px;padding:14px 26px;background:var(--soft);border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:12px;font-size:11.5px;color:var(--mut);flex-wrap:wrap}',
    '@media(max-width:640px){body{padding:8px 6px 24px}',
    '.head{padding:14px 12px;gap:10px}.meta{text-align:left;min-width:0}.doc-title{font-size:13px}',
    '.object{grid-template-columns:1fr}.object>div{padding:8px 12px}',
    '.intro{margin:10px 12px 0;padding:8px 10px;font-size:12.5px}',
    '.kpis{grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px 0}.k-v{font-size:17px}.kpi-main .k-v{font-size:19px}',
    '.sec{padding:12px 12px 0}.sec-h h2{font-size:13.5px;min-width:120px}.sec-sum{font-size:12px;padding:3px 8px}',
    '.tbl thead,.tbl tfoot{display:none}.tbl,.tbl tbody{display:block}',
    '.tbl tr{display:block;border:1px solid var(--line);border-radius:10px;margin-bottom:7px;padding:7px 9px;background:' + sheet + '}',
    '.tbl tbody tr:nth-child(even){background:' + sheet + '}',
    '.tbl td{display:none;border:none;padding:0}',
    '.tbl td.nm{display:block;font-size:13px;font-weight:700;line-height:1.35;padding:0 0 3px}',
    '.tbl td.n[data-l="Кол-во (факт)"]{display:inline;font-size:12px;color:var(--mut)}',
    '.tbl td.n[data-l="Кол-во (факт)"]::after{content:" " attr(data-u)}',
    '.tbl td.n[data-l="Цена"]{display:inline;font-size:12px;color:var(--mut)}',
    '.tbl td.n[data-l="Цена"]::before{content:" × "}',
    '.tbl td.n.sum{display:inline;float:right;font-size:13px}',
    '.tbl td.n.sum::before{content:"= ";color:var(--mut)}',
    '.tbl tr::after{content:"";display:block;clear:both}',
    '.totals{margin:12px 12px 0}.totals td{padding:6px 10px;font-size:12.5px}',
    '.grand{padding:10px 12px}.grand b{font-size:20px}',
    '.terms{padding:12px 12px 0}.terms li{font-size:12.5px;margin-bottom:4px}.terms li.tl-sub{margin-left:12px}',
    '.sign{grid-template-columns:1fr;gap:14px;padding:12px 12px 0}',
    'footer{margin-top:12px;padding:10px 12px;font-size:10.5px}}',
    /* Печать: внутренние отступы 10px + поля листа 12mm, переносы разрешены,
       overflow:visible — ничего не обрезается и не растягивается на край листа. */
    '@page{size:A4;margin:12mm}',
    '@media print{:root{--fs:11px;--pad:4px 6px}body{background:#fff;padding:0}',
    '.sheet{max-width:none;width:100%;border:none;border-radius:0;box-shadow:none;overflow:visible}',
    '.head{padding:12px 10px;gap:12px}.brand{min-width:0}.meta{min-width:0}',
    '.object>div{padding:7px 10px}',
    '.intro{margin:8px 10px 0;padding:8px 10px}',
    '.kpis{padding:8px 10px 0;gap:8px}.k-v{font-size:16px}.kpi-main .k-v{font-size:18px}',
    '.sec{padding:9px 10px 0}.sec-h{margin-bottom:6px}.sec-h h2{font-size:12.5px;min-width:120px}',
    '.tbl th{white-space:normal}.tbl td{white-space:normal}.tbl .nm{word-break:break-word}.tbl .n,.tbl .u{white-space:nowrap}',
    '.totals{margin:9px 10px 0}.totals td{padding:5px 10px}.totals td.n{white-space:nowrap}',
    '.grand{padding:9px 10px}.grand b{font-size:19px}',
    '.terms{padding:9px 10px 0}',
    '.sign{padding:9px 10px 0;gap:14px}.sign .line{margin-top:16px}',
    'footer{margin-top:9px;padding:8px 10px;background:transparent}',
    '.head,.kpi,.chip,.grand,.tbl th,.totals,.sec-sum{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.tbl thead{display:table-header-group}.tbl tr,.kpi,.totals,.sign{break-inside:avoid}}',
  ].join('');

  const kpis = o.showKpis
    ? '<section class="kpis">'
      + '<div class="kpi"><span class="k-l">Материалы</span><b class="k-v">' + rub(t.mat) + '</b><span class="k-s">' + mats.length + ' позиций</span></div>'
      + '<div class="kpi"><span class="k-l">Работы</span><b class="k-v">' + rub(t.work) + '</b><span class="k-s">' + works.length + ' позиций</span></div>'
      + (otherSum ? '<div class="kpi"><span class="k-l">Прочее и общие строки</span><b class="k-v">' + rub(otherSum) + '</b><span class="k-s">' + others.length + ' позиций</span></div>' : '')
      + '<div class="kpi kpi-main"><span class="k-l">Итого по смете</span><b class="k-v">' + rub(t.grand) + '</b><span class="k-s">' + (t.discount ? 'со скидкой ' + docMoney(o.discountPercent) + '%' : 'к оплате по смете') + '</span></div>'
      + '</section>'
    : '';

  const body = o.groupSections
    ? tableHtml('Расходные материалы', mats, o, 'mat', 'Материалы')
      + tableHtml('Электромонтажные работы', works, o, 'work', 'Работы')
      + (others.length ? tableHtml('', others, o, 'other', 'Прочее') : '')
    : tableHtml('Состав сметы', lines, o, 'mat', 'Смета');

  const totalRows = [
    '<tr><td>Материалы и оборудование</td><td class="n">' + rub(t.mat) + '</td></tr>',
    o.showMarkup && t.markup ? '<tr><td>Наценка на материалы</td><td class="n">' + rub(t.markup) + '</td></tr>' : '',
    '<tr><td>Работы' + (o.showWorkK && t.laborAdj ? '<span class="sub">включая коэффициент сложности ' + rub(t.laborAdj) + '</span>' : '') + '</td><td class="n">' + rub(t.work) + '</td></tr>',
    otherSum ? '<tr><td>Прочие и общие строки</td><td class="n">' + rub(otherSum) + '</td></tr>' : '',
    t.discount ? '<tr class="disc"><td>Скидка ' + docMoney(o.discountPercent) + '%</td><td class="n">−' + rub(t.discount) + '</td></tr>' : '',
    o.showVat && t.vat ? '<tr><td>НДС</td><td class="n">' + rub(t.vat) + '</td></tr>' : '',
  ].join('');

  const terms = termsHtml(o.terms);
  const intro = o.intro.trim()
    ? '<p class="intro">' + textLines(o.intro).map(richBlock).join('<br>') + '</p>'
    : '';
  const validUntil = ruDate(addDays(o.docDate, o.validDays));
  const metaNo = o.contractNo.trim() ? '№ ' + esc(o.contractNo.trim()) + ' · ' : '';

  return '<!doctype html><html lang="ru"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + esc(o.title) + ' — ' + esc(project) + '</title>'
    + '<style>' + css + '</style></head><body><div class="sheet">'
    + '<header class="head"><div class="brand"><div class="mark">' + mark + '</div><div><div class="co">' + rich(o.company || 'Исполнитель') + '</div>'
    + (contacts ? '<div class="contacts">' + contacts + '</div>' : '') + '</div></div>'
    + '<div class="meta"><div class="doc-title">' + esc(o.title) + '</div>'
    + '<div class="meta-rows">' + metaNo + 'от ' + esc(ruDate(o.docDate)) + '</div>'
    + '<div class="meta-rows">Действительна до ' + esc(validUntil) + '</div></div></header>'
    + '<section class="object"><div><span class="lbl">Объект</span><b>' + esc(project) + '</b></div>'
    + '<div><span class="lbl">Адрес</span><b>' + esc(address || '—') + '</b></div>'
    + '<div><span class="lbl">Позиций в смете</span><b>' + lines.length + '</b></div></section>'
    + intro + kpis + body
    + '<section class="totals"><table><tbody>' + totalRows + '</tbody></table>'
    + '<div class="grand"><span>Всего по смете</span><b>' + rub(t.grand) + '</b></div></section>'
    + terms
    + '<section class="sign"><div class="box"><div class="who">Исполнитель</div><div class="name">' + rich(o.signer || o.company || '—') + '</div><div class="line"></div><div class="hint">подпись / дата</div></div>'
    + '<div class="box"><div class="who">Заказчик</div><div class="name">&nbsp;</div><div class="line"></div><div class="hint">подпись / дата</div></div></section>'
    + '<footer><span>' + rich(o.footerNote) + '</span><span>' + esc(ruDate(o.docDate)) + ' · ' + lines.length + ' поз. · ' + rub(t.grand) + '</span></footer>'
    + '</div></body></html>';
}
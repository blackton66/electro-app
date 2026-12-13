import { MATERIAL_CATALOG } from './prices';
import { dedupe, htmlToText, looksLikeShell, packFromUnit, parseRowsHtml, parseRubText, type RubItem } from './rubcore';

export type { RubItem } from './rubcore';
export { htmlToText, looksLikeShell, matchScore, parseRowsHtml, parseRubText, suggestMatches, unitPriceOf } from './rubcore';

export const catalogOptions = () => MATERIAL_CATALOG;

export interface BasketApiResponse { ok: boolean; items?: RubItem[]; shell?: boolean; snippet?: string; error?: string; status?: number; }

/* Основной путь: серверный разбор корзины middleware'ом Vite (без CORS и без DOM). */
export async function fetchBasketApi(url: string): Promise<BasketApiResponse> {
  const r = await fetch('/rub-api/basket?url=' + encodeURIComponent(url.trim()), { headers: { Accept: 'application/json' } });
  const ct = r.headers.get('content-type') ?? '';
  if (!ct.includes('application/json')) {
    throw new Error('Серверный разбор недоступен (middleware не активен). Перезапустите npm run dev после обновления vite.config.ts.');
  }
  return (await r.json()) as BasketApiResponse;
}

/* Резервный путь: прокси + разбор в браузере. */
export async function fetchRubPage(url: string): Promise<string> {
  let u: URL;
  try { u = new URL(url.trim()); } catch { throw new Error('Некорректная ссылка'); }
  if (!/(^|\.)rubilnik\.ru$/.test(u.hostname)) throw new Error('Поддерживается только rubilnik.ru');
  if (!/\/sharebasket\//.test(u.pathname)) throw new Error('Нужна ссылка на общую корзину: https://rubilnik.ru/sharebasket/…');
  const path = u.pathname + u.search;
  const attempts = ['/rub-proxy' + path, u.toString()];
  let last = '';
  for (const a of attempts) {
    try {
      const r = await fetch(a, { headers: { Accept: 'text/html' } });
      if (r.ok) return await r.text();
      last = 'HTTP ' + r.status;
    } catch (e) { last = e instanceof Error ? e.message : String(e); }
  }
  throw new Error('Загрузка не удалась (' + last + '). Проверьте, что npm run dev перезапущен с прокси /rub-proxy.');
}

export function parseRubHtml(html: string): RubItem[] {
  return parseRowsHtml(html);
}

export interface BridgePayload { source: string; url: string; items: { name: string; code: string; unit: string; price: number; sum: number | null; qty: number | null; stock: number | null }[]; }

export function parseBridge(json: string): RubItem[] {
  const t = json.trim();
  if (t.startsWith('javascript:')) throw new Error('В буфере код закладки, а не данные корзины. Нажмите закладку «Мост корзины» на вкладке корзины, дождитесь сообщения «Скопировано товаров: N» и снова нажмите «Прочитать буфер».');
  const p = JSON.parse(t) as BridgePayload;
  if (!p || p.source !== 'rubilnik-basket' || !Array.isArray(p.items)) throw new Error('В буфере нет данных корзины. Нажмите закладку «Мост корзины» на странице корзины.');
  return dedupe(p.items.filter((i) => i && i.name && i.price > 0).map((i) => ({
    id: i.code || i.name,
    name: i.name,
    code: i.code ?? '',
    unit: /^(боб|бухт)/i.test(i.unit) && packFromUnit(i.unit, i.name) > 0 ? 'м' : i.unit.replace(/^(\d+)\s*шт.*/i, 'шт'),
    pack: packFromUnit(i.unit, i.name),
    price: i.price,
    club: null,
    retail: null,
    qty: i.qty ?? null,
    sum: i.sum ?? null,
    stock: i.stock ?? null,
  })));
}

export const BOOKMARKLET = 'javascript:' + encodeURIComponent(String.raw`(()=>{const N=s=>(s||'').replace(/\s+/g,' ').trim();const rows=[...document.querySelectorAll('tr')].map(r=>[...r.querySelectorAll('td')].map(c=>N(c.innerText))).filter(c=>c.length>2);let texts=rows.map(c=>c.join('\n'));if(!texts.some(t=>/руб/i.test(t))){texts=[...document.querySelectorAll('li,[class*=item],[class*=product]')].map(e=>N(e.innerText)).filter(t=>/руб/i.test(t)&&t.length>40);}const items=[];for(const t of texts){if(!/руб/i.test(t))continue;const prices=[...t.matchAll(/(\d[\d\s\u00A0]*(?:[.,]\d+)?)\s*руб/gi)].map(m=>Number(m[1].replace(/[\s\u00A0]/g,'').replace(',','.'))).filter(v=>v>0);if(!prices.length)continue;const code=(t.match(/ЭМКод\s*:?\s*(\d{6,})/i)||[])[1]||'';const stock=(t.match(/В наличии:\s*([\d\s\u00A0]+)/i)||[])[1]||'';const um=t.match(/цена за\s*1\s*([^\n]+)/i);let unit=um?N(um[1]):'шт';const cut=unit.match(/^(\d+\s*шт|шт|м|боб\w*|бухт\w*|упак\w*|компл\w*)/i);if(cut)unit=cut[1];const q=t.replace(/цена за\s*1\s*[^\n]+/gi,'').match(/(?:^|\n)\s*(\d+(?:[.,]\d+)?)\s*(шт|м|боб|бухт\w*|упак\w*)\s*(?:\n|$)/i);const segs=t.split('\n').map(s=>N(s.replace(/•/g,' ').replace(/В наличии:\s*[\d\s\u00A0]*/gi,' ').replace(/ЭМКод\s*:?\s*\d+/gi,' '))).filter(Boolean);let name=segs.filter(s=>/[а-яa-z]/i.test(s)&&s.length>=20&&!/руб/i.test(s)).sort((a,b)=>b.length-a.length)[0];if(!name){const i=t.search(/\d[\d\s\u00A0]*руб/i);name=N((i>0?t.slice(0,i):t).replace(/В наличии:[\d\s]*/gi,'').replace(/ЭМКод\s*\d+/gi,''));}if(!name||name.length<8)continue;items.push({name,code,unit,price:prices[0],sum:prices.length>1?prices[prices.length-1]:null,qty:q?Number(q[1].replace(',','.')):null,stock:stock?Number(stock.replace(/[\s\u00A0]/g,'')):null});}const payload=JSON.stringify({source:'rubilnik-basket',url:location.href,items});navigator.clipboard.writeText(payload).then(()=>alert('Скопировано товаров: '+items.length+'\nВернитесь в ElectroCalc и нажмите «Прочитать буфер».'),()=>prompt('Скопируйте данные корзины:',payload));})();`);

export { htmlToText as toText, looksLikeShell as isShell, parseRubText as parseText };
export const unusedGuards = { htmlToText, looksLikeShell, parseRubText };
import { create } from 'zustand';

export interface TgCfg { token: string; chatId: string; }
export interface TgRecipient { id: string; chatId: string; title: string; }
const KEY = 'electrocalc.telegram';
const RKEY = 'electrocalc.telegram.recipients';
const DEFAULT_TOKEN = '9254070193:AAGumsqq2bTj_MsCrlTsMS7ngGqufnOenUk';

export function loadTg(): TgCfg {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<TgCfg>;
    return { token: r.token || DEFAULT_TOKEN, chatId: r.chatId || '' };
  } catch { return { token: DEFAULT_TOKEN, chatId: '' }; }
}
export function saveTg(c: TgCfg) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* quota */ } }
function loadRecipients(): TgRecipient[] {
  try {
    const r = JSON.parse(localStorage.getItem(RKEY) || '[]') as TgRecipient[];
    return Array.isArray(r) ? r.filter((x) => x && x.chatId) : [];
  } catch { return []; }
}
function saveRecipients(list: TgRecipient[]) { try { localStorage.setItem(RKEY, JSON.stringify(list)); } catch { /* quota */ } }

interface TgState {
  cfg: TgCfg;
  recipients: TgRecipient[];
  found: { id: string; title: string }[];
  busy: string;
  setCfg: (p: Partial<TgCfg>) => void;
  addRecipient: (chatId: string, title: string) => void;
  renameRecipient: (id: string, title: string) => void;
  removeRecipient: (id: string) => void;
  clearRecipients: () => void;
  setFound: (f: { id: string; title: string }[]) => void;
  setBusy: (s: string) => void;
}
export const useTelegram = create<TgState>((set, get) => ({
  cfg: loadTg(),
  recipients: loadRecipients(),
  found: [],
  busy: '',
  setCfg: (p) => { const c = { ...get().cfg, ...p }; saveTg(c); set({ cfg: c }); },
  addRecipient: (chatId, title) => {
    const id = chatId.trim();
    if (!id) return;
    const list = get().recipients;
    const next = list.some((r) => r.chatId === id)
      ? list.map((r) => (r.chatId === id ? { ...r, title: title || r.title } : r))
      : [...list, { id: `${id}-${Date.now().toString(36)}`, chatId: id, title: title || id }];
    saveRecipients(next); set({ recipients: next });
  },
  renameRecipient: (id, title) => { const next = get().recipients.map((r) => (r.id === id ? { ...r, title } : r)); saveRecipients(next); set({ recipients: next }); },
  removeRecipient: (id) => {
    const gone = get().recipients.find((r) => r.id === id);
    const next = get().recipients.filter((r) => r.id !== id);
    saveRecipients(next); set({ recipients: next });
    if (gone && get().cfg.chatId === gone.chatId) get().setCfg({ chatId: next[0]?.chatId ?? '' });
  },
  clearRecipients: () => { saveRecipients([]); set({ recipients: [] }); get().setCfg({ chatId: '' }); },
  setFound: (f) => set({ found: f }),
  setBusy: (s) => set({ busy: s }),
}));

const api = (token: string, method: string) => `https://api.telegram.org/bot${token.trim()}/${method}`;
export async function tgChats(token: string): Promise<{ id: string; title: string }[]> {
  const r = await fetch(api(token, 'getUpdates'));
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || 'getUpdates: ошибка');
  const m = new Map<number, string>();
  for (const u of j.result ?? []) {
    const c = u.message?.chat ?? u.channel_post?.chat ?? u.my_chat_member?.chat ?? u.callback_query?.message?.chat;
    if (c) m.set(c.id, [c.title, c.username, c.first_name, c.last_name].filter(Boolean).join(' '));
  }
  return [...m.entries()].map(([id, title]) => ({ id: String(id), title: title || String(id) }));
}
export async function tgSendText(cfg: TgCfg, text: string): Promise<void> {
  const r = await fetch(api(cfg.token, 'sendMessage'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: cfg.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || 'sendMessage: ошибка');
}
export async function tgSendFile(cfg: TgCfg, filename: string, content: string, caption: string): Promise<void> {
  const fd = new FormData();
  fd.set('chat_id', cfg.chatId);
  fd.set('caption', caption.slice(0, 1000));
  fd.set('document', new Blob([content], { type: 'text/html;charset=utf-8' }), filename);
  const r = await fetch(api(cfg.token, 'sendDocument'), { method: 'POST', body: fd });
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || 'sendDocument: ошибка');
}

export const money = (n: number) => Math.round(n).toLocaleString('ru-RU');
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export interface EstimateLine { section: string; name: string; unit: string; qty: number; price: number; sum: number; }
export interface EstimateTotalsView { mat: number; work: number; markup: number; laborAdj: number; vat: number; total: number; }

export function tgMessage(project: string, address: string, lines: EstimateLine[], t: EstimateTotalsView): string {
  const head = `<b>Смета: ${esc(project)}</b>${address ? `\n${esc(address)}` : ''}\n` +
    `Материалы: <b>${money(t.mat)} ₽</b>\n` +
    (t.markup ? `Наценка: ${money(t.markup)} ₽\n` : '') +
    `Работы: <b>${money(t.work)} ₽</b>\n` +
    (t.vat ? `НДС: ${money(t.vat)} ₽\n` : '') +
    `<b>ИТОГО: ${money(t.total)} ₽</b>\n`;
  const brief = lines.slice(0, 22).map((l) => `• ${esc(l.name)} — ${l.qty} ${esc(l.unit)} × ${money(l.price)} = ${money(l.sum)} ₽`).join('\n');
  const tail = lines.length > 22 ? `\n…и ещё ${lines.length - 22} позиций (полный файл во вложении)` : '';
  const msg = `${head}\n${brief}${tail}`;
  return msg.length > 4000 ? msg.slice(0, 3990) + '…' : msg;
}
export function estimateHtml(project: string, address: string, lines: EstimateLine[], t: EstimateTotalsView): string {
  const row = (l: EstimateLine) => `<tr><td>${esc(l.name)}</td><td>${esc(l.unit)}</td><td class="n">${l.qty}</td><td class="n">${money(l.price)}</td><td class="n">${money(l.sum)}</td></tr>`;
  const sec = (title: string, sect: string) => {
    const ls = lines.filter((l) => l.section === sect);
    if (!ls.length) return '';
    return `<h2>${title}</h2><table><thead><tr><th>Наименование</th><th>Ед.</th><th>Кол-во</th><th>Цена, ₽</th><th>Сумма, ₽</th></tr></thead><tbody>${ls.map(row).join('')}</tbody></table>`;
  };
  const extra = [
    t.markup ? `<tr><td>Наценка на материалы</td><td class="n">${money(t.markup)} ₽</td></tr>` : '',
    t.laborAdj ? `<tr><td>Коэффициент работ</td><td class="n">${money(t.laborAdj)} ₽</td></tr>` : '',
    t.vat ? `<tr><td>НДС</td><td class="n">${money(t.vat)} ₽</td></tr>` : '',
  ].join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Смета — ${esc(project)}</title>
<style>
body{font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1d2733;margin:32px;background:#fff}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px;color:#c2622c}
.sub{color:#55636f;margin-bottom:20px}
table{width:100%;border-collapse:collapse;margin-bottom:8px}
th,td{border:1px solid #d5dde6;padding:7px 9px;text-align:left;font-size:13px}
th{background:#f6f8fb;color:#55636f;text-transform:uppercase;font-size:11px;letter-spacing:.5px}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.tot{margin-top:18px;border:2px solid #c2622c;border-radius:8px;padding:12px 16px;font-size:15px}
.tot b{font-size:22px;color:#c2622c}
footer{margin-top:24px;color:#8a94a0;font-size:12px}
</style></head><body>
<h1>Смета на электромонтаж</h1>
<div class="sub">${esc(project)}${address ? ' · ' + esc(address) : ''} · ${new Date().toLocaleDateString('ru-RU')}</div>
${sec('Материалы', 'Материал')}${sec('Работы', 'Работа')}
<table class="tot"><tbody>
<tr><td>Материалы</td><td class="n">${money(t.mat)} ₽</td></tr>
${extra}
<tr><td>Работы</td><td class="n">${money(t.work)} ₽</td></tr>
</tbody></table>
<div class="tot"><b>ИТОГО: ${money(t.total)} ₽</b></div>
<footer>Сформировано в ElectroCalc. Цены и объёмы согласованы исполнителем.</footer>
</body></html>`;
}
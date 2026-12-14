import { create } from 'zustand';
import { buildEstimateHtml, docTotals, loadDocOptions } from './estimateDoc';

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
  const o = loadDocOptions();
  const d = docTotals(t, o.discountPercent);
  const head = `<b>${esc(o.title)}: ${esc(project)}</b>${address ? `\n${esc(address)}` : ''}\n` +
    (o.company ? `${esc(o.company)}${o.phone ? ' · ' + esc(o.phone) : ''}\n` : '') +
    `\nМатериалы: <b>${money(d.mat)} ₽</b>\n` +
    (o.showMarkup && d.markup ? `Наценка: ${money(d.markup)} ₽\n` : '') +
    `Работы: <b>${money(d.work)} ₽</b>\n` +
    (d.discount ? `Скидка ${o.discountPercent}%: −${money(d.discount)} ₽\n` : '') +
    (o.showVat && d.vat ? `НДС: ${money(d.vat)} ₽\n` : '') +
    `<b>ИТОГО: ${money(d.grand)} ₽</b>\n`;
  const brief = lines.slice(0, 22).map((l) => `• ${esc(l.name)} — ${l.qty} ${esc(l.unit)} × ${money(l.price)} = ${money(l.sum)} ₽`).join('\n');
  const tail = lines.length > 22 ? `\n…и ещё ${lines.length - 22} позиций (полный файл во вложении)` : '';
  const sign = o.signer ? `\n\n${esc(o.signer)}` : '';
  const msg = `${head}\n${brief}${tail}${sign}`;
  return msg.length > 4000 ? msg.slice(0, 3990) + '…' : msg;
}

/* HTML-документ сметы для заказчика: профессиональный шаблон + сохранённые настройки оформления. */
export function estimateHtml(project: string, address: string, lines: EstimateLine[], t: EstimateTotalsView): string {
  return buildEstimateHtml({ project, address, lines, totals: t, options: loadDocOptions() });
}
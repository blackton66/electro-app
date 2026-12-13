import { useCallback, useEffect, useMemo, useState } from 'react';
import { money, tgChats, tgSendFile, tgSendText, type EstimateLine } from '../state/telegram';

export interface TgRecipientView { id: string; title: string; chatId: string; }
export interface TgFoundView { id: string; title: string; }
export interface TgCfgView { token: string; chatId: string; }
export interface SendTotals { mat: number; work: number; total: number; markup?: number; vat?: number; laborAdj?: number; }

const CSS = `
.tgd-scrim{position:fixed;inset:0;z-index:140;display:grid;place-items:center;padding:20px;
  background:radial-gradient(900px 520px at 22% 8%,rgba(194,98,44,.28),transparent 62%),radial-gradient(760px 460px at 84% 92%,rgba(12,110,95,.26),transparent 60%),rgba(22,18,14,.62);
  backdrop-filter:blur(4px);animation:tgdIn .18s ease}
@keyframes tgdIn{from{opacity:0}to{opacity:1}}
@keyframes tgdUp{from{opacity:0;transform:translateY(16px) scale(.985)}to{opacity:1;transform:none}}
@keyframes tgdPulse{0%,100%{opacity:.55}50%{opacity:1}}
.tgd{--paper:#f6f3ec;--surf:#fffdf8;--surf2:#f1e9db;--ink:#2b2620;--ink2:#6f6455;--line:#e3dacb;
  --cu:#c2622c;--cu2:#e08a3c;--am:#f5b83d;--te:#0c6e5f;--bl:#1f6fb2;--mg:#c2417a;--ok:#2fbf71;--warn:#d99a2b;--bad:#c0392b;
  width:min(1180px,100%);max-height:93vh;display:flex;flex-direction:column;overflow:hidden;
  background:var(--paper);color:var(--ink);border:1px solid #d8cdba;border-radius:15px;
  box-shadow:0 30px 80px rgba(0,0,0,.5);animation:tgdUp .22s cubic-bezier(.2,.8,.2,1);
  font:14px/1.45 "Segoe UI",system-ui,-apple-system,Arial,sans-serif}
.tgd.narrow{width:min(820px,100%)}
.tgd-h{display:flex;align-items:center;gap:12px;padding:13px 16px;position:relative;
  background:linear-gradient(100deg,#fffdf8,#f3ecdf 55%,#efe4d2);border-bottom:1px solid var(--line)}
.tgd-h::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:2px;
  background:linear-gradient(90deg,var(--cu),var(--cu2) 28%,var(--am) 52%,var(--te) 78%,var(--bl))}
.tgd-h .ic{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;font-size:17px;color:#fff;
  background:linear-gradient(135deg,var(--bl),#4aa3e8);box-shadow:0 5px 16px rgba(31,111,178,.36);flex:0 0 34px}
.tgd-h b{font-size:15.5px;display:block}
.tgd-h .sub{font-size:11.5px;color:var(--ink2)}
.tgd-x{margin-left:auto;width:31px;height:31px;border-radius:9px;border:1px solid var(--line);background:var(--surf);
  color:var(--ink2);cursor:pointer;font-size:15px;line-height:1;transition:.15s}
.tgd-x:hover{color:#fff;background:var(--bad);border-color:var(--bad);transform:rotate(90deg)}
.tgd-b{padding:16px;overflow:auto;display:grid;gap:14px}
.tgd-f{display:flex;gap:9px;align-items:center;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--line);
  background:linear-gradient(100deg,#efe4d2,#fffdf8)}
.tgd-cols{display:grid;grid-template-columns:minmax(0,1fr) 404px;gap:16px;align-items:start}
@media(max-width:980px){.tgd-cols{grid-template-columns:1fr}.tgd{max-height:96vh}}
.tgd-card{background:var(--surf);border:1px solid var(--line);border-radius:12px;padding:12px;position:relative;overflow:hidden}
.tgd-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(180deg,var(--cu),var(--am),var(--te))}
.tgd-card>h4{margin:0 0 10px;font-size:11px;letter-spacing:.9px;text-transform:uppercase;color:var(--cu);display:flex;align-items:center;gap:8px}
.tgd-card>h4 .n{margin-left:auto;background:var(--surf2);border-radius:20px;padding:1px 9px;font-size:10.5px;color:var(--ink2);letter-spacing:0}
.tgd label.fl{display:block;font-size:11px;color:var(--ink2);margin-bottom:4px}
.tgd input[type=text],.tgd input[type=password],.tgd input[type=number],.tgd select,.tgd textarea{
  width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);font:inherit}
.tgd textarea{resize:vertical;min-height:58px}
.tgd input:focus,.tgd select:focus,.tgd textarea:focus{outline:none;border-color:var(--bl);box-shadow:0 0 0 3px rgba(31,111,178,.16)}
.tgd input[type=range]{width:100%;accent-color:var(--cu);height:20px}
.tgd .chk{display:flex;align-items:center;gap:8px;font-size:12.5px;padding:4px 0;cursor:pointer;user-select:none;color:var(--ink)}
.tgd .chk input{width:16px;height:16px;accent-color:var(--cu);cursor:pointer;flex:0 0 16px}
.tgd .chk:hover{color:var(--cu)}
.tgd .chk.off{opacity:.5}
.tgd .btn{padding:7px 12px;border-radius:9px;border:1px solid var(--line);background:#fff;color:var(--ink);
  font:600 12.5px/1 inherit;cursor:pointer;transition:.15s}
.tgd .btn:hover{border-color:var(--cu);color:var(--cu);transform:translateY(-1px);box-shadow:0 4px 12px rgba(194,98,44,.16)}
.tgd .btn:disabled{opacity:.45;cursor:not-allowed;transform:none;box-shadow:none}
.tgd .btn.pri{background:linear-gradient(135deg,var(--cu),var(--cu2));color:#fff;border-color:transparent;box-shadow:0 6px 18px rgba(194,98,44,.34)}
.tgd .btn.pri:hover{color:#fff;filter:brightness(1.07)}
.tgd .btn.te{background:linear-gradient(135deg,var(--te),#16a085);color:#fff;border-color:transparent;box-shadow:0 6px 18px rgba(12,110,95,.28)}
.tgd .btn.te:hover{color:#fff}
.tgd .btn.bl{background:linear-gradient(135deg,var(--bl),#4aa3e8);color:#fff;border-color:transparent}
.tgd .btn.bl:hover{color:#fff}
.tgd .btn.dgr{color:var(--bad);border-color:#e9c6c1}
.tgd .btn.dgr:hover{background:#fdeeec;color:var(--bad);border-color:var(--bad)}
.tgd .btn.mini{padding:4px 9px;font-size:11.5px}
.tgd .row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.tgd .g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media(max-width:560px){.tgd .g2{grid-template-columns:1fr}}
.tgd .muted{color:var(--ink2);font-size:11.5px}
.tgd .pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:20px;font-size:11.5px;border:1px solid var(--line);background:#fff;color:var(--ink2)}
.tgd .pill.ok{color:#1c7a4a;border-color:#bfe6cf;background:#f0fbf4}
.tgd .pill.bad{color:var(--bad);border-color:#e9c6c1;background:#fdeeec}
.tgd .pill.warn{color:#8a6410;border-color:#eddcb0;background:#fdf7e8}
.tgd .pill.busy{color:var(--bl);border-color:#c6ddf2;background:#f1f7fd;animation:tgdPulse 1.1s infinite}
.tgd table{width:100%;border-collapse:collapse;font-size:12.5px}
.tgd th,.tgd td{border:1px solid var(--line);padding:6px 8px;text-align:left}
.tgd th{background:var(--surf2);font-size:10.5px;text-transform:uppercase;letter-spacing:.5px;color:var(--ink2)}
.tgd td.num{text-align:right;font-variant-numeric:tabular-nums}
.tgd .scroll{max-height:236px;overflow:auto}
.tgd-b::-webkit-scrollbar,.tgd .scroll::-webkit-scrollbar,.tgd .bubble::-webkit-scrollbar{width:11px;height:11px}
.tgd-b::-webkit-scrollbar-track,.tgd .scroll::-webkit-scrollbar-track,.tgd .bubble::-webkit-scrollbar-track{background:#ece3d3;border-radius:9px}
.tgd-b::-webkit-scrollbar-thumb,.tgd .scroll::-webkit-scrollbar-thumb,.tgd .bubble::-webkit-scrollbar-thumb{
  background:linear-gradient(180deg,var(--cu2),var(--cu));border-radius:9px;border:2px solid #ece3d3}
.tgd-b::-webkit-scrollbar-thumb:hover,.tgd .scroll::-webkit-scrollbar-thumb:hover,.tgd .bubble::-webkit-scrollbar-thumb:hover{
  background:linear-gradient(180deg,var(--am),var(--cu2))}
.tgd-b,.tgd .scroll,.tgd .bubble{scrollbar-width:thin;scrollbar-color:var(--cu) #ece3d3}
.tgd .rc{display:flex;align-items:center;gap:9px;padding:7px 9px;border:1px solid var(--line);border-radius:10px;background:#fff;cursor:pointer;transition:.15s;margin-bottom:6px}
.tgd .rc:hover{border-color:var(--cu2);transform:translateX(2px)}
.tgd .rc.on{border-color:var(--cu);background:linear-gradient(90deg,#fdf3ea,#fff);box-shadow:inset 3px 0 0 var(--cu)}
.tgd .rc .nm{flex:1;min-width:0}
.tgd .rc .nm b{display:block;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tgd .rc .nm span{font-size:11px;color:var(--ink2);font-variant-numeric:tabular-nums}
.tgd .rc .tag{font-size:10px;padding:2px 7px;border-radius:20px;background:var(--surf2);color:var(--ink2)}
.tgd .empty{padding:16px;text-align:center;color:var(--ink2);font-size:12.5px;border:1px dashed var(--line);border-radius:10px;background:#fff}
.tgd .tgwrap{border-radius:12px;padding:14px;border:1px solid #b6c4a8;
  background:linear-gradient(160deg,#d5dfc8,#c3d1b4)}
.tgd .bubble{background:#eeffde;border-radius:13px 13px 13px 5px;padding:10px 12px;color:#1d2419;font-size:12.5px;
  white-space:pre-wrap;word-break:break-word;max-height:340px;overflow:auto;box-shadow:0 2px 5px rgba(0,0,0,.2)}
.tgd .doc{display:flex;gap:10px;align-items:center;background:#eeffde;border-radius:13px;padding:9px 11px;margin-top:8px;box-shadow:0 2px 5px rgba(0,0,0,.2)}
.tgd .doc .di{width:36px;height:36px;border-radius:50%;flex:0 0 36px;display:grid;place-items:center;color:#fff;font-size:16px;
  background:linear-gradient(135deg,var(--bl),#4aa3e8)}
.tgd .doc b{display:block;font-size:12.5px;color:#1d2419;word-break:break-all}
.tgd .doc span{font-size:11px;color:#66805a}
.tgd .time{text-align:right;font-size:10.5px;color:#5f7a4d;margin-top:5px}
.tgd .log{display:grid;gap:6px;font-size:12px}
.tgd .log .li{display:flex;gap:8px;align-items:flex-start}
.tgd .side{display:grid;gap:12px;position:sticky;top:0}
.tgd .bar{height:7px;border-radius:6px;background:var(--surf2);overflow:hidden;margin-top:7px}
.tgd .bar i{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,var(--te),var(--am),var(--cu))}
`;

const fmt = (n: number) => new Intl.NumberFormat('ru-RU').format(Math.round(n));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const validChat = (v: string) => /^-?\d{5,}$/.test(v.trim()) || /^@[A-Za-z0-9_]{4,}$/.test(v.trim());

function chunk(text: string, limit = 4000): string[] {
  if (text.length <= limit) return [text];
  const out: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (cur && (cur + '\n' + line).length > limit) { out.push(cur); cur = line; }
    else cur = cur ? cur + '\n' + line : line;
  }
  if (cur) out.push(cur);
  return out;
}

function Shell({ icon, title, sub, narrow, onClose, footer, children }: { icon: string; title: string; sub: string; narrow?: boolean; onClose: () => void; footer: React.ReactNode; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="tgd-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{CSS}</style>
      <div className={narrow ? 'tgd narrow' : 'tgd'} role="dialog" aria-modal="true" aria-label={title}>
        <div className="tgd-h">
          <span className="ic">{icon}</span>
          <div><b>{title}</b><div className="sub">{sub}</div></div>
          <button className="tgd-x" onClick={onClose} title="Закрыть (Esc)">✕</button>
        </div>
        <div className="tgd-b">{children}</div>
        <div className="tgd-f">{footer}</div>
      </div>
    </div>
  );
}

/* ==================== Получатели и токен ==================== */
export function RecipientsDialog({
  open, onClose, token, chatId, recipients, found, busy,
  onToken, onChatId, onAdd, onRemove, onFound, onBusy,
}: {
  open: boolean; onClose: () => void;
  token: string; chatId: string;
  recipients: TgRecipientView[]; found: TgFoundView[]; busy: string;
  onToken: (v: string) => void; onChatId: (v: string) => void;
  onAdd: (id: string, title: string) => void; onRemove: (id: string) => void;
  onFound: (v: TgFoundView[]) => void; onBusy: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  const [name, setName] = useState('');
  const [chat, setChat] = useState('');
  const [edit, setEdit] = useState<TgRecipientView | null>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'bad' | 'warn' | 'busy'; text: string }>({ kind: 'ok', text: 'Готово к работе' });
  const [checking, setChecking] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) return;
    setShow(false); setName(''); setChat(''); setEdit(null);
    setStatus({ kind: 'ok', text: token.trim() ? 'Токен задан' : 'Токен не задан' });
  }, [open, token]);

  const check = async () => {
    if (!token.trim()) { setStatus({ kind: 'bad', text: 'Введите токен бота' }); return; }
    setChecking(true); setStatus({ kind: 'busy', text: 'Проверяю токен…' });
    try {
      const r = await fetch(`https://api.telegram.org/bot${token.trim()}/getMe`);
      const j = (await r.json()) as { ok: boolean; result?: { username: string }; description?: string };
      setStatus(j.ok && j.result ? { kind: 'ok', text: `Бот @${j.result.username} на связи` } : { kind: 'bad', text: j.description ?? 'Токен отклонён' });
    } catch (e) {
      setStatus({ kind: 'bad', text: e instanceof Error ? e.message : 'Сеть недоступна' });
    }
    setChecking(false);
  };

  const search = async () => {
    if (!token.trim()) { setStatus({ kind: 'bad', text: 'Сначала укажите токен' }); return; }
    setSearching(true); onBusy('Поиск чатов…');
    try {
      const c = await tgChats(token);
      onFound(c);
      setStatus(c.length ? { kind: 'ok', text: `Найдено чатов: ${c.length}` } : { kind: 'warn', text: 'Обновлений нет — пусть заказчик напишет боту /start' });
    } catch (e) {
      setStatus({ kind: 'bad', text: e instanceof Error ? e.message : String(e) });
    }
    onBusy(''); setSearching(false);
  };

  const submit = () => {
    const c = chat.trim();
    if (!name.trim()) { setStatus({ kind: 'bad', text: 'Укажите имя получателя' }); return; }
    if (!validChat(c)) { setStatus({ kind: 'bad', text: 'chat_id: число (123456789 / -1001234567890) или @username' }); return; }
    if (edit) { onRemove(edit.id); onAdd(c, name.trim()); setEdit(null); setStatus({ kind: 'ok', text: 'Получатель обновлён' }); }
    else {
      if (recipients.some((r) => r.chatId === c)) { setStatus({ kind: 'warn', text: 'Такой chat_id уже в списке' }); return; }
      onAdd(c, name.trim()); setStatus({ kind: 'ok', text: 'Получатель добавлен' });
    }
    setName(''); setChat('');
  };

  if (!open) return null;
  return (
    <Shell
      icon="🤖" title="Получатели и токен бота" narrow
      sub="Кому уходят сметы и от имени какого бота. Токен хранится в настройках приложения."
      onClose={onClose}
      footer={<>
        <span className={`pill ${status.kind}`}>{status.text}</span>
        <span style={{ flex: 1 }} />
        <button className="btn pri" onClick={onClose}>Готово</button>
      </>}
    >
      <div className="tgd-card">
        <h4>Токен бота<span className="n">{token.trim() ? 'задан' : 'пусто'}</span></h4>
        <div className="row">
          <div style={{ flex: '1 1 260px', minWidth: 200 }}>
            <input type={show ? 'text' : 'password'} value={token} placeholder="123456789:AA… — получить у @BotFather" onChange={(e) => onToken(e.target.value)} />
          </div>
          <button className="btn" onClick={() => setShow((s) => !s)}>{show ? 'Скрыть' : 'Показать'}</button>
          <button className="btn te" onClick={() => void check()} disabled={checking || !token.trim()}>{checking ? 'Проверяю…' : 'Проверить'}</button>
          <button className="btn bl" onClick={() => void search()} disabled={searching || !token.trim()}>{searching ? 'Ищу…' : 'Найти чаты'}</button>
        </div>
        <div className="muted" style={{ marginTop: 7 }}>Токен уходит только на api.telegram.org. «Найти чаты» читает последние сообщения бота — так проще узнать chat_id заказчика.</div>
        {busy && <div className="pill busy" style={{ marginTop: 8 }}>{busy}</div>}
      </div>

      {found.length > 0 && (
        <div className="tgd-card">
          <h4>Найденные чаты<span className="n">{found.length}</span></h4>
          <div className="scroll">
            <table>
              <thead><tr><th>Чат</th><th style={{ width: 150 }}>chat_id</th><th style={{ width: 108 }} /></tr></thead>
              <tbody>
                {found.map((f) => {
                  const has = recipients.some((r) => r.chatId === f.id);
                  return (
                    <tr key={f.id}>
                      <td>{f.title}</td>
                      <td className="num">{f.id}</td>
                      <td><button className="btn mini" disabled={has} onClick={() => onAdd(f.id, f.title)}>{has ? 'в списке' : 'Добавить'}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 8 }}><button className="btn mini" onClick={() => onFound([])}>Очистить поиск</button></div>
        </div>
      )}

      <div className="tgd-card">
        <h4>{edit ? 'Правка получателя' : 'Добавить получателя'}</h4>
        <div className="g2">
          <div><label className="fl">Имя / организация</label><input type="text" value={name} placeholder="Разумный Ремонт" onChange={(e) => setName(e.target.value)} /></div>
          <div><label className="fl">chat_id или @username</label><input type="text" value={chat} placeholder="123456789" onChange={(e) => setChat(e.target.value)} /></div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn pri" onClick={submit}>{edit ? 'Сохранить правку' : 'Добавить'}</button>
          {edit && <button className="btn" onClick={() => { setEdit(null); setName(''); setChat(''); }}>Отменить</button>}
        </div>
      </div>

      <div className="tgd-card">
        <h4>Сохранённые получатели<span className="n">{recipients.length}</span></h4>
        {recipients.length === 0
          ? <div className="empty">Список пуст. Добавьте chat_id вручную или найдите чаты кнопкой выше.</div>
          : (
            <div className="scroll">
              <table>
                <thead><tr><th>Имя</th><th style={{ width: 150 }}>chat_id</th><th style={{ width: 190 }} /></tr></thead>
                <tbody>
                  {recipients.map((r) => (
                    <tr key={r.id} style={chatId === r.chatId ? { background: '#fdf3ea' } : undefined}>
                      <td>{r.title}{chatId === r.chatId && <span className="pill ok" style={{ marginLeft: 7, padding: '1px 7px' }}>активный</span>}</td>
                      <td className="num">{r.chatId}</td>
                      <td>
                        <div className="row" style={{ gap: 5 }}>
                          <button className="btn mini" onClick={() => onChatId(r.chatId)}>Выбрать</button>
                          <button className="btn mini" onClick={() => { setEdit(r); setName(r.title); setChat(r.chatId); }}>Правка</button>
                          <button className="btn mini dgr" onClick={() => onRemove(r.id)}>×</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </Shell>
  );
}

/* ==================== Что отправится заказчику ==================== */
export function SendComposer({
  open, onClose, project, address, lines, totals, html, cfg, recipients, initialWithFile, onBusy,
}: {
  open: boolean; onClose: () => void;
  project: string; address: string;
  lines: EstimateLine[]; totals: SendTotals; html: string;
  cfg: TgCfgView; recipients: TgRecipientView[];
  initialWithFile: boolean; onBusy: (v: string) => void;
}) {
  const [greeting, setGreeting] = useState('Добрый день! Направляю смету по электрике.');
  const [signature, setSignature] = useState('');
  const [showAddress, setShowAddress] = useState(true);
  const [showTotals, setShowTotals] = useState(true);
  const [showMat, setShowMat] = useState(true);
  const [showWork, setShowWork] = useState(true);
  const [unitPrice, setUnitPrice] = useState(true);
  const [matLimit, setMatLimit] = useState(12);
  const [workLimit, setWorkLimit] = useState(12);
  const [sort, setSort] = useState<'sum' | 'name' | 'default'>('sum');
  const [attach, setAttach] = useState(initialWithFile);
  const [fileName, setFileName] = useState(`Смета — ${project}.html`);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ ok: boolean; text: string }[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAttach(initialWithFile);
    setFileName(`Смета — ${project}.html`);
    setLog([]); setCopied(false); setBusy(false);
    const active = recipients.find((r) => r.chatId === cfg.chatId);
    setPicked(active ? [active.chatId] : recipients.length ? [recipients[0].chatId] : []);
  }, [open, initialWithFile, project, recipients, cfg.chatId]);

  const sortFn = useCallback((arr: EstimateLine[]) => {
    const c = [...arr];
    if (sort === 'sum') c.sort((a, b) => b.sum - a.sum);
    if (sort === 'name') c.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return c;
  }, [sort]);

  const block = useCallback((section: string, title: string, limit: number) => {
    const all = sortFn(lines.filter((l) => l.section === section && l.sum > 0));
    const shown = limit > 0 ? all.slice(0, limit) : all;
    if (!shown.length) return [];
    const out = ['', title + ':'];
    for (const l of shown) {
      out.push(unitPrice
        ? `• ${l.name} — ${l.qty} ${l.unit} × ${fmt(l.price)} = ${fmt(l.sum)} ₽`
        : `• ${l.name} — ${fmt(l.sum)} ₽`);
    }
    const rest = all.length - shown.length;
    if (rest > 0) out.push(`…и ещё ${rest} позиций${attach ? ' (полный файл во вложении)' : ''}`);
    return out;
  }, [lines, sortFn, unitPrice, attach]);

  const text = useMemo(() => {
    const L: string[] = [];
    if (greeting.trim()) L.push(greeting.trim(), '');
    L.push(`Смета: ${project}`);
    if (showAddress && address.trim()) L.push(address);
    if (showTotals) L.push(`Материалы: ${fmt(totals.mat)} ₽`, `Работы: ${fmt(totals.work)} ₽`, `ИТОГО: ${fmt(totals.total)} ₽`);
    if (showMat) L.push(...block('Материал', 'Материалы', matLimit));
    if (showWork) L.push(...block('Работа', 'Работы', workLimit));
    if (signature.trim()) L.push('', signature.trim());
    return L.join('\n');
  }, [greeting, project, showAddress, address, showTotals, totals, showMat, showWork, matLimit, workLimit, block, signature]);

  const parts = useMemo(() => chunk(text), [text]);
  const targets = recipients.filter((r) => picked.includes(r.chatId));
  const shownCount = lines.filter((l) => l.sum > 0).length;
  const usage = Math.min(100, Math.round((text.length / 4096) * 100));

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* буфер недоступен */ }
      document.body.removeChild(ta);
    }
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };

  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = fileName.endsWith('.html') ? fileName : fileName + '.html';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  const send = async (withFile: boolean) => {
    if (!cfg.token.trim()) { setLog([{ ok: false, text: 'Не задан токен бота — откройте «Получатели и токен»' }]); return; }
    if (!targets.length) { setLog([{ ok: false, text: 'Выберите хотя бы одного получателя' }]); return; }
    setBusy(true); setLog([]); onBusy('Отправка…');
    const acc: { ok: boolean; text: string }[] = [];
    for (const r of targets) {
      const target = { ...cfg, chatId: r.chatId };
      let ok = true;
      for (const p of parts) {
        try { await tgSendText(target, esc(p)); }
        catch (e) { ok = false; acc.push({ ok: false, text: `${r.title}: ${e instanceof Error ? e.message : String(e)}` }); break; }
      }
      if (ok && withFile) {
        try { await tgSendFile(target, fileName.endsWith('.html') ? fileName : fileName + '.html', html, `Полная смета: ${project}`); }
        catch (e) { ok = false; acc.push({ ok: false, text: `${r.title}: файл не отправлен — ${e instanceof Error ? e.message : String(e)}` }); }
      }
      if (ok) acc.push({ ok: true, text: `${r.title}: доставлено${withFile ? ' с файлом' : ''}${parts.length > 1 ? ` · ${parts.length} сообщения` : ''}` });
      setLog([...acc]);
    }
    setBusy(false);
    onBusy(acc.every((a) => a.ok) ? 'Отправлено ✓' : 'Есть ошибки');
    setTimeout(() => onBusy(''), 2600);
  };

  if (!open) return null;
  return (
    <Shell
      icon="✉️" title="Что отправится заказчику"
      sub="Слева — состав сообщения, справа — точный вид в Telegram. Отправка только после подтверждения."
      onClose={onClose}
      footer={<>
        <span className={text.length > 4096 ? 'pill warn' : 'pill ok'}>{fmt(text.length)} символов · {parts.length} сообщ.</span>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={() => void copy()}>{copied ? 'Скопировано ✓' : 'Копировать текст'}</button>
        <button className="btn" onClick={download}>Скачать HTML</button>
        <button className="btn" disabled={busy || !targets.length} onClick={() => void send(false)}>Только сообщение</button>
        <button className="btn pri" disabled={busy || !targets.length} onClick={() => void send(attach)}>
          {busy ? 'Отправляю…' : attach ? 'Отправить с файлом' : 'Отправить'}
        </button>
      </>}
    >
      <div className="tgd-cols">
        <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
          <div className="tgd-card">
            <h4>Получатели<span className="n">выбрано {targets.length}</span></h4>
            {recipients.length === 0
              ? <div className="empty">Список пуст — добавьте получателей в окне «Получатели и токен».</div>
              : (
                <div className="scroll">
                  {recipients.map((r) => (
                    <div key={r.id} className={picked.includes(r.chatId) ? 'rc on' : 'rc'} onClick={() => toggle(r.chatId)}>
                      <input type="checkbox" checked={picked.includes(r.chatId)} onChange={() => toggle(r.chatId)} onClick={(e) => e.stopPropagation()} />
                      <span className="nm"><b>{r.title}</b><span>{r.chatId}</span></span>
                      {cfg.chatId === r.chatId && <span className="tag">активный</span>}
                    </div>
                  ))}
                </div>
              )}
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn mini" onClick={() => setPicked(recipients.map((r) => r.chatId))}>Выбрать всех</button>
              <button className="btn mini" onClick={() => setPicked([])}>Снять выбор</button>
            </div>
          </div>

          <div className="tgd-card">
            <h4>Состав сообщения</h4>
            <label className="chk"><input type="checkbox" checked={showAddress} onChange={(e) => setShowAddress(e.target.checked)} />Адрес объекта</label>
            <label className="chk"><input type="checkbox" checked={showTotals} onChange={(e) => setShowTotals(e.target.checked)} />Итоги: материалы / работы / всего</label>
            <label className="chk"><input type="checkbox" checked={showMat} onChange={(e) => setShowMat(e.target.checked)} />Список материалов</label>
            <label className="chk"><input type="checkbox" checked={showWork} onChange={(e) => setShowWork(e.target.checked)} />Список работ</label>
            <label className="chk"><input type="checkbox" checked={unitPrice} onChange={(e) => setUnitPrice(e.target.checked)} />Количество и цена за единицу</label>
            <label className={attach ? 'chk' : 'chk off'}><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />Приложить полный HTML-файл сметы</label>
            <div className="g2" style={{ marginTop: 10 }}>
              <div>
                <label className="fl">Позиций материалов: {matLimit === 0 ? 'все' : matLimit}</label>
                <input type="range" min={0} max={30} value={matLimit} disabled={!showMat} onChange={(e) => setMatLimit(Number(e.target.value))} />
              </div>
              <div>
                <label className="fl">Позиций работ: {workLimit === 0 ? 'все' : workLimit}</label>
                <input type="range" min={0} max={30} value={workLimit} disabled={!showWork} onChange={(e) => setWorkLimit(Number(e.target.value))} />
              </div>
            </div>
            <div className="g2" style={{ marginTop: 10 }}>
              <div>
                <label className="fl">Порядок позиций</label>
                <select value={sort} onChange={(e) => setSort(e.target.value as 'sum' | 'name' | 'default')}>
                  <option value="sum">Сначала дорогие</option>
                  <option value="name">По алфавиту</option>
                  <option value="default">Как в смете</option>
                </select>
              </div>
              <div>
                <label className="fl">Имя файла вложения</label>
                <input type="text" value={fileName} disabled={!attach} onChange={(e) => setFileName(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="tgd-card">
            <h4>Текст от себя</h4>
            <label className="fl">Приветствие — в начале сообщения</label>
            <textarea value={greeting} onChange={(e) => setGreeting(e.target.value)} placeholder="Добрый день! Направляю смету по электрике." />
            <label className="fl" style={{ marginTop: 9 }}>Подпись и контакты — в конце</label>
            <textarea value={signature} onChange={(e) => setSignature(e.target.value)} placeholder={'С уважением, Сергей\n+7 900 000-00-00'} />
            <div className="row" style={{ marginTop: 9 }}>
              <button className="btn mini" onClick={() => { setGreeting('Добрый день! Направляю смету по электрике.'); setSignature('Смета действительна 14 дней. Сроки и объёмы уточняем на объекте.'); }}>Шаблон</button>
              <button className="btn mini" onClick={() => { setGreeting(''); setSignature(''); }}>Очистить текст</button>
              <button className="btn mini" onClick={() => { setShowAddress(true); setShowTotals(true); setShowMat(true); setShowWork(true); setUnitPrice(true); setMatLimit(12); setWorkLimit(12); setSort('sum'); setAttach(initialWithFile); }}>Сбросить состав</button>
              <button className="btn mini" onClick={() => { setShowMat(false); setShowWork(false); setUnitPrice(false); }}>Только итоги</button>
            </div>
          </div>
        </div>

        <div className="side">
          <div className="tgd-card">
            <h4>Предпросмотр в Telegram<span className="n">{targets.length || '—'} получ.</span></h4>
            <div className="tgwrap">
              <div className="bubble">{text}</div>
              {attach && (
                <div className="doc">
                  <span className="di">📄</span>
                  <span style={{ minWidth: 0 }}>
                    <b>{fileName.endsWith('.html') ? fileName : fileName + '.html'}</b>
                    <span>{Math.max(1, Math.round(html.length / 1024))} КБ · полная смета</span>
                  </span>
                </div>
              )}
              <div className="time">{new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} ✓✓</div>
            </div>
            <div className="bar"><i style={{ width: usage + '%' }} /></div>
            <div className="muted" style={{ marginTop: 6 }}>Лимит одного сообщения — 4096 символов. {text.length > 4096 ? 'Текст уйдёт несколькими сообщениями автоматически.' : 'Помещается в одно сообщение.'}</div>
          </div>

          <div className="tgd-card">
            <h4>Итоги к отправке</h4>
            <table>
              <tbody>
                <tr><th>Материалы</th><td className="num">{money(totals.mat)} ₽</td></tr>
                {!!totals.markup && <tr><th>Наценка</th><td className="num">{money(totals.markup)} ₽</td></tr>}
                <tr><th>Работы</th><td className="num">{money(totals.work)} ₽</td></tr>
                {!!totals.vat && <tr><th>НДС</th><td className="num">{money(totals.vat)} ₽</td></tr>}
                <tr><th>Всего</th><td className="num" style={{ fontWeight: 800, color: '#c2622c' }}>{money(totals.total)} ₽</td></tr>
                <tr><th>Позиций в смете</th><td className="num">{shownCount}</td></tr>
              </tbody>
            </table>
          </div>

          {log.length > 0 && (
            <div className="tgd-card">
              <h4>Журнал отправки<span className="n">{log.filter((l) => l.ok).length}/{log.length}</span></h4>
              <div className="log">
                {log.map((l, i) => (
                  <div className="li" key={i}>
                    <span className={l.ok ? 'pill ok' : 'pill bad'} style={{ padding: '1px 8px' }}>{l.ok ? '✓' : '!'}</span>
                    <span>{l.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}
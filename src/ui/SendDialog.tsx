import { useMemo, useState } from 'react';
import type { TgCfg, TgRecipient, EstimateLine, EstimateTotalsView } from '../state/telegram';
import { tgSendFile, tgSendText } from '../state/telegram';
import { loadDocOptions, richToPlain } from '../state/estimateDoc';
import { Dialog, money } from './ExcelImport';

const SD_CSS = `
.sd-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,380px);gap:14px}
@media(max-width:900px){.sd-cols{grid-template-columns:1fr}}
.sd-list{display:flex;flex-direction:column;gap:7px}
.sd-rc{display:flex;gap:9px;align-items:center;border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#fff;cursor:pointer}
.sd-rc.on{border-color:var(--cu);background:#fdf6ec;box-shadow:inset 2px 0 0 var(--cu)}
.sd-rc input{width:15px;height:15px;flex:0 0 15px;margin:0;accent-color:var(--cu);cursor:pointer}
.sd-rc b{font-size:12.5px;display:block}
.sd-rc .id{font-size:11px;color:var(--ink2)}
.sd-rc .act{margin-left:auto;font-size:10.5px;color:var(--ink2);background:var(--surf2);border-radius:20px;padding:2px 8px}
.sd-tg{background:linear-gradient(180deg,#dbe9f5,#cfdfea);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
.sd-bubble{background:#eeffde;border-radius:14px 14px 14px 5px;padding:10px 12px;box-shadow:0 4px 14px rgba(30,40,60,.18);max-width:100%}
.sd-btext{white-space:pre-wrap;font-size:12.5px;line-height:1.45;color:#1d2419}
.sd-doc{display:flex;gap:9px;align-items:center;background:#fff;border-radius:10px;padding:8px 10px}
.sd-cap{margin-top:6px;font-size:12px;color:#1d2419;white-space:pre-wrap}
.sd-doc .ic{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:linear-gradient(135deg,#1f6fb2,#4aa3e8);color:#fff;font-size:15px;flex:0 0 34px}
.sd-doc b{font-size:12px;display:block}
.sd-doc span{font-size:10.5px;color:var(--ink2)}
.sd-time{text-align:right;font-size:10px;color:#5c6b60;margin-top:4px}
.sd-limit{margin-top:2px}
.sd-limit .bar{height:5px;border-radius:4px;background:rgba(255,255,255,.6);overflow:hidden}
.sd-limit .fill{height:100%;background:linear-gradient(90deg,var(--cu),var(--am));border-radius:4px}
.sd-limit .fill.over{background:var(--bad)}
.sd-limit .txt{font-size:10.5px;color:var(--ink2);margin-top:3px}
.sd-hint{font-size:10.5px;color:var(--ink2);margin-top:4px}
`;

interface Props {
  open: boolean;
  onClose: () => void;
  project: string;
  address: string;
  lines: (EstimateLine & { calcQty?: number })[];
  totals: EstimateTotalsView & { other?: number };
  html: string;
  cfg: TgCfg;
  recipients: TgRecipient[];
  initialWithFile: boolean;
  onBusy?: (s: string) => void;
}

type Order = 'exp' | 'cheap' | 'name';
type SendMode = 'single' | 'split';

export default function SendComposer({ open, onClose, project, address, lines, totals, html, cfg, recipients, initialWithFile, onBusy }: Props) {
  const [selIds, setSelIds] = useState<Record<string, boolean>>({});
  const [addr, setAddr] = useState(true);
  const [showTotals, setShowTotals] = useState(true);
  const [matList, setMatList] = useState(false);
  const [workList, setWorkList] = useState(false);
  const [qtyPrice, setQtyPrice] = useState(false);
  const [withFile, setWithFile] = useState(true);
  const [mode, setMode] = useState<SendMode>('single');
  const [matLimit, setMatLimit] = useState(12);
  const [workLimit, setWorkLimit] = useState(12);
  const [order, setOrder] = useState<Order>('exp');
  const [fileName, setFileName] = useState('');
  const [greeting, setGreeting] = useState('Добрый день! Направляю смету по электрике.');
  const [signature, setSignature] = useState('');
  const [prevOpen, setPrevOpen] = useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const base: Record<string, boolean> = {};
      const def = recipients.find((r) => r.chatId === cfg.chatId) ?? recipients[0];
      if (def) base[def.id] = true;
      setSelIds(base);
      setAddr(true); setShowTotals(true); setMatList(false); setWorkList(false); setQtyPrice(false);
      setWithFile(initialWithFile); setMode('single');
      setFileName(`Смета — ${project}.html`);
      const o = loadDocOptions();
      setSignature(o.signer || '');
    }
  }

  const sorted = (list: (EstimateLine & { calcQty?: number })[]) => {
    const c = [...list];
    if (order === 'exp') c.sort((a, b) => b.sum - a.sum);
    else if (order === 'cheap') c.sort((a, b) => a.sum - b.sum);
    else c.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return c;
  };
  const mats = useMemo(() => sorted(lines.filter((l) => l.section === 'Материал')), [lines, order]); // eslint-disable-line react-hooks/exhaustive-deps
  const works = useMemo(() => sorted(lines.filter((l) => l.section === 'Работа')), [lines, order]); // eslint-disable-line react-hooks/exhaustive-deps

  const bullet = (l: EstimateLine) =>
    qtyPrice ? `• ${l.name} — ${money(l.qty)} ${l.unit} × ${money(l.price)} = ${money(l.sum)} ₽` : `• ${l.name} — ${money(l.sum)} ₽`;

  const text = useMemo(() => {
    const p: string[] = [];
    const g = richToPlain(greeting);
    if (g.trim()) p.push(g.trim(), '');
    p.push(`Смета: ${project}`);
    if (addr && address.trim()) p.push(address.trim());
    if (showTotals) {
      p.push(`Материалы: ${money(totals.mat)} ₽`);
      p.push(`Работы: ${money(totals.work)} ₽`);
      if (totals.other) p.push(`Прочее: ${money(totals.other)} ₽`);
      p.push(`ИТОГО: ${money(totals.total)} ₽`);
    }
    if (matList && mats.length) { p.push('', 'Материалы:'); mats.slice(0, matLimit).forEach((l) => p.push(bullet(l))); if (mats.length > matLimit) p.push(`…и ещё ${mats.length - matLimit} (полностью в файле)`); }
    if (workList && works.length) { p.push('', 'Работы:'); works.slice(0, workLimit).forEach((l) => p.push(bullet(l))); if (works.length > workLimit) p.push(`…и ещё ${works.length - workLimit} (полностью в файле)`); }
    return p.join('\n');
  }, [greeting, addr, address, showTotals, matList, workList, qtyPrice, mats, works, matLimit, workLimit, project, totals]); // eslint-disable-line react-hooks/exhaustive-deps

  const caption = useMemo(() => richToPlain(signature).trim(), [signature]);
  /* Одно сообщение: весь текст и подпись уходят caption'ом под файлом. */
  const singleCaption = useMemo(() => (caption ? text + '\n\n' + caption : text), [text, caption]);

  const TEXT_LIMIT = 4096;
  const CAP_LIMIT = 1024;
  const capSource = withFile && mode === 'single' ? singleCaption : caption;
  const overCap = capSource.length > CAP_LIMIT;
  const overText = text.length > TEXT_LIMIT;
  const capSafe = overCap ? capSource.slice(0, CAP_LIMIT - 4) + '…' : capSource;
  const textSafe = overText ? text.slice(0, TEXT_LIMIT - 4) + '…' : text;
  const kb = Math.max(1, Math.round(new Blob([html]).size / 1024));
  const targets = recipients.filter((r) => selIds[r.id]);
  const msgCount = Math.max(1, targets.length) * (withFile && mode === 'split' ? 2 : 1);

  const copy = async () => {
    const full = withFile && mode === 'single' ? singleCaption : text + (caption ? '\n\n' + caption : '');
    try { await navigator.clipboard.writeText(full); } catch { alert('Буфер недоступен'); }
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = fileName.trim() || 'Смета.html';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  const send = async (file: boolean) => {
    if (!targets.length) { alert('Выберите получателей'); return; }
    onBusy?.('Отправляю…');
    try {
      for (const r of targets) {
        const c: TgCfg = { token: cfg.token, chatId: r.chatId };
        if (!file) {
          const full = caption ? textSafe + '\n\n' + caption : textSafe;
          await tgSendText(c, full);
        } else if (mode === 'single') {
          /* Ровно одно сообщение: файл + caption (текст и подпись под ним). */
          await tgSendFile(c, fileName.trim() || 'Смета.html', html, capSafe);
        } else {
          await tgSendText(c, textSafe);
          await tgSendFile(c, fileName.trim() || 'Смета.html', html, capSafe);
        }
      }
      onBusy?.('');
      onClose();
    } catch (e) {
      onBusy?.('');
      alert('Telegram: ' + (e instanceof Error ? e.message : String(e)));
    }
  };

  if (!open) return null;
  return (
    <Dialog
      title="Что отправится заказчику"
      sub="Одно сообщение: файл + текст/подпись под ним (ограничение Telegram — внутри одного сообщения файл всегда сверху). Порядок «текст → файл → подпись» возможен только режимом «два сообщения»."
      onClose={onClose}
      footer={<>
        <span className="pill ok">{capSource.length} симв. · {msgCount} сообщ.</span>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={() => void copy()}>Копировать текст</button>
        <button className="btn" onClick={download}>Скачать HTML</button>
        <button className="btn" onClick={() => void send(false)}>Только сообщение</button>
        <button className="btn pri" onClick={() => void send(true)}>Отправить с файлом</button>
      </>}
    >
      <style>{SD_CSS}</style>
      <div className="sd-cols">
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="de-card">
            <h4>Получатели<span className="n">выбрано {targets.length}</span></h4>
            {recipients.length === 0 && <div className="empty">Список пуст — добавьте получателей в окне «Получатели и токен».</div>}
            <div className="sd-list">
              {recipients.map((r) => (
                <label key={r.id} className={'sd-rc' + (selIds[r.id] ? ' on' : '')}>
                  <input type="checkbox" checked={!!selIds[r.id]} onChange={(e) => setSelIds((s) => ({ ...s, [r.id]: e.target.checked }))} />
                  <span><b>{r.title}</b><span className="id">{r.chatId}</span></span>
                  {r.chatId === cfg.chatId && <span className="act">активный</span>}
                </label>
              ))}
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn mini" onClick={() => setSelIds(Object.fromEntries(recipients.map((r) => [r.id, true])))}>Выбрать всех</button>
              <button className="btn mini" onClick={() => setSelIds({})}>Снять выбор</button>
            </div>
          </div>

          <div className="de-card">
            <h4>Состав и формат<span className="n">{withFile ? (mode === 'single' ? 'одно сообщение' : 'два сообщения') : 'только текст'}</span></h4>
            <label className="check"><input type="checkbox" checked={addr} onChange={(e) => setAddr(e.target.checked)} />Адрес объекта</label>
            <label className="check"><input type="checkbox" checked={showTotals} onChange={(e) => setShowTotals(e.target.checked)} />Итоги: материалы / работы / всего</label>
            <label className="check"><input type="checkbox" checked={matList} onChange={(e) => setMatList(e.target.checked)} />Список материалов</label>
            <label className="check"><input type="checkbox" checked={workList} onChange={(e) => setWorkList(e.target.checked)} />Список работ</label>
            <label className="check"><input type="checkbox" checked={qtyPrice} onChange={(e) => setQtyPrice(e.target.checked)} />Количество и цена за единицу</label>
            <label className="check"><input type="checkbox" checked={withFile} onChange={(e) => setWithFile(e.target.checked)} />Приложить полный HTML-файл сметы</label>
            {withFile && (
              <>
                <label>Формат отправки</label>
                <select value={mode} onChange={(e) => setMode(e.target.value as SendMode)}>
                  <option value="single">Одно сообщение: файл сверху, текст и подпись под ним</option>
                  <option value="split">Два сообщения: текст → файл → подпись под файлом</option>
                </select>
                <div className="sd-hint">Telegram внутри одного сообщения всегда показывает файл первым — текст над файлом в том же сообщении невозможен ни у одного бота.</div>
              </>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 8 }}>
              <div>
                <div className="muted">Позиций материалов: {matLimit}</div>
                <input type="range" min={1} max={Math.max(1, mats.length)} value={Math.min(matLimit, Math.max(1, mats.length))} onChange={(e) => setMatLimit(Number(e.target.value))} />
              </div>
              <div>
                <div className="muted">Позиций работ: {workLimit}</div>
                <input type="range" min={1} max={Math.max(1, works.length)} value={Math.min(workLimit, Math.max(1, works.length))} onChange={(e) => setWorkLimit(Number(e.target.value))} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 6 }}>
              <div>
                <div className="muted">Порядок позиций</div>
                <select value={order} onChange={(e) => setOrder(e.target.value as Order)}>
                  <option value="exp">Сначала дорогие</option>
                  <option value="cheap">Сначала дешёвые</option>
                  <option value="name">По имени</option>
                </select>
              </div>
              <div>
                <div className="muted">Имя файла вложения</div>
                <input type="text" value={fileName} onChange={(e) => setFileName(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="de-card">
            <h4>Текст от себя</h4>
            <div className="muted">Приветствие — в начале текста</div>
            <input type="text" value={greeting} onChange={(e) => setGreeting(e.target.value)} />
            <div className="muted" style={{ marginTop: 8 }}>Подпись — в конце (под файлом в режиме «одно сообщение»)</div>
            <input type="text" value={signature} placeholder="Сергей · +7 900 000-00-00" onChange={(e) => setSignature(e.target.value)} />
            <div className="sd-hint">В Telegram разметка снимается до plain; форматирование **жирный** / *курсив* / _подчёркнутый_ работает в HTML-документе сметы.</div>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 14 }}>
          <div className="de-card">
            <h4>Предпросмотр в Telegram<span className="n">{targets.length || 1} получ. · {msgCount} сообщ.</span></h4>
            <div className="sd-tg">
              {withFile && mode === 'split' && (
                <div className="sd-bubble">
                  <div className="sd-btext">{text}</div>
                  <div className="sd-time">20:29 ✓✓</div>
                </div>
              )}
              {withFile ? (
                <div className="sd-bubble">
                  <div className="sd-doc">
                    <span className="ic">📄</span>
                    <span><b>{fileName.trim() || 'Смета.html'}</b><span>{kb} КБ · полная смета</span></span>
                  </div>
                  <div className="sd-btext" style={{ marginTop: 8 }}>{mode === 'single' ? text : ''}</div>
                  {caption && <div className="sd-cap">{mode === 'single' ? caption : caption}</div>}
                  <div className="sd-time">20:29 ✓✓</div>
                </div>
              ) : (
                <div className="sd-bubble">
                  <div className="sd-btext">{text}{caption ? '\n\n' + caption : ''}</div>
                  <div className="sd-time">20:29 ✓✓</div>
                </div>
              )}
              <div className="sd-limit">
                <div className="bar"><div className={'fill' + (overCap || (!withFile && overText) ? ' over' : '')} style={{ width: Math.min(100, (capSource.length / CAP_LIMIT) * 100) + '%' }} /></div>
                <div className="txt">
                  {withFile
                    ? overCap
                      ? `Подпись к файлу ограничена ${CAP_LIMIT} символами — текст будет обрезан; уменьшите списки или выберите режим без файла.`
                      : mode === 'single'
                        ? 'Одно сообщение: файл + весь текст и подпись под ним.'
                        : 'Два сообщения: текст, затем файл с подписью.'
                    : overText ? `Текст длиннее ${TEXT_LIMIT} — будет обрезан.` : 'Одно текстовое сообщение.'}
                </div>
              </div>
            </div>
          </div>
          <div className="de-card">
            <h4>Итоги к отправке</h4>
            <table>
              <tbody>
                <tr><td>Материалы</td><td className="num">{money(totals.mat)} ₽</td></tr>
                <tr><td>Работы</td><td className="num">{money(totals.work)} ₽</td></tr>
                {!!totals.other && <tr><td>Прочее</td><td className="num">{money(totals.other)} ₽</td></tr>}
                <tr><td><b>Всего</b></td><td className="num"><b>{money(totals.total)} ₽</b></td></tr>
                <tr><td>Позиций в смете</td><td className="num">{lines.length}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EstimateRow } from '../model/types';
import type { EstLine } from '../calc/prices';
import { useEstimateConfig } from '../state/estimateStore';
import { BOOKMARKLET, catalogOptions, fetchBasketApi, fetchRubPage, parseBridge, parseRubHtml, suggestMatches, unitPriceOf, type RubItem } from '../calc/rubilnik';

const LS = 'electrocalc.rub.v1';
const money = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

const CSS = `
.ps-scrim{position:fixed;inset:0;z-index:150;display:grid;place-items:center;padding:18px;background:rgba(22,18,14,.6);backdrop-filter:blur(4px);animation:psIn .16s ease}
@keyframes psIn{from{opacity:0}to{opacity:1}}
.ps{--paper:#f6f3ec;--surf:#fffdf8;--surf2:#f1e9db;--ink:#2b2620;--ink2:#6f6455;--line:#e3dacb;--cu:#c2622c;--cu2:#e08a3c;--te:#0c6e5f;--bl:#1f6fb2;--ok:#2fbf71;--bad:#c0392b;--warn:#d99a2b;
  width:min(1240px,100%);max-height:94vh;display:flex;flex-direction:column;overflow:hidden;background:var(--paper);color:var(--ink);
  border:1px solid #d8cdba;border-radius:15px;box-shadow:0 30px 80px rgba(0,0,0,.5);font:14px/1.45 "Segoe UI",system-ui,Arial,sans-serif}
.ps-h{display:flex;align-items:center;gap:12px;padding:13px 16px;background:linear-gradient(100deg,#fffdf8,#efe4d2);border-bottom:1px solid var(--line);position:relative}
.ps-h::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:2px;background:linear-gradient(90deg,var(--cu),var(--cu2),#f5b83d,var(--te),var(--bl))}
.ps-h b{font-size:15.5px;display:block}
.ps-h .sub{font-size:11.5px;color:var(--ink2)}
.ps-x{margin-left:auto;width:31px;height:31px;border-radius:9px;border:1px solid var(--line);background:var(--surf);color:var(--ink2);cursor:pointer;transition:.15s}
.ps-x:hover{background:var(--bad);color:#fff;border-color:var(--bad);transform:rotate(90deg)}
.ps-b{padding:16px;overflow:auto;display:grid;gap:14px}
.ps-f{display:flex;gap:9px;align-items:center;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--line);background:linear-gradient(100deg,#efe4d2,#fffdf8)}
.ps-card{background:var(--surf);border:1px solid var(--line);border-radius:12px;padding:12px;position:relative}
.ps-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(180deg,var(--cu),#f5b83d,var(--te))}
.ps-card.bridge::before{background:linear-gradient(180deg,var(--bl),#4aa3e8,var(--te))}
.ps-card.works::before{background:linear-gradient(180deg,var(--te),#16a085,var(--bl))}
.ps-card>h4{margin:0 0 10px;font-size:11px;letter-spacing:.9px;text-transform:uppercase;color:var(--cu);display:flex;gap:8px;align-items:center}
.ps-card.bridge>h4{color:var(--bl)}
.ps-card.works>h4{color:var(--te)}
.ps-card>h4 .n{margin-left:auto;background:var(--surf2);border-radius:20px;padding:1px 9px;font-size:10.5px;color:var(--ink2)}
.ps input[type=text],.ps input[type=number],.ps select,.ps textarea{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);font:inherit}
.ps textarea{min-height:70px;resize:vertical;font-family:Consolas,monospace;font-size:11.5px}
.ps input:focus,.ps select:focus,.ps textarea:focus{outline:none;border-color:var(--bl);box-shadow:0 0 0 3px rgba(31,111,178,.16)}
.ps .row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.ps .btn{padding:7px 12px;border-radius:9px;border:1px solid var(--line);background:#fff;color:var(--ink);font:600 12.5px/1 inherit;cursor:pointer;transition:.15s;text-decoration:none;display:inline-block}
.ps .btn:hover{border-color:var(--cu);color:var(--cu);transform:translateY(-1px)}
.ps .btn:disabled{opacity:.45;cursor:not-allowed;transform:none}
.ps .btn.pri{background:linear-gradient(135deg,var(--cu),var(--cu2));color:#fff;border-color:transparent;box-shadow:0 6px 18px rgba(194,98,44,.34)}
.ps .btn.pri:hover{color:#fff;filter:brightness(1.07)}
.ps .btn.te{background:linear-gradient(135deg,var(--te),#16a085);color:#fff;border-color:transparent}
.ps .btn.te:hover{color:#fff}
.ps .btn.bl{background:linear-gradient(135deg,var(--bl),#4aa3e8);color:#fff;border-color:transparent}
.ps .btn.bl:hover{color:#fff}
.ps .btn.mini{padding:4px 9px;font-size:11.5px}
.ps .muted{color:var(--ink2);font-size:11.5px}
.ps .pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:20px;font-size:11.5px;border:1px solid var(--line);background:#fff;color:var(--ink2)}
.ps .pill.ok{color:#1c7a4a;border-color:#bfe6cf;background:#f0fbf4}
.ps .pill.bad{color:var(--bad);border-color:#e9c6c1;background:#fdeeec}
.ps .pill.warn{color:#8a6410;border-color:#eddcb0;background:#fdf7e8}
.ps table{width:100%;border-collapse:collapse;font-size:12.5px}
.ps th,.ps td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:middle}
.ps th{background:var(--surf2);font-size:10.5px;text-transform:uppercase;letter-spacing:.5px;color:var(--ink2)}
.ps td.num{text-align:right;font-variant-numeric:tabular-nums}
.ps .scroll{max-height:300px;overflow:auto}
.ps .scroll.tall{max-height:360px}
.ps pre{margin:0;max-height:180px;overflow:auto;background:#2b2620;color:#f3ece0;padding:10px;border-radius:9px;font-size:11px;white-space:pre-wrap}
.ps-b::-webkit-scrollbar,.ps .scroll::-webkit-scrollbar,.ps pre::-webkit-scrollbar{width:11px;height:11px}
.ps-b::-webkit-scrollbar-track,.ps .scroll::-webkit-scrollbar-track,.ps pre::-webkit-scrollbar-track{background:#ece3d3;border-radius:9px}
.ps-b::-webkit-scrollbar-thumb,.ps .scroll::-webkit-scrollbar-thumb,.ps pre::-webkit-scrollbar-thumb{background:linear-gradient(180deg,var(--cu2),var(--cu));border-radius:9px;border:2px solid #ece3d3}
.ps-b,.ps .scroll,.ps pre{scrollbar-width:thin;scrollbar-color:var(--cu) #ece3d3}
.ps .up{color:#1c7a4a;font-weight:700}
.ps .down{color:var(--bad);font-weight:700}
.ps .empty{padding:16px;text-align:center;color:var(--ink2);font-size:12.5px;border:1px dashed var(--line);border-radius:10px;background:#fff}
.ps .chk{display:flex;gap:7px;align-items:center;font-size:12.5px;cursor:pointer}
.ps .chk input{width:15px;height:15px;accent-color:var(--cu)}
.ps .steps{margin:6px 0 0;padding-left:18px;font-size:12px;color:var(--ink2)}
.ps .steps li{margin-bottom:3px}
.ps .name{font-weight:600}
.ps .code{color:var(--ink2);font-size:11px;font-variant-numeric:tabular-nums}
`;

interface Props {
  open: boolean;
  onClose: () => void;
  lines: EstLine[];
  onLocal: (prices: Record<string, number>, customs: EstimateRow[]) => void;
}

export default function PriceSync({ open, onClose, lines, onLocal }: Props) {
  const cfg = useEstimateConfig((s) => s.cfg);
  const patchCfg = useEstimateConfig((s) => s.patch);
  const addMaterial = useEstimateConfig((s) => s.addMaterial);
  const [url, setUrl] = useState('');
  const [items, setItems] = useState<RubItem[]>([]);
  const [match, setMatch] = useState<Record<string, string | null>>({});
  const [packs, setPacks] = useState<Record<string, number>>({});
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  const [kind, setKind] = useState<'club' | 'retail'>('club');
  const [target, setTarget] = useState<'local' | 'global'>('local');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bridge, setBridge] = useState(false);
  const [paste, setPaste] = useState('');
  const [needPaste, setNeedPaste] = useState(false);
  const [diag, setDiag] = useState('');
  const [showWorks, setShowWorks] = useState(true);
  const loadedFor = useRef('');

  useEffect(() => {
    if (!open) return;
    try {
      const s = JSON.parse(localStorage.getItem(LS) || '{}') as { url?: string; kind?: 'club' | 'retail'; target?: 'local' | 'global' };
      if (s.url) setUrl(s.url);
      if (s.kind) setKind(s.kind);
      if (s.target) setTarget(s.target);
    } catch { /* ignore */ }
    setMsg(null); setBridge(false); setNeedPaste(false); setDiag('');
    loadedFor.current = '';
  }, [open]);

  useEffect(() => {
    try { localStorage.setItem(LS, JSON.stringify({ url, kind, target })); } catch { /* ignore */ }
  }, [url, kind, target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const adopt = (parsed: RubItem[], note: string) => {
    setItems(parsed);
    setMatch(suggestMatches(parsed, lines.filter((l) => l.section === 'mat' && !l.custom)));
    const p: Record<string, number> = {};
    parsed.forEach((i) => { if (i.pack === 0) p[i.id] = 100; });
    setPacks(p);
    setSkip({});
    const total = parsed.reduce((s, i) => s + (i.sum ?? 0), 0);
    setMsg({ ok: true, text: `${note}: ${parsed.length} товаров${total ? ' · сумма ' + money(total) + ' ₽' : ''}` });
    setBridge(false);
    setNeedPaste(false);
  };

  const load = async (u: string) => {
    if (!u.trim()) return;
    setBusy(true); setMsg(null); setDiag('');
    try {
      const api = await fetchBasketApi(u);
      if (api.ok && api.items && api.items.length) {
        setDiag(api.snippet ?? '');
        adopt(api.items, 'Корзина загружена (серверный разбор)');
        setBusy(false);
        return;
      }
      if (api.ok && api.shell) {
        setDiag(api.snippet ?? '');
        setBridge(true);
        setMsg({ ok: false, text: 'Магазин отдаёт пустую оболочку — товары рисует скрипт. Используйте «Мост корзины»: один клик на вкладке корзины, затем «Прочитать буфер».' });
        setBusy(false);
        return;
      }
      if (api.ok && api.snippet) setDiag(api.snippet);
    } catch { /* middleware недоступен — пробуем прокси */ }
    try {
      const html = await fetchRubPage(u);
      const parsed = parseRubHtml(html);
      if (parsed.length) adopt(parsed, 'Корзина загружена (прокси)');
      else {
        setBridge(true);
        setMsg({ ok: false, text: 'Страница получена, но товары не распознаны. Нажмите «Мост корзины» на вкладке корзины и вернитесь — данные придут точно из таблицы.' });
      }
    } catch (e) {
      setBridge(true);
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!open || !url.trim() || loadedFor.current === url) return;
    loadedFor.current = url;
    void load(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, url]);

  const readClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      const parsed = parseBridge(t);
      if (!parsed.length) throw new Error('В буфере нет товаров корзины');
      adopt(parsed, 'Прочитано из буфера');
    } catch (e) {
      setNeedPaste(true);
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const applyPaste = () => {
    try {
      const parsed = parseBridge(paste);
      if (!parsed.length) throw new Error('Нет товаров');
      adopt(parsed, 'Данные корзины приняты');
      setPaste('');
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const matLines = useMemo(() => lines.filter((l) => l.section === 'mat' && !l.custom), [lines]);
  const workLines = useMemo(() => lines.filter((l) => l.section === 'work'), [lines]);
  const workTotal = workLines.reduce((s, l) => s + l.sum, 0);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const priceFor = (l: EstLine): number | null => {
    const id = match[l.key];
    if (!id || skip[l.key]) return null;
    const it = byId.get(id);
    if (!it) return null;
    return unitPriceOf(it, kind, packs[id] ?? 0);
  };

  const changes = matLines.map((l) => ({ l, np: priceFor(l) })).filter((c) => c.np != null && Math.abs((c.np as number) - c.l.price) > 0.004);
  const oldMat = matLines.reduce((s, l) => s + l.sum, 0);
  const newMat = matLines.reduce((s, l) => { const np = priceFor(l); return s + l.qty * (np ?? l.price); }, 0);
  const usedIds = new Set(Object.values(match).filter((v): v is string => !!v));
  const unused = items.filter((i) => !usedIds.has(i.id));

  const apply = () => {
    const prices: Record<string, number> = {};
    changes.forEach((c) => { prices[c.l.baseName] = c.np as number; });
    if (!Object.keys(prices).length) { setMsg({ ok: false, text: 'Нет изменений цен для применения' }); return; }
    if (target === 'local') onLocal(prices, []);
    else patchCfg({ prices: { ...cfg.prices, ...prices } });
    setMsg({ ok: true, text: `Применено цен: ${Object.keys(prices).length} → ${target === 'local' ? 'этот заказ' : 'общие настройки'}. Работы не изменялись.` });
  };

  const addCustomLocal = (it: RubItem) => {
    const up = unitPriceOf(it, kind, packs[it.id] ?? 0) ?? it.price;
    onLocal({}, [{ id: 'rub-' + it.id + '-' + Date.now().toString(36), section: 'mat', name: it.name, unit: it.unit === 'м' ? 'м' : 'шт', qty: it.qty ?? 1, price: up }]);
    setMsg({ ok: true, text: 'Добавлено строкой заказа: ' + it.name });
  };
  const addGlobalMaterial = (it: RubItem) => {
    const up = unitPriceOf(it, kind, packs[it.id] ?? 0) ?? it.price;
    addMaterial(it.name);
    patchCfg({ prices: { ...cfg.prices, [it.name]: up } });
    setMsg({ ok: true, text: 'Добавлено в общие материалы: ' + it.name });
  };

  if (!open) return null;
  return (
    <div className="ps-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{CSS}</style>
      <div className="ps" role="dialog" aria-modal="true" aria-label="Цены с сайта">
        <div className="ps-h">
          <div>
            <b>Цены материалов с rubilnik.ru</b>
            <div className="sub">Источник — только общая корзина. Описания товаров сохраняются; цены пересчитываются в цену за метр/штуку с учётом фасовки.</div>
          </div>
          <button className="ps-x" onClick={onClose} title="Закрыть (Esc)">✕</button>
        </div>
        <div className="ps-b">
          <div className="ps-card">
            <h4>Корзина магазина<span className="n">{items.length} товаров</span></h4>
            <div className="row">
              <div style={{ flex: '1 1 320px' }}>
                <input type="text" value={url} placeholder="https://rubilnik.ru/sharebasket/…" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void load(url); }} />
              </div>
              <button className="btn pri" disabled={busy || !url.trim()} onClick={() => void load(url)}>{busy ? 'Загружаю…' : 'Загрузить корзину'}</button>
              <button className="btn" disabled={busy || !url.trim()} onClick={() => void load(url)}>Обновить</button>
              {url.trim() && <a className="btn" href={url} target="_blank" rel="noreferrer">Открыть в браузере</a>}
            </div>
            <div className="row" style={{ marginTop: 9 }}>
              {msg && <span className={msg.ok ? 'pill ok' : 'pill bad'}>{msg.text}</span>}
              {!msg && !busy && <span className="muted">Вставьте ссылку «Поделиться корзиной» — товары, описания и цены подтянутся автоматически.</span>}
            </div>
          </div>

          {(bridge || needPaste) && (
            <div className="ps-card bridge">
              <h4>Мост корзины — один клик на вкладке магазина<span className="n">без копирования текста</span></h4>
              <div className="row">
                <a className="btn bl" href={BOOKMARKLET} onClick={(e) => e.preventDefault()} title="Перетащите эту кнопку на панель закладок браузера">📌 Мост корзины — перетащите на панель закладок</a>
                <button className="btn te" onClick={() => void readClipboard()}>Прочитать буфер</button>
              </div>
              <ol className="steps">
                <li>Перетащите синюю кнопку на панель закладок браузера (или создайте закладку и вставьте её адрес вручную).</li>
                <li>Откройте вкладку с корзиной rubilnik и нажмите эту закладку — появится сообщение «Скопировано товаров: N».</li>
                <li>Вернитесь сюда и нажмите «Прочитать буфер». Придут описания, коды, количества и цены ровно из таблицы корзины.</li>
              </ol>
              {needPaste && (
                <div style={{ marginTop: 9 }}>
                  <textarea value={paste} placeholder='Если буфер недоступен — вставьте сюда данные, которые показала закладка ({"source":"rubilnik-basket"…})' onChange={(e) => setPaste(e.target.value)} />
                  <div className="row" style={{ marginTop: 7 }}>
                    <button className="btn te" disabled={!paste.trim()} onClick={applyPaste}>Принять данные</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {items.length > 0 && (
            <>
              <div className="ps-card">
                <h4>Распознанные товары корзины<span className="n">{items.length}</span></h4>
                <div className="scroll tall">
                  <table>
                    <thead>
                      <tr><th>Описание товара</th><th style={{ width: 110 }}>ЭМКод</th><th style={{ width: 70 }}>Ед.</th><th style={{ width: 80 }}>Кол-во</th><th style={{ width: 100 }}>Цена, ₽</th><th style={{ width: 110 }}>Сумма, ₽</th></tr>
                    </thead>
                    <tbody>
                      {items.map((i) => (
                        <tr key={i.id}>
                          <td className="name">{i.name}</td>
                          <td className="code">{i.code || '—'}</td>
                          <td>{i.unit}</td>
                          <td className="num">{i.qty ?? '—'}</td>
                          <td className="num">{money(i.price)}</td>
                          <td className="num"><b>{i.sum != null ? money(i.sum) : '—'}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="ps-card">
                <h4>Сопоставление со сметой<span className="n">изменений: {changes.length}</span></h4>
                <div className="row" style={{ marginBottom: 10 }}>
                  <label className="chk"><input type="radio" name="ps-kind" checked={kind === 'club'} onChange={() => setKind('club')} />Клубная цена</label>
                  <label className="chk"><input type="radio" name="ps-kind" checked={kind === 'retail'} onChange={() => setKind('retail')} />Розничная цена</label>
                  <span style={{ flex: 1 }} />
                  <label className="chk"><input type="radio" name="ps-target" checked={target === 'local'} onChange={() => setTarget('local')} />В этот заказ</label>
                  <label className="chk"><input type="radio" name="ps-target" checked={target === 'global'} onChange={() => setTarget('global')} />В общие настройки</label>
                </div>
                <div className="scroll tall">
                  <table>
                    <thead>
                      <tr><th style={{ width: 34 }}></th><th>Материал сметы</th><th>Товар корзины</th><th style={{ width: 90 }}>Фасовка</th><th style={{ width: 90 }}>Было, ₽</th><th style={{ width: 90 }}>Станет, ₽</th><th style={{ width: 90 }}>Δ</th></tr>
                    </thead>
                    <tbody>
                      {matLines.map((l) => {
                        const id = match[l.key];
                        const it = id ? byId.get(id) : undefined;
                        const np = priceFor(l);
                        const delta = np == null ? 0 : np - l.price;
                        return (
                          <tr key={l.key}>
                            <td><input type="checkbox" className="chk" checked={!skip[l.key]} onChange={(e) => setSkip((s) => ({ ...s, [l.key]: !e.target.checked }))} /></td>
                            <td>{l.name}<div className="muted">{l.qty} {l.unit}</div></td>
                            <td>
                              <select value={id ?? ''} onChange={(e) => setMatch((m) => ({ ...m, [l.key]: e.target.value || null }))}>
                                <option value="">— не сопоставлено —</option>
                                {items.map((i) => <option key={i.id} value={i.id}>{i.name} — {money(i.price)} ₽/{i.unit}</option>)}
                              </select>
                              {it && <div className="muted">{it.code ? 'ЭМКод ' + it.code + ' · ' : ''}{money(it.price)} ₽ / {it.unit}{it.qty != null ? ' · в корзине ' + it.qty : ''}{it.sum != null ? ' · сумма ' + money(it.sum) + ' ₽' : ''}</div>}
                            </td>
                            <td>
                              {it && (it.pack === 0 || /^(боб|бухт|м)$/.test(it.unit))
                                ? <input type="number" min={1} value={packs[it.id] ?? (it.pack || 100)} onChange={(e) => setPacks((p) => ({ ...p, [it.id]: Number(e.target.value) || 0 }))} />
                                : <span className="muted">{it ? it.pack : '—'}</span>}
                            </td>
                            <td className="num">{money(l.price)}</td>
                            <td className="num"><b>{np == null ? '—' : money(np)}</b></td>
                            <td className="num">{np == null ? '—' : <span className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''}>{delta > 0 ? '+' : ''}{money(delta)}</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="muted" style={{ marginTop: 8 }}>
                  Фасовка — сколько метров/штук в указанной цене (боб/бухта/упаковка). Для кабеля в бобах укажите метраж боба. Цена сметы = цена сайта ÷ фасовка.
                </div>
              </div>

              <div className="ps-card">
                <h4>Итог материалов<span className="n">{money(oldMat)} → {money(newMat)} ₽</span></h4>
                <div className="row">
                  <span className={newMat > oldMat ? 'pill warn' : 'pill ok'}>{newMat > oldMat ? '+' : ''}{money(newMat - oldMat)} ₽ к смете материалов</span>
                  <span className="muted">Работы, наценка и НДС пересчитаются автоматически после применения; сами расценки работ не изменяются.</span>
                </div>
              </div>

              <div className="ps-card works">
                <h4>
                  Работы по смете — описание и объёмы
                  <span className="n">{workLines.length} строк · {money(workTotal)} ₽</span>
                </h4>
                <div className="row" style={{ marginBottom: 8 }}>
                  <span className="muted">Синхронизация цен корзины затрагивает только материалы. Перечень и расценки работ остаются как в смете.</span>
                  <span style={{ flex: 1 }} />
                  <button className="btn mini" onClick={() => setShowWorks((v) => !v)}>{showWorks ? 'Свернуть' : 'Развернуть'}</button>
                </div>
                {showWorks && (
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr><th>Описание работы</th><th style={{ width: 70 }}>Ед.</th><th style={{ width: 90 }}>Объём</th><th style={{ width: 100 }}>Цена, ₽</th><th style={{ width: 110 }}>Сумма, ₽</th></tr>
                      </thead>
                      <tbody>
                        {workLines.map((l) => (
                          <tr key={l.key}>
                            <td className="name">{l.name}</td>
                            <td>{l.unit}</td>
                            <td className="num">{l.qty}</td>
                            <td className="num">{money(l.price)}</td>
                            <td className="num"><b>{money(l.sum)}</b></td>
                          </tr>
                        ))}
                        <tr><td colSpan={4}><b>Итого работ</b></td><td className="num"><b>{money(workTotal)}</b></td></tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {unused.length > 0 && (
                <div className="ps-card">
                  <h4>Товары корзины без пары в смете<span className="n">{unused.length}</span></h4>
                  <div className="scroll">
                    <table>
                      <thead><tr><th>Описание товара</th><th style={{ width: 110 }}>Цена за ед., ₽</th><th style={{ width: 220 }}></th></tr></thead>
                      <tbody>
                        {unused.map((i) => {
                          const up = unitPriceOf(i, kind, packs[i.id] ?? 0);
                          return (
                            <tr key={i.id}>
                              <td className="name">{i.name}<div className="muted">{i.unit}{i.qty != null ? ' · в корзине ' + i.qty : ''}{i.code ? ' · ЭМКод ' + i.code : ''}</div></td>
                              <td className="num">{up == null ? '—' : money(up)}</td>
                              <td>
                                <div className="row" style={{ gap: 5 }}>
                                  <button className="btn mini" onClick={() => addCustomLocal(i)}>Строкой заказа</button>
                                  <button className="btn mini" onClick={() => addGlobalMaterial(i)}>В общие материалы</button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {items.length === 0 && !busy && !bridge && (
            <div className="empty">Вставьте ссылку на общую корзину и нажмите «Загрузить корзину» — здесь появятся описания товаров и сопоставление цен.</div>
          )}

          {diag && items.length === 0 && (
            <div className="ps-card">
              <h4>Что получил сервер<span className="n">первые 40 строк</span></h4>
              <pre>{diag}</pre>
            </div>
          )}
        </div>
        <div className="ps-f">
          <span className="muted">Каталог сметы: {catalogOptions().length} позиций · сопоставление автоматическое, можно поменять вручную</span>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>Закрыть</button>
          <button className="btn pri" disabled={!changes.length} onClick={apply}>Применить цены ({changes.length})</button>
        </div>
      </div>
    </div>
  );
}
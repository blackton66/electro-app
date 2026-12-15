import { useEffect, useMemo, useRef, useState } from 'react';
import type { Estimate, EstimateRow } from '../model/types';
import { newId } from '../model/helpers';
import { calcAll } from '../calc/electric';
import { composeEstimate, ESTIMATE_TEMPLATES, isInputLine, roundUp, type Src } from '../calc/prices';
import { resolveEstimate, useEstimateConfig } from '../state/estimateStore';
import { money, tgChats, tgMessage, useTelegram, type EstimateLine } from '../state/telegram';
import { useAppStore } from '../state/store';
import { escHtml, printStandalone } from '../ui/printKit';
import { PositionsPicker } from './DefaultEstimate';
import PriceSync from '../ui/PriceSync';
import { EST_CSS } from '../ui/ExcelImport';
import EstimatePreview from '../ui/EstimatePreview';
import { RecipientsDialog } from '../ui/TelegramDialogs';

type SortMode = 'default' | 'name' | 'sum' | 'price' | 'qty';
const EW_SORT_KEY = 'electrocalc.ew.sort';
const loadEwSort = (): SortMode => {
  try {
    const v = localStorage.getItem(EW_SORT_KEY);
    return v === 'name' || v === 'sum' || v === 'price' || v === 'qty' ? v : 'default';
  } catch { return 'default'; }
};

const srcLabel = (s: Src | 'calc') => (s === 'local' ? 'заказ' : s === 'global' ? 'по умолчанию' : s === 'calc' ? 'расчёт' : 'встроен.');
const chip = (s: Src | 'calc'): React.CSSProperties => ({
  fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 9, marginLeft: 6,
  background: s === 'local' ? '#e8f0fb' : s === 'global' ? '#efe9dd' : '#f1f3f5',
  color: s === 'local' ? '#1f6fb2' : s === 'global' ? '#c2622c' : '#8a94a0',
});
const inp: React.CSSProperties = { width: 96, padding: '3px 6px', fontSize: 13 };
const nameInp: React.CSSProperties = { width: '100%', minWidth: 200, maxWidth: 460, padding: '3px 6px', fontSize: 13 };
const statBox: React.CSSProperties = { background: '#fff', border: '1px solid #d5dde6', borderRadius: 8, padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 130 };
const statNum: React.CSSProperties = { fontSize: 22, fontWeight: 700, color: '#c2622c', fontVariantNumeric: 'tabular-nums' };

const EW_CSS = `
.ew-page{position:fixed;inset:0;z-index:130;display:flex;flex-direction:column;background:
  radial-gradient(900px 460px at 88% -8%,rgba(31,111,178,.10),transparent 62%),
  radial-gradient(760px 420px at -6% 106%,rgba(194,98,44,.14),transparent 60%),#f6f3ec;
  color:#2b2620;font:14px/1.45 "Segoe UI",system-ui,Arial,sans-serif}
.ew-top{display:flex;align-items:center;gap:10px;padding:10px 14px;background:linear-gradient(100deg,#fffdf8,#efe4d2);border-bottom:1px solid #e3dacb;position:relative;flex-wrap:wrap}
.ew-top::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:2px;background:linear-gradient(90deg,#c2622c,#e08a3c,#f5b83d,#0c6e5f,#1f6fb2)}
.ew-top .t{font-weight:700}
.ew-top .s{font-size:11.5px;color:#6f6455}
.ew-sort{display:flex;align-items:center;gap:6px;font-size:11.5px;color:#6f6455;font-weight:600}
.ew-sort select{padding:6px 8px;border:1px solid #e3dacb;border-radius:8px;background:#fff;color:#2b2620;font:inherit;font-size:12.5px;cursor:pointer}
.ew-sort select:focus{outline:none;border-color:#1f6fb2;box-shadow:0 0 0 3px rgba(31,111,178,.16)}
.ew-body{flex:1;overflow:auto;padding:14px}
.ew-body::-webkit-scrollbar{width:11px;height:11px}
.ew-body::-webkit-scrollbar-track{background:#ece3d3;border-radius:9px}
.ew-body::-webkit-scrollbar-thumb{background:linear-gradient(180deg,#e08a3c,#c2622c);border-radius:9px;border:2px solid #ece3d3}
.ew-body{scrollbar-width:thin;scrollbar-color:#c2622c #ece3d3}
.ew-card{background:#fffdf8;border:1px solid #e3dacb;border-radius:12px;padding:12px;margin-bottom:14px;position:relative}
.ew-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(180deg,#c2622c,#f5b83d,#0c6e5f)}
.ew-card>h4{margin:0 0 10px;font-size:11px;letter-spacing:.9px;text-transform:uppercase;color:#c2622c;display:flex;gap:8px;align-items:center}
.ew-card>h4 .n{margin-left:auto;background:#f1e9db;border-radius:20px;padding:1px 9px;font-size:10.5px;color:#6f6455}
`;

const saveFile = (name: string, text: string, mime: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
const secLabel = (s: 'mat' | 'work' | 'other') => (s === 'mat' ? 'Материал' : s === 'work' ? 'Работа' : 'Прочее');

export default function EstimateWindow({ onBack }: { onBack: () => void }) {
  const updateCurrent = useAppStore((s) => s.updateCurrent);
  const saveCurrent = useAppStore((s) => s.saveCurrent);
  const current = useAppStore((s) => s.current);
  const cfg = useEstimateConfig((s) => s.cfg);
  const tg = useTelegram();
  const data = current?.data;
  const [pickOpen, setPickOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [tgOpen, setTgOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [tpl, setTpl] = useState(ESTIMATE_TEMPLATES[0].id);
  const [manualChat, setManualChat] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>(loadEwSort);
  const saveTimer = useRef<number | undefined>(undefined);

  const scheduleSave = () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { saveTimer.current = undefined; void saveCurrent(); }, 900);
  };
  useEffect(() => () => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = undefined; void useAppStore.getState().saveCurrent(); }
  }, []);
  useEffect(() => { try { localStorage.setItem(EW_SORT_KEY, sortMode); } catch { /* quota */ } }, [sortMode]);

  const calcs = useMemo(() => (data ? calcAll(data) : []), [data]);
  const local: Estimate = data?.estimate ?? {};
  const eff = useMemo(() => resolveEstimate(local, cfg), [local, cfg]);
  const comp = useMemo(() => (data ? composeEstimate(data, calcs, eff) : { lines: [], totals: { mat: 0, work: 0, other: 0, markup: 0, laborAdj: 0, vat: 0, total: 0 } }), [data, calcs, eff]);
  const lines = comp.lines;
  const totals = comp.totals;

  const sortedLines = useMemo(() => {
    const c = [...lines];
    if (sortMode === 'name') c.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    else if (sortMode === 'sum') c.sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name, 'ru'));
    else if (sortMode === 'price') c.sort((a, b) => b.price - a.price || a.name.localeCompare(b.name, 'ru'));
    else if (sortMode === 'qty') c.sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'ru'));
    return c;
  }, [lines, sortMode]);
  const sortLabel = sortMode === 'default' ? 'по расчёту' : sortMode === 'name' ? 'по имени' : sortMode === 'sum' ? 'по стоимости' : sortMode === 'price' ? 'по цене за единицу' : 'по количеству';

  const manualMode = local.manual !== false;
  const picked = local.picked ?? [];
  const favSet = useMemo(() => new Set(cfg.favorites), [cfg.favorites]);
  const project = current?.name ?? 'Проект';
  const address = current?.address ?? '';
  const tgLines: (EstimateLine & { calcQty?: number })[] = sortedLines.map((l) => ({ section: secLabel(l.section), name: l.name, unit: l.unit, qty: l.qty, price: l.price, sum: l.sum, calcQty: l.calcQty }));

  if (!data) return null;

  const setEst = (patch: Partial<Estimate>) => {
    updateCurrent((p) => ({ ...p, data: { ...p.data, estimate: { ...(p.data.estimate ?? {}), ...patch } } }));
    scheduleSave();
  };
  const setKey = (field: 'prices' | 'workPrices' | 'buy' | 'workBuy', key: string, v: number) =>
    setEst({ [field]: { ...(local[field] ?? {}), [key]: v } } as Partial<Estimate>);
  const dropKey = (field: 'prices' | 'workPrices' | 'buy' | 'workBuy', key: string) => {
    const m = { ...(local[field] ?? {}) };
    delete m[key];
    setEst({ [field]: m } as Partial<Estimate>);
  };
  const setRenameLocal = (key: string, name: string) => {
    const r = { ...(local.renames ?? {}) };
    if (name.trim() === '') delete r[key]; else r[key] = name;
    setEst({ renames: r });
  };
  const resetRenameLocal = (key: string) => {
    const r = { ...(local.renames ?? {}) };
    delete r[key];
    setEst({ renames: r });
  };
  const hideLocal = (key: string) => setEst({ hidden: [...new Set([...(local.hidden ?? []), key])] });
  const unhideLocal = (key: string) => setEst({ hidden: (local.hidden ?? []).filter((k) => k !== key) });
  const removePicked = (key: string) => setEst({ picked: picked.filter((k) => k !== key) });
  const setPicked = (keys: string[]) => setEst({ picked: keys });
  const excludeKey = (key: string) => setEst({ exclude: [...new Set([...(local.exclude ?? []), key])] });
  const returnKey = (key: string) => setEst({ exclude: (local.exclude ?? []).filter((k) => k !== key) });
  const addCommon = () =>
    setEst({ custom: [...(local.custom ?? []), { id: newId(), section: 'work', name: 'Общая строка (заказ)', unit: 'компл', qty: 1, price: 0 }] });
  const patchCustom = (id: string, p: Partial<EstimateRow>) => setEst({ custom: (local.custom ?? []).map((r) => (r.id === id ? { ...r, ...p } : r)) });
  const delCustom = (id: string) => setEst({ custom: (local.custom ?? []).filter((r) => r.id !== id) });
  const applyTemplate = () => {
    const t = ESTIMATE_TEMPLATES.find((x) => x.id === tpl);
    if (!t) return;
    setEst({ custom: [...(local.custom ?? []), ...t.rows.map((r) => ({ id: newId(), section: r.section, name: r.name, unit: r.unit, qty: r.qty, price: r.price }))] });
  };
  const setEstAndSave = (patch: Partial<Estimate>) => {
    updateCurrent((p) => ({ ...p, data: { ...p.data, estimate: patch } }));
    scheduleSave();
  };
  const resetLocalAll = () => {
    if (confirm('Сбросить состав и правки этого заказа к смете по умолчанию?')) setEstAndSave({});
  };
  const localOverrideCount =
    Object.keys(local.prices ?? {}).length + Object.keys(local.workPrices ?? {}).length +
    Object.keys(local.buy ?? {}).length + Object.keys(local.workBuy ?? {}).length +
    (local.custom?.length ?? 0) + (local.hidden?.length ?? 0) + Object.keys(local.renames ?? {}).length +
    (local.picked?.length ?? 0) + (local.exclude?.length ?? 0) + (local.inputM ? 1 : 0) +
    ['markupPercent', 'laborK', 'vatPercent', 'roundQty', 'manual'].filter((k) => (local as Record<string, unknown>)[k] !== undefined).length;
  const hiddenLocal = (local.hidden ?? []).filter((k) => !(cfg.hidden ?? []).includes(k));
  const autoRowCount = sortedLines.filter((l) => !l.custom && !isInputLine(l.key)).length;

  const exportEstimate = () => saveFile('estimate.csv', csv([
    ['Раздел', 'Наименование', 'Ед.', 'Расчёт (план)', 'Факт', 'Цена', 'Сумма', 'Источник цены'],
    ...sortedLines.map((l) => [secLabel(l.section), l.name, l.unit, l.calcQty, l.qty, l.price, Math.round(l.sum), srcLabel(l.priceSrc)]),
    ['ИТОГО', 'Материалы', '', '', '', '', Math.round(totals.mat), ''],
    ['ИТОГО', 'Наценка', '', '', '', '', Math.round(totals.markup), ''],
    ['ИТОГО', 'Работы', '', '', '', '', Math.round(totals.work), ''],
    ['ИТОГО', 'Прочее', '', '', '', '', Math.round(totals.other), ''],
    ['ИТОГО', 'НДС', '', '', '', '', Math.round(totals.vat), ''],
    ['ИТОГО', 'Всего', '', '', '', '', Math.round(totals.total), ''],
  ]), 'text/csv;charset=utf-8');

  /* Внутренняя печать через printKit: чистый A4-документ из данных сметы. */
  const printInternal = () => {
    const h: string[] = [];
    h.push(`<h1>Смета заказа — ${escHtml(project)}</h1>`);
    h.push(`<div class="sub">${escHtml(address)}${address ? ' · ' : ''}${new Date().toLocaleString('ru-RU')} · строк: ${sortedLines.length} · сортировка ${escHtml(sortLabel)} · документ для черновика/монтажа</div>`);
    h.push('<div class="kpis">' + [
      [money(totals.mat) + ' ₽', 'материалы'], [money(totals.work) + ' ₽', 'работы'], [money(totals.other) + ' ₽', 'прочее/общие'],
      [money(totals.total) + ' ₽', 'итого'], [String(sortedLines.length), 'строк'], [String(localOverrideCount), 'правок заказа'],
    ].map(([v, l]) => `<div class="kpi"><b>${escHtml(v)}</b><span>${escHtml(l)}</span></div>`).join('') + '</div>');
    const table = (title: string, list: typeof sortedLines, head: string[]) =>
      '<h2>' + escHtml(title) + '</h2><table><thead><tr>' + head.map((x) => `<th>${escHtml(x)}</th>`).join('') + '</tr></thead><tbody>'
      + list.map((l) => `<tr><td>${escHtml(l.name)}</td><td>${escHtml(l.unit)}</td><td class="n">${l.calcQty}</td><td class="n">${l.qty}</td><td class="n">${money(l.price)}</td><td class="n"><b>${money(l.sum)}</b></td></tr>`).join('')
      + '</tbody></table>';
    const mats = sortedLines.filter((l) => l.section === 'mat' && !l.custom);
    const works = sortedLines.filter((l) => l.section === 'work' && !l.custom);
    const others = sortedLines.filter((l) => l.section === 'other');
    h.push(table('Смета: материалы (' + money(totals.mat) + ' ₽)', mats, ['Материал', 'Ед.', 'Расчёт (план)', 'Факт', 'Цена, ₽', 'Сумма, ₽']));
    if (totals.markup > 0) h.push(`<div class="mut">Наценка ${eff.markupPercent}%: ${money(totals.markup)} ₽</div>`);
    h.push(table('Смета: работы (' + money(totals.work) + ' ₽)', works, ['Работа', 'Ед.', 'Объём (план)', 'Факт', 'Цена, ₽', 'Сумма, ₽']));
    if (totals.laborAdj !== 0) h.push(`<div class="mut">Коэффициент работ ×${eff.laborK.toFixed(2)}: ${money(totals.laborAdj)} ₽</div>`);
    if (others.length) h.push(table('Общие строки и прочее (' + money(totals.other) + ' ₽)', others, ['Наименование', 'Ед.', 'План', 'Кол-во (факт)', 'Цена, ₽', 'Сумма, ₽']));
    h.push('<h2>Итого</h2><table><tbody>'
      + `<tr><td>Материалы</td><td class="n">${money(totals.mat)} ₽</td></tr>`
      + (totals.markup > 0 ? `<tr><td>Наценка ${eff.markupPercent}%</td><td class="n">${money(totals.markup)} ₽</td></tr>` : '')
      + `<tr><td>Работы (с коэффициентом)</td><td class="n">${money(totals.work)} ₽</td></tr>`
      + (totals.other > 0 ? `<tr><td>Прочее</td><td class="n">${money(totals.other)} ₽</td></tr>` : '')
      + (totals.vat > 0 ? `<tr><td>НДС ${eff.vatPercent}%</td><td class="n">${money(totals.vat)} ₽</td></tr>` : '')
      + `<tr class="total"><td>ВСЕГО ПО ЗАКАЗУ</td><td class="n">${money(totals.total)} ₽</td></tr>`
      + '</tbody></table>');
    printStandalone(h.join(''), 'Смета заказа — ' + project);
  };

  const findChats = async () => {
    tg.setBusy('Поиск чатов…');
    try {
      const c = await tgChats(tg.cfg.token);
      tg.setFound(c);
      if (!c.length) alert('Чатов не найдено. Напишите боту сообщение и повторите поиск.');
    } catch (e) {
      alert('Telegram: ' + (e instanceof Error ? e.message : String(e)));
    }
    tg.setBusy('');
  };
  const copyText = () => {
    void navigator.clipboard.writeText(tgMessage(project, address, tgLines, totals).replace(/<[^>]+>/g, ''));
    tg.setBusy('Скопировано ✓');
    setTimeout(() => tg.setBusy(''), 2000);
  };

  const renderAutoRows = (section: 'mat' | 'work') => (
    <>
      {sortedLines.filter((l) => l.section === section && !l.custom).map((l) => {
        const rawKey = l.key.slice(2);
        const priceField = section === 'mat' ? 'prices' : 'workPrices';
        const buyField = section === 'mat' ? 'buy' : 'workBuy';
        const localRename = (local.renames ?? {})[l.key];
        const input = isInputLine(l.key);
        const fav = favSet.has(l.key);
        return (
          <tr key={l.key} style={input ? { background: '#fdf6ec' } : undefined}>
            <td>
              <input style={nameInp} value={localRename ?? l.name} placeholder={l.baseName} onChange={(e) => setRenameLocal(l.key, e.target.value)} />
              <span style={chip(l.priceSrc)}>{srcLabel(l.priceSrc)}</span>
              {fav && <span style={chip('global')}>★ избранное</span>}
              {input && <span style={chip('local')}>ввод вручную</span>}
              {l.renamed && localRename === undefined && <span style={chip('global')}>имя по умолчанию</span>}
              {localRename !== undefined && <button className="btn mini" onClick={() => resetRenameLocal(l.key)}>↺ имя</button>}
            </td>
            <td>{l.unit}</td>
            <td className="muted">{l.calcQty}</td>
            <td>
              <input style={inp} type="number" step="any" title="Факт: количество, которое войдёт в смету заказчику; по умолчанию равно расчёту с округлением" value={l.qty} onChange={(e) => setKey(buyField, rawKey, Number(e.target.value) || 0)} />
              {l.qtySrc === 'local' && <button className="btn mini" title="Вернуть факт к расчёту проекта" onClick={() => dropKey(buyField, rawKey)}>↺</button>}
            </td>
            <td>
              <input style={inp} type="number" step="any" value={l.price} onChange={(e) => setKey(priceField, rawKey, Number(e.target.value) || 0)} />
              {l.priceSrc === 'local' && <button className="btn mini" title="Вернуть цену сметы по умолчанию" onClick={() => dropKey(priceField, rawKey)}>×</button>}
            </td>
            <td style={{ fontWeight: 700 }}>{money(l.sum)}</td>
            <td className="no-print">
              {input
                ? <button className="btn mini" title="Убрать ввод (длина = 0)" onClick={() => setEst({ inputM: 0 })}>убрать ввод</button>
                : manualMode
                  ? <button className="btn mini" title={fav ? 'Исключить избранную строку из этого заказа (в остальных заказах она останется)' : 'Убрать строку из состава сметы'} onClick={() => (fav ? excludeKey(l.key) : removePicked(l.key))}>убрать</button>
                  : <button className="btn mini" onClick={() => hideLocal(l.key)}>скрыть</button>}
            </td>
          </tr>
        );
      })}
    </>
  );

  const otherLines = sortedLines.filter((l) => l.section === 'other');

  return (
    <div className="ew-page">
      <style>{EST_CSS}{EW_CSS}</style>
      <div className="ew-top no-print">
        <button className="btn" onClick={onBack}>← К расчётам</button>
        <div><div className="t">Смета заказа — {project}</div><div className="s">{manualMode ? 'Состав собирается вручную: строки тянут количество и цену из расчёта проекта' : 'Авто по плану: все строки расчёта, кроме скрытых'} · правки сохраняются автоматически</div></div>
        <span style={{ flex: 1 }} />
        <label className="ew-sort">Сортировка
          <select value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)} title="Порядок строк во всех карточках, в CSV и в документе заказчику">
            <option value="default">По расчёту</option>
            <option value="name">По имени</option>
            <option value="sum">По стоимости</option>
            <option value="price">По цене за единицу</option>
            <option value="qty">По количеству</option>
          </select>
        </label>
        <button className="btn" onClick={() => setPickOpen(true)}>Выбрать позиции</button>
        <button className="btn" onClick={() => setEst({ manual: !manualMode })}>{manualMode ? 'Авто по плану' : 'Формировать вручную'}</button>
        <button className="btn" onClick={() => setSyncOpen(true)}>Цены с сайта</button>
        <button className="btn" onClick={() => setTgOpen(true)}>Получатели и токен</button>
        <button className="btn" onClick={exportEstimate}>CSV: смета</button>
        <button className="btn" onClick={printInternal}>Печать сметы (внутр.)</button>
        <button className="btn pri" onClick={() => setPreviewOpen(true)}>Смета для заказчика</button>
      </div>

      <div className="ew-body">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={statBox}><b style={statNum}>{money(totals.mat)}</b><span className="muted small">₽ материалы</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.work)}</b><span className="muted small">₽ работы</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.other)}</b><span className="muted small">₽ прочее/общие</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.total)}</b><span className="muted small">₽ итого</span></div>
          <div style={statBox}><b style={{ ...statNum, fontSize: 15 }}>{sortedLines.length}</b><span className="muted small">строк в смете · сортировка {sortLabel}</span></div>
          <div style={statBox}><b style={{ ...statNum, fontSize: 15 }}>{localOverrideCount}</b><span className="muted small">правок в заказе</span></div>
        </div>

        <div className="ew-card no-print">
          <h4>Ввод от подъездного щита<span className="n">кабель всегда 6 мм²</span></h4>
          <div className="row">
            <label style={{ width: 220 }}>Длина ввода, м
              <input type="number" min={0} step="0.5" value={local.inputM ?? 0} onChange={(e) => setEst({ inputM: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
            <span className="muted">
              Значение сохраняется вместе с проектом (автосохранение ~1 сек) и не пропадает при выходе.
              При длине &gt; 0 в смету попадают: работа «Прокладка вводного кабеля 6 мм² (подъездный щит → квартирный)» и метраж кабеля,
              добавленный к материалу ВВГнг(А)-LS 3×6. Обе позиции — обычные строки сметы по умолчанию: их цена, имя, группа и ★
              настраиваются один раз там, здесь меняется только длина и, при необходимости, факт заказа.
            </span>
          </div>
        </div>

        {manualMode && autoRowCount === 0 && (
          <div className="ew-card no-print">
            <h4>Смета пуста<span className="n">добавьте строки</span></h4>
            <div className="muted" style={{ marginBottom: 8 }}>
              Нажмите «Выбрать позиции» и отметьте нужные материалы и работы — они появятся здесь с количеством и ценой из расчёта проекта и сметы по умолчанию.
              Материалы, которых нет в расчёте проекта, добавляются строкой с фактом для ручного ввода.
              Объём прокладки = суммарный кабель сечения; общие строки (транспортные, накладные) идут отдельным разделом.
            </div>
            <button className="btn pri" onClick={() => setPickOpen(true)}>Выбрать позиции</button>
          </div>
        )}

        <div className="ew-card no-print">
          <h4>Коэффициенты этого заказа<span className="n">пустое поле = значение по умолчанию</span></h4>
          <div className="row" style={{ marginBottom: 8 }}>
            <button className="btn mini" onClick={applyTemplate}>Добавить шаблон</button>
            <select value={tpl} onChange={(e) => setTpl(e.target.value)} style={{ width: 260 }}>
              {ESTIMATE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="btn mini" onClick={addCommon}>+ общая строка</button>
            <span style={{ flex: 1 }} />
            <button className="btn dgr" onClick={resetLocalAll} disabled={localOverrideCount === 0}>Сбросить состав и правки</button>
          </div>
          <div className="form-row">
            <label>Наценка, % <span style={chip(eff.coefSrc.markup)}>{srcLabel(eff.coefSrc.markup)}</span>
              <input type="number" step="1" value={local.markupPercent ?? ''} placeholder={String(cfg.markupPercent)} onChange={(e) => setEst({ markupPercent: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
            <label>Коэффициент работ <span style={chip(eff.coefSrc.labor)}>{srcLabel(eff.coefSrc.labor)}</span>
              <input type="number" step="0.05" value={local.laborK ?? ''} placeholder={String(cfg.laborK)} onChange={(e) => setEst({ laborK: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
            <label>НДС, % <span style={chip(eff.coefSrc.vat)}>{srcLabel(eff.coefSrc.vat)}</span>
              <input type="number" step="1" value={local.vatPercent ?? ''} placeholder={String(cfg.vatPercent)} onChange={(e) => setEst({ vatPercent: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
            <label>Округление до <span style={chip(eff.coefSrc.round)}>{srcLabel(eff.coefSrc.round)}</span>
              <input type="number" step="1" value={local.roundQty ?? ''} placeholder={String(cfg.roundQty)} onChange={(e) => setEst({ roundQty: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
          </div>
          <div className="muted" style={{ marginTop: 8 }}>Пример округления: 133 м при шаге {eff.roundQty || 0} → {roundUp(133, eff.roundQty)} м. НДС начисляется на материалы+наценку+работы+прочее.</div>
          {hiddenLocal.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="tool-caption">Скрытые строки заказа</div>
              <div className="actions">
                {hiddenLocal.map((k) => <button key={k} className="btn mini" onClick={() => unhideLocal(k)}>{k.slice(2)} · вернуть</button>)}
              </div>
            </div>
          )}
          {(local.exclude ?? []).length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="tool-caption">Исключённые избранные (★) в этом заказе</div>
              <div className="actions">
                {(local.exclude ?? []).map((k) => <button key={k} className="btn mini" title="Вернуть избранную строку в смету этого заказа" onClick={() => returnKey(k)}>{k.slice(2)} · вернуть</button>)}
              </div>
            </div>
          )}
        </div>

        <div className="ew-card">
          <h4>Смета: материалы<span className="n">{money(totals.mat)} ₽</span></h4>
          <div className="row no-print" style={{ marginBottom: 8 }}>
            <button className="btn mini" onClick={() => setPickOpen(true)}>Выбрать из сметы по умолчанию</button>
            <span className="muted">«Расчёт (план)» — объём по проекту (включая вводной кабель для 3×6); «Факт» — количество к оплате и в документ заказчику; ↺ возвращает факт к плану, × — цену к базовой.</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Материал</th><th>Ед.</th><th>Расчёт (план)</th><th>Факт</th><th>Цена, ₽</th><th>Сумма, ₽</th><th className="no-print" /></tr></thead>
              <tbody>
                {renderAutoRows('mat')}
                <tr><td colSpan={5}><b>Материалы</b></td><td><b>{money(totals.mat)}</b></td><td className="no-print" /></tr>
                {totals.markup > 0 && <tr><td colSpan={5}>Наценка {eff.markupPercent}%</td><td>{money(totals.markup)}</td><td className="no-print" /></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ew-card">
          <h4>Смета: работы<span className="n">{money(totals.work)} ₽</span></h4>
          <div className="row no-print" style={{ marginBottom: 8 }}>
            <button className="btn mini" onClick={() => setPickOpen(true)}>Выбрать из сметы по умолчанию</button>
            <span className="muted">Объём прокладки = суммарный кабель сечения (трассы + опуски + перемычки + коммутация, с запасом) — совпадает с «Кабель по сечениям» и строками материалов в расчётах; штробление и заделка — отдельные строки; ввод — строка каталога W-INPUT; «Факт» уходит в документ заказчику.</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Работа</th><th>Ед.</th><th>Объём (план)</th><th>Факт</th><th>Цена, ₽</th><th>Сумма, ₽</th><th className="no-print" /></tr></thead>
              <tbody>
                {renderAutoRows('work')}
                {totals.laborAdj !== 0 && <tr><td colSpan={5}>Коэффициент работ ×{eff.laborK.toFixed(2)}</td><td>{money(totals.laborAdj)}</td><td className="no-print" /></tr>}
                <tr><td colSpan={5}><b>Работы</b></td><td><b>{money(totals.work)}</b></td><td className="no-print" /></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="ew-card">
          <h4>Общие строки и прочее<span className="n">{money(totals.other)} ₽</span></h4>
          <div className="row no-print" style={{ marginBottom: 8 }}>
            <button className="btn mini" onClick={addCommon}>+ общая строка</button>
            <button className="btn mini" onClick={applyTemplate}>Добавить шаблон</button>
            <span className="muted">Обособленный раздел: транспортные/накладные расходы, комплекты, демонтаж и т.п. Не смешивается с материалами и работами ни в смете, ни в документе заказчику.</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Наименование</th><th>Ед.</th><th>Кол-во (факт)</th><th>Цена, ₽</th><th>Сумма, ₽</th><th className="no-print" /></tr></thead>
              <tbody>
                {otherLines.map((l) => (
                  <tr key={l.key} style={{ background: l.globalRow ? '#fdf9f2' : '#f3f8fd' }}>
                    <td>
                      {l.globalRow
                        ? <>{l.name}<span style={chip('global')}>общая строка</span></>
                        : <input style={nameInp} value={l.name} onChange={(e) => patchCustom(l.rowId!, { name: e.target.value })} />}
                    </td>
                    <td>{l.globalRow ? l.unit : <input style={{ width: 70 }} value={l.unit} onChange={(e) => patchCustom(l.rowId!, { unit: e.target.value })} />}</td>
                    <td>{l.globalRow ? l.qty : <input style={inp} type="number" step="any" value={l.qty} onChange={(e) => patchCustom(l.rowId!, { qty: Number(e.target.value) || 0 })} />}</td>
                    <td>{l.globalRow ? money(l.price) : <input style={inp} type="number" step="any" value={l.price} onChange={(e) => patchCustom(l.rowId!, { price: Number(e.target.value) || 0 })} />}</td>
                    <td style={{ fontWeight: 700 }}>{money(l.sum)}</td>
                    <td className="no-print">
                      {l.globalRow
                        ? <button className="btn mini" onClick={() => hideLocal(l.key)}>скрыть</button>
                        : <button className="btn mini danger" onClick={() => delCustom(l.rowId!)}>удал.</button>}
                    </td>
                  </tr>
                ))}
                <tr><td colSpan={4}><b>Прочее</b></td><td><b>{money(totals.other)}</b></td><td className="no-print" /></tr>
                {totals.vat > 0 && <tr><td colSpan={4}>НДС {eff.vatPercent}%</td><td>{money(totals.vat)}</td><td className="no-print" /></tr>}
                <tr style={{ background: '#f4efe4' }}><td colSpan={4}><b>ВСЕГО ПО ЗАКАЗУ</b></td><td><b>{money(totals.total)} ₽</b></td><td className="no-print" /></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="ew-card no-print">
          <h4>Документ и отправка заказчику<span className="n">{tg.recipients.length} получателей</span></h4>
          <div className="muted" style={{ marginBottom: 9 }}>
            В документ и сообщение попадают факты и текущий порядок сортировки окна («{sortLabel}»); исключённые избранные строки не попадают.
            Оформление документа (шапка, логотип, акцент, разделы, условия, скидка, подпись) настраивается в окне предпросмотра и запоминается.
          </div>
          <div className="row" style={{ marginBottom: 10 }}>
            <button className="btn pri" onClick={() => setPreviewOpen(true)}>Открыть предпросмотр документа</button>
            <button className="btn" onClick={copyText}>Копировать текст сметы</button>
            <button className="btn" onClick={() => setTgOpen(true)}>Получатели и токен</button>
            {tg.busy && <span className="muted">{tg.busy}</span>}
          </div>
          <div className="form-row" style={{ alignItems: 'flex-end' }}>
            <label style={{ flex: '1 1 260px' }}>Получатель по умолчанию
              <select value={tg.cfg.chatId} onChange={(e) => tg.setCfg({ chatId: e.target.value })}>
                <option value="">— выберите —</option>
                {tg.recipients.map((r) => <option key={r.id} value={r.chatId}>{r.title} · {r.chatId}</option>)}
              </select>
            </label>
            <button className="btn" onClick={() => void findChats()}>Найти чаты</button>
          </div>
          {tg.found.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="tool-caption">Найденные чаты</div>
              <div className="actions">
                {tg.found.map((c) => <button key={c.id} className="btn mini" onClick={() => tg.addRecipient(c.id, c.title)}>{c.title} · {c.id}</button>)}
                <button className="btn mini" onClick={() => tg.setFound([])}>Очистить поиск</button>
              </div>
            </div>
          )}
          <div className="form-row" style={{ marginTop: 10, alignItems: 'flex-end' }}>
            <label>Добавить chat_id вручную<input value={manualChat} onChange={(e) => setManualChat(e.target.value)} placeholder="123456789" /></label>
            <button className="btn" onClick={() => { if (manualChat.trim()) { tg.addRecipient(manualChat.trim(), manualChat.trim()); setManualChat(''); } }}>Добавить</button>
          </div>
        </div>
      </div>

      <PositionsPicker open={pickOpen} onClose={() => setPickOpen(false)} picked={picked} onPick={setPicked} existing={sortedLines.map((l) => l.name)} />
      <PriceSync open={syncOpen} onClose={() => setSyncOpen(false)} lines={sortedLines}
        onLocal={(prices, customs) => setEst({ prices: { ...(local.prices ?? {}), ...prices }, custom: [...(local.custom ?? []), ...customs] })} />
      <RecipientsDialog open={tgOpen} onClose={() => setTgOpen(false)} token={tg.cfg.token} chatId={tg.cfg.chatId}
        recipients={tg.recipients} found={tg.found} busy={tg.busy}
        onToken={(v) => tg.setCfg({ token: v })} onChatId={(v) => tg.setCfg({ chatId: v })}
        onAdd={(id, title) => tg.addRecipient(id, title)} onRemove={(id) => tg.removeRecipient(id)}
        onFound={(v) => tg.setFound(v)} onBusy={(v) => tg.setBusy(v)} />
      <EstimatePreview open={previewOpen} onClose={() => setPreviewOpen(false)} project={project} address={address} lines={tgLines} totals={totals} />
    </div>
  );
}
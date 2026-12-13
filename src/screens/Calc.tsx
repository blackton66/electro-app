import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Estimate, EstimateRow, Link, PlanData, RouteSegment } from '../model/types';
import { BREAKER_OPTIONS, circuitInfo } from '../model/constants';
import { newId } from '../model/helpers';
import { calcAll, chaseTotals, pointDrops } from '../calc/electric';
import { deviceRating, displayName, panelSig, syncPanel, visibleDevices } from '../calc/panel';
import { buildEstimate, countAll, ESTIMATE_TEMPLATES, roundUp, type Src } from '../calc/prices';
import { computeCableDraw } from '../geometry/cables';
import { resolveEstimate, useEstimateConfig } from '../state/estimateStore';
import { estimateHtml, money, tgChats, tgMessage, useTelegram, type EstimateLine } from '../state/telegram';
import { useAppStore } from '../state/store';
import DefaultEstimate, { PositionsPicker } from './DefaultEstimate';
import PriceSync from '../ui/PriceSync';
import ExcelImport from '../ui/ExcelImport';
import { RecipientsDialog, SendComposer } from '../ui/TelegramDialogs';

const saveFile = (name: string, text: string, mime: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
const nextBreaker = (a: number) => BREAKER_OPTIONS.find((b) => b >= a) ?? 63;
const isTransit = (w: string) => w.includes('трасса идёт через');
const statBox: React.CSSProperties = { background: '#fff', border: '1px solid #d5dde6', borderRadius: 8, padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 130 };
const statNum: React.CSSProperties = { fontSize: 22, fontWeight: 700, color: '#c2622c', fontVariantNumeric: 'tabular-nums' };
const inp: React.CSSProperties = { width: 96, padding: '3px 6px', fontSize: 13 };
const nameInp: React.CSSProperties = { width: '100%', minWidth: 200, maxWidth: 420, padding: '3px 6px', fontSize: 13 };
const tagStyle: React.CSSProperties = { border: '1px solid #333', padding: '3px 8px', fontSize: 12, fontFamily: 'monospace', background: '#fff' };
const srcLabel = (s: Src | 'calc') => (s === 'local' ? 'заказ' : s === 'global' ? 'по умолчанию' : s === 'calc' ? 'расчёт' : 'встроен.');
const chip = (s: Src | 'calc'): React.CSSProperties => ({
  fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 9, marginLeft: 6,
  background: s === 'local' ? '#e8f0fb' : s === 'global' ? '#efe9dd' : '#f1f3f5',
  color: s === 'local' ? '#1f6fb2' : s === 'global' ? '#c2622c' : '#8a94a0',
});
const CALC_PRINT = '@media print { .calc-body .no-print, .topbar { display:none !important; } .calc-body{overflow:visible !important;} .fold-body{display:block !important;} }';

interface ShieldRow { key: string; tag: string; name: string; cable: string; breaker: string; rcd: string; modules: number; }

/* Сворачиваемый блок: убирает «полотенце» из длинных таблиц. */
function Fold({ title, badge, open, onToggle, children }: { title: string; badge?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div className="row-between" style={{ cursor: 'pointer', padding: '10px 14px', background: open ? 'linear-gradient(90deg,#fdf6ec,#fff)' : '#fff' }} onClick={onToggle}>
        <h2 style={{ margin: 0, fontSize: 15 }}>{open ? '▾' : '▸'} {title}{badge ? <span style={{ marginLeft: 8, fontSize: 12, color: '#8a94a0', fontWeight: 500 }}>{badge}</span> : null}</h2>
      </div>
      <div className="fold-body" style={{ display: open ? 'block' : 'none', padding: '0 14px 14px' }}>{children}</div>
    </div>
  );
}

export default function Calc({ data, onBack }: { data: PlanData; onBack: () => void }) {
  const updateCurrent = useAppStore((s) => s.updateCurrent);
  const current = useAppStore((s) => s.current);
  const cfg = useEstimateConfig((s) => s.cfg);
  const tg = useTelegram();
  const [defOpen, setDefOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [xlOpen, setXlOpen] = useState(false);
  const [tpl, setTpl] = useState(ESTIMATE_TEMPLATES[0].id);
  const [manualChat, setManualChat] = useState('');
  const [tgOpen, setTgOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendWithFile, setSendWithFile] = useState(true);
  const [syncOpen, setSyncOpen] = useState(false);
  const [openF, setOpenF] = useState<Record<string, boolean>>({ order: true, mat: true, work: true, coef: true });
  const toggleF = (k: string) => setOpenF((s) => ({ ...s, [k]: !s[k] }));
  const foldAll = (v: boolean) => setOpenF(v ? { order: true, mat: true, work: true, coef: true, cable: true, drops: true, shield: true, lines: true, boxes: true, segs: true, bundles: true } : { order: true, mat: true, work: true });

  const calcs = useMemo(() => calcAll(data), [data]);
  const cnt = useMemo(() => countAll(data, calcs), [data, calcs]);
  const drops = useMemo(() => pointDrops(data), [data]);
  const chase = useMemo(() => chaseTotals(data), [data]);
  const cableBySec = useMemo(() => {
    const m = new Map<string, number>();
    calcs.forEach((c) => { if (c.meters > 0) m.set(c.cable, (m.get(c.cable) ?? 0) + c.meters); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  }, [calcs]);
  const cableTotal = cableBySec.reduce((s, [, v]) => s + v, 0);
  const local: Estimate = data.estimate ?? {};
  const eff = useMemo(() => resolveEstimate(local, cfg), [local, cfg]);
  const est = useMemo(() => buildEstimate(data, calcs, eff), [data, calcs, eff]);
  const lines = est.lines;
  const totals = est.totals;
  const segs = data.routing?.segments ?? [];
  const bundles = computeCableDraw(segs, 60).bundles;
  const boxes = data.points.filter((x) => x.kind === 'junction');

  useEffect(() => {
    if (!data.panel || data.panel.autoSync === false) return;
    const sig = panelSig(data, calcs);
    if (data.panel.sig === sig) return;
    updateCurrent((p) => (p.data.panel ? { ...p, data: { ...p.data, panel: syncPanel(p.data, calcAll(p.data), p.data.panel) } } : p));
  }, [data, calcs, updateCurrent]);

  const panelDevices = useMemo(() => (data.panel ? visibleDevices(data.panel) : []), [data.panel]);
  const usePanel = panelDevices.length > 0;
  const panelLines = calcs.filter((c) => c.circuit.type !== 'weak' || c.meters > 0);
  const mainA = nextBreaker(Math.ceil(calcs.reduce((s, c) => s + c.currentA, 0) * 0.8));
  const shieldRows: ShieldRow[] = usePanel
    ? panelDevices.filter((d) => d.kind !== 'space').map((d) => {
      const c = calcs.find((x) => x.circuit.id === d.circuitId);
      const grp = d.groupId ? panelDevices.find((g) => g.id === d.groupId) : undefined;
      return {
        key: d.id, tag: d.tag || d.name, name: displayName(d), cable: c?.cable ?? (d.note || '—'), breaker: deviceRating(d),
        rcd: (d.kind === 'rcd' || d.kind === 'diff') ? `${d.amps} А, ${d.ma} мА` : grp ? `${grp.amps} А, ${grp.ma} мА` : '—', modules: d.modules,
      };
    })
    : [
      { key: 'va', tag: 'VA1', name: 'Ввод', cable: '—', breaker: `${mainA} А, 2P`, rcd: '—', modules: 2 },
      ...panelLines.map((c, i) => ({
        key: c.circuit.id, tag: `QF${i + 1}${c.rcd ? ` + WD${i + 1}` : ''}`, name: c.circuit.name, cable: c.cable,
        breaker: `${c.breaker} А, 1P`, rcd: c.rcd ? `${nextBreaker(c.breaker)} А, ${c.rcdMa} мА` : '—', modules: 1 + (c.rcd ? 2 : 0),
      })),
    ];
  const modules = shieldRows.reduce((s, r) => s + r.modules, 0);
  const enclosure = [12, 18, 24, 36, 54, 72].find((m) => m >= modules + 4) ?? 72;

  const setEst = (patch: Partial<Estimate>) =>
    updateCurrent((p) => ({ ...p, data: { ...p.data, estimate: { ...(p.data.estimate ?? {}), ...patch } } }));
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
  const addCustom = (section: 'mat' | 'work') =>
    setEst({ custom: [...(local.custom ?? []), { id: newId(), section, name: section === 'mat' ? 'Расходные материалы (заказ)' : 'Дополнительные работы (заказ)', unit: 'компл', qty: 1, price: 0 }] });
  const addRows = (rows: EstimateRow[]) => setEst({ custom: [...(local.custom ?? []), ...rows] });
  const patchCustom = (id: string, p: Partial<EstimateRow>) => setEst({ custom: (local.custom ?? []).map((r) => (r.id === id ? { ...r, ...p } : r)) });
  const delCustom = (id: string) => setEst({ custom: (local.custom ?? []).filter((r) => r.id !== id) });
  const applyTemplate = () => {
    const t = ESTIMATE_TEMPLATES.find((x) => x.id === tpl);
    if (!t) return;
    setEst({ custom: [...(local.custom ?? []), ...t.rows.map((r) => ({ id: newId(), section: r.section, name: r.name, unit: r.unit, qty: r.qty, price: r.price }))] });
  };
  const resetLocalAll = () => {
    if (confirm('Сбросить правки этого заказа к смете по умолчанию?')) updateCurrent((p) => ({ ...p, data: { ...p.data, estimate: {} } }));
  };

  const autoKeys = useMemo(() => lines.filter((l) => !l.custom).map((l) => l.key), [lines]);
  const manualMode = autoKeys.length > 0 && autoKeys.every((k) => (local.hidden ?? []).includes(k));
  const setManual = (on: boolean) => {
    const cur = new Set(local.hidden ?? []);
    if (on) autoKeys.forEach((k) => cur.add(k));
    else autoKeys.forEach((k) => cur.delete(k));
    setEst({ hidden: [...cur] });
    if (on) setPickOpen(true);
  };

  const localOverrideCount =
    Object.keys(local.prices ?? {}).length + Object.keys(local.workPrices ?? {}).length +
    Object.keys(local.buy ?? {}).length + Object.keys(local.workBuy ?? {}).length +
    (local.custom?.length ?? 0) + (local.hidden?.length ?? 0) + Object.keys(local.renames ?? {}).length +
    ['markupPercent', 'laborK', 'vatPercent', 'roundQty'].filter((k) => (local as Record<string, unknown>)[k] !== undefined).length;
  const hiddenLocal = (local.hidden ?? []).filter((k) => !(cfg.hidden ?? []).includes(k));
  const hiddenGlobalCount = (local.hidden ?? []).length - hiddenLocal.length;

  const warns = [...(data.routing?.warnings ?? [])].filter((w) => data.settings.warnTransit === true || !isTransit(w));
  if (!data.routing && data.circuits.length) warns.push('Трассы не рассчитаны — нажмите «Рассчитать трассы».');
  if (!data.circuits.length) warns.push('В проекте нет линий.');
  if (chase.unassignedPoints > 0) warns.push(`Точек без линии: ${chase.unassignedPoints} — их штробы ${(chase.unassignedChaseMm / 1000).toFixed(1)} м учтены в «штробы всего», но не в кабеле линий.`);
  calcs.forEach((c) => {
    if (c.breakerManual && c.breaker > c.allowA) warns.push(`Линия "${c.circuit.name}": автомат ${c.breaker} А выше допустимого (${c.allowA} А).`);
    if (c.overload) warns.push(`Линия "${c.circuit.name}": ток ${c.currentA.toFixed(1)} А выше допуска кабеля (${c.allowA} А).`);
  });

  const nameOf = (id: string) => data.points.find((p) => p.id === id)?.name ?? '—';
  const circOf = (id: string) => data.circuits.find((c) => c.id === id)?.name ?? 'без линии';
  const totalPlan = calcs.reduce((s, c) => s + c.planMeters, 0);
  const totalDrop = calcs.reduce((s, c) => s + c.dropMeters, 0);
  const totalComm = calcs.reduce((s, c) => s + c.commutationMeters, 0);
  const project = current?.name ?? 'Проект';
  const address = current?.address ?? '';
  const tgLines: EstimateLine[] = lines.map((l) => ({ section: l.section === 'mat' ? 'Материал' : 'Работа', name: l.name, unit: l.unit, qty: l.qty, price: l.price, sum: l.sum }));
  const html = useMemo(() => estimateHtml(project, address, tgLines, totals), [project, address, tgLines, totals]);
  const matLines = useMemo(() => lines.filter((l) => l.section === 'mat' && !l.custom), [lines]);
  const workLines = useMemo(() => lines.filter((l) => l.section === 'work' && !l.custom), [lines]);

  const exportEstimate = () => saveFile('estimate.csv', csv([
    ['Раздел', 'Наименование', 'Ед.', 'Расчёт', 'К оплате', 'Цена', 'Сумма', 'Источник цены'],
    ...lines.map((l) => [l.section === 'mat' ? 'Материал' : 'Работа', l.name, l.unit, l.calcQty, l.qty, l.price, Math.round(l.sum), srcLabel(l.priceSrc)]),
    ['ИТОГО', 'Материалы', '', '', '', '', Math.round(totals.mat), ''],
    ['ИТОГО', 'Наценка', '', '', '', '', Math.round(totals.markup), ''],
    ['ИТОГО', 'Работы', '', '', '', '', Math.round(totals.work), ''],
    ['ИТОГО', 'НДС', '', '', '', '', Math.round(totals.vat), ''],
    ['ИТОГО', 'Всего', '', '', '', '', Math.round(totals.total), ''],
  ]), 'text/csv;charset=utf-8');
  const exportPanel = () => saveFile('panel.csv', csv([
    ['Обозначение', 'Устройство', 'Кабель', 'Номинал', 'УЗО', 'Модули'],
    ...shieldRows.map((r) => [r.tag, r.name, r.cable, r.breaker, r.rcd, r.modules]),
    ['Итого модулей', '', '', '', '', modules],
    ['Корпус', `${enclosure} мод.`, '', '', '', ''],
  ]), 'text/csv;charset=utf-8');
  const exportDrops = () => saveFile('drops.csv', csv([
    ['Точка', 'Тип', 'Комната', 'Потолок, мм', 'Высота, мм', 'Постов выкл.', 'Клавиш', 'Жил', 'Кабелей', 'Штроба, м', 'Кабель, м', 'Линия'],
    ...drops.map((r) => [r.point.name, r.point.kind, r.roomName, r.ceilingMm, r.heightMm, r.posts, r.keys, r.cores, r.cables, (r.chaseMm / 1000).toFixed(2), (r.cableMm / 1000).toFixed(2), r.circuitName || '—']),
    ['ИТОГО', '', '', '', '', '', '', '', '', (chase.chaseMm / 1000).toFixed(2), (chase.cableMm / 1000).toFixed(2), ''],
  ]), 'text/csv;charset=utf-8');
  const exportCable = () => saveFile('cable.csv', csv([
    ['Сечение / марка', 'Суммарно, м'],
    ...cableBySec.map(([k, v]) => [k, v]),
    ['ИТОГО', cableTotal],
  ]), 'text/csv;charset=utf-8');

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
  const openSend = (withFile: boolean) => { setSendWithFile(withFile); setSendOpen(true); };

  if (defOpen) return <DefaultEstimate onBack={() => setDefOpen(false)} />;

  const renderRows = (section: 'mat' | 'work') => (
    <>
      {lines.filter((l) => l.section === section && !l.custom).map((l) => {
        const rawKey = l.key.slice(2);
        const priceField = section === 'mat' ? 'prices' : 'workPrices';
        const buyField = section === 'mat' ? 'buy' : 'workBuy';
        const localRename = (local.renames ?? {})[l.key];
        return (
          <tr key={l.key}>
            <td>
              <input style={nameInp} value={localRename ?? l.name} placeholder={l.baseName} onChange={(e) => setRenameLocal(l.key, e.target.value)} />
              <span style={chip(l.priceSrc)}>{srcLabel(l.priceSrc)}</span>
              {l.renamed && localRename === undefined && <span style={chip('global')}>имя по умолчанию</span>}
              {localRename !== undefined && <button className="btn mini" onClick={() => resetRenameLocal(l.key)}>↺ имя</button>}
            </td>
            <td>{l.unit}</td>
            <td className="muted">{l.calcQty}</td>
            <td>
              <input style={inp} type="number" step="any" value={l.qty} onChange={(e) => setKey(buyField, rawKey, Number(e.target.value) || 0)} />
              {l.qtySrc === 'local' && <button className="btn mini" onClick={() => dropKey(buyField, rawKey)}>↺</button>}
            </td>
            <td>
              <input style={inp} type="number" step="any" value={l.price} onChange={(e) => setKey(priceField, rawKey, Number(e.target.value) || 0)} />
              {l.priceSrc === 'local' && <button className="btn mini" onClick={() => dropKey(priceField, rawKey)}>×</button>}
            </td>
            <td style={{ fontWeight: 700 }}>{money(l.sum)}</td>
            <td className="no-print"><button className="btn mini" onClick={() => hideLocal(l.key)}>скрыть</button></td>
          </tr>
        );
      })}
      {lines.filter((l) => l.section === section && l.custom).map((l) => (
        <tr key={l.key} style={{ background: l.globalRow ? '#fdf9f2' : '#f3f8fd' }}>
          <td>
            {l.globalRow
              ? <>{l.name}<span style={chip('global')}>общая строка</span></>
              : <input style={nameInp} value={l.name} onChange={(e) => patchCustom(l.rowId!, { name: e.target.value })} />}
          </td>
          <td>{l.globalRow ? l.unit : <input style={{ width: 70 }} value={l.unit} onChange={(e) => patchCustom(l.rowId!, { unit: e.target.value })} />}</td>
          <td className="muted small">{l.globalRow ? 'общая' : 'заказ'}</td>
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
    </>
  );

  return (
    <div className="calc-page">
      <style>{CALC_PRINT}</style>
      <div className="topbar">
        <button className="btn" onClick={onBack}>← Редактор</button>
        <div className="title">Расчёты, щит и смета</div>
        <div className="spacer" />
        <button className="btn primary" onClick={() => setDefOpen(true)}>Смета по умолчанию</button>
        <button className="btn" onClick={() => setPickOpen(true)}>Позиции в заказ</button>
        <button className="btn" onClick={() => setXlOpen(true)}>Импорт Excel</button>
        <button className="btn" onClick={() => setSyncOpen(true)}>Цены с сайта</button>
        <button className="btn" onClick={() => setTgOpen(true)}>Получатели и токен</button>
        <button className="btn" onClick={exportEstimate}>CSV: смета</button>
        <button className="btn" onClick={() => saveFile(`Смета — ${project}.html`, html, 'text/html;charset=utf-8')}>HTML</button>
        <button className="btn primary" onClick={() => window.print()}>Печать</button>
      </div>
      <div className="calc-body">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={statBox}><b style={statNum}>{totalPlan}</b><span className="muted small">м по плану</span></div>
          <div style={statBox}><b style={statNum}>{totalDrop}</b><span className="muted small">м кабеля в опусках</span></div>
          <div style={statBox}><b style={statNum}>{totalComm}</b><span className="muted small">м коммутации</span></div>
          <div style={statBox}><b style={statNum}>{cableTotal}</b><span className="muted small">м кабеля всего</span></div>
          <div style={statBox}><b style={statNum}>{(chase.chaseMm / 1000).toFixed(1)}</b><span className="muted small">м штроб (все точки)</span></div>
          <div style={statBox}><b style={statNum}>{cnt.welds}</b><span className="muted small">сварок = колпачков</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.mat)}</b><span className="muted small">₽ материалы</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.work)}</b><span className="muted small">₽ работы</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.total)}</b><span className="muted small">₽ итого</span></div>
          <div style={statBox}><b style={{ ...statNum, fontSize: 15 }}>{localOverrideCount}</b><span className="muted small">правок в заказе</span></div>
        </div>

        <div className="card no-print">
          <div className="row-between">
            <h2 style={{ margin: 0 }}>Смета заказа</h2>
            <div className="actions">
              <button className="btn" onClick={() => foldAll(false)}>Свернуть всё</button>
              <button className="btn" onClick={() => foldAll(true)}>Развернуть всё</button>
              <button className="btn primary" onClick={() => setDefOpen(true)}>Смета по умолчанию</button>
              <button className="btn primary" onClick={() => setPickOpen(true)}>Выбрать позиции</button>
              <button className={manualMode ? 'btn active' : 'btn'} onClick={() => setManual(!manualMode)}>{manualMode ? 'Вернуть авто по плану' : 'Формировать вручную'}</button>
              <button className="btn danger" onClick={resetLocalAll} disabled={localOverrideCount === 0}>Сбросить к смете по умолчанию</button>
            </div>
          </div>
          <div className="muted small" style={{ marginTop: 8 }}>
            {manualMode
              ? 'Ручной режим: расчётные строки скрыты, смета собирается выбранными позициями из сметы по умолчанию.'
              : 'Авто по плану: объёмы считаются по чертежу, цены берутся из сметы по умолчанию; правки здесь действуют только в этом заказе. Длинные таблицы ниже сворачиваются кликом по заголовку.'}
          </div>
        </div>

        {warns.length > 0 && (
          <div className="card warn-card">
            <h2>Предупреждения ({warns.length})</h2>
            <ul>{warns.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </div>
        )}

        <Fold title="Смета: материалы" badge={`${money(totals.mat)} ₽`} open={!!openF.mat} onToggle={() => toggleF('mat')}>
          <div className="row-between no-print" style={{ marginTop: 8 }}>
            <div className="muted small">Цены с чипом «по умолчанию» приходят из общей сметы; правка создаёт цену заказа.</div>
            <div className="actions">
              <button className="btn" onClick={() => setPickOpen(true)}>Выбрать из сметы по умолчанию</button>
              <button className="btn" onClick={() => addCustom('mat')}>+ строка заказа</button>
            </div>
          </div>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Материал</th><th>Ед.</th><th>Расчёт</th><th>К оплате</th><th>Цена, ₽</th><th>Сумма, ₽</th><th className="no-print" /></tr></thead>
              <tbody>
                {renderRows('mat')}
                <tr><td colSpan={5}><b>Материалы</b></td><td><b>{money(totals.mat)}</b></td><td className="no-print" /></tr>
                {totals.markup > 0 && <tr><td colSpan={5}>Наценка {eff.markupPercent}%</td><td>{money(totals.markup)}</td><td className="no-print" /></tr>}
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Смета: работы" badge={`${money(totals.work)} ₽`} open={!!openF.work} onToggle={() => toggleF('work')}>
          <div className="row-between no-print" style={{ marginTop: 8 }}>
            <div className="muted small">Объёмы работ считаются по плану; расценки — из сметы по умолчанию.</div>
            <div className="actions">
              <button className="btn" onClick={() => setPickOpen(true)}>Выбрать из сметы по умолчанию</button>
              <button className="btn" onClick={() => addCustom('work')}>+ строка заказа</button>
            </div>
          </div>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Работа</th><th>Ед.</th><th>Объём</th><th>К оплате</th><th>Цена, ₽</th><th>Сумма, ₽</th><th className="no-print" /></tr></thead>
              <tbody>
                {renderRows('work')}
                {totals.laborAdj !== 0 && <tr><td colSpan={5}>Коэффициент работ ×{eff.laborK.toFixed(2)}</td><td>{money(totals.laborAdj)}</td><td className="no-print" /></tr>}
                <tr><td colSpan={5}><b>Работы</b></td><td><b>{money(totals.work)}</b></td><td className="no-print" /></tr>
                {totals.vat > 0 && <tr><td colSpan={5}>НДС {eff.vatPercent}%</td><td>{money(totals.vat)}</td><td className="no-print" /></tr>}
                <tr style={{ background: '#f4efe4' }}><td colSpan={5}><b>ВСЕГО ПО ЗАКАЗУ</b></td><td><b>{money(totals.total)} ₽</b></td><td className="no-print" /></tr>
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Коэффициенты этого заказа" open={!!openF.coef} onToggle={() => toggleF('coef')}>
          <div className="row-between no-print" style={{ marginTop: 8 }}>
            <div className="muted small">Пустое поле — берётся значение сметы по умолчанию.</div>
            <div className="actions">
              <button className="btn" onClick={() => setDefOpen(true)}>Изменить общие</button>
              <button className="btn danger" onClick={resetLocalAll} disabled={localOverrideCount === 0}>Сбросить правки заказа</button>
            </div>
          </div>
          <div className="form-row" style={{ marginTop: 8 }}>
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
            <label>Шаблон строки
              <select value={tpl} onChange={(e) => setTpl(e.target.value)}>{ESTIMATE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </label>
            <button className="btn" onClick={applyTemplate}>Добавить в заказ</button>
          </div>
          <div className="muted small" style={{ marginTop: 8 }}>Пример округления: 133 м при шаге {eff.roundQty || 0} → {roundUp(133, eff.roundQty)} м.</div>
          {(hiddenLocal.length > 0 || hiddenGlobalCount > 0) && (
            <div style={{ marginTop: 10 }}>
              <div className="tool-caption">Скрытые строки</div>
              <div className="actions">
                {hiddenLocal.map((k) => <button key={k} className="btn mini" onClick={() => unhideLocal(k)}>{k.slice(2)} · вернуть</button>)}
                {hiddenGlobalCount > 0 && <button className="btn mini" onClick={() => setDefOpen(true)}>ещё {hiddenGlobalCount} скрыто в смете по умолчанию</button>}
              </div>
            </div>
          )}
        </Fold>

        <Fold title="Кабель по сечениям — суммарно" badge={`${cableTotal} м`} open={!!openF.cable} onToggle={() => toggleF('cable')}>
          <div className="row-between no-print" style={{ marginTop: 8 }}>
            <div className="muted small">План + опуски + перемычки + коммутация, с запасом.</div>
            <div className="actions"><button className="btn" onClick={exportCable}>CSV: кабель</button></div>
          </div>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Сечение / марка</th><th>Суммарно, м</th></tr></thead>
              <tbody>
                {cableBySec.map(([k, v]) => (<tr key={k}><td><b>{k}</b></td><td className="num">{v}</td></tr>))}
                <tr style={{ background: '#f4efe4' }}><td><b>ИТОГО кабеля</b></td><td className="num"><b>{cableTotal}</b></td></tr>
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Опуски и штробы по точкам" badge={`${(chase.chaseMm / 1000).toFixed(1)} м`} open={!!openF.drops} onToggle={() => toggleF('drops')}>
          <div className="row-between no-print" style={{ marginTop: 8 }}>
            <div className="muted small">Штроба — один спуск от потолка до высоты точки.</div>
            <div className="actions"><button className="btn" onClick={exportDrops}>CSV: опуски</button></div>
          </div>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Точка</th><th>Тип</th><th>Комната</th><th>Потолок, мм</th><th>Высота, мм</th><th>Постов выкл.</th><th>Клавиш</th><th>Жил</th><th>Кабелей</th><th>Штроба, м</th><th>Кабель, м</th><th>Линия</th></tr></thead>
              <tbody>
                {drops.map((r) => (
                  <tr key={r.point.id} style={!r.assigned && r.chaseMm > 0 ? { background: 'rgba(217,154,43,.10)' } : undefined}>
                    <td><b>{r.point.name}</b></td><td>{r.point.kind}</td><td>{r.roomName}</td>
                    <td className="num">{r.ceilingMm}</td><td className="num">{r.heightMm}</td>
                    <td className="num">{r.posts || '—'}</td><td className="num">{r.keys || '—'}</td>
                    <td className="num">{r.cores || '—'}</td><td className="num"><b>{r.cables || '—'}</b></td>
                    <td className="num">{(r.chaseMm / 1000).toFixed(2)}</td><td className="num"><b>{(r.cableMm / 1000).toFixed(2)}</b></td>
                    <td>{r.circuitName || <span className="warn-text">без линии</span>}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={9}><b>ИТОГО</b></td>
                  <td className="num"><b>{(chase.chaseMm / 1000).toFixed(2)}</b></td>
                  <td className="num"><b>{(chase.cableMm / 1000).toFixed(2)}</b></td>
                  <td>без линии: {(chase.unassignedChaseMm / 1000).toFixed(2)} м штроб</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Щит: спецификация и маркировка" badge={`${modules} мод.`} open={!!openF.shield} onToggle={() => toggleF('shield')}>
          <div className="row-between no-print" style={{ marginTop: 8 }}>
            <div className="muted small">{usePanel ? 'Данные из конструктора щита.' : 'Конструктор щита ещё не открыт — показан расчётный вариант.'}</div>
            <div className="actions"><button className="btn" onClick={exportPanel}>CSV: щит</button></div>
          </div>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Обозн.</th><th>Устройство / линия</th><th>Кабель</th><th>Номинал</th><th>УЗО</th><th>Модули</th></tr></thead>
              <tbody>
                {shieldRows.map((r) => (<tr key={r.key}><td><b>{r.tag}</b></td><td>{r.name}</td><td>{r.cable}</td><td>{r.breaker}</td><td>{r.rcd}</td><td>{r.modules}</td></tr>))}
                <tr><td colSpan={5}><b>Итого модулей (18 мм)</b></td><td><b>{modules}</b></td></tr>
                <tr><td colSpan={5}>Корпус (резерв 4 модуля)</td><td><b>{enclosure} мод.</b></td></tr>
              </tbody>
            </table>
          </div>
          <div className="tool-caption" style={{ marginTop: 10 }}>Бирки для печати</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {shieldRows.map((r) => (<span key={r.key} style={tagStyle}>{r.tag} · {r.name} · {r.cable} · {r.breaker}{r.rcd !== '—' ? ` · УЗО ${r.rcd}` : ''}</span>))}
          </div>
        </Fold>

        <Fold title="Линии (расчёт)" badge={`${calcs.length}`} open={!!openF.lines} onToggle={() => toggleF('lines')}>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Линия</th><th>Тип</th><th>Точек</th><th>Вт</th><th>Ток, А</th><th>Кабель</th><th>Автомат</th><th>УЗО</th><th>План, м</th><th>Опуски, м</th><th>Коммутация, м</th><th>Штроба, м</th><th>Перемычки, м</th><th>Всего, м</th><th>Коробок</th></tr></thead>
              <tbody>
                {calcs.map((c) => (
                  <tr key={c.circuit.id}>
                    <td><b>{c.circuit.name}</b></td><td>{circuitInfo(c.circuit.type).label}</td><td>{c.points}</td><td>{c.totalW}</td>
                    <td>{c.currentA ? c.currentA.toFixed(1) : '—'}</td><td>{c.cable}</td><td>{c.breaker ? `${c.breaker} А` : '—'}</td><td>{c.rcd ?? '—'}</td>
                    <td>{c.planMeters}</td><td>{c.dropMeters}</td><td>{c.commutationMeters}</td><td>{c.chaseMeters}</td><td>{c.jumpMeters}</td>
                    <td><b>{c.meters}</b></td><td>{c.boxes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Коробки и узлы (сварка)" badge={`${boxes.length}`} open={!!openF.boxes} onToggle={() => toggleF('boxes')}>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Коробка</th><th>Назначение</th><th>Линия</th><th>Комната</th><th>Вход</th><th>Выходы</th><th>Всего</th><th>Сварок / колпачков</th></tr></thead>
              <tbody>
                {boxes.map((j) => {
                  const inc = data.links.filter((l) => l.toId === j.id).length;
                  const out = data.links.filter((l) => l.fromId === j.id).length;
                  const ct = data.circuits.find((c) => c.id === j.circuitId)?.type;
                  return (
                    <tr key={j.id}>
                      <td>{j.name}</td><td>{ct === 'light' ? 'освещение' : ct === 'weak' ? 'слаботочка' : ct ? 'розетки' : '—'}</td>
                      <td>{circOf(j.circuitId)}</td><td>{data.rooms.find((r) => r.id === j.roomId)?.name ?? '—'}</td>
                      <td>{inc}</td><td>{out}</td><td>{inc + out}</td><td>3 / 3</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Кабели поштучно" badge={`${segs.length}`} open={!!openF.segs} onToggle={() => toggleF('segs')}>
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="table">
              <thead><tr><th>Линия</th><th>От</th><th>К</th><th>План, м</th><th>Опуск от, м</th><th>Опуск к, м</th><th>Всего, м</th><th>Назначение</th></tr></thead>
              <tbody>
                {segs.map((s: RouteSegment) => (
                  <tr key={s.id}>
                    <td>{circOf(s.circuitId)}</td><td>{nameOf(s.fromId)}</td><td>{nameOf(s.toId)}</td>
                    <td>{((s.runMm ?? s.lengthMm) / 1000).toFixed(2)}</td><td>{((s.dropFromMm ?? 0) / 1000).toFixed(2)}</td>
                    <td>{((s.dropToMm ?? 0) / 1000).toFixed(2)}</td><td><b>{(s.lengthMm / 1000).toFixed(2)}</b></td>
                    <td>{data.links.find((l: Link) => l.id === s.linkId)?.manual ? 'ручное' : 'авто'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>

        <Fold title="Пучки на общих участках" badge={`${bundles.length}`} open={!!openF.bundles} onToggle={() => toggleF('bundles')}>
          <table className="table" style={{ marginTop: 8 }}>
            <thead><tr><th>Линия</th><th>Участок</th><th>Кабелей</th><th>Длина, м</th></tr></thead>
            <tbody>
              {bundles.map((b) => (
                <tr key={b.id}>
                  <td>{circOf(b.circuitId)}</td>
                  <td>{b.axis === 'h' ? `гориз. y=${(b.coord / 1000).toFixed(2)}, x ${(b.a / 1000).toFixed(2)}…${(b.b / 1000).toFixed(2)}` : `верт. x=${(b.coord / 1000).toFixed(2)}, y ${(b.a / 1000).toFixed(2)}…${(b.b / 1000).toFixed(2)}`}</td>
                  <td>{b.count}</td><td>{((b.b - b.a) / 1000).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Fold>

        <div className="card no-print">
          <div className="row-between">
            <h2>Отправка сметы</h2>
            <div className="actions">
              <button className="btn" onClick={() => setTgOpen(true)}>Получатели и токен</button>
              <button className="btn primary" onClick={() => openSend(true)}>Что отправится заказчику</button>
            </div>
          </div>
          <div className="form-row" style={{ alignItems: 'flex-end' }}>
            <label style={{ flex: '1 1 260px' }}>Получатель по умолчанию
              <select value={tg.cfg.chatId} onChange={(e) => tg.setCfg({ chatId: e.target.value })}>
                <option value="">— выберите —</option>
                {tg.recipients.map((r) => <option key={r.id} value={r.chatId}>{r.title} · {r.chatId}</option>)}
              </select>
            </label>
            <button className="btn" onClick={() => void findChats()}>Найти чаты</button>
            <button className="btn primary" onClick={() => openSend(true)}>Отправить в Telegram</button>
            <button className="btn" onClick={() => openSend(false)}>Только сообщение</button>
            <button className="btn" onClick={copyText}>Копировать текст</button>
            {tg.busy && <span className="muted small">{tg.busy}</span>}
          </div>
          {tg.recipients.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="tool-caption">Сохранённые чаты</div>
              <div className="actions">
                {tg.recipients.map((r) => (
                  <span key={r.id} className={tg.cfg.chatId === r.chatId ? 'btn mini active' : 'btn mini'} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    <button style={{ border: 'none', background: 'transparent', cursor: 'pointer', font: 'inherit' }} onClick={() => tg.setCfg({ chatId: r.chatId })}>{r.title}</button>
                    <button style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#c0392b', fontWeight: 700 }} onClick={() => tg.removeRecipient(r.id)}>×</button>
                  </span>
                ))}
              </div>
            </div>
          )}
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

      <PositionsPicker open={pickOpen} onClose={() => setPickOpen(false)} onAdd={addRows} existing={lines.map((l) => l.name)} />
      <ExcelImport open={xlOpen} onClose={() => setXlOpen(false)} matLines={matLines} workLines={workLines} />
      <PriceSync open={syncOpen} onClose={() => setSyncOpen(false)} lines={lines}
        onLocal={(prices, customs) => setEst({ prices: { ...(local.prices ?? {}), ...prices }, custom: [...(local.custom ?? []), ...customs] })} />
      <RecipientsDialog open={tgOpen} onClose={() => setTgOpen(false)} token={tg.cfg.token} chatId={tg.cfg.chatId}
        recipients={tg.recipients} found={tg.found} busy={tg.busy}
        onToken={(v) => tg.setCfg({ token: v })} onChatId={(v) => tg.setCfg({ chatId: v })}
        onAdd={(id, title) => tg.addRecipient(id, title)} onRemove={(id) => tg.removeRecipient(id)}
        onFound={(v) => tg.setFound(v)} onBusy={(v) => tg.setBusy(v)} />
      <SendComposer open={sendOpen} onClose={() => setSendOpen(false)} project={project} address={address}
        lines={tgLines} totals={totals} html={html} cfg={tg.cfg} recipients={tg.recipients}
        initialWithFile={sendWithFile} onBusy={(v) => tg.setBusy(v)} />
    </div>
  );
}
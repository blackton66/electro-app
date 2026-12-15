import { useEffect, useMemo, useState } from 'react';
import type { Estimate, Link, PlanData, RouteSegment } from '../model/types';
import { BREAKER_OPTIONS, circuitInfo } from '../model/constants';
import { calcAll, chaseTotals, pointDrops } from '../calc/electric';
import { deviceRating, displayName, panelSig, syncPanel, visibleDevices } from '../calc/panel';
import { buildEstimate, composeEstimate, countAll } from '../calc/prices';
import { computeCableDraw } from '../geometry/cables';
import { resolveEstimate, useEstimateConfig } from '../state/estimateStore';
import { money } from '../state/telegram';
import { useAppStore } from '../state/store';
import { escHtml, printStandalone } from '../ui/printKit';
import DefaultEstimate from './DefaultEstimate';
import EstimateWindow from './EstimateWindow';
import ExcelImport from '../ui/ExcelImport';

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
const tagStyle: React.CSSProperties = { border: '1px solid #333', padding: '3px 8px', fontSize: 12, fontFamily: 'monospace', background: '#fff' };
const CALC_PRINT = '@media print { .calc-body .no-print, .topbar { display:none !important; } .calc-body{overflow:visible !important;} }';

interface ShieldRow { key: string; tag: string; name: string; cable: string; breaker: string; rcd: string; modules: number; }

export default function Calc({ data, onBack }: { data: PlanData; onBack: () => void }) {
  const updateCurrent = useAppStore((s) => s.updateCurrent);
  const cfg = useEstimateConfig((s) => s.cfg);
  const [defOpen, setDefOpen] = useState(false);
  const [estOpen, setEstOpen] = useState(false);
  const [xlOpen, setXlOpen] = useState(false);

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
  const fullEst = useMemo(() => buildEstimate(data, calcs, eff), [data, calcs, eff]);
  const comp = useMemo(() => composeEstimate(data, calcs, eff), [data, calcs, eff]);
  const totals = comp.totals;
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
  const modules = shieldRows.reduce((s, r) => r.modules + s, 0);
  const enclosure = [12, 18, 24, 36, 54, 72].find((m) => m >= modules + 4) ?? 72;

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
  const matLines = useMemo(() => fullEst.lines.filter((l) => l.section === 'mat' && !l.custom), [fullEst.lines]);
  const workLines = useMemo(() => fullEst.lines.filter((l) => l.section === 'work' && !l.custom), [fullEst.lines]);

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

  /* Печать через printKit: автономный A4-документ из данных, а не экранная страница. */
  const printCalc = () => {
    const p = useAppStore.getState().current;
    const h: string[] = [];
    h.push(`<h1>${escHtml(p?.name ?? 'Проект')} — расчёты, щит и смета</h1>`);
    h.push(`<div class="sub">${escHtml(p?.address ?? '')}${p?.address ? ' · ' : ''}${new Date().toLocaleString('ru-RU')} · линий: ${data.circuits.length} · точек: ${data.points.length} · коробок: ${boxes.length}</div>`);
    h.push('<div class="kpis">' + [
      [String(totalPlan), 'м по плану'], [String(totalDrop), 'м кабеля в опусках'], [String(totalComm), 'м коммутации'], [String(cableTotal), 'м кабеля всего'],
      [(chase.chaseMm / 1000).toFixed(1), 'м штроб (все точки)'], [String(cnt.welds), 'сварок = колпачков'],
      [money(totals.mat) + ' ₽', 'материалы сметы'], [money(totals.work) + ' ₽', 'работы сметы'], [money(totals.total) + ' ₽', 'итого сметы'],
    ].map(([v, l]) => `<div class="kpi"><b>${escHtml(v)}</b><span>${escHtml(l)}</span></div>`).join('') + '</div>');
    if (warns.length) h.push('<h2>Предупреждения (' + warns.length + ')</h2><ul>' + warns.map((w) => `<li>${escHtml(w)}</li>`).join('') + '</ul>');
    h.push('<h2>Кабель по сечениям — суммарно</h2><table><thead><tr><th>Сечение / марка</th><th class="n">Суммарно, м</th></tr></thead><tbody>'
      + cableBySec.map(([k, v]) => `<tr><td><b>${escHtml(k)}</b></td><td class="n">${v}</td></tr>`).join('')
      + `<tr class="total"><td>ИТОГО кабеля</td><td class="n">${cableTotal}</td></tr></tbody></table>`);
    h.push('<h2>Опуски и штробы по точкам</h2><table><thead><tr><th>Точка</th><th>Тип</th><th>Комната</th><th class="n">Потолок, мм</th><th class="n">Высота, мм</th><th class="n">Постов выкл.</th><th class="n">Клавиш</th><th class="n">Жил</th><th class="n">Кабелей</th><th class="n">Штроба, м</th><th class="n">Кабель, м</th><th>Линия</th></tr></thead><tbody>'
      + drops.map((r) => `<tr><td><b>${escHtml(r.point.name)}</b></td><td>${escHtml(r.point.kind)}</td><td>${escHtml(r.roomName)}</td><td class="n">${r.ceilingMm}</td><td class="n">${r.heightMm}</td><td class="n">${r.posts || '—'}</td><td class="n">${r.keys || '—'}</td><td class="n">${r.cores || '—'}</td><td class="n">${r.cables || '—'}</td><td class="n">${(r.chaseMm / 1000).toFixed(2)}</td><td class="n">${(r.cableMm / 1000).toFixed(2)}</td><td>${escHtml(r.circuitName || 'без линии')}</td></tr>`).join('')
      + `<tr class="total"><td colspan="9">ИТОГО</td><td class="n">${(chase.chaseMm / 1000).toFixed(2)}</td><td class="n">${(chase.cableMm / 1000).toFixed(2)}</td><td>без линии: ${(chase.unassignedChaseMm / 1000).toFixed(2)} м штроб</td></tr></tbody></table>`);
    h.push('<h2>Щит: спецификация и маркировка</h2><div class="mut">' + (usePanel ? 'Данные из конструктора щита.' : 'Конструктор щита ещё не открыт — показан расчётный вариант.') + '</div><table><thead><tr><th>Обозн.</th><th>Устройство / линия</th><th>Кабель</th><th>Номинал</th><th>УЗО</th><th class="n">Модули</th></tr></thead><tbody>'
      + shieldRows.map((r) => `<tr><td><b>${escHtml(r.tag)}</b></td><td>${escHtml(r.name)}</td><td>${escHtml(r.cable)}</td><td>${escHtml(r.breaker)}</td><td>${escHtml(r.rcd)}</td><td class="n">${r.modules}</td></tr>`).join('')
      + `<tr class="total"><td colspan="5">Итого модулей (18 мм) · корпус ${enclosure} мод.</td><td class="n">${modules}</td></tr></tbody></table>`
      + '<div class="tags">' + shieldRows.map((r) => `<span class="tag">${escHtml(r.tag)} · ${escHtml(r.name)} · ${escHtml(r.cable)} · ${escHtml(r.breaker)}${r.rcd !== '—' ? ' · УЗО ' + escHtml(r.rcd) : ''}</span>`).join('') + '</div>');
    h.push('<h2>Линии (расчёт)</h2><table><thead><tr><th>Линия</th><th>Тип</th><th class="n">Точек</th><th class="n">Вт</th><th class="n">Ток, А</th><th>Кабель</th><th>Автомат</th><th>УЗО</th><th class="n">План, м</th><th class="n">Опуски, м</th><th class="n">Коммут., м</th><th class="n">Штроба, м</th><th class="n">Перемычки, м</th><th class="n">Всего, м</th><th class="n">Коробок</th></tr></thead><tbody>'
      + calcs.map((c) => `<tr><td><b>${escHtml(c.circuit.name)}</b></td><td>${escHtml(circuitInfo(c.circuit.type).label)}</td><td class="n">${c.points}</td><td class="n">${c.totalW}</td><td class="n">${c.currentA ? c.currentA.toFixed(1) : '—'}</td><td>${escHtml(c.cable)}</td><td>${c.breaker ? c.breaker + ' А' : '—'}</td><td>${escHtml(c.rcd ?? '—')}</td><td class="n">${c.planMeters}</td><td class="n">${c.dropMeters}</td><td class="n">${c.commutationMeters}</td><td class="n">${c.chaseMeters}</td><td class="n">${c.jumpMeters}</td><td class="n"><b>${c.meters}</b></td><td class="n">${c.boxes}</td></tr>`).join('')
      + '</tbody></table>');
    h.push('<h2>Коробки и узлы (сварка)</h2><table><thead><tr><th>Коробка</th><th>Назначение</th><th>Линия</th><th>Комната</th><th class="n">Вход</th><th class="n">Выходы</th><th class="n">Всего</th><th class="n">Сварок / колпачков</th></tr></thead><tbody>'
      + boxes.map((j) => {
        const inc = data.links.filter((l) => l.toId === j.id).length;
        const out = data.links.filter((l) => l.fromId === j.id).length;
        const ct = data.circuits.find((c) => c.id === j.circuitId)?.type;
        return `<tr><td>${escHtml(j.name)}</td><td>${ct === 'light' ? 'освещение' : ct === 'weak' ? 'слаботочка' : ct ? 'розетки' : '—'}</td><td>${escHtml(circOf(j.circuitId))}</td><td>${escHtml(data.rooms.find((r) => r.id === j.roomId)?.name ?? '—')}</td><td class="n">${inc}</td><td class="n">${out}</td><td class="n">${inc + out}</td><td class="n">3 / 3</td></tr>`;
      }).join('')
      + '</tbody></table>');
    h.push('<h2>Кабели поштучно</h2><table><thead><tr><th>Линия</th><th>От</th><th>К</th><th class="n">План, м</th><th class="n">Опуск от, м</th><th class="n">Опуск к, м</th><th class="n">Всего, м</th><th>Назначение</th></tr></thead><tbody>'
      + segs.map((s: RouteSegment) => `<tr><td>${escHtml(circOf(s.circuitId))}</td><td>${escHtml(nameOf(s.fromId))}</td><td>${escHtml(nameOf(s.toId))}</td><td class="n">${((s.runMm ?? s.lengthMm) / 1000).toFixed(2)}</td><td class="n">${((s.dropFromMm ?? 0) / 1000).toFixed(2)}</td><td class="n">${((s.dropToMm ?? 0) / 1000).toFixed(2)}</td><td class="n"><b>${(s.lengthMm / 1000).toFixed(2)}</b></td><td>${data.links.find((l: Link) => l.id === s.linkId)?.manual ? 'ручное' : 'авто'}</td></tr>`).join('')
      + '</tbody></table>');
    h.push('<h2>Пучки на общих участках</h2><table><thead><tr><th>Линия</th><th>Участок</th><th class="n">Кабелей</th><th class="n">Длина, м</th></tr></thead><tbody>'
      + bundles.map((b) => `<tr><td>${escHtml(circOf(b.circuitId))}</td><td>${escHtml(b.axis === 'h' ? `гориз. y=${(b.coord / 1000).toFixed(2)}, x ${(b.a / 1000).toFixed(2)}…${(b.b / 1000).toFixed(2)}` : `верт. x=${(b.coord / 1000).toFixed(2)}, y ${(b.a / 1000).toFixed(2)}…${(b.b / 1000).toFixed(2)}`)}</td><td class="n">${b.count}</td><td class="n">${((b.b - b.a) / 1000).toFixed(2)}</td></tr>`).join('')
      + '</tbody></table>');
    printStandalone(h.join(''), 'Расчёты — ' + (p?.name ?? 'проект'));
  };

  if (defOpen) return <DefaultEstimate onBack={() => setDefOpen(false)} />;

  return (
    <div className="calc-page">
      <style>{CALC_PRINT}</style>
      <div className="topbar">
        <button className="btn" onClick={onBack}>← Редактор</button>
        <div className="title">Расчёты, щит и смета</div>
        <div className="spacer" />
        <button className="btn" onClick={() => setDefOpen(true)}>Смета по умолчанию</button>
        <button className="btn primary" onClick={() => setEstOpen(true)}>Смета заказа</button>
        <button className="btn" onClick={() => setXlOpen(true)}>Импорт Excel</button>
        <button className="btn" onClick={exportPanel}>CSV: щит</button>
        <button className="btn" onClick={exportCable}>CSV: кабель</button>
        <button className="btn" onClick={exportDrops}>CSV: опуски</button>
        <button className="btn primary" onClick={printCalc}>Печать</button>
      </div>
      <div className="calc-body">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={statBox}><b style={statNum}>{totalPlan}</b><span className="muted small">м по плану</span></div>
          <div style={statBox}><b style={statNum}>{totalDrop}</b><span className="muted small">м кабеля в опусках</span></div>
          <div style={statBox}><b style={statNum}>{totalComm}</b><span className="muted small">м коммутации</span></div>
          <div style={statBox}><b style={statNum}>{cableTotal}</b><span className="muted small">м кабеля всего</span></div>
          <div style={statBox}><b style={statNum}>{(chase.chaseMm / 1000).toFixed(1)}</b><span className="muted small">м штроб (все точки)</span></div>
          <div style={statBox}><b style={statNum}>{cnt.welds}</b><span className="muted small">сварок = колпачков</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.mat)}</b><span className="muted small">₽ материалы сметы</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.work)}</b><span className="muted small">₽ работы сметы</span></div>
          <div style={statBox}><b style={statNum}>{money(totals.total)}</b><span className="muted small">₽ итого сметы</span></div>
        </div>

        <div className="card no-print">
          <div className="row-between">
            <h2 style={{ margin: 0 }}>Смета заказа</h2>
            <div className="actions">
              <button className="btn primary" onClick={() => setEstOpen(true)}>Открыть смету в отдельном окне</button>
              <button className="btn" onClick={() => setDefOpen(true)}>Смета по умолчанию</button>
              <button className="btn" onClick={() => setXlOpen(true)}>Импорт Excel в базу</button>
            </div>
          </div>
          <div className="muted small" style={{ marginTop: 8 }}>
            Смета заказа собирается вручную в отдельном окне: добавленные строки тянут количество и цену из расчёта проекта.
            Итоги выше отражают текущий состав сметы ({comp.lines.length} строк). Здесь остаются расчёты по чертежу; все таблицы ниже открыты полностью.
          </div>
        </div>

        {warns.length > 0 && (
          <div className="card warn-card">
            <h2>Предупреждения ({warns.length})</h2>
            <ul>{warns.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </div>
        )}

        <div className="card">
          <div className="row-between">
            <h2>Кабель по сечениям — суммарно</h2>
            <div className="actions no-print"><button className="btn" onClick={exportCable}>CSV: кабель</button></div>
          </div>
          <div className="muted small" style={{ marginBottom: 8 }}>Суммарная длина всех проводов по каждому сечению/марке (план + опуски + перемычки + коммутация, с запасом).</div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Сечение / марка</th><th>Суммарно, м</th></tr></thead>
              <tbody>
                {cableBySec.map(([k, v]) => (<tr key={k}><td><b>{k}</b></td><td className="num">{v}</td></tr>))}
                <tr style={{ background: '#f4efe4' }}><td><b>ИТОГО кабеля</b></td><td className="num"><b>{cableTotal}</b></td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="row-between">
            <h2>Опуски и штробы по точкам</h2>
            <div className="actions no-print"><button className="btn" onClick={exportDrops}>CSV: опуски</button></div>
          </div>
          <div className="muted small" style={{ marginBottom: 8 }}>
            Штроба — один спуск от потолка до высоты точки. Кабелей в штробе: у выключателей жил = 1 (фаза) + сумма клавиш, кабелей = ceil(жил / 3);
            у розеток и света — 1 кабель; у щита — по кабелю на каждую отходящую линию.
          </div>
          <div style={{ overflowX: 'auto' }}>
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
        </div>

        <div className="card">
          <h2>Щит: спецификация и маркировка</h2>
          <div className="muted small" style={{ marginBottom: 8 }}>
            {usePanel ? 'Данные из конструктора щита.' : 'Конструктор щита ещё не открыт — показан расчётный вариант.'}
          </div>
          <div style={{ overflowX: 'auto' }}>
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
        </div>

        <div className="card">
          <h2>Линии (расчёт)</h2>
          <div style={{ overflowX: 'auto' }}>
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
        </div>

        <div className="card">
          <h2>Коробки и узлы (сварка)</h2>
          <div style={{ overflowX: 'auto' }}>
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
        </div>

        <div className="card">
          <h2>Кабели поштучно</h2>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Линия</th><th>От</th><th>К</th><th>План, м</th><th>Опуск от, м</th><th>Опуск к, м</th><th>Всего, м</th><th>Назначение</th></tr></thead>
              <tbody>
                {segs.map((s: RouteSegment) => (
                  <tr key={s.id}>
                    <td>{circOf(s.circuitId)}</td><td>{nameOf(s.fromId)}</td><td>{nameOf(s.toId)}</td>
                    <td>{((s.runMm ?? s.lengthMm) / 1000).toFixed(2)}</td><td>{((s.dropFromMm ?? 0) / 1000).toFixed(2)}</td><td>{((s.dropToMm ?? 0) / 1000).toFixed(2)}</td><td><b>{(s.lengthMm / 1000).toFixed(2)}</b></td>
                    <td>{data.links.find((l: Link) => l.id === s.linkId)?.manual ? 'ручное' : 'авто'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h2>Пучки на общих участках</h2>
          <table className="table">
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
        </div>
      </div>

      {estOpen && <EstimateWindow onBack={() => setEstOpen(false)} />}
      <ExcelImport open={xlOpen} onClose={() => setXlOpen(false)} matLines={matLines} workLines={workLines} />
    </div>
  );
}
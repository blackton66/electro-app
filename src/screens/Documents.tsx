import { useEffect, useMemo, useState } from 'react';
import { calcAll, chaseTotals, pointDrops } from '../calc/electric';
import { composeEstimate } from '../calc/prices';
import { resolveEstimate, useEstimateConfig } from '../state/estimateStore';
import { buildEstimateHtml, docFileName, loadDocOptions, type EstimateDocOptions } from '../state/estimateDoc';
import { escHtml, printRawDocument, printStandalone } from '../ui/printKit';
import { buildPlanSvg } from '../state/sheetsSvg';
import { buildFaces, faceAlong, openingHeights } from '../geometry/elevations';
import { roomRects } from '../geometry/rooms';
import { computeCableDraw } from '../geometry/cables';
import { circuitColor, kindInfo } from '../model/constants';
import { useAppStore } from '../state/store';
import { fmtLen, fmtLenM, unitLabel, useDisplayUnit, type LenUnit } from '../state/units';
import type { PlanData } from '../model/types';

const money = (n: number) => Math.round(n).toLocaleString('ru-RU');

/* composeEstimate даёт коды разделов ('mat'|'work'|'other'), а estimateDoc.sectionOf
   ожидает русские метки. Без маппинга всё падало в «Прочее». */
const secLabel = (s: string) => (s === 'mat' ? 'Материалы' : s === 'work' ? 'Работы' : 'Прочее');

const openHtml = (html: string) => {
  const w = window.open('', '_blank');
  if (!w) { alert('Браузер заблокировал окно. Разрешите popup для предпросмотра.'); return; }
  w.document.open(); w.document.write(html); w.document.close();
};
const downloadHtml = (html: string, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

/* ---------- Развёртка грани в строковый SVG (та же математика, что FaceSvg); длины в unit ---------- */
function elevSvg(f: ReturnType<typeof buildFaces>[number], data: PlanData, unit: LenUnit): string {
  const span = f.span || 1, H = f.H || 1;
  const mL = 64, mR = 34, mT = 30, mB = 56;
  const s = Math.min((460 - mL - mR) / span, 200 / H);
  const W = span * s, Hh = H * s;
  const VW = W + mL + mR, VH = Hh + mT + mB;
  const X = (a: number) => mL + a * s, Y = (h: number) => mT + Hh - h * s;
  const ul = unitLabel(unit);
  const el: string[] = [];
  el.push(`<rect x="${mL}" y="${mT}" width="${W}" height="${Hh}" fill="#fbf8f1" stroke="#2b2620" stroke-width="1.3"/>`);
  for (let i = 0; i < Math.floor(W / 9); i++) {
    el.push(`<line x1="${mL + i * 9}" y1="${mT + Hh}" x2="${mL + i * 9 - 6}" y2="${mT + Hh + 7}" stroke="#2b2620" stroke-width="1" opacity="0.55"/>`);
  }
  el.push(`<line x1="${mL - 8}" y1="${mT + Hh}" x2="${mL + W + 8}" y2="${mT + Hh}" stroke="#2b2620" stroke-width="2.2"/>`);
  el.push(`<line x1="${mL}" y1="${mT}" x2="${mL + W}" y2="${mT}" stroke="#2b2620" stroke-width="1.1" stroke-dasharray="7 4"/>`);
  f.ops.forEach((o) => {
    const a = Math.max(0, Math.min(o.along - (f.cs ?? 0), span)), b = Math.max(0, Math.min(o.along + o.width - (f.cs ?? 0), span));
    const hh = openingHeights(o);
    const hd = Math.min(hh.head, H), sl = Math.min(hh.sill, H);
    el.push(`<rect x="${X(a)}" y="${Y(hd)}" width="${(b - a) * s}" height="${(hd - sl) * s}" fill="#fff" stroke="#2b2620" stroke-width="1.1"/>`);
    el.push(`<line x1="${X(a)}" y1="${Y(hd)}" x2="${X(b)}" y2="${Y(sl)}" stroke="#2b2620" stroke-width="0.7" opacity="0.5"/>`);
    el.push(`<text x="${X((a + b) / 2)}" y="${Y(hd) - 4}" font-size="8.5" fill="#2b2620" text-anchor="middle">${o.kind === 'door' ? 'дверь' : 'окно'} ${fmtLen(b - a, unit)} ${ul}</text>`);
  });
  const ci = (cid: string) => data.circuits.findIndex((c) => c.id === cid);
  f.pts.forEach((p) => {
    const a = Math.min(Math.max(faceAlong(f, p), 0), span), h = Math.min(p.heightMm, H);
    const col = ci(p.circuitId) >= 0 ? circuitColor(ci(p.circuitId)) : '#7b8794';
    const k = kindInfo(p.kind);
    el.push(`<line x1="${X(a)}" y1="${mT + Hh}" x2="${X(a)}" y2="${Y(h)}" stroke="${col}" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.7"/>`);
    el.push(`<circle cx="${X(a)}" cy="${Y(h)}" r="5.5" fill="${k.color}" stroke="#2b2620" stroke-width="1.2"/>`);
    if (p.kind === 'switch') el.push(`<line x1="${X(a)}" y1="${Y(h)}" x2="${X(a) + 7}" y2="${Y(h) - 6}" stroke="#2b2620" stroke-width="1.4"/>`);
    if (p.kind === 'light') el.push(`<path d="M${X(a) - 4} ${Y(h) - 4}L${X(a) + 4} ${Y(h) + 4}M${X(a) - 4} ${Y(h) + 4}L${X(a) + 4} ${Y(h) - 4}" stroke="#2b2620" stroke-width="1.2"/>`);
    if (p.kind === 'panel') el.push(`<rect x="${X(a) - 7}" y="${Y(h) - 5}" width="14" height="10" fill="none" stroke="#2b2620" stroke-width="1.2"/>`);
    el.push(`<text x="${X(a) + 8}" y="${Y(h) - 4}" font-size="8" fill="#2b2620">${escHtml(p.name)}·h${fmtLen(h, unit)}</text>`);
  });
  const aTicks = [0, span, ...f.pts.map((p) => Math.round(faceAlong(f, p))), ...f.ops.map((o) => o.along), ...f.ops.map((o) => o.along + o.width)].filter((v) => v >= 0 && v <= span);
  const uniqA = Array.from(new Set(aTicks)).sort((x, y) => x - y);
  el.push(`<line x1="${X(0)}" y1="${mT + Hh + 24}" x2="${X(span)}" y2="${mT + Hh + 24}" stroke="#0c6e5f" stroke-width="1.1"/>`);
  uniqA.forEach((a) => {
    el.push(`<line x1="${X(a)}" y1="${mT + Hh + 20}" x2="${X(a)}" y2="${mT + Hh + 28}" stroke="#0c6e5f" stroke-width="1.3"/>`);
    el.push(`<text x="${X(a)}" y="${mT + Hh + 38}" font-size="8.5" font-weight="700" fill="#0c6e5f" text-anchor="middle">${fmtLen(a, unit)}</text>`);
  });
  el.push(`<text x="${X(span) + 5}" y="${mT + Hh + 27}" font-size="8" fill="#0c6e5f">${ul}</text>`);
  const hSet = new Set<number>([0, H]); f.pts.forEach((p) => hSet.add(Math.min(p.heightMm, H))); f.ops.forEach((o) => { const hh = openingHeights(o); hSet.add(Math.min(hh.sill, H)); hSet.add(Math.min(hh.head, H)); });
  const hTicks = [...hSet].sort((x, y) => x - y);
  el.push(`<line x1="${mL - 24}" y1="${Y(0)}" x2="${mL - 24}" y2="${Y(H)}" stroke="#0c6e5f" stroke-width="1.1"/>`);
  hTicks.forEach((h) => {
    el.push(`<line x1="${mL - 28}" y1="${Y(h)}" x2="${mL - 20}" y2="${Y(h)}" stroke="#0c6e5f" stroke-width="1.3"/>`);
    el.push(`<text x="${mL - 31}" y="${Y(h) + 3}" font-size="8.5" font-weight="700" fill="#0c6e5f" text-anchor="end">${fmtLen(h, unit)}</text>`);
  });
  el.push(`<text x="${mL - 24}" y="${Y(H) - 5}" font-size="8" fill="#0c6e5f" text-anchor="middle">${ul}</text>`);
  el.push(`<text x="${mL}" y="${VH - 6}" font-size="8" fill="#7a6f5d">Развертка · ${ul}: горизонталь от внутреннего края стены, вертикаль от чистового пола · потолок ${fmtLen(H, unit)} ${ul}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}">${el.join('')}</svg>`;
}

/* ---------- Схема стен с нумерацией (та же математика, что MapSvg) ---------- */
function mapSvg(data: PlanData, faces: ReturnType<typeof buildFaces>): string {
  const ws = data.walls;
  if (!ws.length) return '';
  const x1 = Math.min(...ws.map((w) => Math.min(w.x1, w.x2))) - 400;
  const y1 = Math.min(...ws.map((w) => Math.min(w.y1, w.y2))) - 400;
  const x2 = Math.max(...ws.map((w) => Math.max(w.x1, w.x2))) + 400;
  const y2 = Math.max(...ws.map((w) => Math.max(w.y1, w.y2))) + 400;
  const fs = (x2 - x1) * 0.016;
  const nums = new Set(faces.map((f) => { const m = /Стена\s*(\d+)/.exec(f.title); return m ? m[1] : ''; }).filter(Boolean));
  const el: string[] = [`<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="#fff"/>`];
  data.rooms.forEach((r) => {
    const q = roomRects(r)[0];
    if (q) el.push(`<text x="${q.x + q.w / 2}" y="${q.y + q.h / 2}" font-size="${fs * 0.95}" fill="#9aa3ad" text-anchor="middle">${escHtml(r.name)}</text>`);
  });
  ws.forEach((w, i) => {
    const n = String(i + 1);
    const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2;
    const has = nums.has(n);
    el.push(`<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="${has ? '#c2622c' : '#7b8794'}" stroke-width="${w.thickness}" stroke-linecap="square"/>`);
    el.push(`<rect x="${mx - fs * 2.1}" y="${my - fs * 1.15}" width="${fs * 4.2}" height="${fs * 2.3}" fill="#fff" opacity="0.92" stroke="${has ? '#c2622c' : '#bbb'}" stroke-width="${fs * 0.12}"/>`);
    el.push(`<text x="${mx}" y="${my + fs * 0.75}" font-size="${fs * 1.4}" font-weight="700" fill="${has ? '#c2622c' : '#7b8794'}" text-anchor="middle">С${n}</text>`);
  });
  el.push(`<text x="${x1 + fs}" y="${y2 - fs}" font-size="${fs * 1.05}" fill="#555">СN — номер стены: развёртки «Стена N · …» относятся к этой стене</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x1} ${y1} ${x2 - x1} ${y2 - y1}">${el.join('')}</svg>`;
}

const ALBUM_CSS = `
.planbox svg{width:100%;height:auto;max-height:235mm;border:1px solid #999}
.mapbox svg{width:100%;height:auto;max-height:120mm;border:1px solid #bbb}
.elevgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.elevgrid figure{margin:0;break-inside:avoid}
.elevgrid svg{width:100%;height:auto;border:1px solid #bbb}
.elevgrid figcaption{font-size:9.5px;color:#555;margin-top:2px}
`;

export default function Documents({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const projects = useAppStore((s) => s.projects);
  const loadList = useAppStore((s) => s.loadList);
  const cfg = useEstimateConfig((s) => s.cfg);
  const unit = useDisplayUnit();
  const [busy, setBusy] = useState('');

  useEffect(() => { if (!projects.length) void loadList(); }, [projects.length, loadList]);
  const project = projects.find((p) => p.id === projectId) ?? null;

  const model = useMemo(() => {
    if (!project) return null;
    const data = project.data;
    const calcs = calcAll(data);
    const eff = resolveEstimate(data.estimate, cfg);
    const comp = composeEstimate(data, calcs, eff);
    const faces = buildFaces(data);
    const drops = pointDrops(data);
    const chase = chaseTotals(data);
    const segs = data.routing?.segments ?? [];
    const bundles = computeCableDraw(segs, 60).bundles;
    const cableBySec = (() => {
      const m = new Map<string, number>();
      calcs.forEach((c) => { if (c.meters > 0) m.set(c.cable, (m.get(c.cable) ?? 0) + c.meters); });
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
    })();
    return { data, calcs, comp, faces, drops, chase, bundles, cableBySec };
  }, [project, cfg]);

  if (!project || !model) return <div className="page"><div className="card"><p className="muted">Проект не найден.</p><button className="btn" onClick={onBack}>← Назад</button></div></div>;

  const { data, calcs, comp, faces, drops, chase, bundles, cableBySec } = model;
  const baseOpts = loadDocOptions();
  const ul = unitLabel(unit);

  const docInput = (o: EstimateDocOptions, lines = comp.lines, totals = comp.totals) => ({
    project: project.name,
    address: project.address,
    lines: lines.map((l) => ({ ...l, section: secLabel(l.section) })),
    totals,
    options: o,
  });

  const estimateHtml = () => buildEstimateHtml(docInput(baseOpts));
  const kpHtml = () => buildEstimateHtml(docInput({
    ...baseOpts,
    title: 'Коммерческое предложение',
    intro: baseOpts.intro || 'Предлагаю выполнение электромонтажных работ по вашему объекту. Состав и объёмы рассчитаны по плану помещений; цена фиксируется сметой и действительна в указанный срок.',
  }));
  const actHtml = () => {
    const works = comp.lines.filter((l) => l.section === 'work' || l.section === 'other');
    const wSum = works.reduce((s, l) => s + (Number(l.sum) || 0), 0);
    return buildEstimateHtml(docInput({
      ...baseOpts,
      title: 'Акт выполненных работ',
      intro: 'Работы выполнены в полном объёме в соответствии со сметой. Заказчик претензий по объёму и качеству не имеет.',
      terms: 'Акт составлен в двух экземплярах, по одному для каждой из сторон.',
      showUnitPrice: true, showCalcQty: false, showMarkup: false, showVat: false, showWorkK: false,
    }, works, { mat: 0, work: wSum, other: 0, markup: 0, laborAdj: 0, vat: 0, total: wSum }));
  };

  const albumBody = (): string => {
    const t = comp.totals;
    const kpi = (v: string, l: string) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
    const plan = buildPlanSvg(data);
    const pages: string[] = [];
    pages.push(
      `<h1>Альбом проекта · ${escHtml(project.name)}</h1>` +
      `<div class="sub">${escHtml(project.address || '')} · ${new Date().toLocaleString('ru-RU')} · линий ${data.circuits.length} · точек ${data.points.length} · коробок ${data.points.filter((x) => x.kind === 'junction').length}</div>` +
      `<div class="kpis">` +
      kpi(money(t.total) + ' ₽', 'итого по смете') +
      kpi(String(data.rooms.length), 'помещений') +
      kpi(fmtLenM(calcs.reduce((s, c) => s + c.meters, 0), unit), 'кабель, ' + ul) +
      kpi(fmtLen(data.settings.ceilingMm, unit), 'потолок, ' + ul) +
      `</div>` +
      `<h2>Содержание</h2><ul><li>1. План помещений и трасс кабелей</li><li>2. Расчёты: кабель по сечениям, линии, опуски/штробы</li><li>3. Щит: спецификация и маркировка</li><li>4. Смета внутренняя (материалы/работы/прочее)</li><li>5. Развёртки стен (${faces.length} граней)</li></ul>`,
    );
    pages.push(
      `<h2>1. План помещений и трасс кабелей</h2><div class="planbox">${plan}</div>` +
      `<table><thead><tr><th>Линия</th><th>Тип</th><th>Кабель</th><th>Автомат</th><th class="n">Точек</th><th class="n">${ul}</th><th class="n">Коробок</th></tr></thead><tbody>` +
      calcs.map((c) => `<tr><td>${escHtml(c.circuit.name)}</td><td>${escHtml(c.circuit.type)}</td><td>${escHtml(c.cable)}</td><td>${c.breaker ? c.breaker + ' А' : '—'}${c.rcd ? ' + УЗО' : ''}</td><td class="n">${c.points}</td><td class="n">${fmtLenM(c.meters, unit)}</td><td class="n">${c.boxes}</td></tr>`).join('') +
      `</tbody></table>`,
    );
    pages.push(
      `<h2>2. Расчёты</h2>` +
      `<table><thead><tr><th>Сечение / марка</th><th class="n">Суммарно, ${ul}</th></tr></thead><tbody>` +
      cableBySec.map(([k, v]) => `<tr><td>${escHtml(k)}</td><td class="n">${fmtLenM(v, unit)}</td></tr>`).join('') +
      `<tr class="total"><td>ИТОГО кабеля</td><td class="n">${fmtLenM(cableBySec.reduce((s, [, v]) => s + v, 0), unit)}</td></tr></tbody></table>` +
      `<h2>Опуски и штробы по точкам</h2>` +
      `<table><thead><tr><th>Точка</th><th>Комната</th><th class="n">Потолок, ${ul}</th><th class="n">Высота, ${ul}</th><th class="n">Штроба, ${ul}</th><th class="n">Кабель, ${ul}</th><th>Линия</th></tr></thead><tbody>` +
      drops.map((r) => `<tr><td>${escHtml(r.point.name)}</td><td>${escHtml(r.roomName)}</td><td class="n">${fmtLen(r.ceilingMm, unit)}</td><td class="n">${fmtLen(r.heightMm, unit)}</td><td class="n">${fmtLen(r.chaseMm, unit)}</td><td class="n">${fmtLen(r.cableMm, unit)}</td><td>${escHtml(r.circuitName || '—')}</td></tr>`).join('') +
      `<tr class="total"><td colspan="4">ИТОГО</td><td class="n">${fmtLen(chase.chaseMm, unit)}</td><td class="n">${fmtLen(chase.cableMm, unit)}</td><td></td></tr></tbody></table>` +
      (bundles.length
        ? `<h2>Пучки на общих участках</h2><table><thead><tr><th>Линия</th><th>Участок</th><th class="n">Кабелей</th><th class="n">Длина, ${ul}</th></tr></thead><tbody>` +
          bundles.map((b) => `<tr><td>${escHtml(data.circuits.find((c) => c.id === b.circuitId)?.name ?? '')}</td><td>${b.axis === 'h' ? 'гориз. y=' + fmtLen(b.coord, unit) : 'верт. x=' + fmtLen(b.coord, unit)}</td><td class="n">${b.count}</td><td class="n">${fmtLen(b.b - b.a, unit)}</td></tr>`).join('') +
          `</tbody></table>`
        : ''),
    );
    const panelRows = data.panel ? data.panel.rails.flatMap((r) => r.devices).filter((d) => d.kind !== 'space') : [];
    pages.push(
      `<h2>3. Щит: спецификация</h2>` +
      (panelRows.length
        ? `<table><thead><tr><th>Обозн.</th><th>Устройство</th><th>Линия</th><th class="n">Модули</th></tr></thead><tbody>` +
          panelRows.map((d) => `<tr><td>${escHtml(d.tag || d.name)}</td><td>${escHtml(d.name)}</td><td>${escHtml(data.circuits.find((c) => c.id === d.circuitId)?.name ?? d.note ?? '—')}</td><td class="n">${d.modules}</td></tr>`).join('') +
          `<tr class="total"><td colspan="3">Итого модулей</td><td class="n">${panelRows.reduce((s, d) => s + d.modules, 0)}</td></tr></tbody></table>`
        : `<p class="mut">Конструктор щита не заполнен — расчётный вариант см. в таблице линий (стр. 1).</p>`),
    );
    const secTable = (title: string, list: typeof comp.lines) =>
      `<h2>${title}</h2><table><thead><tr><th class="n">№</th><th>Наименование</th><th>Ед.</th><th class="n">Кол-во</th><th class="n">Цена</th><th class="n">Сумма</th></tr></thead><tbody>` +
      list.map((l, i) => `<tr><td class="n">${i + 1}</td><td>${escHtml(l.name)}</td><td>${escHtml(l.unit)}</td><td class="n">${l.qty}</td><td class="n">${money(l.price)}</td><td class="n">${money(l.sum)}</td></tr>`).join('') +
      `</tbody></table>`;
    pages.push(
      `<h2>4. Смета внутренняя</h2>` +
      secTable('Материалы', comp.lines.filter((l) => l.section === 'mat')) +
      secTable('Работы', comp.lines.filter((l) => l.section === 'work')) +
      (comp.lines.some((l) => l.section === 'other') ? secTable('Прочее', comp.lines.filter((l) => l.section === 'other')) : '') +
      `<table><tbody><tr><td>Материалы</td><td class="n">${money(t.mat)}</td></tr><tr><td>Работы</td><td class="n">${money(t.work)}</td></tr><tr><td>Наценка</td><td class="n">${money(t.markup)}</td></tr><tr><td>НДС</td><td class="n">${money(t.vat)}</td></tr><tr class="total"><td>ВСЕГО</td><td class="n">${money(t.total)}</td></tr></tbody></table>`,
    );
    pages.push(
      `<h2>5. Развёртки стен · схема нумерации</h2><div class="mapbox">${mapSvg(data, faces)}</div>` +
      `<div class="elevgrid">` + faces.map((f) => `<figure>${elevSvg(f, data, unit)}<figcaption>${escHtml(f.title)} · ${f.pts.length} точек · ${f.ops.length} проём.</figcaption></figure>`).join('') + `</div>`,
    );
    return pages.map((p, i) => (i === pages.length - 1 ? p : `<div class="pg">${p}</div>`)).join('');
  };

  const run = (fn: () => void, label: string) => { setBusy(label); setTimeout(() => { try { fn(); } finally { setBusy(''); } }, 30); };

  const card = (title: string, note: string, actions: { label: string; onClick: () => void }[]) => (
    <div className="card">
      <div className="row-between">
        <h2>{title}</h2>
        <div className="actions">
          {actions.map((a) => <button key={a.label} className="btn" disabled={!!busy} onClick={() => run(a.onClick, a.label)}>{a.label}</button>)}
        </div>
      </div>
      <div className="muted small" style={{ marginTop: 6 }}>{note}</div>
    </div>
  );

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">📄</div>
        <div>
          <h1>Документы · {project.name}</h1>
          <p className="muted">Альбом одним PDF · смета · КП · акт — из актуальных данных проекта · единицы: {ul}</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={onBack}>← Назад</button>
      </header>
      {busy && <div className="toast"><span>Готовлю: {busy}…</span></div>}

      {card('📕 Альбом проекта (единый PDF)',
        'План с трассами → расчёты (кабель/линии/опуски/пучки) → щит → внутренняя смета → развёртки всех граней. Все длины в выбранных единицах (' + ul + '). Печать/сохранение в PDF одним документом через диалог браузера.',
        [{ label: '🖨 Печать / PDF', onClick: () => { printStandalone(albumBody(), 'Альбом — ' + project.name, ALBUM_CSS); } }])}

      {card('📄 Смета заказчику',
        'Документ из настроек «Оформление» (тема, акцент, реквизиты, скидка, подпись). Предпросмотр / печать / скачивание HTML.',
        [
          { label: '👁 Предпросмотр', onClick: () => openHtml(estimateHtml()) },
          { label: '🖨 Печать', onClick: () => { printRawDocument(estimateHtml()); } },
          { label: '⬇ HTML', onClick: () => downloadHtml(estimateHtml(), docFileName(project.name, baseOpts)) },
        ])}

      {card('📑 Коммерческое предложение',
        'Та же смета, но с заголовком и вступлением КП; срок действия берётся из настроек документа.',
        [
          { label: '👁 Предпросмотр', onClick: () => openHtml(kpHtml()) },
          { label: '🖨 Печать', onClick: () => { printRawDocument(kpHtml()); } },
          { label: '⬇ HTML', onClick: () => downloadHtml(kpHtml(), docFileName(project.name + ' КП', baseOpts)) },
        ])}

      {card('📃 Акт выполненных работ',
        'Только работы и прочее из сметы (материалы не входят), итоги пересчитаны; преамбула и условия акта.',
        [
          { label: '👁 Предпросмотр', onClick: () => openHtml(actHtml()) },
          { label: '🖨 Печать', onClick: () => { printRawDocument(actHtml()); } },
          { label: '⬇ HTML', onClick: () => downloadHtml(actHtml(), docFileName(project.name + ' Акт', baseOpts)) },
        ])}

      <div className="muted small" style={{ paddingBottom: 24 }}>
        Единицы длин в альбоме и развёртках берутся из «⚙️ Defaults нового проекта» (мм/см/м).
        QR-код на листах пока не добавлен: ему нужна публичная ссылка-цель (хост веб-приложения или схема Android).
      </div>
    </div>
  );
}
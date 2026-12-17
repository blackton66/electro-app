import { useEffect, useMemo, useState } from 'react';
import { calcAll } from '../calc/electric';
import { composeEstimate } from '../calc/prices';
import { resolveEstimate, useEstimateConfig } from '../state/estimateStore';
import { useAppStore } from '../state/store';
import { packFor, usePurchase } from '../state/purchaseStore';

const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
const money = (n: number) => Math.round(n).toLocaleString('ru-RU');

export default function PurchaseList({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const projects = useAppStore((s) => s.projects);
  const loadList = useAppStore((s) => s.loadList);
  const cfg = useEstimateConfig((s) => s.cfg);
  const pcfg = usePurchase((s) => s.cfg);
  const setPack = usePurchase((s) => s.setPack);
  const setBuy = usePurchase((s) => s.setBuy);
  const setUnitDefault = usePurchase((s) => s.setUnitDefault);
  const resetPurchase = usePurchase((s) => s.reset);
  const [showUnits, setShowUnits] = useState(false);

  useEffect(() => { if (!projects.length) void loadList(); }, [projects.length, loadList]);
  const project = projects.find((p) => p.id === projectId) ?? null;

  const rows = useMemo(() => {
    if (!project) return [];
    const data = project.data;
    const calcs = calcAll(data);
    const eff = resolveEstimate(data.estimate, cfg);
    const comp = composeEstimate(data, calcs, eff);
    return comp.lines.filter((l) => l.section === 'mat').map((l) => {
      const name = l.key.startsWith('m:') ? l.key.slice(2) : l.name;
      const per = packFor(pcfg, name, l.unit);
      const rounds = Math.max(1, Math.ceil(l.qty / per));
      const purchaseQty = rounds * per;
      const buyUnit = pcfg.buyOverride[name] ?? eff.buy[name] ?? eff.prices[name] ?? l.price;
      const cost = purchaseQty * buyUnit;
      const sale = l.sum;
      return { key: l.key, name, unit: l.unit, calcQty: l.calcQty, qty: l.qty, per, rounds, purchaseQty, buyUnit, cost, sale, margin: sale - cost };
    });
  }, [project, cfg, pcfg]);

  const totals = useMemo(() => rows.reduce((a, r) => ({ cost: a.cost + r.cost, sale: a.sale + r.sale, margin: a.margin + r.margin }), { cost: 0, sale: 0, margin: 0 }), [rows]);

  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv([
      ['Материал', 'Ед', 'Расчёт', 'В смете', 'Упаковка', 'Куплено', 'Цена закупки/ед', 'Себестоимость', 'Продажа', 'Маржа'],
      ...rows.map((r) => [r.name, r.unit, r.calcQty, r.qty, r.per, r.purchaseQty, r.buyUnit, Math.round(r.cost), Math.round(r.sale), Math.round(r.margin)]),
      ['ИТОГО', '', '', '', '', '', '', Math.round(totals.cost), Math.round(totals.sale), Math.round(totals.margin)],
    ])], { type: 'text/csv;charset=utf-8' }));
    a.download = `purchase-${project?.name ?? projectId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  if (!project) return <div className="page"><div className="card"><p className="muted">Проект не найден.</p><button className="btn" onClick={onBack}>← Назад</button></div></div>;

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">🛒</div>
        <div>
          <h1>Лист закупки · {project.name}</h1>
          <p className="muted">Округление до упаковок/бухт · закупочные цены · себестоимость vs продажа · маржа</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => setShowUnits((v) => !v)}>{showUnits ? 'Скрыть единицы' : '⚙️ Кратность по единицам'}</button>
        <button className="btn" onClick={exportCsv}>CSV</button>
        <button className="btn" onClick={onBack}>← Назад</button>
      </header>

      {showUnits && (
        <div className="card">
          <h2>Кратность упаковки по умолчанию (по единице измерения)</h2>
          <div className="form-row">
            {Object.entries(pcfg.unitDefaults).map(([u, per]) => (
              <label key={u}>{u}<input type="number" min={1} value={per} onChange={(e) => setUnitDefault(u, Number(e.target.value) || 1)} /></label>
            ))}
            <button className="btn" onClick={() => { if (confirm('Сбросить настройки закупки?')) resetPurchase(); }}>Сбросить</button>
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>Индивидуальная кратность материала задаётся в таблице ниже и имеет приоритет.</div>
        </div>
      )}

      <div className="card">
        <div className="row-between">
          <h2>Материалы ({rows.length})</h2>
          <div className="muted small">
            Себестоимость: <b>{money(totals.cost)} ₽</b> · Продажа: <b>{money(totals.sale)} ₽</b> · Маржа: <b style={{ color: totals.margin >= 0 ? '#0c6e5f' : '#c0392b' }}>{money(totals.margin)} ₽</b>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Материал</th><th>Ед</th><th className="num">Расчёт</th><th className="num">В смете</th><th className="num">Упаковка</th><th className="num">Куплено</th><th className="num">Закупка/ед</th><th className="num">Себестоим.</th><th className="num">Продажа</th><th className="num">Маржа</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td><b>{r.name}</b></td>
                  <td>{r.unit}</td>
                  <td className="num">{r.calcQty}</td>
                  <td className="num">{r.qty}</td>
                  <td className="num"><input type="number" min={1} style={{ width: 70 }} value={r.per} onChange={(e) => setPack(r.name, Number(e.target.value) || 1)} /></td>
                  <td className="num"><b>{r.purchaseQty}</b> <span className="muted small">({r.rounds}×{r.per})</span></td>
                  <td className="num"><input type="number" min={0} style={{ width: 90 }} value={r.buyUnit} onChange={(e) => setBuy(r.name, Number(e.target.value) || 0)} /></td>
                  <td className="num">{money(r.cost)}</td>
                  <td className="num">{money(r.sale)}</td>
                  <td className="num" style={{ color: r.margin >= 0 ? '#0c6e5f' : '#c0392b' }}>{money(r.margin)}</td>
                </tr>
              ))}
              <tr style={{ background: '#f4efe4' }}>
                <td colSpan={7}><b>ИТОГО</b></td>
                <td className="num"><b>{money(totals.cost)}</b></td>
                <td className="num"><b>{money(totals.sale)}</b></td>
                <td className="num"><b style={{ color: totals.margin >= 0 ? '#0c6e5f' : '#c0392b' }}>{money(totals.margin)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="muted">В смете заказа нет материалов. Соберите смету (окно «Смета заказа») — закупка строится по её составу.</p>}
        <div className="muted small" style={{ marginTop: 8 }}>
          «Куплено» = округление вверх до кратности упаковки (бухты/упаковки/длины). Закупочная цена берётся из сметы по умолчанию (buy),
          затем из продажной цены; можно переопределить в таблице. Маржа = продажа − себестоимость закупки.
        </div>
      </div>
    </div>
  );
}
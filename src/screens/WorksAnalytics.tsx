import { useMemo, useState } from 'react';
import type { WorkRow } from '../sync/worksCloud';

const money = (n: number) => Math.round(n).toLocaleString('ru-RU');
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const dmy = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};
const normAddr = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();

interface Agg { count: number; income: number; expense: number; area: number; last: string }
const bump = (a: Agg, r: WorkRow) => {
  a.count += 1;
  a.income += r.income || 0;
  a.expense += r.expense || 0;
  a.area += r.area_m2 ?? 0;
  if (r.date > a.last) a.last = r.date;
};
const zero = (): Agg => ({ count: 0, income: 0, expense: 0, area: 0, last: '' });

const card: React.CSSProperties = { background: '#fff', border: '1px solid #d5dde6', borderRadius: 10, padding: '12px 14px' };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.5px', color: '#55636f', padding: '4px 8px' };
const td: React.CSSProperties = { padding: '5px 8px', fontSize: 13 };
const tdN: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

export default function WorksAnalytics({ rows, onBack }: { rows: WorkRow[]; onBack: () => void }) {
  const [seasonYear, setSeasonYear] = useState<string>('');

  const total = useMemo(() => rows.reduce((a, r) => { bump(a, r); return a; }, zero()), [rows]);
  const years = useMemo(() => Array.from(new Set(rows.map((r) => r.date.slice(0, 4)))).sort().reverse(), [rows]);

  const byYear = useMemo(() => {
    const m = new Map<string, Agg>();
    rows.forEach((r) => { const k = r.date.slice(0, 4); const a = m.get(k) ?? zero(); bump(a, r); m.set(k, a); });
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  const bySource = useMemo(() => {
    const m = new Map<string, Agg>();
    rows.forEach((r) => { const k = (r.source || '—').toLowerCase(); const a = m.get(k) ?? zero(); bump(a, r); m.set(k, a); });
    return [...m.entries()].sort((a, b) => b[1].income - a[1].income);
  }, [rows]);

  const season = useMemo(() => {
    const acc = Array.from({ length: 12 }, () => zero());
    rows.forEach((r) => {
      const y = r.date.slice(0, 4);
      if (seasonYear && y !== seasonYear) return;
      const mi = Number(r.date.slice(5, 7)) - 1;
      if (mi >= 0 && mi < 12) bump(acc[mi], r);
    });
    return acc;
  }, [rows, seasonYear]);
  const seasonMax = Math.max(1, ...season.map((s) => s.income));

  const repeats = useMemo(() => {
    const m = new Map<string, { agg: Agg; addresses: Set<string>; sources: Set<string> }>();
    rows.forEach((r) => {
      const k = normAddr(r.address);
      if (!k) return;
      const e = m.get(k) ?? { agg: zero(), addresses: new Set<string>(), sources: new Set<string>() };
      bump(e.agg, r);
      e.addresses.add(r.address);
      if (r.source) e.sources.add(r.source.toLowerCase());
      m.set(k, e);
    });
    return [...m.entries()].filter(([, v]) => v.agg.count >= 2).sort((a, b) => b[1].agg.count - a[1].agg.count || b[1].agg.income - a[1].agg.income);
  }, [rows]);

  const clients = useMemo(() => {
    const m = new Map<string, { agg: Agg; addresses: Set<string>; sources: Set<string> }>();
    rows.forEach((r) => {
      const k = (r.client || '').trim();
      if (!k) return;
      const e = m.get(k) ?? { agg: zero(), addresses: new Set<string>(), sources: new Set<string>() };
      bump(e.agg, r);
      e.addresses.add(r.address);
      if (r.source) e.sources.add(r.source.toLowerCase());
      m.set(k, e);
    });
    return [...m.entries()].sort((a, b) => b[1].agg.income - a[1].agg.income);
  }, [rows]);

  const objects = useMemo(() => {
    const m = new Map<string, { agg: Agg; client: string; sources: Set<string> }>();
    rows.forEach((r) => {
      const k = normAddr(r.address);
      if (!k) return;
      const e = m.get(k) ?? { agg: zero(), client: '', sources: new Set<string>() };
      bump(e.agg, r);
      if (r.client && !e.client) e.client = r.client;
      if (r.source) e.sources.add(r.source.toLowerCase());
      m.set(k, e);
    });
    return [...m.entries()].sort((a, b) => b[1].agg.income - a[1].agg.income);
  }, [rows]);

  const net = total.income - total.expense;

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">📊</div>
        <div>
          <h1>Аналитика и клиенты</h1>
          <p className="muted">Годы · источники · сезонность · повторные объекты · CRM-лайт</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={onBack}>← К книге работ</button>
      </header>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={card}><b style={{ fontSize: 20, color: '#c2622c' }}>{money(total.income)}</b> <span className="muted small">₽ доход</span></div>
        <div style={card}><b style={{ fontSize: 20 }}>{money(total.expense)}</b> <span className="muted small">₽ расход</span></div>
        <div style={card}><b style={{ fontSize: 20, color: net >= 0 ? '#0c6e5f' : '#c0392b' }}>{money(net)}</b> <span className="muted small">₽ чистыми</span></div>
        <div style={card}><b style={{ fontSize: 20 }}>{total.count ? money(total.income / total.count) : 0}</b> <span className="muted small">₽ средний чек</span></div>
        <div style={card}><b style={{ fontSize: 20 }}>{total.area.toFixed(0)}</b> <span className="muted small">м² всего</span></div>
        <div style={card}><b style={{ fontSize: 20 }}>{total.count}</b> <span className="muted small">записей</span></div>
      </div>

      <div className="card">
        <h2>По годам</h2>
        <table className="table">
          <thead><tr><th style={th}>Год</th><th style={th}>Заказов</th><th style={th}>Доход</th><th style={th}>Расход</th><th style={th}>Чистыми</th><th style={th}>Средний чек</th><th style={th}>м²</th></tr></thead>
          <tbody>
            {byYear.map(([y, a]) => (
              <tr key={y}>
                <td style={td}><b>{y}</b></td>
                <td style={tdN}>{a.count}</td>
                <td style={tdN}>{money(a.income)}</td>
                <td style={tdN}>{a.expense ? money(a.expense) : '—'}</td>
                <td style={tdN}>{money(a.income - a.expense)}</td>
                <td style={tdN}>{money(a.income / a.count)}</td>
                <td style={tdN}>{a.area.toFixed(0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Источники заказов</h2>
        <table className="table">
          <thead><tr><th style={th}>Источник</th><th style={th}>Заказов</th><th style={th}>Доход</th><th style={th}>Доля</th><th style={th}>Средний чек</th></tr></thead>
          <tbody>
            {bySource.map(([s, a]) => (
              <tr key={s}>
                <td style={td}><b>{s}</b></td>
                <td style={tdN}>{a.count}</td>
                <td style={tdN}>{money(a.income)}</td>
                <td style={tdN}>{total.income ? Math.round((a.income / total.income) * 100) : 0}%</td>
                <td style={tdN}>{money(a.income / a.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Сезонность (по месяцам)</h2>
          <select value={seasonYear} onChange={(e) => setSeasonYear(e.target.value)}>
            <option value="">Все годы</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {season.map((s, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ width: 34, fontSize: 12, color: '#55636f' }}>{MONTHS[i]}</span>
            <div style={{ flex: 1, background: '#f1e9db', borderRadius: 4, height: 14, overflow: 'hidden' }}>
              <div style={{ width: `${(s.income / seasonMax) * 100}%`, background: '#c2622c', height: '100%' }} />
            </div>
            <span style={{ width: 90, textAlign: 'right', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{money(s.income)}</span>
            <span style={{ width: 40, textAlign: 'right', fontSize: 11, color: '#55636f' }}>{s.count} з.</span>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Повторные объекты ({repeats.length})</h2>
        <table className="table">
          <thead><tr><th style={th}>Адрес</th><th style={th}>Заказов</th><th style={th}>Доход</th><th style={th}>Последний</th><th style={th}>Источники</th></tr></thead>
          <tbody>
            {repeats.map(([k, v]) => (
              <tr key={k}>
                <td style={td}><b>{[...v.addresses][0]}</b>{v.addresses.size > 1 ? <span className="muted small"> (+{v.addresses.size - 1})</span> : null}</td>
                <td style={tdN}>{v.agg.count}</td>
                <td style={tdN}>{money(v.agg.income)}</td>
                <td style={tdN}>{dmy(v.agg.last)}</td>
                <td style={td}>{[...v.sources].join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {repeats.length === 0 && <p className="muted">Повторных адресов пока нет.</p>}
      </div>

      <div className="card">
        <h2>Клиенты (CRM-лайт) · {clients.length}</h2>
        <table className="table">
          <thead><tr><th style={th}>Клиент / контакт</th><th style={th}>Заказов</th><th style={th}>Доход</th><th style={th}>Последний</th><th style={th}>Объекты</th></tr></thead>
          <tbody>
            {clients.map(([k, v]) => (
              <tr key={k}>
                <td style={td}><b>{k}</b></td>
                <td style={tdN}>{v.agg.count}</td>
                <td style={tdN}>{money(v.agg.income)}</td>
                <td style={tdN}>{dmy(v.agg.last)}</td>
                <td style={td}>{v.addresses.size}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {clients.length === 0 && <p className="muted">Заполняйте поле «Клиент» в записях — здесь появится база контактов с историей.</p>}
      </div>

      <div className="card">
        <h2>Объекты по доходу (топ-30)</h2>
        <table className="table">
          <thead><tr><th style={th}>Адрес</th><th style={th}>Заказов</th><th style={th}>Доход</th><th style={th}>Последний</th><th style={th}>Клиент</th></tr></thead>
          <tbody>
            {objects.slice(0, 30).map(([k, v]) => (
              <tr key={k}>
                <td style={td}><b>{normAddr(k).replace(/\b\w/g, (c) => c.toUpperCase())}</b></td>
                <td style={tdN}>{v.agg.count}</td>
                <td style={tdN}>{money(v.agg.income)}</td>
                <td style={tdN}>{dmy(v.agg.last)}</td>
                <td style={td}>{v.client || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
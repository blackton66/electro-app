import { useCallback, useEffect, useMemo, useState } from 'react';
import { worksCloud, makeWorkId, type WorkRow } from '../sync/worksCloud';
import WorksAnalytics from './WorksAnalytics';

const money = (n: number) => Math.round(n).toLocaleString('ru-RU');
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');

const dmy = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};
const toIso = (s: string): string | null => {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
};
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const emptyRow = (): WorkRow => ({
  id: makeWorkId(), date: todayIso(), date_text: '', address: '', source: '', works: '',
  area_m2: null, income: 0, expense: 0, client: '', project_id: null, note: '',
});

export default function Works({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<WorkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [year, setYear] = useState<string>('');
  const [source, setSource] = useState<string>('');
  const [edit, setEdit] = useState<WorkRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'ledger' | 'analytics'>('ledger');

  const reload = useCallback(async () => {
    setLoading(true);
    const list = await worksCloud.list();
    const op = worksCloud.getOpError();
    setErr(op);
    setRows(list);
    setLoading(false);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const years = useMemo(() => Array.from(new Set(rows.map((r) => r.date.slice(0, 4)))).sort().reverse(), [rows]);
  const sources = useMemo(() => Array.from(new Set(rows.map((r) => r.source || '—'))).sort(), [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) =>
      (!year || r.date.startsWith(year)) &&
      (!source || (r.source || '—') === source) &&
      (!needle || r.address.toLowerCase().includes(needle) || r.works.toLowerCase().includes(needle) || r.client.toLowerCase().includes(needle) || r.source.toLowerCase().includes(needle)));
  }, [rows, q, year, source]);

  const totals = useMemo(() => shown.reduce((a, r) => ({
    income: a.income + (r.income || 0),
    expense: a.expense + (r.expense || 0),
    area: a.area + (r.area_m2 ?? 0),
  }), { income: 0, expense: 0, area: 0 }), [shown]);
  const net = totals.income - totals.expense;

  const save = async () => {
    if (!edit) return;
    if (!edit.address.trim()) { alert('Укажите адрес'); return; }
    setBusy(true);
    const ok = await worksCloud.upsert([{ ...edit, address: edit.address.trim(), updated_at: new Date().toISOString() }]);
    setBusy(false);
    if (ok) { setEdit(null); await reload(); } else setErr(worksCloud.getOpError());
  };
  const remove = async (id: string) => {
    if (!confirm('Удалить запись из облака?')) return;
    setBusy(true);
    const ok = await worksCloud.remove(id);
    setBusy(false);
    if (ok) await reload(); else setErr(worksCloud.getOpError());
  };
  const seed = async () => {
    if (!confirm('Импортировать Книгу1 (313 записи) в облако? Строки получат стабильные id book-001…book-313, повторный импорт не создаст дублей.')) return;
    setBusy(true);
    try {
      const res = await fetch('/works_seed.json');
      const data = (await res.json()) as { d: string; t: string; a: string; s: string; w: string; m: number | null; i: number }[];
      const batch: WorkRow[] = data.map((x, idx) => ({
        id: 'book-' + String(idx + 1).padStart(3, '0'),
        date: x.d, date_text: x.t, address: x.a, source: x.s, works: x.w,
        area_m2: x.m, income: x.i, expense: 0, client: '', project_id: null, note: '',
      }));
      const ok = await worksCloud.upsert(batch);
      if (ok) await reload(); else setErr(worksCloud.getOpError());
    } catch (e) {
      setErr('seed: ' + (e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };
  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv([
      ['Дата', 'Адрес', 'Источник', 'Работы', 'Площадь', 'Доход', 'Расход', 'Чистыми', 'Клиент', 'Примечание'],
      ...shown.map((r) => [dmy(r.date), r.address, r.source, r.works, r.area_m2 ?? '', r.income, r.expense, r.income - r.expense, r.client, r.note]),
      ['ИТОГО', '', '', '', totals.area, totals.income, totals.expense, net, '', ''],
    ])], { type: 'text/csv;charset=utf-8' }));
    a.download = 'works.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  if (view === 'analytics') return <WorksAnalytics rows={rows} onBack={() => setView('ledger')} />;

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">📒</div>
        <div>
          <h1>Учёт работ (облако)</h1>
          <p className="muted">Единая книга работ в Supabase: web — владелец, Android — читатель</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => setView('analytics')} disabled={!rows.length}>📊 Аналитика</button>
        <button className="btn" onClick={exportCsv}>CSV</button>
        <button className="btn" onClick={() => void seed()} disabled={busy}>📥 Импорт Книги1</button>
        <button className="btn primary" onClick={() => setEdit(emptyRow())} disabled={busy}>＋ Запись</button>
        <button className="btn" onClick={onBack}>← Назад</button>
      </header>

      {!worksCloud.ready() && (
        <div className="card warn-card">
          <h2>Нет сессии Supabase</h2>
          <div className="muted small">Откройте один раз «☁️ Синхронизация» на главном экране, чтобы войти в anon-сессию, затем вернитесь сюда.</div>
        </div>
      )}
      {err && (
        <div className="card warn-card">
          <div className="warn-text" style={{ fontFamily: 'monospace', fontSize: 11 }}>{err}</div>
          <div className="actions" style={{ marginTop: 8 }}><button className="btn" onClick={() => void reload()}>Повторить</button></div>
        </div>
      )}

      <div className="card">
        <div className="row-between">
          <h2>Итоги по выборке</h2>
          <div className="muted small">
            записей: <b>{shown.length}</b> · доход <b>{money(totals.income)} ₽</b> · расход <b>{money(totals.expense)} ₽</b> ·
            чистыми <b style={{ color: net >= 0 ? '#0c6e5f' : '#c0392b' }}>{money(net)} ₽</b> · {totals.area.toFixed(1)} м² ·
            средний чек <b>{shown.length ? money(totals.income / shown.length) : 0} ₽</b>
          </div>
        </div>
        <div className="actions" style={{ marginTop: 8 }}>
          <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: адрес, работы, клиент, источник" />
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">Все годы</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Все источники</option>
            {sources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn" onClick={() => { setQ(''); setYear(''); setSource(''); }}>Сброс</button>
        </div>
      </div>

      <div className="card">
        <table className="table">
          <thead><tr><th>Дата</th><th>Адрес</th><th>Источник</th><th>Работы</th><th className="num">м²</th><th className="num">Доход</th><th className="num">Расход</th><th className="num">Чистыми</th><th>Клиент</th><th /></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="num">{dmy(r.date)}</td>
                <td><b>{r.address}</b></td>
                <td>{r.source || '—'}</td>
                <td>{r.works}</td>
                <td className="num">{r.area_m2 ?? ''}</td>
                <td className="num">{money(r.income)}</td>
                <td className="num">{r.expense ? money(r.expense) : ''}</td>
                <td className="num" style={{ color: (r.income - r.expense) >= 0 ? '#0c6e5f' : '#c0392b' }}>{money(r.income - r.expense)}</td>
                <td>{r.client || '—'}</td>
                <td className="actions">
                  <button className="btn mini" disabled={busy} onClick={() => setEdit({ ...r })}>✎</button>
                  <button className="btn mini danger" disabled={busy} onClick={() => void remove(r.id)}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p className="muted">Загрузка…</p>}
        {!loading && shown.length === 0 && <p className="muted">Записей нет. Нажмите «📥 Импорт Книги1» или «＋ Запись».</p>}
      </div>

      {edit && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,26,33,.45)', zIndex: 80, display: 'grid', placeItems: 'center', padding: 20 }} onClick={() => setEdit(null)}>
          <div className="card" style={{ maxWidth: 620, width: '100%', maxHeight: '88vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <h2>{rows.some((r) => r.id === edit.id) ? 'Правка записи' : 'Новая запись'}</h2>
            <div className="form-col" style={{ gap: 8 }}>
              <label>Дата (дд.мм.гггг)<input value={dmy(edit.date)} onChange={(e) => { const iso = toIso(e.target.value); if (iso) setEdit({ ...edit, date: iso, date_text: e.target.value }); }} /></label>
              <label>Адрес<input value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></label>
              <label>Источник<input value={edit.source} onChange={(e) => setEdit({ ...edit, source: e.target.value })} placeholder="авито / профи / рекомендации / повторно…" /></label>
              <label>Работы<textarea value={edit.works} onChange={(e) => setEdit({ ...edit, works: e.target.value })} rows={2} /></label>
              <div className="form-row">
                <label>Площадь, м²<input type="number" step="0.1" value={edit.area_m2 ?? ''} onChange={(e) => setEdit({ ...edit, area_m2: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>Доход, ₽<input type="number" value={edit.income} onChange={(e) => setEdit({ ...edit, income: Number(e.target.value) || 0 })} /></label>
                <label>Расход, ₽<input type="number" value={edit.expense} onChange={(e) => setEdit({ ...edit, expense: Number(e.target.value) || 0 })} /></label>
              </div>
              <label>Клиент / контакт<input value={edit.client} onChange={(e) => setEdit({ ...edit, client: e.target.value })} placeholder="имя, телефон — попадает в CRM-лайт" /></label>
              <label>Примечание<input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
            </div>
            <div className="actions" style={{ marginTop: 12 }}>
              <button className="btn primary" disabled={busy} onClick={() => void save()}>Сохранить</button>
              <button className="btn" onClick={() => setEdit(null)}>Отмена</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
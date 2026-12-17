import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';
import { useEstimateConfig } from '../state/estimateStore';
import { buildSitePackage } from '../state/sitePackage';
import { supabaseSync, type SyncProject } from '../sync/supabase';
import { db } from '../state/db';
import type { ProjectFile } from '../model/types';

export default function SyncSettings({ onBack }: { onBack: () => void }) {
  const projects = useAppStore((s) => s.projects);
  const importProject = useAppStore((s) => s.importProject);
  const loadList = useAppStore((s) => s.loadList);
  const cfg = useEstimateConfig((s) => s.cfg);
  const [status, setStatus] = useState<'init' | 'ready' | 'syncing' | 'error' | 'noconf'>('init');
  const [remoteProjects, setRemoteProjects] = useState<SyncProject[]>([]);
  const [purged, setPurged] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [errDetail, setErrDetail] = useState('');
  const [opDetail, setOpDetail] = useState('');

  const addLog = (msg: string) => setLog((prev) => [...prev.slice(-16), `[${new Date().toLocaleTimeString('ru-RU')}] ${msg}`]);
  const refreshPurged = () => setPurged(supabaseSync.purgedCount());

  /* Выгружаем СВЕЖУЮ копию проекта: открытая в редакторе версия (с сохранением
     dirty-правок) приоритетнее строки из IndexedDB, список — последний резерв. */
  const freshProject = async (id: string): Promise<ProjectFile | null> => {
    const st = useAppStore.getState();
    if (st.current && st.current.id === id) {
      if (st.dirty) await st.saveCurrent();
      return useAppStore.getState().current ?? (await db.projects.get(id)) ?? null;
    }
    return (await db.projects.get(id)) ?? projects.find((x) => x.id === id) ?? null;
  };

  /* Пакет electrocalc.site.v1 для Android-приложения. */
  const siteOf = (p: unknown): string | null => {
    try {
      return JSON.stringify(buildSitePackage(p as ProjectFile, cfg));
    } catch (e) {
      addLog('✗ Пакет site.v1 не собран: ' + (e instanceof Error ? e.message : String(e)));
      return null;
    }
  };

  const siteMeta = (p: ProjectFile): string => {
    try {
      const pkg = buildSitePackage(p, cfg);
      return `потолок ${pkg.settings.ceilingMm} мм · строк сметы ${pkg.estimate.lines.length} · итого ${pkg.estimate.totals.total} ₽ · линий ${pkg.plan.circuits.length}`;
    } catch {
      return 'пакет не собран';
    }
  };

  useEffect(() => { void init(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const init = async () => {
    if (!supabaseSync.configured()) {
      setStatus('noconf');
      addLog('✗ Не заданы VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY в файле .env в корне проекта');
      return;
    }
    setStatus('init');
    setErrDetail('');
    setOpDetail('');
    addLog('Инициализация синхронизации...');
    const ok = await supabaseSync.init();
    if (ok) {
      setStatus('ready');
      addLog('✓ Подключено к Supabase');
      await loadRemote();
    } else {
      const detail = supabaseSync.getLastError();
      setStatus('error');
      setErrDetail(detail);
      addLog('✗ Ошибка подключения. Диагностика: ' + (detail || 'нет деталей'));
    }
  };

  const loadRemote = async () => {
    const list = await supabaseSync.listProjects();
    setRemoteProjects(list);
    refreshPurged();
    const op = supabaseSync.getOpError();
    if (op) { setOpDetail(op); addLog('✗ Чтение списка: ' + op); }
    else addLog(`Список из облака: ${list.length} записей`);
  };

  const failNote = (op: string) => {
    setOpDetail(op);
    addLog('✗ ' + op);
  };

  const uploadOne = async (id: string) => {
    const p = await freshProject(id);
    if (!p) return;
    setStatus('syncing');
    const ok = await supabaseSync.uploadProject(p, siteOf(p));
    if (ok) addLog(`✓ Загружен «${p.name}» · ${siteMeta(p)}`);
    else failNote(`Загрузка «${p.name}»: ${supabaseSync.getOpError()}`);
    await loadRemote();
    setStatus('ready');
  };

  const uploadAll = async () => {
    setStatus('syncing');
    addLog(`Загрузка всех локальных (${projects.length})...`);
    let ok = 0;
    for (const row of projects) {
      if (supabaseSync.isPurged(row.id)) { addLog(`↷ «${row.name}» пропущен (стёрт из облака)`); continue; }
      const p = await freshProject(row.id);
      if (!p) continue;
      if (await supabaseSync.uploadProject(p, siteOf(p))) { ok++; addLog(`✓ «${p.name}» · ${siteMeta(p)}`); }
      else { failNote(`Загрузка «${p.name}»: ${supabaseSync.getOpError()}`); break; }
    }
    if (ok) addLog(`✓ Загружено ${ok}/${projects.length} (с пакетами site.v1)`);
    await loadRemote();
    setStatus('ready');
  };

  const downloadOne = async (id: string) => {
    setStatus('syncing');
    const p = await supabaseSync.downloadProject(id);
    if (p) {
      await importProject(p as never);
      await loadList();
      addLog('✓ Импортирован проект из облака');
    } else failNote('Скачивание: ' + supabaseSync.getOpError());
    setStatus('ready');
  };

  const syncAll = async () => {
    setStatus('syncing');
    addLog('Полная синхронизация...');
    const fresh: ProjectFile[] = [];
    for (const row of projects) {
      const p = await freshProject(row.id);
      if (p) fresh.push(p);
    }
    const res = await supabaseSync.syncAll(fresh, siteOf);
    for (const p of res.downloaded) await importProject(p as never);
    if (res.downloaded.length) await loadList();
    addLog(`✓ В облако: ${res.uploaded} · скачано новых: ${res.downloaded.length} · ошибок: ${res.errors}`);
    const op = supabaseSync.getOpError();
    if (op) failNote('Последняя ошибка операции: ' + op);
    await loadRemote();
    setStatus('ready');
  };

  /* Мягкое удаление: пометка deleted=true. */
  const markDeleted = async (id: string) => {
    if (!confirm('Пометить проект удалённым в облаке? Строка останется, её можно стереть навсегда позже. Локальная копия не пострадает.')) return;
    setStatus('syncing');
    const ok = await supabaseSync.deleteProject(id);
    if (ok) addLog('✓ Помечен удалённым в облаке');
    else failNote('Пометка удаления: ' + supabaseSync.getOpError());
    await loadRemote();
    setStatus('ready');
  };

  /* ПОЛНОЕ удаление строки из облака. */
  const purgeOne = async (id: string) => {
    if (!confirm(`Стереть проект ${id.slice(0, 8)}… из облака НАВСЕГДА? Строка (data+site) будет удалена безвозвратно. Локальная копия останется, но синхронизация больше не будет её выгружать.`)) return;
    setStatus('syncing');
    const ok = await supabaseSync.purgeProject(id);
    if (ok) addLog('✖ Строка стёрта из облака навсегда');
    else failNote('Стирание: ' + supabaseSync.getOpError());
    await loadRemote();
    setStatus('ready');
  };

  /* Массовое стирание помеченных удалёнными. */
  const purgeDeleted = async () => {
    const n = remoteProjects.filter((p) => p.deleted).length;
    if (!n) { addLog('Нет помеченных удалёнными — стирать нечего'); return; }
    if (!confirm(`Стереть НАВСЕГДА все помеченные удалёнными (${n} шт.)? Действие безвозвратно.`)) return;
    setStatus('syncing');
    const count = await supabaseSync.purgeDeleted();
    if (count >= 0) addLog(`✖ Стёрто навсегда: ${count}`);
    else failNote('Массовое стирание: ' + supabaseSync.getOpError());
    await loadRemote();
    setStatus('ready');
  };

  const clearPurged = () => {
    if (!confirm('Сбросить список стёртых? Синхронизация снова сможет выгружать эти локальные проекты в облако.')) return;
    supabaseSync.clearPurged();
    refreshPurged();
    addLog('↺ Список стёртых сброшен');
  };

  const statusLabel =
    status === 'init' ? 'Инициализация...' :
    status === 'ready' ? '✓ Подключено' :
    status === 'syncing' ? '⏳ Синхронизация...' :
    status === 'noconf' ? '✗ Не настроен .env' : '✗ Ошибка подключения';

  const opHint = opDetail.startsWith('delete HTTP')
    ? 'Нет прав/политики на DELETE. Выполните в SQL Editor: grant delete on table public.projects to authenticated; create policy projects_delete on public.projects for delete to authenticated using (true);'
    : opDetail.includes('row-level security') || opDetail.includes('USING expression')
      ? 'RLS: строки принадлежат другой анонимной сессии, а политики пускают только владельца. Пересоздайте политики projects (select/insert/update/delete using/with check true) — SQL из инструкции.'
      : opDetail.includes('42501') || opDetail.includes('permission denied for table')
        ? 'Нет табличных прав GRANT. Выполните: grant usage on schema public to anon, authenticated, service_role; grant select, insert, update, delete on table public.projects to authenticated;'
        : opDetail.includes('does not exist') || opDetail.includes('42P01')
          ? 'Таблица projects не создана: выполните SQL создания таблицы.'
          : opDetail.includes('site') && opDetail.includes('42703')
            ? 'Нет колонки site: alter table public.projects add column if not exists site text;'
            : opDetail.includes('22P02') || opDetail.includes('invalid input syntax')
              ? 'Колонка id типа UUID, а id проекта другого формата: ALTER TABLE projects ALTER COLUMN id TYPE text;'
              : opDetail.includes('401')
                ? 'Неверный anon key или ключ от другого проекта: сверьте .env с Settings → API.'
                : '';

  const deletedCount = remoteProjects.filter((p) => p.deleted).length;

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">☁️</div>
        <div>
          <h1>Синхронизация через Supabase</h1>
          <p className="muted">Облачное хранение и обмен проектами между компьютером, браузером и Android-приложением</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={onBack}>← Назад</button>
      </header>

      {status === 'noconf' && (
        <div className="card warn-card">
          <h2>Не найдены ключи Supabase</h2>
          <ul className="warn-text">
            <li>Создайте файл .env в корне проекта (рядом с package.json).</li>
            <li>VITE_SUPABASE_URL=https://oaxznrwyvboyeuguwhla.supabase.co (ref сверен с дашбордом).</li>
            <li>VITE_SUPABASE_ANON_KEY=ключ из Settings → API → anon public / publishable.</li>
            <li>Выполните SQL создания таблицы projects и включите Anonymous sign-in.</li>
            <li>Перезапустите npm run dev — переменные читаются при старте.</li>
          </ul>
        </div>
      )}

      {status === 'error' && errDetail && (
        <div className="card warn-card">
          <h2>Диагностика подключения</h2>
          <div className="warn-text" style={{ fontFamily: 'monospace', fontSize: 11, whiteSpace: 'pre-wrap' }}>{errDetail}</div>
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn" onClick={() => void init()}>Повторить подключение</button>
          </div>
        </div>
      )}

      {opDetail && (
        <div className="card warn-card">
          <h2>Ошибка операции с таблицей projects</h2>
          <div className="warn-text" style={{ fontFamily: 'monospace', fontSize: 11, whiteSpace: 'pre-wrap' }}>{opDetail}</div>
          {opHint && <div className="muted small" style={{ marginTop: 6 }}>→ {opHint}</div>}
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn" onClick={() => { setOpDetail(''); void uploadAll(); }}>Повторить загрузку</button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="row-between">
          <h2>Статус: {statusLabel}</h2>
          <div className="actions">
            <button className="btn primary" onClick={() => void syncAll()} disabled={status !== 'ready'}>🔄 Полная синхронизация</button>
            <button className="btn" onClick={() => void uploadAll()} disabled={status !== 'ready'}>⬆️ Загрузить все в облако</button>
            <button className="btn" onClick={() => void loadRemote()} disabled={status !== 'ready'}>Обновить список</button>
          </div>
        </div>
        <div className="muted small" style={{ marginTop: 8 }}>
          Локальных проектов: {projects.length} · в облаке (без удалённых): {remoteProjects.filter((p) => !p.deleted).length} · помечено удалёнными: {deletedCount}.
          Конфликты решаются по дате обновления. Вместе с проектом в облако уходит пакет site.v1 (колонка site).
          Перед выгрузкой несохранённые правки открытого проекта сохраняются автоматически.
        </div>
        {purged > 0 && (
          <div className="muted small" style={{ marginTop: 6 }}>
            Стёрто из облака и скрыто из синхронизации: <b>{purged}</b>.{' '}
            <button className="btn mini" onClick={clearPurged}>Сбросить список стёртых</button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Локальные проекты → облако</h2>
        <table className="table">
          <thead><tr><th>Название</th><th>Адрес</th><th>Обновлён</th><th>В облаке</th><th /></tr></thead>
          <tbody>
            {projects.map((p) => {
              const rem = remoteProjects.find((r) => r.id === p.id);
              return (
                <tr key={p.id}>
                  <td><b>{p.name}</b></td>
                  <td>{p.address || '—'}</td>
                  <td className="num">{new Date(p.updatedAt).toLocaleString('ru-RU')}</td>
                  <td>{supabaseSync.isPurged(p.id) ? '✖ стёрт из облака' : rem ? (rem.deleted ? '🗑 помечен удалённым' : `✓ ${new Date(rem.updated_at).toLocaleString('ru-RU')}`) : '—'}</td>
                  <td><button className="btn mini" disabled={status !== 'ready'} onClick={() => void uploadOne(p.id)}>⬆️ Загрузить</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {projects.length === 0 && <p className="muted">Локальных проектов пока нет.</p>}
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Проекты в облаке</h2>
          <div className="actions">
            <button className="btn danger" disabled={status !== 'ready' || deletedCount === 0} onClick={() => void purgeDeleted()}>
              🧹 Стереть помеченные удалёнными ({deletedCount})
            </button>
          </div>
        </div>
        <table className="table">
          <thead><tr><th>ID</th><th>Обновлён</th><th>Статус</th><th /></tr></thead>
          <tbody>
            {remoteProjects.map((p) => {
              const local = projects.find((l) => l.id === p.id);
              return (
                <tr key={p.id}>
                  <td className="small">{local ? <b>{local.name}</b> : null} {p.id.slice(0, 8)}…</td>
                  <td className="num">{new Date(p.updated_at).toLocaleString('ru-RU')}</td>
                  <td>{p.deleted ? '🗑 помечен удалённым' : local ? '✓ есть локально' : '🆕 новый для этого устройства'}</td>
                  <td className="actions">
                    {!local && !p.deleted && <button className="btn mini primary" disabled={status !== 'ready'} onClick={() => void downloadOne(p.id)}>⬇️ Скачать</button>}
                    {!p.deleted && <button className="btn mini" disabled={status !== 'ready'} onClick={() => void markDeleted(p.id)}>🗑 Пометить</button>}
                    <button className="btn mini danger" disabled={status !== 'ready'} onClick={() => void purgeOne(p.id)}>✖ Стереть</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {remoteProjects.length === 0 && <p className="muted">В облаке пока пусто — нажмите «Загрузить все в облако».</p>}
        <div className="muted small" style={{ marginTop: 8 }}>
          «🗑 Пометить» — мягкое удаление (строка остаётся, скрыта из синхронизации). «✖ Стереть» — полное безвозвратное удаление строки из облака;
          локальная копия не трогается, но повторная выгрузка блокируется, пока не сбросите список стёртых или не загрузите проект явно.
        </div>
      </div>

      <div className="card">
        <h2>Журнал операций</h2>
        <div style={{ fontFamily: 'monospace', fontSize: 11, background: '#f7f4ec', padding: 10, borderRadius: 6, maxHeight: 220, overflow: 'auto' }}>
          {log.length === 0 ? <span className="muted">Операции ещё не выполнялись</span> : log.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      </div>
    </div>
  );
}
import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';
import { supabaseSync, type SyncProject } from '../sync/supabase';

export default function SyncSettings({ onBack }: { onBack: () => void }) {
  const projects = useAppStore((s) => s.projects);
  const importProject = useAppStore((s) => s.importProject);
  const loadList = useAppStore((s) => s.loadList);
  const [status, setStatus] = useState<'init' | 'ready' | 'syncing' | 'error' | 'noconf'>('init');
  const [remoteProjects, setRemoteProjects] = useState<SyncProject[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [errDetail, setErrDetail] = useState('');
  const [opDetail, setOpDetail] = useState('');

  const addLog = (msg: string) => setLog((prev) => [...prev.slice(-16), `[${new Date().toLocaleTimeString('ru-RU')}] ${msg}`]);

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
    const op = supabaseSync.getOpError();
    if (op) { setOpDetail(op); addLog('✗ Чтение списка: ' + op); }
    else addLog(`Список из облака: ${list.length} записей`);
  };

  const failNote = (op: string) => {
    setOpDetail(op);
    addLog('✗ ' + op);
  };

  const uploadOne = async (id: string) => {
    const p = projects.find((x) => x.id === id);
    if (!p) return;
    setStatus('syncing');
    const ok = await supabaseSync.uploadProject(p);
    if (ok) addLog(`✓ Загружен «${p.name}»`);
    else failNote(`Загрузка «${p.name}»: ${supabaseSync.getOpError()}`);
    await loadRemote();
    setStatus('ready');
  };

  const uploadAll = async () => {
    setStatus('syncing');
    addLog(`Загрузка всех локальных (${projects.length})...`);
    let ok = 0;
    for (const p of projects) {
      if (await supabaseSync.uploadProject(p)) ok++;
      else { failNote(`Загрузка «${p.name}»: ${supabaseSync.getOpError()}`); break; }
    }
    if (ok) addLog(`✓ Загружено ${ok}/${projects.length}`);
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
    const res = await supabaseSync.syncAll(projects);
    for (const p of res.downloaded) await importProject(p as never);
    if (res.downloaded.length) await loadList();
    addLog(`✓ В облако: ${res.uploaded} · скачано новых: ${res.downloaded.length} · ошибок: ${res.errors}`);
    const op = supabaseSync.getOpError();
    if (op) failNote('Последняя ошибка операции: ' + op);
    await loadRemote();
    setStatus('ready');
  };

  const deleteRemote = async (id: string) => {
    if (!confirm('Пометить проект удалённым в облаке? Локальная копия не пострадает.')) return;
    setStatus('syncing');
    const ok = await supabaseSync.deleteProject(id);
    if (ok) addLog('✓ Помечен удалённым в облаке');
    else failNote('Удаление: ' + supabaseSync.getOpError());
    await loadRemote();
    setStatus('ready');
  };

  const statusLabel =
    status === 'init' ? 'Инициализация...' :
    status === 'ready' ? '✓ Подключено' :
    status === 'syncing' ? '⏳ Синхронизация...' :
    status === 'noconf' ? '✗ Не настроен .env' : '✗ Ошибка подключения';

  /* Подсказки по кодам ошибок PostgREST/RLS. */
  const opHint = opDetail.includes('does not exist') || opDetail.includes('42P01')
    ? 'Таблица projects не создана: выполните SQL из инструкции в Supabase → SQL Editor.'
    : opDetail.includes('row-level') || opDetail.includes('42501') || opDetail.startsWith('upsert HTTP 403') || opDetail.startsWith('select HTTP 403')
      ? 'RLS запрещает операцию: проверьте политики (SELECT/INSERT/UPDATE/DELETE USING auth.uid() = user_id).'
      : opDetail.includes('22P02') || opDetail.includes('invalid input syntax')
        ? 'Колонка id имеет тип UUID, а id проекта другого формата: выполните ALTER TABLE projects ALTER COLUMN id TYPE text;'
        : opDetail.includes('401') || opDetail.includes('402')
          ? 'Неверный anon key или ключ от другого проекта: сверьте .env с Settings → API.'
          : '';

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
            <li>VITE_SUPABASE_URL=https://oaxznrnwyvboyeuguwhla.supabase.co (ваш проект, сверьте в дашборде).</li>
            <li>VITE_SUPABASE_ANON_KEY=ключ из Settings → API → anon public.</li>
            <li>Выполните SQL создания таблицы projects и включите Anonymous sign-in (у вас уже включён).</li>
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
          Локальных проектов: {projects.length} · в облаке (без удалённых): {remoteProjects.filter((p) => !p.deleted).length}.
          Конфликты решаются по дате обновления: более свежая версия перезаписывает старую.
        </div>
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
                  <td>{rem ? (rem.deleted ? '🗑 помечен удалённым' : `✓ ${new Date(rem.updated_at).toLocaleString('ru-RU')}`) : '—'}</td>
                  <td><button className="btn mini" disabled={status !== 'ready'} onClick={() => void uploadOne(p.id)}>⬆️ Загрузить</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {projects.length === 0 && <p className="muted">Локальных проектов пока нет.</p>}
      </div>

      <div className="card">
        <h2>Проекты в облаке</h2>
        <table className="table">
          <thead><tr><th>ID</th><th>Обновлён</th><th>Статус</th><th /></tr></thead>
          <tbody>
            {remoteProjects.map((p) => {
              const local = projects.find((l) => l.id === p.id);
              return (
                <tr key={p.id}>
                  <td className="small">{p.id.slice(0, 8)}…</td>
                  <td className="num">{new Date(p.updated_at).toLocaleString('ru-RU')}</td>
                  <td>{local ? '✓ есть локально' : p.deleted ? '🗑 удалён' : '🆕 новый для этого устройства'}</td>
                  <td className="actions">
                    {!local && !p.deleted && <button className="btn mini primary" disabled={status !== 'ready'} onClick={() => void downloadOne(p.id)}>⬇️ Скачать</button>}
                    {!p.deleted && <button className="btn mini danger" disabled={status !== 'ready'} onClick={() => void deleteRemote(p.id)}>🗑 Удалить</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {remoteProjects.length === 0 && <p className="muted">В облаке пока пусто — нажмите «Загрузить все в облако».</p>}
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
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectFile } from '../model/types';
import { useAppStore } from '../state/store';
import { BUILD } from '../model/constants';
import { useEstimateConfig } from '../state/estimateStore';
import { useProjectDefaults } from '../state/projectDefaults';
import type { LenUnit } from '../state/units';
import { useTelegram } from '../state/telegram';
import { backupFileName, exportBackup, importBackup } from '../state/backup';
import { templatesDb, type ProjectTemplate } from '../state/templatesDb';
import { db } from '../state/db';
import { setupPwa } from '../state/pwa';
import EstimateSettings from './EstimateSettings';
import SyncSettings from './SyncSettings';
import Snapshots from '../ui/Snapshots';
import PurchaseList from './PurchaseList';
import Works from './Works';
import Documents from './Documents';
import TraceWalls from './TraceWalls';

const nb: React.CSSProperties = { whiteSpace: 'nowrap' };
const rowActions: React.CSSProperties = { display: 'flex', flexWrap: 'nowrap', gap: 6, alignItems: 'center' };

export default function ProjectsList() {
  const projects = useAppStore((s) => s.projects);
  const createProject = useAppStore((s) => s.createProject);
  const openProject = useAppStore((s) => s.openProject);
  const deleteProject = useAppStore((s) => s.deleteProject);
  const restoreDeleted = useAppStore((s) => s.restoreDeleted);
  const lastDeleted = useAppStore((s) => s.lastDeleted);
  const importProject = useAppStore((s) => s.importProject);
  const loadList = useAppStore((s) => s.loadList);
  const saveCurrent = useAppStore((s) => s.saveCurrent);
  const cfg = useEstimateConfig((s) => s.cfg);
  const def = useProjectDefaults((s) => s.def);
  const patchDef = useProjectDefaults((s) => s.patch);
  const resetDef = useProjectDefaults((s) => s.reset);
  const recipients = useTelegram((s) => s.recipients);
  const [settings, setSettings] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [worksOpen, setWorksOpen] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [snapFor, setSnapFor] = useState<string | null>(null);
  const [purchaseFor, setPurchaseFor] = useState<string | null>(null);
  const [docsFor, setDocsFor] = useState<string | null>(null);
  const [tplId, setTplId] = useState<string>('');
  const [tplOpen, setTplOpen] = useState(false);
  const [tplList, setTplList] = useState<ProjectTemplate[]>([]);
  const [name, setName] = useState('');
  const [addr, setAddr] = useState('');
  const [type, setType] = useState('Квартира');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'updated' | 'name' | 'size'>('updated');
  const [filter, setFilter] = useState('Все');
  const [busy, setBusy] = useState('');
  const [showDefaults, setShowDefaults] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const tplFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setupPwa();
    const onHide = () => { if (document.visibilityState === 'hidden' && useAppStore.getState().dirty) void saveCurrent(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onHide);
    };
  }, [saveCurrent]);

  const refreshTpl = async () => setTplList(await templatesDb.templates.orderBy('createdAt').reverse().toArray());
  const openTpl = () => { void refreshTpl(); setTplOpen(true); };
   // Шаблоны доступны в селекте «Новый проект» сразу, без открытия модалки.
  useEffect(() => { void refreshTpl(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const types = useMemo(() => ['Все', ...Array.from(new Set(projects.map((p) => p.objectType || 'Другое')))], [projects]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = projects.filter((p) => (filter === 'Все' || (p.objectType || 'Другое') === filter) &&
      (!needle || p.name.toLowerCase().includes(needle) || (p.address ?? '').toLowerCase().includes(needle)));
    return [...list].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ru')
      : sort === 'size' ? (b.data.points.length + b.data.walls.length) - (a.data.points.length + a.data.walls.length)
      : b.updatedAt - a.updatedAt);
  }, [projects, q, sort, filter]);

  if (settings) return <EstimateSettings onBack={() => setSettings(false)} />;
  if (syncOpen) return <SyncSettings onBack={() => setSyncOpen(false)} />;
  if (worksOpen) return <Works onBack={() => setWorksOpen(false)} />;
  if (traceOpen) return <TraceWalls onBack={() => setTraceOpen(false)} />;
  if (purchaseFor) return <PurchaseList projectId={purchaseFor} onBack={() => setPurchaseFor(null)} />;
  if (docsFor) return <Documents projectId={docsFor} onBack={() => setDocsFor(null)} />;

  const download = (p: ProjectFile) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }));
    a.download = `${p.name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  const create = async () => {
    if (!name.trim()) { alert('Укажите название'); return; }
    const id = await createProject(name.trim(), addr.trim(), type);
    const tpl = tplList.find((t) => String(t.id) === tplId);
    if (tpl) {
      const p = await db.projects.get(id);
      if (p) {
        await db.projects.put({
          ...p,
          data: {
            ...p.data,
            walls: tpl.walls.map((w) => ({ ...w })),
            openings: tpl.openings.map((o) => ({ ...o })),
            rooms: tpl.rooms.map((r) => ({ ...r })),
            settings: { ...tpl.settings },
          },
        });
        await loadList();
      }
    }
    await openProject(id);
    setName(''); setAddr('');
  };
  const saveAsTemplate = async (p: ProjectFile) => {
    const nm = prompt('Название шаблона из проекта «' + p.name + '»:', p.name + ' (шаблон)');
    if (!nm) return;
    await templatesDb.templates.add({
      name: nm.trim(), createdAt: Date.now(),
      walls: p.data.walls.map((w) => ({ ...w })),
      openings: p.data.openings.map((o) => ({ ...o })),
      rooms: p.data.rooms.map((r) => ({ ...r })),
      settings: { ...p.data.settings },
    });
    alert('Шаблон сохранён: ' + nm.trim());
    if (tplOpen) void refreshTpl();
  };
  const exportTpl = (t: ProjectTemplate) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' }));
    a.download = `template-${t.name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  const importTpl = async (f: File | null) => {
    if (!f) return;
    try {
      const t = JSON.parse(await f.text()) as ProjectTemplate;
      if (!t.name || !Array.isArray(t.walls)) throw new Error('bad');
      await templatesDb.templates.add({ name: t.name, createdAt: Date.now(), walls: t.walls, openings: t.openings ?? [], rooms: t.rooms ?? [], settings: t.settings });
      void refreshTpl();
    } catch {
      alert('Файл не читается как шаблон ElectroCalc');
    }
    if (tplFileRef.current) tplFileRef.current.value = '';
  };
  const doBackup = async () => {
    setBusy('Готовлю бэкап…');
    try {
      const text = await exportBackup();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = backupFileName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      setBusy('Бэкап сохранён: ' + a.download);
    } catch (e) {
      setBusy('');
      alert('Не удалось создать бэкап: ' + (e instanceof Error ? e.message : String(e)));
      return;
    }
    setBusy('');
  };
  const doRestore = async (f: File | null) => {
    if (!f) return;
    setBusy('Восстанавливаю…');
    try {
      const r = await importBackup(await f.text());
      await loadList();
      alert(`Восстановлено проектов: ${r.projects}. Страница перезагрузится, чтобы применить настройки.`);
      window.location.reload();
    } catch (e) {
      alert('Файл не читается как бэкап ElectroCalc: ' + (e instanceof Error ? e.message : String(e)));
    }
    setBusy('');
    if (backupRef.current) backupRef.current.value = '';
  };

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">⚡</div>
        <div>
          <h1>ElectroCalc</h1>
          <p className="muted">План помещений · стены и проёмы · автотрассы кабелей · щит, смета и отправка заказчику</p>
        </div>
        <div className="spacer" />
        <button className="btn" style={nb} onClick={() => setTraceOpen(true)}>🖼 Распознать стены</button>
        <button className="btn" style={nb} onClick={() => setWorksOpen(true)}>📒 Учёт работ</button>
        <button className="btn" style={nb} onClick={() => setSyncOpen(true)}>☁️ Синхронизация</button>
        <button className="btn primary" style={nb} onClick={() => setSettings(true)}>Смета по умолчанию</button>
      </header>

      <div className="card">
        <div className="row-between">
          <h2>Общие настройки сметы</h2>
          <div className="actions">
            <button className="btn" style={nb} onClick={() => void doBackup()} disabled={!!busy}>📦 Полный бэкап</button>
            <label className="btn" style={{ ...nb, cursor: 'pointer' }}>Восстановить из бэкапа<input ref={backupRef} type="file" accept=".json" style={{ display: 'none' }} onChange={(e) => void doRestore(e.target.files?.[0] ?? null)} /></label>
          </div>
        </div>
        <div className="muted small">
          Заданы цены: {Object.keys(cfg.prices).length} материалов и {Object.keys(cfg.workPrices).length} работ · общих строк: {cfg.custom.length} ·
          избранных: {cfg.favorites.length} · наценка {cfg.markupPercent}% · работы ×{cfg.laborK.toFixed(2)} · НДС {cfg.vatPercent}% · получателей Telegram: {recipients.length}.
        </div>
        <div className="muted small" style={{ marginTop: 6 }}>
          Данные проектов — локально (IndexedDB) + облако Supabase. Книга работ — в облаке (📒): web владеет, Android читает.
          Правки сохраняются автоматически; история версий — 📸; закупка/маржа — 🛒; документы/альбом PDF — «Док.»; шаблоны и распознавание стен — 🖼/📋.
          {busy ? <b> {busy}</b> : null}
        </div>
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Новый проект</h2>
          <div className="actions">
            <button className="btn" style={nb} onClick={openTpl}>📐 Шаблоны ({tplList.length})</button>
            <button className="btn" style={nb} onClick={() => setShowDefaults((v) => !v)}>{showDefaults ? 'Скрыть defaults' : '⚙️ Defaults нового проекта'}</button>
          </div>
        </div>
        <div className="form-row">
          <label>Название<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Квартира на Монтажной" /></label>
          <label>Адрес<input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="ул. Монтажная, 12" /></label>
          <label>Тип объекта
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {['Квартира', 'Коттедж', 'Офис', 'Магазин', 'Другое'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Шаблон
            <select value={tplId} onChange={(e) => setTplId(e.target.value)}>
              <option value="">— пустой проект —</option>
              {tplList.map((t) => <option key={t.id} value={String(t.id)}>{t.name} · стен {t.walls.length}</option>)}
            </select>
          </label>
          <button className="btn primary" style={nb} onClick={() => void create()}>Создать и открыть</button>
        </div>
        {showDefaults && (
          <div style={{ marginTop: 12, borderTop: '1px solid #e6dfd2', paddingTop: 12 }}>
            <div className="muted small" style={{ marginBottom: 8 }}>
              Значения по умолчанию для новых проектов и единиц отображения длин в документах/распознавании.
              Текущие проекты и чертёжный холст (мм/см) не меняются.
            </div>
            <div className="form-row">
              <label>Потолок, мм<input type="number" min={2000} value={def.ceilingMm} onChange={(e) => patchDef({ ceilingMm: Number(e.target.value) || 2700 })} /></label>
              <label>Отступ от стены, мм<input type="number" min={50} max={600} value={def.wallOffsetMm} onChange={(e) => patchDef({ wallOffsetMm: Number(e.target.value) || 200 })} /></label>
              <label>Напряжение, В<input type="number" min={100} value={def.voltage} onChange={(e) => patchDef({ voltage: Number(e.target.value) || 230 })} /></label>
              <label>Запас, %<input type="number" min={0} value={def.reservePercent} onChange={(e) => patchDef({ reservePercent: Number(e.target.value) || 0 })} /></label>
              <label>Единицы длин
                <select value={def.displayUnit} onChange={(e) => patchDef({ displayUnit: e.target.value as LenUnit })}>
                  <option value="mm">мм</option>
                  <option value="cm">см</option>
                  <option value="m">м</option>
                </select>
              </label>
            </div>
            <div className="form-row" style={{ marginTop: 8 }}>
              <label>Режим трасс
                <select value={def.routeMode} onChange={(e) => patchDef({ routeMode: e.target.value as 'boxes' | 'direct' | 'manual' })}>
                  <option value="boxes">через коробки</option>
                  <option value="direct">напрямую</option>
                  <option value="manual">вручную</option>
                </select>
              </label>
              <label>Толщина новой стены, мм<input type="number" min={40} value={def.newWallThicknessMm} onChange={(e) => patchDef({ newWallThicknessMm: Number(e.target.value) || 100 })} /></label>
              <label>Тип новой стены
                <select value={def.newWallType} onChange={(e) => patchDef({ newWallType: e.target.value as 'partition' | 'bearing' })}>
                  <option value="partition">перегородка</option>
                  <option value="bearing">несущая</option>
                </select>
              </label>
              <label>Мин. площадь зоны, м²<input type="number" min={0.3} max={20} step={0.1} value={def.minRoomAreaM2} onChange={(e) => patchDef({ minRoomAreaM2: Number(e.target.value) || 1.5 })} /></label>
              <button className="btn" style={nb} onClick={() => { if (confirm('Сбросить defaults к заводским?')) resetDef(); }}>Сбросить</button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="row-between list-toolbar">
          <h2>Проекты ({shown.length}{shown.length !== projects.length ? ` из ${projects.length}` : ''})</h2>
          <div className="actions">
            <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по названию и адресу" />
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>{types.map((t) => <option key={t}>{t}</option>)}</select>
            <select value={sort} onChange={(e) => setSort(e.target.value as 'updated' | 'name' | 'size')}>
              <option value="updated">Сначала изменённые</option>
              <option value="name">По названию</option>
              <option value="size">По объёму плана</option>
            </select>
            <input ref={fileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              try { const p = JSON.parse(await f.text()) as ProjectFile; await importProject(p); await openProject(p.id); }
              catch { alert('Файл не читается: ожидался JSON проекта ElectroCalc'); }
              e.target.value = '';
            }} />
            <button className="btn" style={nb} onClick={() => fileRef.current?.click()}>Импорт JSON</button>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Название</th><th>Тип</th><th>Стены / точки / линии</th><th>Трассы</th><th>Смета</th><th>Изменён</th><th /></tr></thead>
            <tbody>
              {shown.map((p) => {
                const local = p.data.estimate;
                const overrides = (Object.keys(local?.prices ?? {}).length + Object.keys(local?.workPrices ?? {}).length +
                  Object.keys(local?.buy ?? {}).length + Object.keys(local?.workBuy ?? {}).length + (local?.custom?.length ?? 0) + (local?.hidden?.length ?? 0));
                return (
                  <tr key={p.id}>
                    <td><b>{p.name}</b>{p.address ? <div className="muted small">{p.address}</div> : null}</td>
                    <td>{p.objectType}</td>
                    <td className="num">{p.data.walls.length} / {p.data.points.length} / {p.data.circuits.length}</td>
                    <td>{p.data.routing ? <span className="tag ok">{p.data.routing.segments.length} участков</span> : <span className="tag">не рассчитаны</span>}</td>
                    <td>{overrides ? <span className="tag">{overrides} правок</span> : <span className="muted small">общая</span>}</td>
                    <td className="num">{new Date(p.updatedAt).toLocaleString('ru-RU')}</td>
                    <td>
                      <div style={rowActions}>
                        <button className="btn primary" style={nb} onClick={() => void openProject(p.id)}>Открыть</button>
                        <button className="btn" style={nb} title="Документы: альбом PDF, смета, КП, акт" onClick={() => setDocsFor(p.id)}>Док.</button>
                        <button className="btn" style={nb} title="Экспорт JSON проекта" onClick={() => download(p)}>Экспорт</button>
                        <button className="btn" style={nb} title="Сохранить стены/зоны/параметры как шаблон" onClick={() => void saveAsTemplate(p)}>📋</button>
                        <button className="btn" style={nb} title="Лист закупки и маржа" onClick={() => setPurchaseFor(p.id)}>🛒</button>
                        <button className="btn" style={nb} title="История версий (снимки)" onClick={() => setSnapFor(p.id)}>📸</button>
                        <button className="btn danger" style={nb} title="Удалить проект (можно вернуть)" onClick={() => { if (confirm(`Удалить "${p.name}"? Действие можно отменить.`)) void deleteProject(p.id); }}>🗑</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && <p className="muted">{projects.length === 0 ? 'Пока пусто. Создайте проект или импортируйте файл.' : 'Ничего не найдено — измените поиск или фильтр.'}</p>}
      </div>
      <div className="muted small" style={{ textAlign: 'center', paddingBottom: 24 }}>сборка {BUILD} · проекты локально+облако · книга работ в облаке</div>
      {lastDeleted && (
        <div className="toast">
          <span>Проект «{lastDeleted.name}» удалён.</span>
          <button className="btn mini" style={nb} onClick={() => void restoreDeleted()}>Вернуть</button>
        </div>
      )}
      {snapFor && <Snapshots projectId={snapFor} onClose={() => setSnapFor(null)} />}

      {tplOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,26,33,.45)', zIndex: 80, display: 'grid', placeItems: 'center', padding: 20 }} onClick={() => setTplOpen(false)}>
          <div className="card" style={{ maxWidth: 780, width: '100%', maxHeight: '86vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h2>Шаблоны проектов</h2>
              <button className="btn" style={nb} onClick={() => setTplOpen(false)}>Закрыть ✕</button>
            </div>
            <div className="muted small" style={{ marginBottom: 10 }}>
              Шаблон = стены + проёмы + зоны + параметры объекта. Точки, линии, трассы и смета в шаблон не входят.
              Создаются кнопкой 📋 у проекта или из распознавания чертежа (🖼).
            </div>
            <div className="actions" style={{ marginBottom: 10 }}>
              <label className="btn" style={{ ...nb, cursor: 'pointer' }}>Импорт шаблона<input ref={tplFileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={(e) => void importTpl(e.target.files?.[0] ?? null)} /></label>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead><tr><th>Название</th><th className="num">Стен</th><th className="num">Зон</th><th>Создан</th><th /></tr></thead>
                <tbody>
                  {tplList.map((t) => (
                    <tr key={t.id}>
                      <td><b>{t.name}</b></td>
                      <td className="num">{t.walls.length}</td>
                      <td className="num">{t.rooms.length}</td>
                      <td className="num">{new Date(t.createdAt).toLocaleDateString('ru-RU')}</td>
                      <td>
                        <div style={rowActions}>
                          <button className="btn mini" style={nb} onClick={() => { setTplId(String(t.id)); setTplOpen(false); }}>В новый проект</button>
                          <button className="btn mini" style={nb} title="Экспорт шаблона JSON" onClick={() => exportTpl(t)}>⬇</button>
                          <button className="btn mini danger" style={nb} title="Удалить шаблон" onClick={async () => { if (confirm('Удалить шаблон «' + t.name + '»?')) { await templatesDb.templates.delete(t.id!); void refreshTpl(); } }}>✕</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {tplList.length === 0 && <p className="muted">Шаблонов пока нет. Сохрани проект как шаблон (📋) или распознай чертёж (🖼).</p>}
          </div>
        </div>
      )}
    </div>
  );
}
import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../state/store';
import type { ProjectSnapshot } from '../state/snapshotsDb';

const KIND_LABEL: Record<ProjectSnapshot['kind'], string> = {
  auto: 'авто',
  named: 'именованный',
  'pre-op': 'перед операцией',
};

export default function Snapshots({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const listSnapshots = useAppStore((s) => s.listSnapshots);
  const takeSnapshot = useAppStore((s) => s.takeSnapshot);
  const restoreSnapshot = useAppStore((s) => s.restoreSnapshot);
  const deleteSnapshot = useAppStore((s) => s.deleteSnapshot);
  const projects = useAppStore((s) => s.projects);
  const current = useAppStore((s) => s.current);
  const [items, setItems] = useState<ProjectSnapshot[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const project = current?.id === projectId ? current : projects.find((p) => p.id === projectId) ?? null;

  const refresh = useCallback(async () => {
    setItems(await listSnapshots(projectId));
  }, [listSnapshots, projectId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const createNamed = async () => {
    const name = label.trim() || ('Снимок ' + new Date().toLocaleString('ru-RU'));
    setBusy(true);
    await takeSnapshot(name, 'named', project);
    setLabel('');
    await refresh();
    setBusy(false);
  };

  const restore = async (s: ProjectSnapshot) => {
    if (!confirm(`Восстановить «${s.label}» от ${new Date(s.createdAt).toLocaleString('ru-RU')}? Текущая версия будет сохранена как снимок «перед восстановлением».`)) return;
    setBusy(true);
    await restoreSnapshot(s.id!);
    await refresh();
    setBusy(false);
  };

  const remove = async (s: ProjectSnapshot) => {
    if (!confirm(`Удалить снимок «${s.label}»?`)) return;
    setBusy(true);
    await deleteSnapshot(s.id!);
    await refresh();
    setBusy(false);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,26,33,.45)', zIndex: 80, display: 'grid', placeItems: 'center', padding: 20 }} onClick={onClose}>
      <div className="card" style={{ maxWidth: 640, width: '100%', maxHeight: '86vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h2>Снимки · {project?.name ?? projectId.slice(0, 8)}</h2>
          <button className="btn" onClick={onClose}>Закрыть ✕</button>
        </div>
        <div className="muted small" style={{ marginBottom: 10 }}>
          История версий проекта. Авто-снимки — не чаще раза в 5 мин, кольцо последних 20; именованные хранятся отдельно.
          Восстановление сначала сохраняет текущую версию как снимок «перед операцией».
        </div>
        <div className="form-row" style={{ marginBottom: 12 }}>
          <label style={{ flex: 1 }}>Название снимка<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Например: до переделки трасс" /></label>
          <button className="btn primary" disabled={busy || !project} onClick={() => void createNamed()}>📸 Сохранить снимок</button>
        </div>
        <table className="table">
          <thead><tr><th>Дата</th><th>Название</th><th>Тип</th><th>Стены / точки</th><th /></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <td className="num">{new Date(s.createdAt).toLocaleString('ru-RU')}</td>
                <td><b>{s.label}</b></td>
                <td><span className="tag">{KIND_LABEL[s.kind]}</span></td>
                <td className="num">{s.project.data.walls.length} / {s.project.data.points.length}</td>
                <td className="actions">
                  <button className="btn mini primary" disabled={busy} onClick={() => void restore(s)}>↩ Восстановить</button>
                  <button className="btn mini danger" disabled={busy} onClick={() => void remove(s)}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && <p className="muted">Снимков пока нет. Создайте именованный или поработайте в проекте — появятся авто-снимки.</p>}
      </div>
    </div>
  );
}
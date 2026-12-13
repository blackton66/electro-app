import { useMemo, useRef, useState } from 'react';
import type { EstimateRow, ProjectFile } from '../model/types';
import { newId } from '../model/helpers';
import { calcAll } from '../calc/electric';
import { buildEstimate, ESTIMATE_TEMPLATES, WORK_CATALOG, DEFAULT_MATERIAL_PRICES, DEFAULT_WORK_PRICES } from '../calc/prices';
import { materialCatalog, resolveEstimate, useEstimateConfig, type EstimateConfig } from '../state/estimateStore';
import { money, tgChats, useTelegram } from '../state/telegram';
import { useAppStore } from '../state/store';

const inp: React.CSSProperties = { width: 110, padding: '4px 7px', fontSize: 13 };
const nameInp: React.CSSProperties = { width: '100%', minWidth: 200, padding: '3px 6px', fontSize: 12 };
const panel: React.CSSProperties = { width: 300, flex: '0 0 300px', padding: 14, background: 'var(--surface,#fff)', borderRight: '1px solid #d9d2c4', overflowY: 'auto' };
const tabBtn = (a: boolean): React.CSSProperties => ({ padding: '7px 14px', borderRadius: 8, border: a ? '1px solid #c2622c' : '1px solid #d9d2c4', background: a ? 'rgba(194,98,44,.12)' : '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 13 });
const saveJson = (name: string, obj: unknown) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

export default function EstimateSettings({ onBack }: { onBack: () => void }) {
  const { cfg, patch, setPrice, setWorkPrice, setRename, addMaterial, removeMaterial, addCustom, patchCustom, removeCustom, toggleHidden, replace, resetAll, resetCoefs } = useEstimateConfig();
  const tg = useTelegram();
  const projects = useAppStore((s) => s.projects);
  const [tab, setTab] = useState<'mat' | 'work' | 'rows' | 'tg' | 'preview'>('mat');
  const [q, setQ] = useState('');
  const [newMat, setNewMat] = useState('');
  const [tpl, setTpl] = useState(ESTIMATE_TEMPLATES[0].id);
  const [previewId, setPreviewId] = useState(projects[0]?.id ?? '');
  const [showHidden, setShowHidden] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const catalog = useMemo(() => materialCatalog(cfg), [cfg]);
  const shownMat = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return catalog.filter((n) => (!needle || n.toLowerCase().includes(needle) || (cfg.renames['m:' + n] ?? '').toLowerCase().includes(needle)) && (showHidden || !cfg.hidden.includes('m:' + n)));
  }, [catalog, q, showHidden, cfg.hidden, cfg.renames]);
  const shownWork = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return WORK_CATALOG.filter((w) => (!needle || w.name.toLowerCase().includes(needle) || (cfg.renames['w:' + w.code] ?? '').toLowerCase().includes(needle)) && (showHidden || !cfg.hidden.includes('w:' + w.code)));
  }, [q, showHidden, cfg.hidden, cfg.renames]);

  const preview: { file: ProjectFile; totals: ReturnType<typeof buildEstimate>['totals']; count: number } | null = useMemo(() => {
    const f = projects.find((p) => p.id === previewId);
    if (!f) return null;
    const calcs = calcAll(f.data);
    const eff = resolveEstimate(f.data.estimate, cfg);
    const r = buildEstimate(f.data, calcs, eff);
    return { file: f, totals: r.totals, count: r.lines.length };
  }, [projects, previewId, cfg]);

  const applyTemplate = () => {
    const t = ESTIMATE_TEMPLATES.find((x) => x.id === tpl);
    if (!t) return;
    t.rows.forEach((r) => addCustom({ id: newId(), section: r.section, name: r.name, unit: r.unit, qty: r.qty, price: r.price }));
    setTab('rows');
  };
  const addRow = (section: 'mat' | 'work') =>
    addCustom({ id: newId(), section, name: section === 'mat' ? 'Расходные материалы' : 'Дополнительные работы', unit: 'компл', qty: 1, price: 0 });

  const findChats = async () => {
    tg.setBusy('Поиск чатов…');
    try {
      const c = await tgChats(tg.cfg.token);
      tg.setFound(c);
      if (!c.length) alert('Чатов не найдено. Напишите боту любое сообщение и повторите поиск.');
    } catch (e) { alert('Telegram: ' + (e instanceof Error ? e.message : String(e))); }
    tg.setBusy('');
  };

  const renameCell = (key: string, base: string) => (
    <input
      style={nameInp}
      value={cfg.renames[key] ?? ''}
      placeholder={base}
      title="Своё название (привязка цены и расчёта сохраняется)"
      onChange={(e) => setRename(key, e.target.value)}
    />
  );

  return (
    <div className="editor">
      <div className="topbar">
        <button className="btn" onClick={onBack}>← Проекты</button>
        <div className="title">Смета по умолчанию · действует для всех заказов</div>
        <div className="spacer" />
        <button className="btn" onClick={() => saveJson('electrocalc-estimate-defaults.json', cfg)}>Экспорт настроек</button>
        <input ref={fileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          try { replace(JSON.parse(await f.text()) as EstimateConfig); } catch { alert('Файл не читается'); }
          e.target.value = '';
        }} />
        <button className="btn" onClick={() => fileRef.current?.click()}>Импорт настроек</button>
        <button className="btn danger" onClick={() => { if (confirm('Сбросить все общие настройки сметы? Цены вернутся к встроенным, строки и коэффициенты очистятся.')) resetAll(); }}>Сбросить всё</button>
      </div>

      <div className="editor-body">
        <div style={panel}>
          <div className="tool-caption">Коэффициенты (применяются сразу)</div>
          <label>Наценка на материалы, %: {cfg.markupPercent}
            <input type="range" min={0} max={100} step={1} value={cfg.markupPercent} onChange={(e) => patch({ markupPercent: Number(e.target.value) })} />
          </label>
          <label>Коэффициент работ ×{cfg.laborK.toFixed(2)}
            <input type="range" min={0.5} max={3} step={0.05} value={cfg.laborK} onChange={(e) => patch({ laborK: Number(e.target.value) })} />
          </label>
          <label>НДС, %
            <select value={cfg.vatPercent} onChange={(e) => patch({ vatPercent: Number(e.target.value) })}>
              {[0, 5, 7, 10, 20].map((v) => <option key={v} value={v}>{v} %</option>)}
            </select>
          </label>
          <label>Округлять количество вверх до
            <select value={cfg.roundQty} onChange={(e) => patch({ roundQty: Number(e.target.value) })}>
              <option value={0}>без округления</option><option value={1}>1</option><option value={5}>5</option><option value={10}>10</option><option value={50}>50</option>
            </select>
          </label>
          <button className="btn mini" onClick={resetCoefs}>Сбросить коэффициенты</button>

          <div className="tool-caption" style={{ marginTop: 14 }}>Поиск и вид</div>
          <input placeholder="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="check"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />показывать скрытые позиции</label>

          <div className="tool-caption" style={{ marginTop: 14 }}>Шаблоны строк</div>
          <select value={tpl} onChange={(e) => setTpl(e.target.value)}>
            {ESTIMATE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button className="btn" onClick={applyTemplate}>Добавить шаблон во все заказы</button>
          <button className="btn" onClick={() => { addRow('mat'); setTab('rows'); }}>+ строка материалов</button>
          <button className="btn" onClick={() => { addRow('work'); setTab('rows'); }}>+ строка работ</button>

          <div className="tool-caption" style={{ marginTop: 14 }}>Своя позиция каталога</div>
          <input placeholder="Например: Кабель ВВГнг 3×2.5 (бухта)" value={newMat} onChange={(e) => setNewMat(e.target.value)} />
          <button className="btn" onClick={() => { addMaterial(newMat); setNewMat(''); setTab('mat'); }}>Добавить в каталог</button>

          <div className="muted small" style={{ marginTop: 14 }}>
            Здесь задаются цены и строки по умолчанию. Поле «своё название» переименовывает позицию, не ломая привязку цены и расчёта. В заказе название можно переопределить ещё раз.
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <button style={tabBtn(tab === 'mat')} onClick={() => setTab('mat')}>Материалы ({catalog.length})</button>
            <button style={tabBtn(tab === 'work')} onClick={() => setTab('work')}>Работы ({WORK_CATALOG.length})</button>
            <button style={tabBtn(tab === 'rows')} onClick={() => setTab('rows')}>Общие строки ({cfg.custom.length})</button>
            <button style={tabBtn(tab === 'tg')} onClick={() => setTab('tg')}>Получатели Telegram ({tg.recipients.length})</button>
            <button style={tabBtn(tab === 'preview')} onClick={() => setTab('preview')}>Предпросмотр</button>
          </div>

          {tab === 'mat' && (
            <div className="card">
              <h2>Цены материалов по умолчанию</h2>
              <div className="muted small" style={{ marginBottom: 8 }}>Пустое поле цены = встроенная цена. «Своё название» меняет только подпись позиции. Скрытая позиция не попадает в смету.</div>
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead><tr><th>Материал / своё название</th><th>Встроенная, ₽</th><th>Общая цена, ₽</th><th>В смете</th><th /></tr></thead>
                  <tbody>
                    {shownMat.map((n) => {
                      const own = cfg.prices[n] !== undefined;
                      const hidden = cfg.hidden.includes('m:' + n);
                      return (
                        <tr key={n} style={hidden ? { opacity: 0.5 } : undefined}>
                          <td>
                            <div className="muted small">{n}</div>
                            {renameCell('m:' + n, n)}
                          </td>
                          <td className="muted">{DEFAULT_MATERIAL_PRICES[n] ?? '—'}</td>
                          <td><input style={inp} type="number" step="any" value={cfg.prices[n] ?? ''} placeholder={String(DEFAULT_MATERIAL_PRICES[n] ?? 0)} onChange={(e) => setPrice(n, e.target.value === '' ? null : Number(e.target.value) || 0)} /></td>
                          <td><button className="btn mini" onClick={() => toggleHidden('m:' + n)}>{hidden ? 'скрыта' : 'в смете'}</button></td>
                          <td className="actions">
                            {own && <button className="btn mini" onClick={() => setPrice(n, null)}>↺</button>}
                            {cfg.extraMaterials.includes(n) && <button className="btn mini danger" onClick={() => removeMaterial(n)}>удал.</button>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {shownMat.length === 0 && <p className="muted">Ничего не найдено.</p>}
            </div>
          )}

          {tab === 'work' && (
            <div className="card">
              <h2>Расценки работ по умолчанию</h2>
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead><tr><th>Работа / своё название</th><th>Ед.</th><th>Встроенная, ₽</th><th>Общая цена, ₽</th><th>В смете</th><th /></tr></thead>
                  <tbody>
                    {shownWork.map((w) => {
                      const hidden = cfg.hidden.includes('w:' + w.code);
                      return (
                        <tr key={w.code} style={hidden ? { opacity: 0.5 } : undefined}>
                          <td>
                            <div className="muted small">{w.name}</div>
                            {renameCell('w:' + w.code, w.name)}
                          </td>
                          <td>{w.unit}</td>
                          <td className="muted">{DEFAULT_WORK_PRICES[w.code]}</td>
                          <td><input style={inp} type="number" step="any" value={cfg.workPrices[w.code] ?? ''} placeholder={String(DEFAULT_WORK_PRICES[w.code])} onChange={(e) => setWorkPrice(w.code, e.target.value === '' ? null : Number(e.target.value) || 0)} /></td>
                          <td><button className="btn mini" onClick={() => toggleHidden('w:' + w.code)}>{hidden ? 'скрыта' : 'в смете'}</button></td>
                          <td>{cfg.workPrices[w.code] !== undefined && <button className="btn mini" onClick={() => setWorkPrice(w.code, null)}>↺</button>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'rows' && (
            <div className="card">
              <div className="row-between">
                <h2>Общие строки сметы</h2>
                <div className="actions">
                  <button className="btn" onClick={() => addRow('mat')}>+ материал</button>
                  <button className="btn" onClick={() => addRow('work')}>+ работа</button>
                </div>
              </div>
              <div className="muted small" style={{ marginBottom: 8 }}>Эти строки добавляются в смету каждого заказа. В заказе их можно скрыть или изменить локально.</div>
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead><tr><th>Раздел</th><th>Наименование</th><th>Ед.</th><th>Кол-во</th><th>Цена, ₽</th><th>Сумма, ₽</th><th /></tr></thead>
                  <tbody>
                    {cfg.custom.map((r: EstimateRow) => (
                      <tr key={r.id}>
                        <td>
                          <select value={r.section} onChange={(e) => patchCustom(r.id, { section: e.target.value as 'mat' | 'work' })}>
                            <option value="mat">материал</option><option value="work">работа</option>
                          </select>
                        </td>
                        <td><input style={{ width: '100%', minWidth: 220 }} value={r.name} onChange={(e) => patchCustom(r.id, { name: e.target.value })} /></td>
                        <td><input style={{ width: 74 }} value={r.unit} onChange={(e) => patchCustom(r.id, { unit: e.target.value })} /></td>
                        <td><input style={inp} type="number" step="any" value={r.qty} onChange={(e) => patchCustom(r.id, { qty: Number(e.target.value) || 0 })} /></td>
                        <td><input style={inp} type="number" step="any" value={r.price} onChange={(e) => patchCustom(r.id, { price: Number(e.target.value) || 0 })} /></td>
                        <td style={{ fontWeight: 700 }}>{money(r.qty * r.price)}</td>
                        <td className="actions">
                          <button className="btn mini" onClick={() => toggleHidden('c:' + r.id)}>{cfg.hidden.includes('c:' + r.id) ? 'скрыта' : 'в смете'}</button>
                          <button className="btn mini danger" onClick={() => removeCustom(r.id)}>удал.</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {cfg.custom.length === 0 && <p className="muted">Общих строк нет. Добавьте шаблоном или кнопкой выше.</p>}
            </div>
          )}

          {tab === 'tg' && (
            <div className="card">
              <h2>Получатели сметы в Telegram</h2>
              <div className="form-row" style={{ alignItems: 'flex-end' }}>
                <label style={{ flex: '1 1 320px' }}>Токен бота
                  <input value={tg.cfg.token} onChange={(e) => tg.setCfg({ token: e.target.value })} />
                </label>
                <button className="btn" onClick={() => void findChats()}>Найти чаты</button>
                {tg.busy && <span className="muted small">{tg.busy}</span>}
              </div>
              {tg.found.length > 0 && (
                <>
                  <div className="tool-caption" style={{ marginTop: 12 }}>Найденные чаты — нажмите, чтобы сохранить</div>
                  <div className="actions">
                    {tg.found.map((c) => (
                      <button key={c.id} className="btn mini" onClick={() => tg.addRecipient(c.id, c.title)}>{c.title} · {c.id}</button>
                    ))}
                    <button className="btn mini" onClick={() => tg.setFound([])}>Очистить список поиска</button>
                  </div>
                </>
              )}
              <div className="tool-caption" style={{ marginTop: 14 }}>Сохранённые получатели</div>
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead><tr><th>Название</th><th>chat_id</th><th>По умолчанию</th><th /></tr></thead>
                  <tbody>
                    {tg.recipients.map((r) => (
                      <tr key={r.id}>
                        <td><input style={{ width: '100%', minWidth: 180 }} value={r.title} onChange={(e) => tg.renameRecipient(r.id, e.target.value)} /></td>
                        <td className="muted">{r.chatId}</td>
                        <td><button className={tg.cfg.chatId === r.chatId ? 'btn mini active' : 'btn mini'} onClick={() => tg.setCfg({ chatId: r.chatId })}>{tg.cfg.chatId === r.chatId ? 'выбран' : 'выбрать'}</button></td>
                        <td><button className="btn mini danger" onClick={() => tg.removeRecipient(r.id)}>Удалить</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {tg.recipients.length === 0 && <p className="muted">Получателей нет. Напишите боту сообщение, нажмите «Найти чаты» и сохраните нужный.</p>}
              {tg.recipients.length > 0 && <button className="btn danger" style={{ marginTop: 10 }} onClick={() => { if (confirm('Удалить всех сохранённых получателей?')) tg.clearRecipients(); }}>Удалить всех</button>}
            </div>
          )}

          {tab === 'preview' && (
            <div className="card">
              <h2>Предпросмотр на реальном заказе</h2>
              <label>Заказ
                <select value={previewId} onChange={(e) => setPreviewId(e.target.value)}>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              {preview ? (
                <>
                  <div className="muted small" style={{ margin: '8px 0' }}>Позиций: {preview.count} · применены общие настройки и локальные правки заказа.</div>
                  <table className="table">
                    <tbody>
                      <tr><td>Материалы</td><td style={{ textAlign: 'right' }}>{money(preview.totals.mat)} ₽</td></tr>
                      {preview.totals.markup > 0 && <tr><td>Наценка</td><td style={{ textAlign: 'right' }}>{money(preview.totals.markup)} ₽</td></tr>}
                      <tr><td>Работы</td><td style={{ textAlign: 'right' }}>{money(preview.totals.work)} ₽</td></tr>
                      {preview.totals.vat > 0 && <tr><td>НДС</td><td style={{ textAlign: 'right' }}>{money(preview.totals.vat)} ₽</td></tr>}
                      <tr style={{ background: '#f4efe4' }}><td><b>ИТОГО</b></td><td style={{ textAlign: 'right' }}><b>{money(preview.totals.total)} ₽</b></td></tr>
                    </tbody>
                  </table>
                </>
              ) : <p className="muted">Нет заказов для предпросмотра.</p>}
            </div>
          )}
        </div>
      </div>
      <div className="statusbar">
        Общих цен: {Object.keys(cfg.prices).length} материалов · {Object.keys(cfg.workPrices).length} работ · строк: {cfg.custom.length} · переименований: {Object.keys(cfg.renames).length} · скрыто: {cfg.hidden.length} · наценка {cfg.markupPercent}% · работы ×{cfg.laborK.toFixed(2)} · НДС {cfg.vatPercent}%
      </div>
    </div>
  );
}
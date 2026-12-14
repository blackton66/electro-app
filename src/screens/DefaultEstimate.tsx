import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { EstimateRow } from '../model/types';
import { DEFAULT_MATERIAL_PRICES, ESTIMATE_TEMPLATES, composeEstimate } from '../calc/prices';
import { calcAll } from '../calc/electric';
import { newId } from '../model/helpers';
import { dispGroup, materialCatalog, normGroup, resolveEstimate, useEstimateConfig, workCatalog } from '../state/estimateStore';
import { useTelegram } from '../state/telegram';
import { useAppStore } from '../state/store';
import { classifyItem, DEFAULT_GROUPS } from '../calc/excelImport';
import ExcelImport, { Dialog, EST_CSS, money, type SlimLine } from '../ui/ExcelImport';
import { RecipientsDialog } from '../ui/TelegramDialogs';
import NumInput from '../ui/NumInput';

type Tab = 'mat' | 'work' | 'custom' | 'preview';
type SortMode = 'name' | 'price' | 'manual';
interface Pos { key: string; section: 'mat' | 'work' | 'custom'; name: string; base: string; unit: string; def: number; price: number; hidden: boolean; extra: boolean; rowId?: string; qty?: number; }

const SORT_KEY = 'electrocalc.de.sort';
const loadSort = (): SortMode => {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return v === 'price' || v === 'manual' ? v : 'name';
  } catch { return 'name'; }
};

const chkLabel: React.CSSProperties = { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'flex-start', textAlign: 'left', cursor: 'pointer', fontSize: 12.5, color: '#2b2620', margin: '6px 0 3px', lineHeight: 1.3, fontWeight: 500 };
const chkBox: React.CSSProperties = { width: 15, height: 15, flex: '0 0 15px', margin: 0, accentColor: '#c2622c', cursor: 'pointer', display: 'inline-block' };

const PAGE_CSS = `
.de-page{--paper:#f6f3ec;--surf:#fffdf8;--surf2:#f1e9db;--ink:#2b2620;--ink2:#6f6455;--line:#e3dacb;--cu:#c2622c;--cu2:#e08a3c;--am:#f5b83d;--te:#0c6e5f;--bl:#1f6fb2;--ok:#2fbf71;--bad:#c0392b;
  position:fixed;inset:0;z-index:120;display:flex;flex-direction:column;background:
  radial-gradient(900px 460px at 88% -8%,rgba(31,111,178,.10),transparent 62%),
  radial-gradient(760px 420px at -6% 106%,rgba(194,98,44,.14),transparent 60%),#f6f3ec;
  color:#2b2620;font:14px/1.45 "Segoe UI",system-ui,Arial,sans-serif}
.de-top{display:flex;align-items:center;gap:10px;padding:10px 14px;background:linear-gradient(100deg,#fffdf8,#efe4d2);border-bottom:1px solid #e3dacb;position:relative;flex-wrap:wrap}
.de-top::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:2px;background:linear-gradient(90deg,var(--cu),var(--cu2),var(--am),var(--te),var(--bl))}
.de-top .t{font-weight:700}
.de-top .s{font-size:11.5px;color:#6f6455}
.de-body{flex:1;display:grid;grid-template-columns:274px minmax(0,1fr);min-height:0}
.de-side{border-right:1px solid #e3dacb;background:linear-gradient(180deg,#fffdf8,#f3ecdf);overflow:auto;padding:12px;text-align:left}
.de-main{overflow:auto;padding:14px}
.de-side h5{margin:12px 0 6px;font-size:10.5px;letter-spacing:1px;text-transform:uppercase;color:#c2622c}
.de-side h5:first-child{margin-top:0}
.de-side label:not(.check){display:block;font-size:11.5px;color:#6f6455;margin:8px 0 3px;text-align:left}
.de-page label.check,.de-page label:has(> input[type=checkbox]){display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;text-align:left !important;gap:8px !important}
.de-page label.check > input[type=checkbox],.de-page label:has(> input[type=checkbox]) > input[type=checkbox]{width:15px !important;height:15px !important;flex:0 0 15px !important;margin:0 !important;accent-color:#c2622c !important;display:inline-block !important}
.de-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.de-tab{padding:7px 13px;border-radius:9px;border:1px solid #e3dacb;background:#fffdf8;cursor:pointer;font-weight:600;font-size:12.5px;color:#6f6455}
.de-tab.on{background:linear-gradient(135deg,#c2622c,#e08a3c);color:#fff;border-color:transparent;box-shadow:0 5px 16px rgba(194,98,44,.3)}
.de-status{padding:7px 14px;border-top:1px solid #e3dacb;background:#fffdf8;font-size:11.5px;color:#6f6455}
.de-page .de-main .scroll,.de-page .de-main .scroll.tall{max-height:none;overflow:visible}
.de-page .de-card table{table-layout:auto}
.de-page .de-card th:first-child,.de-page .de-card td:first-child{width:26px}
.de-page .de-card td input[type=number]{max-width:120px}
.de-page .nm-in{width:100%;max-width:none;border:1px solid transparent;background:transparent;border-radius:8px;padding:6px 8px;font:inherit;font-weight:600;color:var(--ink);transition:border-color .15s,background .15s,box-shadow .15s}
.de-page .nm-in:hover{border-color:var(--line);background:#fff}
.de-page .nm-in:focus{border-color:var(--bl);background:#fff;box-shadow:0 0 0 3px rgba(31,111,178,.14);outline:none}
.de-page .nm-base{font-size:10.5px;color:var(--ink2);margin-top:2px}
.de-fav{color:#b8860b}
@media(max-width:900px){.de-body{grid-template-columns:1fr}.de-side{display:none}}
`;

export default function DefaultEstimate({ onBack }: { onBack: () => void }) {
  const cfg = useEstimateConfig((s) => s.cfg);
  const patch = useEstimateConfig((s) => s.patch);
  const setPrice = useEstimateConfig((s) => s.setPrice);
  const setWorkPrice = useEstimateConfig((s) => s.setWorkPrice);
  const setRename = useEstimateConfig((s) => s.setRename);
  const toggleHidden = useEstimateConfig((s) => s.toggleHidden);
  const toggleFavorite = useEstimateConfig((s) => s.toggleFavorite);
  const addMaterial = useEstimateConfig((s) => s.addMaterial);
  const removeMaterial = useEstimateConfig((s) => s.removeMaterial);
  const addWork = useEstimateConfig((s) => s.addWork);
  const removeWork = useEstimateConfig((s) => s.removeWork);
  const addCustom = useEstimateConfig((s) => s.addCustom);
  const patchCustom = useEstimateConfig((s) => s.patchCustom);
  const removeCustom = useEstimateConfig((s) => s.removeCustom);
  const setGroup = useEstimateConfig((s) => s.setGroup);
  const setGroups = useEstimateConfig((s) => s.setGroups);
  const renameGroup = useEstimateConfig((s) => s.renameGroup);
  const deleteGroup = useEstimateConfig((s) => s.deleteGroup);
  const setPosOrder = useEstimateConfig((s) => s.setPosOrder);
  const resetAll = useEstimateConfig((s) => s.resetAll);
  const resetCoefs = useEstimateConfig((s) => s.resetCoefs);
  const tg = useTelegram();
  const projects = useAppStore((s) => s.projects);

  const [tab, setTab] = useState<Tab>('mat');
  const [sortMode, setSortMode] = useState<SortMode>(loadSort);
  const [q, setQ] = useState('');
  const [showHidden, setShowHidden] = useState(true);
  const [favOnly, setFavOnly] = useState(false);
  const [grouped, setGrouped] = useState(true);
  const [openMap, setOpenMap] = useState<Record<string, Record<string, boolean>>>({});
  const [newGroup, setNewGroup] = useState('');
  const [subFor, setSubFor] = useState<string | null>(null);
  const [subVal, setSubVal] = useState('');
  const [newName, setNewName] = useState('');
  const [newSec, setNewSec] = useState<'mat' | 'work'>('work');
  const [newUnit, setNewUnit] = useState('шт');
  const [newPrice, setNewPrice] = useState(0);
  const [tpl, setTpl] = useState(ESTIMATE_TEMPLATES[0].id);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overGroup, setOverGroup] = useState<string | null>(null);
  const [overRow, setOverRow] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [xl, setXl] = useState(false);
  const [tgOpen, setTgOpen] = useState(false);
  const [previewId, setPreviewId] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => { try { localStorage.setItem(SORT_KEY, sortMode); } catch { /* quota */ } }, [sortMode]);

  const favSet = useMemo(() => new Set(cfg.favorites), [cfg.favorites]);
  const listTab: 'mat' | 'work' | 'custom' = tab === 'custom' ? 'custom' : tab === 'work' ? 'work' : 'mat';
  const isOpen = (path: string) => !!openMap[tab]?.[path];
  const setOpen = (path: string, v: boolean) => setOpenMap((m) => ({ ...m, [tab]: { ...(m[tab] ?? {}), [path]: v } }));

  const positions: Pos[] = useMemo(() => {
    const mats: Pos[] = materialCatalog(cfg).map((n) => ({
      key: 'm:' + n, section: 'mat', name: cfg.renames['m:' + n] ?? n, base: n, unit: /кабель|провод|гофр|витая|utp/i.test(n) ? 'м' : 'шт',
      def: DEFAULT_MATERIAL_PRICES[n] ?? 0, price: cfg.prices[n] ?? DEFAULT_MATERIAL_PRICES[n] ?? 0,
      hidden: cfg.hidden.includes('m:' + n), extra: cfg.extraMaterials.includes(n),
    }));
    const works: Pos[] = workCatalog(cfg).map((w) => ({
      key: 'w:' + w.code, section: 'work', name: cfg.renames['w:' + w.code] ?? w.name, base: w.name, unit: w.unit,
      def: w.price, price: cfg.workPrices[w.code] ?? w.price, hidden: cfg.hidden.includes('w:' + w.code),
      extra: cfg.extraWorks.some((x) => x.code === w.code),
    }));
    const customs: Pos[] = cfg.custom.map((r) => ({
      key: 'c:' + r.id, section: 'custom', name: r.name, base: r.name, unit: r.unit, def: r.price, price: r.price,
      hidden: cfg.hidden.includes('c:' + r.id), extra: true, rowId: r.id, qty: r.qty,
    }));
    const all = [...mats, ...works, ...customs];
    const idx = new Map(cfg.posOrder.map((k, i) => [k, i]));
    return all.sort((a, b) => (idx.get(a.key) ?? 1e6) - (idx.get(b.key) ?? 1e6));
  }, [cfg]);

  const groupOf = (p: Pos) => normGroup(cfg.groups[p.key] ?? classifyItem(p.base, p.section), p.section);
  const dispPath = (p: string) => dispGroup(p);
  const groupName = (path: string) => dispPath(path).split(' / ').pop() ?? path;
  const groupRoot = (path: string) => dispPath(path).split(' / ')[0];
  const matches = (p: Pos) =>
    (showHidden || !p.hidden) &&
    (!favOnly || favSet.has(p.key)) &&
    (!q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()) || groupName(groupOf(p)).toLowerCase().includes(q.trim().toLowerCase()));
  const visibleAny = useMemo(() => positions.filter(matches), [positions, showHidden, favOnly, q, cfg.groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabPos = positions.filter((p) => p.section === listTab);
  const visible = tabPos.filter(matches);

  const sortRows = (rows: Pos[]): Pos[] => {
    if (sortMode === 'manual') return rows;
    const c = [...rows];
    if (sortMode === 'price') c.sort((a, b) => (a.price - b.price) || a.name.localeCompare(b.name, 'ru'));
    else c.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return c;
  };
  const sortLabel = sortMode === 'name' ? 'по имени' : sortMode === 'price' ? 'по цене' : 'вручную (перетаскивание)';

  const groups = useMemo(() => {
    const directHere = new Set(visible.map(groupOf));
    const ancestors = (p: string) => {
      const out: string[] = [];
      const sec = p.slice(0, p.indexOf('::') + 2);
      const parts = dispPath(p).split(' / ');
      for (let i = 1; i < parts.length; i++) out.push(sec + parts.slice(0, i).join(' / '));
      return out;
    };
    const included = new Set<string>();
    const addWithAncestors = (p: string) => { included.add(p); ancestors(p).forEach((a) => included.add(a)); };
    directHere.forEach(addWithAncestors);
    const itemsAnywhere = new Set(visibleAny.map(groupOf));
    const legacyBusy = (raw: string) => ['mat', 'work', 'custom'].some((s) =>
      itemsAnywhere.has(s + '::' + raw) || [...itemsAnywhere].some((p) => p.startsWith(s + '::' + raw + ' / ')));
    cfg.groupOrder.forEach((e) => {
      const legacy = !e.includes('::');
      const norm = legacy ? listTab + '::' + e : e;
      if (included.has(norm)) return;
      if (!legacy && norm.slice(0, norm.indexOf('::') + 2) !== listTab + '::') return;
      if (itemsAnywhere.has(norm)) return;
      if (legacy && legacyBusy(e)) return;
      addWithAncestors(norm);
    });
    const present = [...included];
    const ordered = DEFAULT_GROUPS.map((g) => listTab + '::' + g).filter((g) => present.includes(g));
    const rest = present.filter((g) => !ordered.includes(g)).sort((a, b) => dispPath(a).localeCompare(dispPath(b), 'ru'));
    return [...ordered, ...rest];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, visibleAny, positions, cfg.groupOrder, cfg.groups, listTab]);

  const move = (key: string, group: string) => { setGroup(key, group); setMsg(`Позиция перенесена в «${groupName(group)}»`); };
  const reorder = (key: string, targetKey: string) => {
    if (key === targetKey) return;
    const keys = positions.map((p) => p.key);
    const from = keys.indexOf(key);
    keys.splice(from, 1);
    const to = keys.indexOf(targetKey);
    keys.splice(to, 0, key);
    setPosOrder(keys);
    const t = positions.find((p) => p.key === targetKey);
    if (t) setGroup(key, groupOf(t));
    setMsg('Порядок и группа обновлены');
  };
  const dropOnRow = (targetKey: string) => {
    if (!dragKey) return;
    if (sortMode === 'manual') reorder(dragKey, targetKey);
    else setMsg(`Сортировка внутри групп: ${sortLabel}. Включите режим «вручную», чтобы переставлять строки перетаскиванием.`);
  };
  const autoGroup = () => {
    const map: Record<string, string> = {};
    positions.forEach((p) => { map[p.key] = p.section + '::' + classifyItem(p.base, p.section); });
    setGroups(map);
    setMsg('Позиции разложены по группам по типу (внутри своего раздела)');
  };
  const unhideAll = () => {
    if (!cfg.hidden.length) return;
    if (!confirm(`Вернуть все скрытые позиции базы в смету (${cfg.hidden.length} шт.)? Скрытия в конкретных заказах не затрагиваются.`)) return;
    patch({ hidden: [] });
    setMsg('Все скрытые позиции базы возвращены в смету');
  };
  const createTop = () => {
    const n = newGroup.trim();
    if (!n) return;
    const path = listTab + '::' + n;
    if (!cfg.groupOrder.includes(path)) patch({ groupOrder: [...cfg.groupOrder, path] });
    setNewGroup('');
    setOpen(path, true);
    setMsg(`Группа «${n}» создана в разделе текущей вкладки`);
  };
  const createSub = (parent: string) => {
    const n = subVal.trim();
    if (!n) return;
    const path = parent + ' / ' + n;
    if (!cfg.groupOrder.includes(path)) patch({ groupOrder: [...cfg.groupOrder, path] });
    setSubFor(null); setSubVal('');
    setOpen(parent, true); setOpen(path, true);
    setMsg(`Подгруппа «${n}» создана в «${groupName(parent)}» — перетащите позиции за ⠿`);
  };
  const commitRename = (path: string) => {
    const n = renameVal.trim();
    setRenaming(null);
    if (!n) return;
    const d = dispPath(path);
    const prefix = d.includes(' / ') ? d.slice(0, d.lastIndexOf(' / ')) + ' / ' : '';
    const sec = path.slice(0, path.indexOf('::') + 2);
    renameGroup(path, sec + prefix + n);
    setMsg(`Группа переименована в «${n}» (только в этом разделе); старые дубли-записи убраны`);
  };
  const commitDelete = (path: string) => {
    deleteGroup(path);
    setMsg(`Группа «${groupName(path)}» удалена из этого раздела; позиции перенесены в родительскую, старые дубли-записи убраны`);
  };
  const createPos = () => {
    const name = newName.trim();
    if (!name) { setMsg('Укажите название позиции'); return; }
    if (newSec === 'mat') {
      addMaterial(name);
      if (newPrice > 0) setPrice(name, newPrice);
      setMsg(`Материал «${name}» добавлен в каталог (группа: ${classifyItem(name, 'mat')})`);
    } else {
      const code = 'WX-' + name.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 24) + '-' + Date.now().toString(36).slice(-4);
      addWork({ code, name, unit: newUnit.trim() || 'шт', price: Number(newPrice) || 0 });
      setMsg(`Работа «${name}» добавлена в каталог работ (группа: ${classifyItem(name, 'work')}); количество задаётся в заказе`);
    }
    setNewName(''); setNewPrice(0);
  };

  const exportCfg = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }));
    a.download = 'smeta-po-umolchaniyu.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1200);
  };
  const importCfg = (f: File | null) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try { patch(JSON.parse(String(r.result))); setMsg('Настройки сметы загружены'); }
      catch { setMsg('Не удалось прочитать файл настроек'); }
    };
    r.readAsText(f, 'utf-8');
  };

  const previewProject = projects.find((p) => p.id === previewId) ?? projects[0] ?? null;
  const preview = useMemo(() => {
    if (!previewProject) return null;
    const calcs = calcAll(previewProject.data);
    const eff = resolveEstimate(previewProject.data.estimate, cfg);
    const est = composeEstimate(previewProject.data, calcs, eff);
    return { est, count: est.lines.length };
  }, [previewProject, cfg]);

  const slim = (section: 'mat' | 'work'): SlimLine[] =>
    positions.filter((p) => p.section === section).map((p) => ({ key: p.key, baseName: p.base, name: p.name, unit: p.unit, price: p.price }));

  const commitPrice = (p: Pos, v: number) => {
    if (p.section === 'mat') setPrice(p.base, v);
    else if (p.section === 'work') setWorkPrice(p.key.slice(2), v);
    else if (p.rowId) patchCustom(p.rowId, { price: v });
  };

  const renderTable = (rows: Pos[]) => (
    <table>
      <thead>
        <tr>
          <th style={{ width: 26 }}></th><th>Позиция / своё название</th><th style={{ width: 56 }}>Ед.</th>
          <th style={{ width: 88 }}>Встроенная, ₽</th><th style={{ width: 108 }}>Цена по умолч., ₽</th>
          <th style={{ width: 84 }}>В смете</th><th style={{ width: 40 }}>Изм.</th><th style={{ width: 148 }}>Группа</th><th style={{ width: 96 }}></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const fav = favSet.has(p.key);
          return (
            <tr key={p.key}
              className={(dragKey === p.key ? 'drag' : '') + (overRow === p.key ? ' over' : '')}
              onDragOver={(e) => { e.preventDefault(); setOverRow(p.key); }}
              onDragLeave={() => setOverRow((v) => (v === p.key ? null : v))}
              onDrop={(e) => { e.preventDefault(); dropOnRow(p.key); setDragKey(null); setOverRow(null); }}
            >
              <td>
                <span className="grip" title={sortMode === 'manual' ? 'Тяните, чтобы изменить порядок/группу' : 'Тяните на заголовок группы, чтобы сменить группу (порядок задаёт сортировка)'} draggable
                  onDragStart={(e) => { setDragKey(p.key); e.dataTransfer.setData('text/plain', p.key); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragEnd={() => { setDragKey(null); setOverRow(null); setOverGroup(null); }}>⠿</span>
              </td>
              <td>
                <input className="nm-in" type="text" title={p.name} value={p.name} onChange={(e) => {
                  if (p.section === 'custom' && p.rowId) patchCustom(p.rowId, { name: e.target.value });
                  else setRename(p.key, e.target.value === p.base ? null : e.target.value);
                }} />
                {p.name !== p.base && <div className="nm-base">база: {p.base}</div>}
                {fav && <span className="pill ok de-fav" style={{ marginLeft: 0, marginTop: 3, padding: '1px 7px' }}>★ в каждом заказе</span>}
                {p.section === 'custom' && <div className="nm-base">общая строка · кол-во {p.qty} · в смете заказа отдельным разделом</div>}
              </td>
              <td>{p.section === 'custom' && p.rowId
                ? <input className="nm-in" type="text" value={p.unit} onChange={(e) => patchCustom(p.rowId!, { unit: e.target.value })} />
                : p.unit}</td>
              <td className="num">{p.def ? money(p.def) : '—'}</td>
              <td>
                <NumInput value={p.price} step={0.01} title="Цена по умолчанию; при стирании поле остаётся пустым" onCommit={(v) => commitPrice(p, v)} style={{ width: '100%' }} />
              </td>
              <td><button className={p.hidden ? 'btn mini dgr' : 'btn mini te'} title={p.hidden ? 'Скрыта в базе: не добавляется в новые заказы по умолчанию' : 'Позиция в смете по умолчанию'} onClick={() => toggleHidden(p.key)}>{p.hidden ? 'скрыта' : 'в смете'}</button></td>
              <td><button className={fav ? 'btn mini te' : 'btn mini'} title={fav ? 'Убрать из избранного (не добавлять в каждый заказ)' : 'В избранное: позиция всегда попадает в смету заказа'} onClick={() => toggleFavorite(p.key)}>{fav ? '★' : '☆'}</button></td>
              <td>
                <select value={groupOf(p)} onChange={(e) => move(p.key, e.target.value)} title={dispPath(groupOf(p))}>
                  {[...new Set([...groups, groupOf(p)])].map((g) => <option key={g} value={g}>{dispPath(g)}</option>)}
                </select>
              </td>
              <td>
                <div className="row" style={{ gap: 5 }}>
                  <button className="btn mini" title="Вернуть встроенную цену" onClick={() => {
                    if (p.section === 'mat') setPrice(p.base, null);
                    else if (p.section === 'work') setWorkPrice(p.key.slice(2), null);
                  }}>↺</button>
                  {p.extra && <button className="btn mini dgr" title="Удалить позицию из каталога" onClick={() => {
                    if (p.section === 'custom' && p.rowId) removeCustom(p.rowId);
                    else if (p.section === 'work') removeWork(p.key.slice(2));
                    else removeMaterial(p.base);
                  }}>×</button>}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const renderGroup = (path: string, depth: number): ReactNode => {
    const rows = visible.filter((p) => groupOf(p) === path);
    const children = groups.filter((g) => {
      if (!g.startsWith(path + ' / ')) return false;
      return !dispPath(g).slice(dispPath(path).length + 3).includes(' / ');
    });
    const open = isOpen(path);
    return (
      <div key={path} style={depth ? { marginLeft: depth * 18 } : undefined}>
        <div className={'de-gh' + (open ? ' open' : '') + (overGroup === path ? ' over' : '')}
          onClick={() => setOpen(path, !open)}
          onDragOver={(e) => { e.preventDefault(); setOverGroup(path); }}
          onDragLeave={() => setOverGroup((v) => (v === path ? null : v))}
          onDrop={(e) => { e.preventDefault(); if (dragKey) move(dragKey, path); setDragKey(null); setOverGroup(null); }}>
          <span className="car">▶</span>
          {renaming === path
            ? <input type="text" value={renameVal} autoFocus onClick={(e) => e.stopPropagation()} onChange={(e) => setRenameVal(e.target.value)} onBlur={() => commitRename(path)} onKeyDown={(e) => { if (e.key === 'Enter') commitRename(path); if (e.key === 'Escape') setRenaming(null); }} style={{ width: 240 }} />
            : <b>{groupName(path)}</b>}
          {depth > 0 && <span className="muted" style={{ fontSize: 10.5 }}>подгруппа · {groupRoot(path)}</span>}
          <span className="cnt">{rows.length}</span>
          <span className="row" style={{ gap: 5 }} onClick={(e) => e.stopPropagation()}>
            <button className="btn mini" title="Создать подгруппу внутри" onClick={() => { setSubFor(path); setSubVal(''); setOpen(path, true); }}>＋</button>
            <button className="btn mini" title="Переименовать группу (только в этом разделе)" onClick={() => { setRenaming(path); setRenameVal(groupName(path)); }}>✎</button>
            <button className="btn mini dgr" title="Удалить группу и её старые дубли-записи" onClick={() => commitDelete(path)}>×</button>
          </span>
        </div>
        {subFor === path && (
          <div className="row" style={{ margin: '6px 0 6px 18px' }} onClick={(e) => e.stopPropagation()}>
            <input type="text" value={subVal} placeholder="Название подгруппы, напр. «Автоматы 2-полюсные»" onChange={(e) => setSubVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') createSub(path); }} style={{ width: 300 }} />
            <button className="btn mini te" disabled={!subVal.trim()} onClick={() => createSub(path)}>Создать подгруппу</button>
            <button className="btn mini" onClick={() => setSubFor(null)}>отмена</button>
          </div>
        )}
        {open && rows.length > 0 && renderTable(sortRows(rows))}
        {open && rows.length === 0 && children.length === 0 && <div className="muted" style={{ padding: '6px 10px' }}>Пусто — перетащите сюда позиции за ⠿ или удалите группу кнопкой ×.</div>}
        {open && children.map((c) => renderGroup(c, depth + 1))}
      </div>
    );
  };
  const topGroups = groups.filter((g) => !dispPath(g).includes(' / '));

  return (
    <div className="de-page">
      <style>{EST_CSS}{PAGE_CSS}</style>
      <div className="de-top">
        <button className="btn" onClick={onBack}>← Назад</button>
        <div><div className="t">Смета по умолчанию</div><div className="s">Действует для всех заказов · избранное (★) попадает в каждый заказ автоматически</div></div>
        <span style={{ flex: 1 }} />
        {msg && <span className="pill ok">{msg}</span>}
        <button className="btn" onClick={() => setTgOpen(true)}>Получатели и токен</button>
        <button className="btn te" onClick={() => setXl(true)}>Импорт Excel</button>
        <button className="btn" onClick={exportCfg}>Экспорт настроек</button>
        <label className="btn" style={{ cursor: 'pointer', display: 'inline-flex', flexDirection: 'row', alignItems: 'center' }}>Импорт настроек<input type="file" accept=".json" style={{ display: 'none' }} onChange={(e) => importCfg(e.target.files?.[0] ?? null)} /></label>
        <button className="btn dgr" onClick={() => { if (confirm('Сбросить смету по умолчанию целиком?')) resetAll(); }}>Сбросить всё</button>
      </div>

      <div className="de-body">
        <div className="de-side">
          <h5>Коэффициенты</h5>
          <label>Наценка на материалы, % · {cfg.markupPercent}</label>
          <input type="range" min={0} max={60} value={cfg.markupPercent} onChange={(e) => patch({ markupPercent: Number(e.target.value) })} />
          <label>Коэффициент работ · ×{cfg.laborK.toFixed(2)}</label>
          <input type="range" min={0.5} max={2} step={0.05} value={cfg.laborK} onChange={(e) => patch({ laborK: Number(e.target.value) })} />
          <label>НДС, % · {cfg.vatPercent}</label>
          <input type="range" min={0} max={25} value={cfg.vatPercent} onChange={(e) => patch({ vatPercent: Number(e.target.value) })} />
          <label>Округлять количество вверх до</label>
          <select value={cfg.roundQty} onChange={(e) => patch({ roundQty: Number(e.target.value) })}>
            <option value={0}>без округления</option><option value={1}>1</option><option value={5}>5</option><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
          </select>
          <div className="row" style={{ marginTop: 8 }}><button className="btn mini" onClick={resetCoefs}>Сбросить коэффициенты</button></div>

          <h5>Поиск и вид</h5>
          <input type="text" value={q} placeholder="Поиск по названию / группе" onChange={(e) => setQ(e.target.value)} />
          <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /><span>показывать скрытые позиции</span></label>
          <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} /><span>только избранные (★)</span></label>
          <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} /><span>группировать по типу</span></label>
          <label>Сортировка внутри групп</label>
          <select value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)}>
            <option value="name">По имени (А→Я)</option>
            <option value="price">По цене (возрастание)</option>
            <option value="manual">Вручную (порядок перетаскивания)</option>
          </select>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn mini" onClick={() => setOpenMap((m) => ({ ...m, [tab]: {} }))}>Свернуть все</button>
            <button className="btn mini" onClick={() => setOpenMap((m) => ({ ...m, [tab]: Object.fromEntries(groups.map((g) => [g, true])) }))}>Развернуть все</button>
          </div>
          <div className="row" style={{ marginTop: 6 }}><button className="btn mini te" onClick={autoGroup}>Автогруппы по типу</button></div>
          <div className="row" style={{ marginTop: 6 }}>
            <span className={cfg.hidden.length ? 'pill bad' : 'pill'}>скрыто в базе: {cfg.hidden.length}</span>
            <button className="btn mini" disabled={!cfg.hidden.length} onClick={unhideAll}>Вернуть все скрытые</button>
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>«Скрыта» в базе = не показывается в окне выбора и не добавляется по умолчанию; вернуть можно здесь или кнопкой «в смете» в строке. Свёрнутость и сортировка запоминаются по вкладкам.</div>

          <h5>Группы и подгруппы</h5>
          <input type="text" value={newGroup} placeholder="Новая группа в этом разделе…" onChange={(e) => setNewGroup(e.target.value)} />
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn mini" disabled={!newGroup.trim()} onClick={createTop}>Создать</button>
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>Группы принадлежат разделу вкладки: одно имя в разных разделах — разные группы. Кнопка × удаляет группу раздела и её старые дубли-записи без префикса за один клик.</div>

          <h5>Новая позиция каталога</h5>
          <label>Название</label>
          <input type="text" value={newName} placeholder="Монтаж проходного выключателя" onChange={(e) => setNewName(e.target.value)} />
          <div className="row" style={{ marginTop: 6 }}>
            <select value={newSec} onChange={(e) => setNewSec(e.target.value as 'mat' | 'work')} style={{ width: 130 }}>
              <option value="work">Работа</option>
              <option value="mat">Материал</option>
            </select>
            <input type="text" value={newUnit} title="Единица измерения" onChange={(e) => setNewUnit(e.target.value)} style={{ width: 70 }} />
          </div>
          <label>Цена по умолчанию, ₽</label>
          <NumInput value={newPrice} min={0} step={1} onCommit={(v) => setNewPrice(v)} style={{ width: '100%' }} />
          <button className="btn pri" style={{ width: '100%', marginTop: 8 }} disabled={!newName.trim()} onClick={createPos}>Добавить позицию</button>
          <div className="muted small" style={{ marginTop: 6 }}>
            Работа встаёт в каталог работ, материал — в каталог материалов; группа присваивается по типу внутри своего раздела, меняется перетаскиванием за ⠿ или селектом.
            Звёздочка ★ в строке — «избранное»: позиция автоматически добавляется в смету каждого заказа.
          </div>

          <h5>Шаблоны строк</h5>
          <select value={tpl} onChange={(e) => setTpl(e.target.value)}>
            {ESTIMATE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn mini" onClick={() => {
              const t = ESTIMATE_TEMPLATES.find((x) => x.id === tpl);
              if (t) t.rows.forEach((r) => addCustom({ id: newId(), section: r.section, name: r.name, unit: r.unit, qty: r.qty, price: r.price }));
              setMsg('Шаблон добавлен в общие строки (в заказе — отдельный раздел)');
            }}>Добавить шаблон</button>
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn mini" onClick={() => addCustom({ id: newId(), section: 'mat', name: 'Общая строка (материалы)', unit: 'шт', qty: 1, price: 0 })}>+ общая строка</button>
          </div>
        </div>

        <div className="de-main">
          <div className="de-tabs">
            {([['mat', 'Материалы'], ['work', 'Работы'], ['custom', 'Общие строки'], ['preview', 'Предпросмотр']] as [Tab, string][]).map(([k, label]) => (
              <button key={k} className={tab === k ? 'de-tab on' : 'de-tab'} onClick={() => setTab(k)}>
                {label} ({k === 'mat' ? positions.filter((p) => p.section === 'mat').length : k === 'work' ? positions.filter((p) => p.section === 'work').length : k === 'custom' ? cfg.custom.length : projects.length})
              </button>
            ))}
          </div>

          {(tab === 'mat' || tab === 'work' || tab === 'custom') && (
            <div className="de-card">
              <h4>{tab === 'mat' ? 'Материалы' : tab === 'work' ? 'Работы' : 'Общие строки'} по умолчанию<span className="n">{visible.length} · избранных {cfg.favorites.length} · скрыто {cfg.hidden.length}</span></h4>
              <div className="muted" style={{ marginBottom: 8 }}>
                {tab === 'custom'
                  ? 'Общие строки (транспортные, накладные, комплекты) в смете заказа и в документе идут обособленным разделом «Прочее», не смешиваясь с материалами и работами.'
                  : 'Название правится прямо в строке (рамка появится при наведении); тяните за ⠿ на заголовок группы или подгруппы своего раздела; ★ — избранное; «скрыта» — не попадает в новые заказы и не видна в окне выбора.'}
              </div>
              {!grouped && <div className="scroll tall">{renderTable(sortRows(visible))}</div>}
              {grouped && <div className="scroll tall">{topGroups.map((g) => renderGroup(g, 0))}</div>}
            </div>
          )}

          {tab === 'preview' && (
            <div className="de-card">
              <h4>Предпросмотр на реальном заказе<span className="n">{preview ? preview.count + ' позиций' : 'нет заказов'}</span></h4>
              <div className="row" style={{ marginBottom: 10 }}>
                <div style={{ flex: '1 1 260px' }}>
                  <select value={previewProject?.id ?? ''} onChange={(e) => setPreviewId(e.target.value)}>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.address ? ' · ' + p.address : ''}</option>)}
                  </select>
                </div>
                <span className="muted">Состав сметы заказа: избранные (★) + отмеченные в окне выбора позиции (включая материалы вне расчёта проекта — с фактом вручную) + общие строки отдельным разделом.</span>
              </div>
              {preview ? (
                <>
                  <table>
                    <tbody>
                      <tr><th>Материалы</th><td className="num">{money(preview.est.totals.mat)} ₽</td></tr>
                      {preview.est.totals.markup > 0 && <tr><th>Наценка {cfg.markupPercent}%</th><td className="num">{money(preview.est.totals.markup)} ₽</td></tr>}
                      <tr><th>Работы ×{cfg.laborK.toFixed(2)}</th><td className="num">{money(preview.est.totals.work)} ₽</td></tr>
                      {preview.est.totals.other > 0 && <tr><th>Прочее и общие строки</th><td className="num">{money(preview.est.totals.other)} ₽</td></tr>}
                      {preview.est.totals.vat > 0 && <tr><th>НДС {cfg.vatPercent}%</th><td className="num">{money(preview.est.totals.vat)} ₽</td></tr>}
                      <tr><th>ИТОГО</th><td className="num"><b>{money(preview.est.totals.total)} ₽</b></td></tr>
                    </tbody>
                  </table>
                  <div className="scroll" style={{ marginTop: 10 }}>
                    <table>
                      <thead><tr><th>Позиция</th><th style={{ width: 90 }}>Раздел</th><th style={{ width: 64 }}>Ед.</th><th style={{ width: 80 }}>Кол-во</th><th style={{ width: 96 }}>Цена, ₽</th><th style={{ width: 104 }}>Сумма, ₽</th></tr></thead>
                      <tbody>
                        {preview.est.lines.map((l) => (
                          <tr key={l.key}>
                            <td>{l.name}</td>
                            <td>{l.section === 'mat' ? 'Материалы' : l.section === 'work' ? 'Работы' : 'Прочее'}</td>
                            <td>{l.unit}</td>
                            <td className="num">{l.qty}</td>
                            <td className="num">{money(l.price)}</td>
                            <td className="num">{money(l.sum)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : <div className="empty">Нет заказов для предпросмотра. Создайте проект на экране списка.</div>}
            </div>
          )}
        </div>
      </div>

      <div className="de-status">
        Общих цен: {Object.keys(cfg.prices).length} материалов · {Object.keys(cfg.workPrices).length} работ · переименований {Object.keys(cfg.renames).length} · скрыто {cfg.hidden.length} · групп {Object.keys(cfg.groups).length} · своих работ {cfg.extraWorks.length} · избранных {cfg.favorites.length} · наценка {cfg.markupPercent}% · работы ×{cfg.laborK.toFixed(2)} · НДС {cfg.vatPercent}%
      </div>

      <ExcelImport open={xl} onClose={() => setXl(false)} matLines={slim('mat')} workLines={slim('work')} />
      <RecipientsDialog
        open={tgOpen} onClose={() => setTgOpen(false)}
        token={tg.cfg.token} chatId={tg.cfg.chatId}
        recipients={tg.recipients} found={tg.found} busy={tg.busy}
        onToken={(v) => tg.setCfg({ token: v })} onChatId={(v) => tg.setCfg({ chatId: v })}
        onAdd={(id, title) => tg.addRecipient(id, title)} onRemove={(id) => tg.removeRecipient(id)}
        onFound={(v) => tg.setFound(v)} onBusy={(v) => tg.setBusy(v)}
      />
    </div>
  );
}

/* Выбор позиций сметы по умолчанию для заказа: иерархия групп, точечное применение,
   скрытые в базе позиции не показываются (как раньше), избранные (★) заблокированы. */
export function PositionsPicker({ open, onClose, onAdd, existing, picked, onPick }: {
  open: boolean; onClose: () => void; onAdd?: (rows: EstimateRow[]) => void; existing: string[];
  picked?: string[]; onPick?: (keys: string[]) => void;
}) {
  const cfg = useEstimateConfig((s) => s.cfg);
  const [q, setQ] = useState('');
  const [sec, setSec] = useState<'all' | 'mat' | 'work'>('all');
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [qty, setQty] = useState<Record<string, number>>({});
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [prevOpen, setPrevOpen] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const base = onPick ? Object.fromEntries((picked ?? []).map((k) => [k, true])) : {};
      cfg.favorites.forEach((k) => { base[k] = true; });
      setSel(() => base);
      setCollapsed({});
      setQ(''); setSec('all');
    }
  }
  const favSet = useMemo(() => new Set(cfg.favorites), [cfg.favorites]);
  const strip = (v: string) => dispGroup(v);

  const rows = useMemo(() => {
    const mats = materialCatalog(cfg).filter((n) => !cfg.hidden.includes('m:' + n)).map((n) => ({
      key: 'm:' + n, section: 'mat' as const, name: cfg.renames['m:' + n] ?? n, unit: /кабель|провод|гофр|витая|utp/i.test(n) ? 'м' : 'шт',
      price: cfg.prices[n] ?? DEFAULT_MATERIAL_PRICES[n] ?? 0, group: strip(cfg.groups['m:' + n] ?? classifyItem(n, 'mat')),
    }));
    const works = workCatalog(cfg).filter((w) => !cfg.hidden.includes('w:' + w.code)).map((w) => ({
      key: 'w:' + w.code, section: 'work' as const, name: cfg.renames['w:' + w.code] ?? w.name, unit: w.unit,
      price: cfg.workPrices[w.code] ?? w.price, group: strip(cfg.groups['w:' + w.code] ?? classifyItem(w.name, 'work')),
    }));
    const customs = cfg.custom.filter((r) => !cfg.hidden.includes('c:' + r.id)).map((r) => ({
      key: 'c:' + r.id, section: r.section, name: r.name, unit: r.unit, price: r.price, group: strip(cfg.groups['c:' + r.id] ?? 'Общие строки'),
    }));
    const all = [...mats, ...works, ...customs];
    const s = q.trim().toLowerCase();
    return all
      .filter((r) => (sec === 'all' || r.section === sec) && (!s || r.name.toLowerCase().includes(s) || r.group.toLowerCase().includes(s)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [cfg, q, sec]);

  const groupTree = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      set.add(r.group);
      const parts = r.group.split(' / ');
      for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join(' / '));
    });
    const all = [...set];
    const roots = all.filter((g) => !g.includes(' / ')).sort((a, b) => {
      const ia = DEFAULT_GROUPS.indexOf(a), ib = DEFAULT_GROUPS.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b, 'ru');
    });
    const childrenOf = (p: string) => all
      .filter((g) => g.startsWith(p + ' / ') && !g.slice(p.length + 3).includes(' / '))
      .sort((a, b) => a.localeCompare(b, 'ru'));
    const rowsOf = (g: string) => rows.filter((r) => r.group === g);
    return { all, roots, childrenOf, rowsOf };
  }, [rows]);

  /* Точечное применение: меняются только видимые строки, остальной состав сохраняется. */
  const applyPick = () => {
    const next = new Set(picked ?? []);
    rows.forEach((r) => { if (sel[r.key]) next.add(r.key); else next.delete(r.key); });
    cfg.favorites.forEach((k) => next.add(k));
    onPick?.([...next]);
    onClose();
  };
  const applyAdd = () => {
    const chosen = rows.filter((r) => sel[r.key]);
    onAdd?.(chosen.map((r) => ({ id: newId(), section: r.section === 'work' ? 'work' : 'mat', name: r.name, unit: r.unit, qty: qty[r.key] ?? 1, price: r.price })));
    setSel({});
    onClose();
  };

  const renderPickGroup = (path: string, depth: number): ReactNode => {
    const list = groupTree.rowsOf(path);
    const kids = groupTree.childrenOf(path);
    const isOpenG = !collapsed[path];
    return (
      <div key={path} style={depth ? { marginLeft: depth * 16 } : undefined}>
        <div className={'de-gh' + (isOpenG ? ' open' : '')} onClick={() => setCollapsed((s) => ({ ...s, [path]: !s[path] }))}>
          <span className="car">▶</span><b>{path.split(' / ').pop()}</b>
          {depth > 0 && <span className="muted" style={{ fontSize: 10.5 }}>подгруппа · {path.split(' / ')[0]}</span>}
          <span className="cnt">{list.length}</span>
          {list.length > 0 && (
            <button className="btn mini" onClick={(e) => { e.stopPropagation(); setSel((s) => ({ ...s, ...Object.fromEntries(list.filter((r) => !favSet.has(r.key)).map((r) => [r.key, true])) })); }}>выбрать все</button>
          )}
        </div>
        {isOpenG && list.length > 0 && (
          <table>
            <thead><tr><th style={{ width: 34 }}></th><th>Позиция</th><th style={{ width: 64 }}>Ед.</th><th style={{ width: 96 }}>Цена, ₽</th><th style={{ width: 90 }}>Кол-во</th></tr></thead>
            <tbody>
              {list.map((r) => {
                const fav = favSet.has(r.key);
                return (
                  <tr key={r.key}>
                    <td>
                      <input style={chkBox} type="checkbox" disabled={fav} checked={!!sel[r.key]} title={fav ? 'Избранное: всегда в смете' : undefined}
                        onChange={(e) => setSel((s) => ({ ...s, [r.key]: e.target.checked }))} />
                    </td>
                    <td>{fav && <span className="de-fav" title="Избранное">★ </span>}{r.name}{existing.includes(r.name) && <span className="pill ok" style={{ marginLeft: 6, padding: '1px 7px' }}>уже в заказе</span>}</td>
                    <td>{r.unit}</td>
                    <td className="num">{money(r.price)}</td>
                    <td>{onPick
                      ? <span className="muted">из проекта</span>
                      : <NumInput value={qty[r.key] ?? 1} min={0} step={0.5} onCommit={(v) => setQty((s) => ({ ...s, [r.key]: v }))} style={{ width: '100%' }} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {isOpenG && kids.map((k) => renderPickGroup(k, depth + 1))}
      </div>
    );
  };

  const chosenVisible = rows.filter((r) => sel[r.key]).length;

  if (!open) return null;
  return (
    <Dialog
      title={onPick ? 'Состав сметы заказа' : 'Позиции из сметы по умолчанию'}
      sub={onPick
        ? 'Отметьте строки: количество и цена подтянутся из проекта; материалы, которых нет в расчёте проекта, добавятся строкой с фактом для ручного ввода. ★ — избранные, всегда в смете. Поиск и фильтр не влияют на применение: скрытые ими выбранные ранее позиции останутся в составе.'
        : 'Отметьте нужные позиции и количества — они добавятся в смету этого заказа.'}
      onClose={onClose}
      footer={<>
        <span className="muted">Выбрано из видимых: {chosenVisible}</span>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Закрыть</button>
        <button className="btn pri" disabled={!onPick && chosenVisible === 0} onClick={() => { if (onPick) applyPick(); else applyAdd(); }}>
          {onPick ? 'Применить состав' : `Добавить в заказ (${chosenVisible})`}
        </button>
      </>}
    >
      <div className="de-card">
        <h4>Каталог сметы по умолчанию<span className="n">{rows.length} · ★ {cfg.favorites.length}</span></h4>
        <div className="row" style={{ marginBottom: 9 }}>
          <div style={{ flex: '1 1 220px' }}><input type="text" value={q} placeholder="Поиск…" onChange={(e) => setQ(e.target.value)} /></div>
          <div style={{ width: 170 }}>
            <select value={sec} onChange={(e) => setSec(e.target.value as 'all' | 'mat' | 'work')}>
              <option value="all">Работы и материалы</option><option value="mat">Материалы</option><option value="work">Работы</option>
            </select>
          </div>
          <button className="btn mini" onClick={() => setCollapsed(Object.fromEntries(groupTree.all.map((g) => [g, true])))}>Свернуть все</button>
          <button className="btn mini" onClick={() => setCollapsed({})}>Развернуть все</button>
        </div>
        <div className="scroll tall">{groupTree.roots.map((g) => renderPickGroup(g, 0))}</div>
      </div>
    </Dialog>
  );
}
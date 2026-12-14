import { useEffect, useRef, useState } from 'react';
import { DEFAULT_MATERIAL_PRICES, MATERIAL_CATALOG } from '../calc/prices';
import { useEstimateConfig } from '../state/estimateStore';
import { classifyItem, matchMaterial, matchWork, readEstimateWorkbook, unitPriceOfRow, type PriceRow, type WorkbookData } from '../calc/excelImport';

export const money = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

/* Минимальный контракт строки сметы: хватает и EstLine, и позициям каталога. */
export interface SlimLine { key: string; baseName: string; name: string; unit: string; price: number; }

/* Чекбокс в одну строку: класс check (конвенция index.css) + inline row-direction. */
const chkLabel: React.CSSProperties = { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'flex-start', textAlign: 'left', cursor: 'pointer', fontSize: 12.5, color: '#2b2620', margin: '4px 0', lineHeight: 1.3, fontWeight: 500 };
const chkBox: React.CSSProperties = { width: 15, height: 15, flex: '0 0 15px', margin: 0, accentColor: '#c2622c', cursor: 'pointer', display: 'inline-block' };

/* Стили применяются и к диалогу (.de), и к полноэкранной смете по умолчанию (.de-page).
   Шапки таблиц оформлены в языке скруглённых заголовков групп (de-gh). */
export const EST_CSS = `
.de-scrim{position:fixed;inset:0;z-index:155;display:grid;place-items:center;padding:18px;background:rgba(22,18,14,.62);backdrop-filter:blur(4px)}
.de{--paper:#f6f3ec;--surf:#fffdf8;--surf2:#f1e9db;--ink:#2b2620;--ink2:#6f6455;--line:#e3dacb;--cu:#c2622c;--cu2:#e08a3c;--am:#f5b83d;--te:#0c6e5f;--bl:#1f6fb2;--bad:#c0392b;
  width:min(1180px,100%);max-height:93vh;display:flex;flex-direction:column;overflow:hidden;background:var(--paper);color:var(--ink);
  border:1px solid #d8cdba;border-radius:15px;box-shadow:0 30px 80px rgba(0,0,0,.5);font:14px/1.45 "Segoe UI",system-ui,Arial,sans-serif}
.de-h{display:flex;align-items:center;gap:12px;padding:13px 16px;background:linear-gradient(100deg,#fffdf8,#efe4d2);border-bottom:1px solid var(--line);position:relative}
.de-h::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:2px;background:linear-gradient(90deg,var(--cu),var(--cu2),var(--am),var(--te),var(--bl))}
.de-h b{font-size:15.5px;display:block}
.de-h .sub{font-size:11.5px;color:var(--ink2)}
.de-x{margin-left:auto;width:31px;height:31px;border-radius:9px;border:1px solid var(--line);background:var(--surf);color:var(--ink2);cursor:pointer;transition:.15s}
.de-x:hover{background:var(--bad);color:#fff;border-color:var(--bad);transform:rotate(90deg)}
.de-b{padding:16px;overflow:auto;display:grid;gap:14px}
.de-f{display:flex;gap:9px;align-items:center;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--line);background:linear-gradient(100deg,#efe4d2,#fffdf8)}
.de-card{background:var(--surf);border:1px solid var(--line);border-radius:12px;padding:12px;position:relative}
.de-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(180deg,var(--cu),var(--am),var(--te))}
.de-card>h4{margin:0 0 10px;font-size:11px;letter-spacing:.9px;text-transform:uppercase;color:var(--cu);display:flex;gap:8px;align-items:center}
.de-card>h4 .n{margin-left:auto;background:var(--surf2);border-radius:20px;padding:1px 9px;font-size:10.5px;color:var(--ink2)}
:is(.de,.de-page) input[type=text],:is(.de,.de-page) input[type=number],:is(.de,.de-page) select{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);font:inherit;text-align:left}
:is(.de,.de-page) input:focus,:is(.de,.de-page) select:focus{outline:none;border-color:var(--bl);box-shadow:0 0 0 3px rgba(31,111,178,.16)}
:is(.de,.de-page) input[type=range]{width:100%;accent-color:var(--cu)}
:is(.de,.de-page) .row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
:is(.de,.de-page) .btn{padding:7px 12px;border-radius:9px;border:1px solid var(--line);background:#fff;color:var(--ink);font:600 12.5px/1 inherit;cursor:pointer;transition:.15s}
:is(.de,.de-page) .btn:hover{border-color:var(--cu);color:var(--cu);transform:translateY(-1px)}
:is(.de,.de-page) .btn:disabled{opacity:.45;cursor:not-allowed;transform:none}
:is(.de,.de-page) .btn.pri{background:linear-gradient(135deg,var(--cu),var(--cu2));color:#fff;border-color:transparent;box-shadow:0 6px 18px rgba(194,98,44,.34)}
:is(.de,.de-page) .btn.pri:hover{color:#fff;filter:brightness(1.07)}
:is(.de,.de-page) .btn.te{background:linear-gradient(135deg,var(--te),#16a085);color:#fff;border-color:transparent}
:is(.de,.de-page) .btn.te:hover{color:#fff}
:is(.de,.de-page) .btn.dgr{color:var(--bad);border-color:#e9c6c1}
:is(.de,.de-page) .btn.mini{padding:4px 9px;font-size:11.5px}
:is(.de,.de-page) .muted{color:var(--ink2);font-size:11.5px}
:is(.de,.de-page) .pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:20px;font-size:11.5px;border:1px solid var(--line);background:#fff;color:var(--ink2)}
:is(.de,.de-page) .pill.ok{color:#1c7a4a;border-color:#bfe6cf;background:#f0fbf4}
:is(.de,.de-page) .pill.bad{color:var(--bad);border-color:#e9c6c1;background:#fdeeec}
/* separate+spacing0 обязателен: при border-collapse:collapse скругления не рисуются. */
:is(.de,.de-page) table{width:100%;border-collapse:separate;border-spacing:0;font-size:12.5px;table-layout:fixed}
:is(.de,.de-page) td{padding:6px 8px;text-align:left;vertical-align:middle;border-bottom:1px solid var(--line);overflow:hidden;text-overflow:ellipsis;background:transparent}
:is(.de,.de-page) td + td{border-left:1px solid var(--line)}
/* Шапка — как заголовки групп: градиент, скругления крайних ячеек, без боковых рамок, не выделяется мышью. */
:is(.de,.de-page) th{padding:7px 9px;text-align:left;vertical-align:middle;background:linear-gradient(100deg,#f3ecdf,#fdfaf3);border:none;border-bottom:1px solid var(--line);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:var(--ink2);user-select:none;-webkit-user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
:is(.de,.de-page) thead tr th:first-child{border-top-left-radius:10px;border-bottom-left-radius:10px}
:is(.de,.de-page) thead tr th:last-child{border-top-right-radius:10px;border-bottom-right-radius:10px}
:is(.de,.de-page) .de-gh + table{margin-top:6px}
:is(.de,.de-page) td.num{text-align:right;font-variant-numeric:tabular-nums}
:is(.de,.de-page) td input[type=text]{min-width:0}
:is(.de,.de-page) .scroll{max-height:320px;overflow:auto}
:is(.de,.de-page) .scroll.tall{max-height:440px}
.de-b::-webkit-scrollbar,:is(.de,.de-page) .scroll::-webkit-scrollbar,.de-side::-webkit-scrollbar,.de-main::-webkit-scrollbar{width:11px;height:11px}
.de-b::-webkit-scrollbar-track,:is(.de,.de-page) .scroll::-webkit-scrollbar-track,.de-side::-webkit-scrollbar-track,.de-main::-webkit-scrollbar-track{background:#ece3d3;border-radius:9px}
.de-b::-webkit-scrollbar-thumb,:is(.de,.de-page) .scroll::-webkit-scrollbar-thumb,.de-side::-webkit-scrollbar-thumb,.de-main::-webkit-scrollbar-thumb{background:linear-gradient(180deg,var(--cu2,#e08a3c),var(--cu,#c2622c));border-radius:9px;border:2px solid #ece3d3}
.de-b,:is(.de,.de-page) .scroll,.de-side,.de-main{scrollbar-width:thin;scrollbar-color:#c2622c #ece3d3}
:is(.de,.de-page) label.check{display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;text-align:left !important;gap:8px !important;font-size:12.5px !important;color:var(--ink) !important;margin:4px 0 !important}
:is(.de,.de-page) label.check > input[type=checkbox]{width:15px !important;height:15px !important;flex:0 0 15px !important;margin:0 !important;accent-color:#c2622c !important;display:inline-block !important}
:is(.de,.de-page) .empty{padding:16px;text-align:center;color:var(--ink2);font-size:12.5px;border:1px dashed var(--line);border-radius:10px;background:#fff}
.de-gh{display:flex;align-items:center;gap:9px;padding:8px 10px;margin-top:8px;border:1px solid var(--line);border-radius:10px;background:linear-gradient(100deg,#f3ecdf,#fffdf8);cursor:pointer;user-select:none;transition:.15s}
.de-gh:first-child{margin-top:0}
.de-gh:hover{border-color:var(--cu2)}
.de-gh.over{border-color:var(--te);background:#eef7f1;box-shadow:inset 0 0 0 2px rgba(12,110,95,.25)}
.de-gh .car{width:16px;display:grid;place-items:center;color:var(--cu);transition:transform .18s;font-size:11px}
.de-gh.open .car{transform:rotate(90deg)}
.de-gh b{font-size:12.5px}
.de-gh .cnt{margin-left:auto;background:#fff;border:1px solid var(--line);border-radius:20px;padding:1px 9px;font-size:10.5px;color:var(--ink2)}
:is(.de,.de-page) tr[draggable=true]{cursor:grab}
:is(.de,.de-page) tr.drag{opacity:.45}
:is(.de,.de-page) tr.over td{border-top:2px solid var(--te)}
:is(.de,.de-page) .grip{color:var(--ink2);cursor:grab}
`;

export function Dialog({ title, sub, onClose, footer, children }: { title: string; sub: string; onClose: () => void; footer: React.ReactNode; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="de-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{EST_CSS}</style>
      <div className="de" role="dialog" aria-modal="true" aria-label={title}>
        <div className="de-h">
          <div><b>{title}</b><div className="sub">{sub}</div></div>
          <button className="de-x" onClick={onClose} title="Закрыть (Esc)">✕</button>
        </div>
        <div className="de-b">{children}</div>
        <div className="de-f">{footer}</div>
      </div>
    </div>
  );
}

interface Props { open: boolean; onClose: () => void; matLines: SlimLine[]; workLines: SlimLine[]; }

/* Импорт Excel редактирует СМЕТУ ПО УМОЛЧАНИЮ (общие цены/названия/каталог/группы). */
export default function ExcelImport({ open, onClose, matLines, workLines }: Props) {
  const cfg = useEstimateConfig((s) => s.cfg);
  const patch = useEstimateConfig((s) => s.patch);
  const [wb, setWb] = useState<WorkbookData | null>(null);
  const [fileName, setFileName] = useState('');
  const [matSel, setMatSel] = useState<Record<string, number>>({});
  const [workSel, setWorkSel] = useState<Record<string, number>>({});
  const [packs, setPacks] = useState<Record<number, number>>({});
  const [addNew, setAddNew] = useState(true);
  const [rename, setRename] = useState(false);
  const [regroup, setRegroup] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) setMsg(null); }, [open]);

  const onFile = async (f: File | null) => {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const data = await readEstimateWorkbook(f);
      if (!data.materials.length && !data.works.length) throw new Error('Не найдены листы «Таблица_Электрика» / «Расходники_Электрика».');
      setWb(data); setFileName(f.name);
      const ms: Record<string, number> = {};
      matLines.forEach((l) => { ms[l.key] = matchMaterial(l.baseName, data.materials); });
      const ws: Record<string, number> = {};
      workLines.forEach((l) => { ws[l.key] = matchWork(l.key.slice(2), data.works); });
      setMatSel(ms); setWorkSel(ws); setPacks({});
      setMsg({ ok: true, text: `Прочитано: работ ${data.works.length}, материалов ${data.materials.length}` });
    } catch (e) {
      setWb(null); setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  const rowOf = (rows: PriceRow[], sel: Record<string, number>, key: string) => {
    const i = sel[key];
    return i != null && i >= 0 ? rows[i] : undefined;
  };
  const packOf = (r: PriceRow) => packs[r.idx] ?? r.pack;

  const known = new Set([...MATERIAL_CATALOG, ...cfg.extraMaterials]);
  const fresh = wb ? wb.materials.filter((r) => !known.has(r.name)) : [];

  const apply = () => {
    if (!wb) return;
    const prices: Record<string, number> = { ...cfg.prices };
    const workPrices: Record<string, number> = { ...cfg.workPrices };
    const renames: Record<string, string> = { ...cfg.renames };
    const groups: Record<string, string> = { ...cfg.groups };
    let np = 0, nw = 0;
    matLines.forEach((l) => {
      const r = rowOf(wb.materials, matSel, l.key);
      if (!r) return;
      prices[l.baseName] = unitPriceOfRow(r, packOf(r)); np++;
      if (rename) renames[l.key] = r.name;
      if (regroup) groups[l.key] = classifyItem(r.name, 'mat');
    });
    workLines.forEach((l) => {
      const r = rowOf(wb.works, workSel, l.key);
      if (!r) return;
      workPrices[l.key.slice(2)] = r.price; nw++;
      if (rename) renames[l.key] = r.name;
      if (regroup) groups[l.key] = classifyItem(r.name, 'work');
    });
    const extra = [...cfg.extraMaterials];
    if (addNew) {
      fresh.forEach((r) => {
        if (!extra.includes(r.name)) extra.push(r.name);
        prices[r.name] = unitPriceOfRow(r, 0);
        groups['m:' + r.name] = classifyItem(r.name, 'mat');
      });
    }
    patch({ prices, workPrices, renames, groups, extraMaterials: extra, source: fileName });
    setMsg({ ok: true, text: `Смета по умолчанию обновлена: цен материалов ${np}, работ ${nw}${addNew ? ', новых позиций ' + fresh.length : ''}. Заказы не изменены.` });
  };

  if (!open) return null;
  return (
    <Dialog
      title="Импорт Excel → Смета по умолчанию"
      sub="Файл редактирует общую смету: цены, названия, каталог и группы. Конкретные заказы не изменяются."
      onClose={onClose}
      footer={<>
        <span className="muted">{cfg.source ? 'Источник: ' + cfg.source : 'Источник не задан'}</span>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Закрыть</button>
        <button className="btn pri" disabled={!wb} onClick={apply}>Применить к смете по умолчанию</button>
      </>}
    >
      <div className="de-card">
        <h4>Файл прайса<span className="n">{wb ? wb.sheetNames.length + ' листа' : 'не выбран'}</span></h4>
        <div className="row">
          <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.xls" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} />
          <button className="btn te" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Читаю…' : 'Выбрать файл'}</button>
          {msg && <span className={msg.ok ? 'pill ok' : 'pill bad'}>{msg.text}</span>}
        </div>
        <div className="row" style={{ marginTop: 9 }}>
          <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={addNew} onChange={(e) => setAddNew(e.target.checked)} /><span>Добавить новые позиции прайса в каталог ({fresh.length})</span></label>
          <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} /><span>Переименовать позиции под прайс</span></label>
          <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={regroup} onChange={(e) => setRegroup(e.target.checked)} /><span>Разложить по группам по типу</span></label>
        </div>
      </div>

      {wb && (
        <>
          <div className="de-card">
            <h4>Материалы сметы по умолчанию<span className="n">{matLines.length}</span></h4>
            <div className="scroll">
              <table>
                <colgroup><col /><col style={{ width: 88 }} /><col style={{ width: 96 }} /><col style={{ width: 96 }} /></colgroup>
                <thead><tr><th>Позиция / строка прайса</th><th>Фасовка</th><th>Было, ₽</th><th>Станет, ₽</th></tr></thead>
                <tbody>
                  {matLines.map((l) => {
                    const r = rowOf(wb.materials, matSel, l.key);
                    return (
                      <tr key={l.key}>
                        <td>
                          <div className="muted" style={{ marginBottom: 4 }}>{l.name} · {l.unit}</div>
                          <select value={matSel[l.key] ?? -1} onChange={(e) => setMatSel((m) => ({ ...m, [l.key]: Number(e.target.value) }))} title={r?.name ?? ''}>
                            <option value={-1}>— не сопоставлено —</option>
                            {wb.materials.map((row) => <option key={row.idx} value={row.idx}>{row.name} — {money(row.price)} ₽/{row.unit}</option>)}
                          </select>
                        </td>
                        <td>{r && r.pack > 1
                          ? <input type="number" min={1} value={packOf(r)} onChange={(e) => setPacks((p) => ({ ...p, [r.idx]: Number(e.target.value) || 0 }))} />
                          : <span className="muted">{r ? r.pack : '—'}</span>}</td>
                        <td className="num">{money(cfg.prices[l.baseName] ?? DEFAULT_MATERIAL_PRICES[l.baseName] ?? 0)}</td>
                        <td className="num"><b>{r ? money(unitPriceOfRow(r, packOf(r))) : '—'}</b></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="de-card">
            <h4>Работы сметы по умолчанию<span className="n">{workLines.length}</span></h4>
            <div className="scroll">
              <table>
                <colgroup><col /><col style={{ width: 96 }} /></colgroup>
                <thead><tr><th>Работа / строка прайса</th><th>Станет, ₽</th></tr></thead>
                <tbody>
                  {workLines.map((l) => {
                    const r = rowOf(wb.works, workSel, l.key);
                    return (
                      <tr key={l.key}>
                        <td>
                          <div className="muted" style={{ marginBottom: 4 }}>{l.name} · {l.unit}</div>
                          <select value={workSel[l.key] ?? -1} onChange={(e) => setWorkSel((m) => ({ ...m, [l.key]: Number(e.target.value) }))} title={r?.name ?? ''}>
                            <option value={-1}>— не сопоставлено —</option>
                            {wb.works.map((row) => <option key={row.idx} value={row.idx}>{row.name} — {money(row.price)} ₽/{row.unit}</option>)}
                          </select>
                        </td>
                        <td className="num"><b>{r ? money(r.price) : '—'}</b></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!wb && !busy && <div className="empty">Выберите .xlsx — смета по умолчанию обновится, а заказы останутся прежними.</div>}
    </Dialog>
  );
}
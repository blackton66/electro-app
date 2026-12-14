import { useEffect, useMemo, useRef, useState } from 'react';
import { buildEstimateHtml, DEFAULT_DOC_OPTIONS, docFileName, docMoney, docTotals, loadDocOptions, saveDocOptions, ACCENTS, type EstimateDocOptions } from '../state/estimateDoc';
import { tgMessage, useTelegram, type EstimateLine, type EstimateTotalsView } from '../state/telegram';
import SendComposer from './SendDialog';

const chkLabel: React.CSSProperties = { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'flex-start', textAlign: 'left', cursor: 'pointer', fontSize: 12.5, color: '#2b2620', margin: '4px 0', lineHeight: 1.3, fontWeight: 500 };
const chkBox: React.CSSProperties = { width: 15, height: 15, flex: '0 0 15px', margin: 0, accentColor: '#c2622c', cursor: 'pointer', display: 'inline-block' };
const RICH_HINT = 'Формат: **жирный**, *курсив*, _подчёркнутый_, # заголовок, ## подзаголовок; строка с тире в начале — подпункт.';

/* Печатный слой для окна печати: внутренние поля листа не зависят от @page
   (sheet padding 6mm), таблицы fixed-layout не вылезают, строки/итоги не рвутся. */
const PRINT_EXTRA = [
  '<style>',
  '@page{size:A4 portrait;margin:10mm}',
  '@media print{',
  ':root{--fs:11.5px;--pad:4px 6px}',
  'html,body{height:auto !important;background:#fff}',
  'body{padding:0 !important}',
  '.sheet{max-width:none;width:auto;margin:0;padding:0 6mm;border:none;border-radius:0;box-shadow:none;overflow:visible !important}',
  '.head{padding:14px 0;border-radius:0}',
  '.object>div{padding:8px 0}',
  '.intro{margin:10px 0 0}',
  '.kpis{padding:10px 0 0;gap:8px}',
  '.sec{padding:11px 0 0}',
  '.totals{margin:11px 0 0}',
  '.terms{padding:11px 0 0}',
  '.sign{padding:11px 0 0;gap:16px}',
  'footer{margin-top:11px;padding:9px 0;background:transparent}',
  '.tbl{table-layout:fixed !important}',
  '.tbl th{white-space:normal}',
  '.tbl .nm{overflow-wrap:anywhere;white-space:normal}',
  '.tbl .n,.tbl .u{white-space:nowrap}',
  '.tbl tr,.kpi,.totals,.sign,.grand{break-inside:avoid}',
  '.tbl thead{display:table-header-group}',
  '.tbl tfoot{display:table-footer-group}',
  '.head,.kpi,.chip,.grand,.tbl th,.totals,.sec-sum{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
  '}',
  '</style>',
].join('');

const CSS = `
.ep-scrim{position:fixed;inset:0;z-index:170;display:grid;place-items:center;padding:14px;background:radial-gradient(900px 520px at 20% 6%,rgba(194,98,44,.3),transparent 62%),radial-gradient(760px 460px at 86% 94%,rgba(12,110,95,.26),transparent 60%),rgba(20,16,12,.66);backdrop-filter:blur(5px);animation:epIn .18s ease}
@keyframes epIn{from{opacity:0}to{opacity:1}}
@keyframes epUp{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
.ep{--paper:#f6f3ec;--surf:#fffdf8;--surf2:#f1e9db;--ink:#2b2620;--mut:#6f6455;--line:#e3dacb;--cu:#c2622c;--cu2:#e08a3c;--am:#f5b83d;--te:#0c6e5f;--bl:#1f6fb2;--ok:#2fbf71;--bad:#c0392b;
  width:min(1420px,100%);height:min(94vh,1000px);max-height:94vh;display:flex;flex-direction:column;overflow:hidden;background:var(--paper);color:var(--ink);border:1px solid #d8cdba;border-radius:16px;box-shadow:0 34px 90px rgba(0,0,0,.5);font:14px/1.45 "Segoe UI",system-ui,Arial,sans-serif;animation:epUp .22s cubic-bezier(.2,.8,.2,1)}
.ep-h{flex:0 0 auto;display:flex;align-items:center;gap:12px;padding:11px 16px;background:linear-gradient(100deg,#fffdf8,#efe4d2);border-bottom:1px solid var(--line);position:relative;flex-wrap:wrap}
.ep-h::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:2px;background:linear-gradient(90deg,var(--cu),var(--cu2),var(--am),var(--te),var(--bl))}
.ep-h .ic{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;color:#fff;font-size:16px;background:linear-gradient(135deg,var(--cu),var(--cu2));box-shadow:0 6px 16px rgba(194,98,44,.34)}
.ep-h b{font-size:15.5px;display:block}
.ep-h .sub{font-size:11.5px;color:var(--mut)}
.ep-kpi{display:flex;gap:8px;flex-wrap:wrap}
.ep-kpi div{background:#fff;border:1px solid var(--line);border-radius:9px;padding:4px 10px;font-size:11.5px;color:var(--mut)}
.ep-kpi b{display:block;font-size:13px;color:var(--cu);font-variant-numeric:tabular-nums}
.ep-x{margin-left:auto;width:31px;height:31px;border-radius:9px;border:1px solid var(--line);background:var(--surf);color:var(--mut);cursor:pointer;transition:.15s}
.ep-x:hover{background:var(--bad);color:#fff;border-color:var(--bad);transform:rotate(90deg)}
.ep-body{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:322px minmax(0,1fr)}
.ep-side{min-height:0;overflow:auto;border-right:1px solid var(--line);background:linear-gradient(180deg,#fffdf8,#f3ecdf);padding:12px;text-align:left}
.ep-side h5{margin:14px 0 7px;font-size:10.5px;letter-spacing:1px;text-transform:uppercase;color:var(--cu);display:flex;align-items:center;gap:7px}
.ep-side h5:first-child{margin-top:0}
.ep-side h5::before{content:"";width:7px;height:7px;border-radius:2px;background:linear-gradient(135deg,var(--cu),var(--am))}
.ep-side label:not(.check){display:block;font-size:11px;color:var(--mut);margin:8px 0 3px;text-align:left}
.ep-side label.check,.ep-side label:has(> input[type=checkbox]){display:flex !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;text-align:left !important;gap:8px !important}
.ep-side label.check > input[type=checkbox],.ep-side label:has(> input[type=checkbox]) > input[type=checkbox]{width:15px !important;height:15px !important;flex:0 0 15px !important;margin:0 !important;accent-color:#c2622c !important;display:inline-block !important}
.ep input[type=text],.ep input[type=date],.ep input[type=number],.ep select,.ep textarea{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);font:inherit;text-align:left}
.ep textarea{min-height:74px;resize:vertical;line-height:1.4}
.ep input:focus,.ep select:focus,.ep textarea:focus{outline:none;border-color:var(--bl);box-shadow:0 0 0 3px rgba(31,111,178,.16)}
.ep input[type=range]{width:100%;accent-color:var(--cu)}
.ep input[type=color]{width:44px;height:32px;padding:0;border:1px solid var(--line);border-radius:8px;background:#fff;cursor:pointer}
.ep .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.ep .g2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.ep .g2>div{min-width:0}
.ep .sw{display:flex;gap:6px;flex-wrap:wrap}
.ep .sw button{width:24px;height:24px;border-radius:7px;border:2px solid transparent;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.18)}
.ep .sw button.on{border-color:var(--ink);transform:scale(1.1)}
.ep .btn{padding:7px 12px;border-radius:9px;border:1px solid var(--line);background:#fff;color:var(--ink);font:600 12.5px/1 inherit;cursor:pointer;transition:.15s;flex:0 0 auto}
.ep .btn:hover{border-color:var(--cu);color:var(--cu);transform:translateY(-1px)}
.ep .btn:disabled{opacity:.45;cursor:not-allowed;transform:none}
.ep .btn.pri{background:linear-gradient(135deg,var(--cu),var(--cu2));color:#fff;border-color:transparent;box-shadow:0 6px 18px rgba(194,98,44,.34)}
.ep .btn.pri:hover{color:#fff;filter:brightness(1.07)}
.ep .btn.te{background:linear-gradient(135deg,var(--te),#16a085);color:#fff;border-color:transparent}
.ep .btn.te:hover{color:#fff}
.ep .btn.bl{background:linear-gradient(135deg,var(--bl),#4aa3e8);color:#fff;border-color:transparent}
.ep .btn.bl:hover{color:#fff}
.ep .btn.mini{padding:4px 9px;font-size:11.5px}
.ep .mut{color:var(--mut);font-size:11.5px}
.ep .hint{color:var(--mut);font-size:10.5px;margin-top:3px}
.ep .pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:20px;font-size:11.5px;border:1px solid var(--line);background:#fff;color:var(--mut);flex:0 0 auto}
.ep .pill.ok{color:#1c7a4a;border-color:#bfe6cf;background:#f0fbf4}
.ep .pill.bad{color:var(--bad);border-color:#e9c6c1;background:#fdeeec}
.ep-main{min-height:0;overflow:hidden;display:flex;flex-direction:column;background:#ded4c4}
.ep-bar{flex:0 0 auto;display:flex;gap:8px;align-items:center;padding:8px 12px;background:linear-gradient(100deg,#f3ecdf,#fffdf8);border-bottom:1px solid var(--line);flex-wrap:wrap}
.ep-tabs{display:flex;gap:5px}
.ep-tab{padding:6px 12px;border-radius:8px;border:1px solid var(--line);background:#fff;cursor:pointer;font:600 12px/1 inherit;color:var(--mut)}
.ep-tab.on{background:linear-gradient(135deg,var(--cu),var(--cu2));color:#fff;border-color:transparent}
.ep-stage{flex:1 1 auto;min-height:0;overflow:auto;padding:18px;display:block;background:radial-gradient(700px 400px at 30% 0%,rgba(255,255,255,.5),transparent 60%),#ded4c4}
.ep-zoom{margin:0 auto;position:relative}
.ep-frame{border:none;background:#fff;border-radius:10px;box-shadow:0 18px 46px rgba(30,22,14,.34);transform-origin:top left;display:block}
.ep-msg{width:min(680px,100%);margin:0 auto;background:#eeffde;border-radius:14px 14px 14px 5px;padding:14px 16px;white-space:pre-wrap;font-size:13px;color:#1d2419;box-shadow:0 12px 30px rgba(30,22,14,.28)}
.ep-f{flex:0 0 auto;display:flex;gap:9px;align-items:center;flex-wrap:wrap;padding:10px 16px;border-top:1px solid var(--line);background:linear-gradient(100deg,#efe4d2,#fffdf8)}
.ep-f .note{flex:1 1 240px;min-width:0;color:var(--mut);font-size:11.5px}
.ep-side::-webkit-scrollbar,.ep-stage::-webkit-scrollbar{width:11px;height:11px}
.ep-side::-webkit-scrollbar-track,.ep-stage::-webkit-scrollbar-track{background:#ece3d3;border-radius:9px}
.ep-side::-webkit-scrollbar-thumb,.ep-stage::-webkit-scrollbar-thumb{background:linear-gradient(180deg,var(--cu2),var(--cu));border-radius:9px;border:2px solid #ece3d3}
.ep-side::-webkit-scrollbar-thumb:hover,.ep-stage::-webkit-scrollbar-thumb:hover{background:linear-gradient(180deg,var(--am),var(--cu2))}
.ep-side,.ep-stage{scrollbar-width:thin;scrollbar-color:var(--cu) #ece3d3}
.ep-logo{display:flex;gap:9px;align-items:center}
.ep-logo img{width:40px;height:40px;object-fit:contain;background:#fff;border:1px solid var(--line);border-radius:9px}
@media(max-width:1000px){.ep-body{grid-template-columns:1fr;grid-template-rows:minmax(0,38vh) minmax(0,1fr)}.ep-side{border-right:none;border-bottom:1px solid var(--line)}}
`;

interface Props {
  open: boolean;
  onClose: () => void;
  project: string;
  address: string;
  lines: (EstimateLine & { calcQty?: number })[];
  totals: EstimateTotalsView & { other?: number };
}

export default function EstimatePreview({ open, onClose, project, address, lines, totals }: Props) {
  const tg = useTelegram();
  const [o, setO] = useState<EstimateDocOptions>(() => loadDocOptions());
  const [tab, setTab] = useState<'doc' | 'msg'>('doc');
  const [device, setDevice] = useState<'a4' | 'mobile'>('a4');
  const [zoom, setZoom] = useState(0.86);
  const [sendOpen, setSendOpen] = useState(false);
  const [withFile, setWithFile] = useState(true);
  const [note, setNote] = useState('');
  const [docH, setDocH] = useState(1200);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof EstimateDocOptions>(k: K, v: EstimateDocOptions[K]) => setO((s) => ({ ...s, [k]: v }));

  useEffect(() => { if (open) { setO(loadDocOptions()); setNote(''); } }, [open]);
  useEffect(() => { saveDocOptions(o); }, [o]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !sendOpen) onClose(); };
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, sendOpen]);

  const html = useMemo(() => buildEstimateHtml({ project, address, lines, totals, options: o }), [project, address, lines, totals, o]);
  const msg = useMemo(() => tgMessage(project, address, lines, totals).replace(/<[^>]+>/g, ''), [project, address, lines, totals, o]);
  const t = docTotals(totals, o.discountPercent);
  const sizeKb = Math.max(1, Math.round(new Blob([html]).size / 1024));
  const frameW = device === 'a4' ? 900 : 390;

  const measure = () => {
    const d = frameRef.current?.contentDocument;
    if (d && d.body) setDocH(Math.max(600, d.body.scrollHeight + 48));
  };
  useEffect(() => {
    if (!open || tab !== 'doc') return;
    const t1 = window.setTimeout(measure, 40);
    const t2 = window.setTimeout(measure, 260);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [html, device, open, tab]);

  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = docFileName(project, o);
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setNote('HTML сохранён');
  };
  const print = () => {
    const doc = html.replace('</head>', PRINT_EXTRA + '</head>');
    const w = window.open('', '_blank');
    if (!w) {
      const iw = frameRef.current?.contentWindow;
      if (iw) { iw.focus(); iw.print(); setNote('Браузер заблокировал окно печати — напечатали из предпросмотра'); }
      else setNote('Печать недоступна: разрешите всплывающие окна для этого сайта');
      return;
    }
    w.document.open();
    w.document.write(doc);
    w.document.close();
    const run = () => { w.focus(); w.print(); };
    if (w.document.readyState === 'complete') setTimeout(run, 300);
    else w.onload = () => setTimeout(run, 300);
    setNote('Открыто окно печати: A4, поля листа + внутренние 6 мм, таблицы не вылезают');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(html); setNote('HTML скопирован в буфер'); }
    catch {
      const ta = document.createElement('textarea'); ta.value = html; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); setNote('HTML скопирован'); } catch { setNote('Буфер недоступен — используйте «Скачать HTML»'); }
      document.body.removeChild(ta);
    }
  };
  const onLogo = (f: File | null) => {
    if (!f) return;
    if (f.size > 260_000) { setNote('Логотип больше 250 КБ — выберите файл поменьше'); return; }
    const r = new FileReader();
    r.onload = () => { set('logo', String(r.result ?? '')); setNote('Логотип добавлен'); };
    r.readAsDataURL(f);
    if (logoRef.current) logoRef.current.value = '';
  };
  const send = (file: boolean) => { setWithFile(file); setSendOpen(true); };
  const scrollBottom = () => {
    const el = document.querySelector('.ep-stage');
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };
  const scrollTop = () => {
    const el = document.querySelector('.ep-stage');
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!open) return null;
  return (
    <div className="ep-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{CSS}</style>
      <div className="ep" role="dialog" aria-modal="true" aria-label="Смета для заказчика">
        <div className="ep-h">
          <span className="ic">📄</span>
          <div><b>Смета для заказчика</b><div className="sub">{project}{address ? ' · ' + address : ''} · настройки оформления сохраняются</div></div>
          <div className="ep-kpi">
            <div>Позиций<b>{lines.length}</b></div>
            <div>Материалы<b>{docMoney(t.mat)} ₽</b></div>
            <div>Работы<b>{docMoney(t.work)} ₽</b></div>
            <div>Итого<b>{docMoney(t.grand)} ₽</b></div>
          </div>
          <button className="ep-x" onClick={onClose} title="Закрыть (Esc)">✕</button>
        </div>

        <div className="ep-body">
          <div className="ep-side">
            <h5>Документ</h5>
            <label>Заголовок</label>
            <input type="text" value={o.title} onChange={(e) => set('title', e.target.value)} />
            <div className="g2">
              <div><label>№ договора</label><input type="text" value={o.contractNo} placeholder="б/н" onChange={(e) => set('contractNo', e.target.value)} /></div>
              <div><label>Дата сметы</label><input type="date" value={o.docDate} onChange={(e) => set('docDate', e.target.value)} /></div>
            </div>
            <label>Действительна, дней · {o.validDays}</label>
            <input type="range" min={3} max={60} value={o.validDays} onChange={(e) => set('validDays', Number(e.target.value))} />
            <label>Скидка, % · {docMoney(o.discountPercent)}</label>
            <input type="range" min={0} max={20} step={0.5} value={o.discountPercent} onChange={(e) => set('discountPercent', Number(e.target.value))} />

            <h5>Исполнитель</h5>
            <label>Название / ФИО</label>
            <input type="text" value={o.company} onChange={(e) => set('company', e.target.value)} />
            <div className="hint">{RICH_HINT}</div>
            <div className="g2">
              <div><label>Телефон</label><input type="text" value={o.phone} placeholder="+7 900 000-00-00" onChange={(e) => set('phone', e.target.value)} /></div>
              <div><label>E-mail</label><input type="text" value={o.email} placeholder="mail@site.ru" onChange={(e) => set('email', e.target.value)} /></div>
            </div>
            <label>Сайт / Telegram</label>
            <input type="text" value={o.site} placeholder="@master · site.ru" onChange={(e) => set('site', e.target.value)} />
            <label>Подпись в смете</label>
            <input type="text" value={o.signer} placeholder="Сергей · +7 900 000-00-00" onChange={(e) => set('signer', e.target.value)} />
            <label>Логотип</label>
            <div className="ep-logo">
              {o.logo ? <img src={o.logo} alt="Логотип" /> : <span className="mut">нет — используются инициалы</span>}
              <button className="btn mini" onClick={() => logoRef.current?.click()}>Загрузить</button>
              {o.logo && <button className="btn mini" onClick={() => set('logo', '')}>Убрать</button>}
              <input ref={logoRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => onLogo(e.target.files?.[0] ?? null)} />
            </div>

            <h5>Оформление</h5>
            <label>Акцентный цвет</label>
            <div className="row">
              <input type="color" value={o.accent} onChange={(e) => set('accent', e.target.value)} />
              <div className="sw">
                {ACCENTS.map((c) => <button key={c} className={o.accent.toLowerCase() === c ? 'on' : ''} style={{ background: c }} title={c} onClick={() => set('accent', c)} />)}
              </div>
            </div>
            <div className="g2">
              <div><label>Тема</label>
                <select value={o.theme} onChange={(e) => set('theme', e.target.value as EstimateDocOptions['theme'])}>
                  <option value="paper">Тёплая бумага</option><option value="light">Светлая</option><option value="graphite">Графит</option>
                </select>
              </div>
              <div><label>Плотность</label>
                <select value={o.density} onChange={(e) => set('density', e.target.value as EstimateDocOptions['density'])}>
                  <option value="compact">Плотная</option><option value="normal">Обычная</option><option value="wide">Просторная</option>
                </select>
              </div>
            </div>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.showKpis} onChange={(e) => set('showKpis', e.target.checked)} /><span>Карточки итогов в шапке</span></label>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.groupSections} onChange={(e) => set('groupSections', e.target.checked)} /><span>Разделы «Материалы» и «Работы»</span></label>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.showUnitPrice} onChange={(e) => set('showUnitPrice', e.target.checked)} /><span>Показывать цену за единицу</span></label>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.showCalcQty} onChange={(e) => set('showCalcQty', e.target.checked)} /><span>Колонка «Расчёт» (объём по плану)</span></label>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.showMarkup} onChange={(e) => set('showMarkup', e.target.checked)} /><span>Строка наценки</span></label>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.showVat} onChange={(e) => set('showVat', e.target.checked)} /><span>Строка НДС</span></label>
            <label className="check" style={chkLabel}><input style={chkBox} type="checkbox" checked={o.showWorkK} onChange={(e) => set('showWorkK', e.target.checked)} /><span>Пояснение про коэффициент работ</span></label>

            <h5>Тексты</h5>
            <label>Вступление</label>
            <textarea value={o.intro} onChange={(e) => set('intro', e.target.value)} />
            <div className="hint">{RICH_HINT}</div>
            <label>Условия (каждая строка — пункт; строка с тире в начале — подпункт)</label>
            <textarea value={o.terms} style={{ minHeight: 120 }} onChange={(e) => set('terms', e.target.value)} />
            <div className="hint">{RICH_HINT}</div>
            <label>Примечание в подвале</label>
            <input type="text" value={o.footerNote} onChange={(e) => set('footerNote', e.target.value)} />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn mini" onClick={() => { setO({ ...DEFAULT_DOC_OPTIONS, docDate: new Date().toISOString().slice(0, 10) }); setNote('Оформление сброшено к шаблону'); }}>Сбросить оформление</button>
            </div>
          </div>

          <div className="ep-main">
            <div className="ep-bar">
              <div className="ep-tabs">
                <button className={tab === 'doc' ? 'ep-tab on' : 'ep-tab'} onClick={() => setTab('doc')}>Документ</button>
                <button className={tab === 'msg' ? 'ep-tab on' : 'ep-tab'} onClick={() => setTab('msg')}>Сообщение в чат</button>
              </div>
              <span style={{ flex: 1 }} />
              {tab === 'doc' && <>
                <div className="ep-tabs">
                  <button className={device === 'a4' ? 'ep-tab on' : 'ep-tab'} onClick={() => setDevice('a4')}>A4</button>
                  <button className={device === 'mobile' ? 'ep-tab on' : 'ep-tab'} onClick={() => setDevice('mobile')}>Телефон</button>
                </div>
                <label className="mut" style={{ margin: 0, display: 'inline-flex', flexDirection: 'row', alignItems: 'center', gap: 6 }}>Масштаб {Math.round(zoom * 100)}%</label>
                <input type="range" min={0.5} max={1.2} step={0.02} value={zoom} style={{ width: 110 }} onChange={(e) => setZoom(Number(e.target.value))} />
                <button className="btn mini" onClick={scrollTop} title="К началу документа">↑</button>
                <button className="btn mini" onClick={scrollBottom} title="К итогам и подписям">↓</button>
              </>}
              <span className="pill">{sizeKb} КБ</span>
            </div>
            <div className="ep-stage">
              {tab === 'doc'
                ? <div className="ep-zoom" style={{ width: Math.round(frameW * zoom), height: Math.round(docH * zoom) }}>
                    <iframe ref={frameRef} className="ep-frame" title="Предпросмотр сметы" srcDoc={html} onLoad={measure}
                      style={{ width: frameW, height: docH, transform: `scale(${zoom})` }} />
                  </div>
                : <div className="ep-msg">{msg}</div>}
            </div>
          </div>
        </div>

        <div className="ep-f">
          <span className="note">{note || 'Печать открывает отдельное окно: A4 с полями, внутренний gutter 6 мм у листа, таблицы с фиксированной раскладкой колонок — документ печатается многостранично без обрезки краёв.'}</span>
          <button className="btn" onClick={() => void copy()}>Копировать HTML</button>
          <button className="btn" onClick={download}>Скачать HTML</button>
          <button className="btn bl" onClick={print} disabled={tab !== 'doc'}>Печать / PDF</button>
          <button className="btn" onClick={() => send(false)}>Только сообщение</button>
          <button className="btn pri" onClick={() => send(true)}>Отправить с файлом</button>
        </div>
      </div>

      <SendComposer
        open={sendOpen} onClose={() => setSendOpen(false)}
        project={project} address={address} lines={lines} totals={totals} html={html}
        cfg={tg.cfg} recipients={tg.recipients} initialWithFile={withFile} onBusy={(v) => tg.setBusy(v)}
      />
    </div>
  );
}
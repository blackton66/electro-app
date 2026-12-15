/* Единый механизм печати приложения: печатаем НЕ экран, а автономный документ,
   собранный из данных. Не зависит от CSS экрана, visibility-хаков и смеси версий.
   Окно печати → если popup заблокирован, скрытый iframe того же документа. */

export const escHtml = (s: unknown) =>
  String(s ?? '')
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;')
    .split('"').join('&quot;');

const BASE_CSS = `
@page{size:A4 portrait;margin:12mm 10mm}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#111;font:12px/1.4 "Segoe UI",Arial,sans-serif}
h1{font-size:17px;margin:0 0 2px}
h2{font-size:12.5px;margin:12px 0 5px;border-bottom:2px solid #c2622c;padding-bottom:3px;page-break-after:avoid}
.sub{font-size:10px;color:#555;margin:0 0 8px}
.kpis{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 8px}
.kpi{border:1px solid #bbb;border-radius:6px;padding:4px 8px;min-width:96px;page-break-inside:avoid}
.kpi b{display:block;font-size:14px}
.kpi span{font-size:9px;color:#555}
ul{margin:0 0 8px;padding-left:16px}
li{margin-bottom:2px;font-size:10.5px}
table{width:100%;border-collapse:collapse;font-size:10px;margin:0 0 10px}
th,td{border:1px solid #999;padding:3px 5px;text-align:left;vertical-align:top}
th{background:#ececec;font-size:9px;text-transform:uppercase;letter-spacing:.3px}
td.n,th.n{text-align:right;white-space:nowrap}
tr{page-break-inside:avoid}
thead{display:table-header-group}
tfoot{display:table-footer-group}
.total td{font-weight:700;background:#f3f3f3}
.tags{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 10px}
.tag{border:1px solid #333;padding:2px 6px;font-size:9.5px;font-family:monospace;background:#fff;page-break-inside:avoid}
.mut{color:#555;font-size:9.5px}
.pg{page-break-after:always}
.pg:last-child{page-break-after:auto}
`;

const deliver = (doc: string): boolean => {
  const run = (w: Window) => { w.focus(); w.print(); };
  const w = window.open('', '_blank');
  if (w) {
    w.document.open(); w.document.write(doc); w.document.close();
    if (w.document.readyState === 'complete') setTimeout(() => run(w), 250);
    else w.onload = () => setTimeout(() => run(w), 250);
    return true;
  }
  /* Popup заблокирован: тот же документ в скрытом iframe — печать не теряется. */
  let f = document.getElementById('printkit-frame') as HTMLIFrameElement | null;
  if (!f) {
    f = document.createElement('iframe');
    f.id = 'printkit-frame';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
  }
  const d = f.contentDocument;
  if (!d) return false;
  d.open(); d.write(doc); d.close();
  const fw = f.contentWindow;
  if (!fw) return false;
  setTimeout(() => run(fw), 250);
  return true;
};

/* Печать собранного тела документа (таблицы/заголовки в разметке BASE_CSS). */
export function printStandalone(bodyHtml: string, title = 'Печать', extraCss = ''): boolean {
  const doc = '<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>' + escHtml(title) + '</title><style>' + BASE_CSS + extraCss + '</style></head><body>' + bodyHtml + '</body></html>';
  return deliver(doc);
}

/* Печать готового полного HTML-документа (смета заказчику): его собственные
   стили и print-правила сохраняются, добавляем только страховку цветов. */
export function printRawDocument(html: string): boolean {
  const doc = html.replace('</head>', '<style>@media print{.head,.kpi,.chip,.grand,.tbl th,.totals,.sec-sum{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head>');
  return deliver(doc);
}
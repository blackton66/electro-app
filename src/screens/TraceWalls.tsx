import { useEffect, useMemo, useRef, useState } from 'react';
import { newId } from '../model/helpers';
import type { Wall } from '../model/types';
import { useAppStore } from '../state/store';
import { db } from '../state/db';
import { defaultSettings, templatesDb } from '../state/templatesDb';
import { fmtLen, unitLabel, useDisplayUnit } from '../state/units';

type Tool = 'none' | 'ref' | 'add';
interface Pt { x: number; y: number }
interface Seg {
  id: number;
  x1: number; y1: number; x2: number; y2: number;
  thick: number;      // px оригинала
  included: boolean;
}
interface TraceOptions { minLen: number; ortho: boolean }

/* Распознавание стен без ML: градации → порог Оцу → связные компоненты → PCA-ось → отрезок.
   Все координаты — в пикселях ОРИГИНАЛА изображения. Т-/Г-стыки не линейны и отбрасываются. */
function analyzeImage(src: CanvasImageSource, w: number, h: number, opts: TraceOptions): Seg[] {
  const canvas = document.createElement('canvas');
  const k = Math.min(1, 1400 / Math.max(w, h));
  const W = Math.max(1, Math.round(w * k));
  const H = Math.max(1, Math.round(h * k));
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(src, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;

  const gray = new Uint8ClampedArray(W * H);
  const hist = new Array(256).fill(0);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const g = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
    gray[p] = g; hist[g]++;
  }

  const total = W * H;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, wF = 0, maxVar = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) { maxVar = v; thr = t; }
  }

  const mask = new Uint8Array(W * H);
  for (let p = 0; p < mask.length; p++) mask[p] = gray[p] < thr ? 1 : 0;

  const label = new Int32Array(W * H).fill(-1);
  const segs: Seg[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start] >= 0) continue;
    const pixels: number[] = [];
    label[start] = 1; stack.push(start);
    while (stack.length) {
      const cur = stack.pop()!;
      pixels.push(cur);
      const cx = cur % W, cy = (cur / W) | 0;
      if (cx > 0 && mask[cur - 1] && label[cur - 1] < 0) { label[cur - 1] = 1; stack.push(cur - 1); }
      if (cx < W - 1 && mask[cur + 1] && label[cur + 1] < 0) { label[cur + 1] = 1; stack.push(cur + 1); }
      if (cy > 0 && mask[cur - W] && label[cur - W] < 0) { label[cur - W] = 1; stack.push(cur - W); }
      if (cy < H - 1 && mask[cur + W] && label[cur + W] < 0) { label[cur + W] = 1; stack.push(cur + W); }
    }
    if (pixels.length < 40) continue;

    let sx = 0, sy = 0;
    for (const p of pixels) { sx += p % W; sy += (p / W) | 0; }
    const mx = sx / pixels.length, my = sy / pixels.length;
    let cxx = 0, cyy = 0, cxy = 0;
    for (const p of pixels) {
      const dx = (p % W) - mx, dy = ((p / W) | 0) - my;
      cxx += dx * dx; cyy += dy * dy; cxy += dx * dy;
    }
    cxx /= pixels.length; cyy /= pixels.length; cxy /= pixels.length;
    const tr = cxx + cyy, dt = cxx * cyy - cxy * cxy;
    const disc = Math.sqrt(Math.max(0, tr * tr / 4 - dt));
    const l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
    if (l1 <= 0) continue;
    if (Math.sqrt(l1) / Math.max(1e-6, Math.sqrt(l2)) < 3.5) continue;

    let vx: number, vy: number;
    if (Math.abs(cxy) > 1e-9) { vx = l1 - cyy; vy = cxy; }
    else if (cxx >= cyy) { vx = 1; vy = 0; }
    else { vx = 0; vy = 1; }
    const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl;

    let tmin = Infinity, tmax = -Infinity;
    for (const p of pixels) {
      const t = ((p % W) - mx) * vx + (((p / W) | 0) - my) * vy;
      if (t < tmin) tmin = t;
      if (t > tmax) tmax = t;
    }
    const len = tmax - tmin;
    const thick = pixels.length / Math.max(1, len);
    if (len < opts.minLen * k || thick < 1.5 || thick > 60) continue;

    const ax = mx + vx * tmin, ay = my + vy * tmin;
    let bx = mx + vx * tmax, by = my + vy * tmax;
    if (opts.ortho) {
      const deg = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
      const n = ((deg % 90) + 90) % 90;
      const snapped = n < 8 ? deg - n : n > 82 ? deg + (90 - n) : deg;
      const rad = snapped * Math.PI / 180;
      bx = ax + Math.cos(rad) * len;
      by = ay + Math.sin(rad) * len;
    }
    segs.push({
      id: segs.length + 1,
      x1: ax / k, y1: ay / k, x2: bx / k, y2: by / k,
      thick: thick / k,
      included: true,
    });
  }
  return segs;
}

function distToSeg(p: Pt, s: Seg): number {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const L2 = dx * dx + dy * dy || 1;
  let t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  const qx = s.x1 + t * dx, qy = s.y1 + t * dy;
  return Math.hypot(p.x - qx, p.y - qy);
}

export default function TraceWalls({ onBack }: { onBack: () => void }) {
  const createProject = useAppStore((s) => s.createProject);
  const openProject = useAppStore((s) => s.openProject);
  const loadList = useAppStore((s) => s.loadList);
  const unit = useDisplayUnit();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [segs, setSegs] = useState<Seg[]>([]);
  const [tool, setTool] = useState<Tool>('none');
  const [pending, setPending] = useState<Pt | null>(null);
  const [ref, setRef] = useState<{ a: Pt; b: Pt } | null>(null);
  const [refMeters, setRefMeters] = useState('3');
  const [minLen, setMinLen] = useState(60);
  const [ortho, setOrtho] = useState(true);
  const [busy, setBusy] = useState(false);

  const mmPerPx = useMemo(() => {
    if (!ref) return 0;
    const px = Math.hypot(ref.b.x - ref.a.x, ref.b.y - ref.a.y);
    const m = parseFloat(refMeters.replace(',', '.'));
    if (!px || !Number.isFinite(m) || m <= 0) return 0;
    return (m * 1000) / px;
  }, [ref, refMeters]);

  /* Вся геометрия (segs/ref/pending) — в px оригинала; холст рисует через setTransform(scale). */
  const draw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const scale = img ? c.width / img.naturalWidth : 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    if (img) {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.drawImage(img, 0, 0);
    }
    const lw = 2 / scale;
    if (ref) {
      ctx.strokeStyle = '#1f6fb2'; ctx.lineWidth = lw; ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.beginPath(); ctx.moveTo(ref.a.x, ref.a.y); ctx.lineTo(ref.b.x, ref.b.y); ctx.stroke();
      ctx.setLineDash([]);
    }
    segs.forEach((s) => {
      ctx.strokeStyle = s.included ? '#27ae60' : 'rgba(120,120,120,.5)';
      ctx.lineWidth = Math.max(2, s.thick * 0.6) / scale;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    });
    if (pending) {
      ctx.strokeStyle = '#e67e22'; ctx.lineWidth = lw; ctx.setLineDash([4 / scale, 4 / scale]);
      ctx.beginPath(); ctx.arc(pending.x, pending.y, 4 / scale, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  useEffect(() => { draw(); }); // eslint-disable-line react-hooks/exhaustive-deps

  const loadFile = (f: File | null) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    const image = new Image();
    image.onload = () => {
      setImg(image);
      setSegs([]);
      setRef(null);
      setPending(null);
      URL.revokeObjectURL(url);
    };
    image.src = url;
  };

  const detect = () => {
    if (!img) return;
    setBusy(true);
    setTimeout(() => {
      const found = analyzeImage(img, img.naturalWidth, img.naturalHeight, { minLen, ortho });
      setSegs(found);
      setBusy(false);
    }, 30);
  };

  /* клик → координаты в px оригинала */
  const canvasPoint = (e: React.MouseEvent): Pt => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const sx = img ? img.naturalWidth / r.width : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sx };
  };

  const onCanvasClick = (e: React.MouseEvent) => {
    const p = canvasPoint(e);
    if (tool === 'ref') {
      if (!pending) setPending(p);
      else { setRef({ a: pending, b: p }); setPending(null); setTool('none'); }
      return;
    }
    if (tool === 'add') {
      if (!pending) setPending(p);
      else {
        setSegs((s) => [...s, { id: (s[s.length - 1]?.id ?? 0) + 1, x1: pending.x, y1: pending.y, x2: p.x, y2: p.y, thick: 6, included: true }]);
        setPending(null);
      }
      return;
    }
    const pickR = img ? 10 * (img.naturalWidth / canvasRef.current!.getBoundingClientRect().width) : 10;
    let best: Seg | null = null; let bestD = pickR;
    for (const s of segs) {
      const d = distToSeg(p, s);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (best) setSegs((list) => list.map((x) => (x.id === best!.id ? { ...x, included: !x.included } : x)));
  };

  const included = segs.filter((s) => s.included);

  const buildWalls = (): Wall[] => {
    if (!mmPerPx) return [];
    return included.map((s, i) => ({
      id: newId(),
      name: 'Стена ' + (i + 1),
      x1: Math.round(s.x1 * mmPerPx), y1: Math.round(s.y1 * mmPerPx),
      x2: Math.round(s.x2 * mmPerPx), y2: Math.round(s.y2 * mmPerPx),
      thickness: Math.min(600, Math.max(40, Math.round(s.thick * mmPerPx) || 100)),
      type: 'partition' as const,
    }));
  };

  const saveTemplate = async () => {
    const walls = buildWalls();
    if (!walls.length) { alert('Нет включённых отрезков или не задан масштаб.'); return; }
    const name = prompt('Название шаблона:', 'Шаблон ' + new Date().toLocaleDateString('ru-RU'));
    if (!name) return;
    await templatesDb.templates.add({ name: name.trim(), createdAt: Date.now(), walls, openings: [], rooms: [], settings: defaultSettings() });
    alert('Шаблон сохранён: ' + name.trim());
  };

  const createFromWalls = async () => {
    const walls = buildWalls();
    if (!walls.length) { alert('Нет включённых отрезков или не задан масштаб.'); return; }
    const name = prompt('Название проекта:', 'Проект по чертежу');
    if (!name) return;
    const id = await createProject(name.trim(), '', 'Квартира');
    const p = await db.projects.get(id);
    if (p) {
      await db.projects.put({ ...p, data: { ...p.data, walls, rooms: [], openings: [] } });
      await loadList();
    }
    await openProject(id);
  };

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-mark">🖼</div>
        <div>
          <h1>Распознать стены с чертежа</h1>
          <p className="muted">Компьютерный или ручной план → калибровка масштаба → отрезки стен → шаблон или проект · единицы: {unitLabel(unit)}</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={onBack}>← Назад</button>
      </header>

      <div className="card">
        <div className="actions">
          <label className="btn" style={{ cursor: 'pointer' }}>
            Загрузить изображение<input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { loadFile(e.target.files?.[0] ?? null); if (fileRef.current) fileRef.current.value = ''; }} />
          </label>
          <label>Мин. длина, px<input type="number" min={20} value={minLen} onChange={(e) => setMinLen(Number(e.target.value) || 60)} style={{ width: 80 }} /></label>
          <label className="check"><input type="checkbox" checked={ortho} onChange={(e) => setOrtho(e.target.checked)} />Доводить до гориз./верт.</label>
          <button className="btn primary" disabled={!img || busy} onClick={detect}>{busy ? 'Распознаю…' : '⚡ Распознать стены'}</button>
          <button className="btn" disabled={!img} onClick={() => { setTool(tool === 'ref' ? 'none' : 'ref'); setPending(null); }}>{tool === 'ref' ? 'Отмена калибровки' : '📏 Калибровка (2 клика)'}</button>
          <button className="btn" disabled={!img} onClick={() => { setTool(tool === 'add' ? 'none' : 'add'); setPending(null); }}>{tool === 'add' ? 'Отмена рисования' : '✏️ Добавить отрезок (2 клика)'}</button>
        </div>
        <div className="actions" style={{ marginTop: 8 }}>
          <label>Известная длина линии, м<input value={refMeters} onChange={(e) => setRefMeters(e.target.value)} style={{ width: 80 }} /></label>
          <span className="muted small">{mmPerPx ? `масштаб: ${mmPerPx.toFixed(1)} мм/px` : 'масштаб не задан — проведи калибровку по стене известной длины'}</span>
          <button className="btn" disabled={!mmPerPx || !included.length} onClick={() => void saveTemplate()}>💾 Сохранить как шаблон</button>
          <button className="btn primary" disabled={!mmPerPx || !included.length} onClick={() => void createFromWalls()}>🏗 Создать проект</button>
        </div>
        <div className="muted small" style={{ marginTop: 6 }}>
          Клик по отрезку на холсте включает/выключает его (зелёный = войдёт в стены). Т- и Г-стыки детектор не склеивает —
          дорисуй такие стены инструментом «Добавить отрезок». Толщина стены берётся из толщины линии чертежа.
        </div>
      </div>

      <div className="card">
        <canvas
          ref={canvasRef}
          width={img ? Math.min(1200, img.naturalWidth) : 800}
          height={img ? Math.round((Math.min(1200, img.naturalWidth) * img.naturalHeight) / img.naturalWidth) : 500}
          onClick={onCanvasClick}
          style={{ width: '100%', border: '1px solid #d5dde6', borderRadius: 8, cursor: tool !== 'none' ? 'crosshair' : 'pointer', background: '#fff' }}
        />
        {!img && <p className="muted" style={{ marginTop: 8 }}>Загрузи план (скрин, фото, скан) — и распознай стены.</p>}
      </div>

      {segs.length > 0 && (
        <div className="card">
          <h2>Отрезки ({included.length} из {segs.length})</h2>
          <table className="table">
            <thead><tr><th>№</th><th className="num">Длина, {unitLabel(unit)}</th><th className="num">Толщина, {unitLabel(unit)}</th><th>Включён</th><th /></tr></thead>
            <tbody>
              {segs.map((s) => (
                <tr key={s.id}>
                  <td>{s.id}</td>
                  <td className="num">{mmPerPx ? fmtLen(Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * mmPerPx, unit) : '—'}</td>
                  <td className="num">{mmPerPx ? fmtLen(s.thick * mmPerPx, unit) : '—'}</td>
                  <td><input type="checkbox" checked={s.included} onChange={() => setSegs((l) => l.map((x) => (x.id === s.id ? { ...x, included: !x.included } : x)))} /></td>
                  <td><button className="btn mini danger" onClick={() => setSegs((l) => l.filter((x) => x.id !== s.id))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
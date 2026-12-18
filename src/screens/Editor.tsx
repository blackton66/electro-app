import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Circuit, CircuitType, ElecPoint, Link, Opening, OpeningKind, PointKind, ProjectFile, ProjectSettings, Pt, Room, RoomKind, RouteMode, Tool, Wall, WallType } from '../model/types';
import { APPLIANCE_PRESETS, BREAKER_OPTIONS, CIRCUIT_TYPES, KIND_LABEL, POINT_KINDS, ROOM_KINDS, ROUTE_MODES, ROUTE_OFFSETS, WALL_PRESETS, appliancePreset, circuitColor, circuitInfo, kindInfo, roomColor, routeModeInfo } from '../model/constants';
import { blockKinds, blockPosts, isBlockKind, isSwitchPoint, newId, resizeKeys, roomAreaM2 } from '../model/helpers';
import { bindToWalls, innerSpan, movePointSmart, rebindPoints, setWallAngleDeg, setWallAxisLen, setWallInnerLen, setWallStart, wallAngleDeg, wallLen } from '../geometry/walls';
import { snapJunction, snapLightToCenter } from '../geometry/snap';
import { reconcileRooms, rectsInterArea, roomAtPoint, roomRects, roomsNearPoint, splitRoomsByWall } from '../geometry/rooms';
import { buildRouting, switchPostIndexes } from '../geometry/routing';
import { calcAll } from '../calc/electric';
import { useAppStore } from '../state/store';
import PlanSvg, { type LabelFilter } from '../ui/PlanSvg';
import PrintSheet from '../ui/PrintSheet';
import Elevations from '../ui/Elevations';
import Iso3d from '../ui/Iso3d';
import NumInput from '../ui/NumInput';
import Calc from './Calc';
import PanelBoard from './PanelBoard';
import Snapshots from '../ui/Snapshots';

const DEFAULT_BUNDLE_GAP = 20;
const DEFAULT_LINE_WIDTH = 1.5;
const isTransit = (w: string) => w.includes('трасса идёт через');
function fillKinds(src: PointKind[], n: number, def: PointKind): PointKind[] { const out = src.slice(0, n); while (out.length < n) out.push(def); return out; }
function fillStr(src: string[], n: number): string[] { const out = src.slice(0, n); while (out.length < n) out.push(''); return out; }
const withRouting = (p: ProjectFile): ProjectFile => {
  const basePts = p.data.points.filter((x) => !(x.kind === 'junction' && x.auto));
  const res = buildRouting({ ...p.data, points: basePts });
  return { ...p, data: { ...p.data, points: [...basePts, ...res.points], links: res.links, routing: { segments: res.segments, warnings: res.warnings, calculatedAt: res.calculatedAt } } };
};
const secHead: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '7px 2px', background: 'transparent', border: 'none', borderBottom: '1px solid #e6dfd2', cursor: 'pointer', fontSize: 11, fontWeight: 700, letterSpacing: '.7px', textTransform: 'uppercase', color: '#c2622c', textAlign: 'left' };
const secBody: React.CSSProperties = { padding: '9px 2px 4px', display: 'flex', flexDirection: 'column' };
const caret: React.CSSProperties = { display: 'inline-block', width: 10, fontSize: 10, color: '#c2622c', transition: 'transform .15s' };
const badge: React.CSSProperties = { marginLeft: 'auto', background: '#efe9dd', borderRadius: 10, padding: '1px 8px', fontSize: 10, color: '#55636f', fontWeight: 700 };
function Sec({ title, open, onToggle, count, children }: { title: string; open: boolean; onToggle: () => void; count?: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 4 }}>
      <button style={secHead} onClick={onToggle}>
        <span style={{ ...caret, transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>{title}
        {count ? <span style={badge}>{count}</span> : null}
      </button>
      {open && <div style={secBody}>{children}</div>}
    </div>
  );
}
const HELP: { t: string; rows: [string, string][] }[] = [
  { t: 'Инструменты', rows: [['Выбор', 'клик — выделить; тянуть (>5 px) — переместить'], ['Стена', 'клик — начало, клик/Enter — конец; стрелки — нудж; HUD — точная длина и угол'], ['Дверь / Окно', 'клик по стене: дверь 900 (трасса проходит), окно 1400'], ['Зона', 'клик внутри контура — зона из стен; протяжка — ручная зона'], ['Светильник', 'липнет к центру комнаты'], ['Коробка', 'липнет к углу (200 мм от двух стен) или над розеткой/выключателем'], ['Силовой прибор', 'кнопка прибора в «Точках», затем клик по плану: розетка прибора + отдельная силовая линия; сечение и автомат по току']] },
  { t: 'Размеры стен', rows: [['Просвет (внутр.)', 'длина по осям минус половины толщин стен на концах = внутренний размер помещения'], ['Длина по осям', 'геометрическая длина оси стены'], ['Угол', '0° → вправо, 90° → вниз; правка поворачивает конец вокруг начала']] },
  { t: 'Привязки точек', rows: [['Размеры точек', 'зелёные размерные цепи за гранью стены: см от внутреннего края стены; светильники — проекции на две ближайшие стены'], ['Отключение', 'галка «Размеры/привязки точек» в разделе «Вид и кабели»'], ['Печать', 'на листах плана размеры точек печатаются (галка «размеры точек» в окне печати) + таблица привязок'], ['Развертки', 'кнопка «Развертки»: общий лист всех граней стен и постенно; высоты в см от чистового пола']] },
  { t: 'Видимость', rows: [['Глаз у линии', 'скрыть трассу линии; точки скрываются вместе с ней, если включена опция'], ['Изолировать', 'оставить только выделенную линию'], ['Типы точек', 'отдельные переключатели: розетки, выключатели, свет, бра, щиты, коробки, слаботочка'], ['Показать всё', 'сброс всех скрытий']] },
  { t: 'Клавиши', rows: [['Esc', 'сброс инструмента / отмена трассы'], ['Enter', 'завершить стену / сохранить трассу'], ['Стрелки', 'нудж конца стены 10 мм (Shift 100)'], ['Ctrl+Z', 'отменить'], ['Ctrl+S', 'сохранить'], ['Delete', 'удалить выделенное'], ['Пробел / СКМ', 'панорама'], ['Колесо', 'масштаб']] },
];

export default function Editor() {
  const current = useAppStore((s) => s.current);
  const dirty = useAppStore((s) => s.dirty);
  const saveCurrent = useAppStore((s) => s.saveCurrent);
  const closeProject = useAppStore((s) => s.closeProject);
  const updateCurrent = useAppStore((s) => s.updateCurrent);
  const undo = useAppStore((s) => s.undo);
  const canUndo = useAppStore((s) => s.past.length > 0);
  const takeSnapshot = useAppStore((s) => s.takeSnapshot);
  const [tool, setTool] = useState<Tool>('select');
  const [appliance, setAppliance] = useState<string | null>(null);
  const [sel, setSel] = useState<{ type: 'room' | 'point' | 'circuit' | 'wall' | 'opening' | 'link'; id: string } | null>(null);
  const [editLinkId, setEditLinkId] = useState<string | null>(null);
  const [view, setView] = useState<'edit' | 'calc' | 'panel'>('edit');
  const [cName, setCName] = useState('');
  const [cType, setCType] = useState<CircuitType>('socket');
  const [autoRecalc, setAutoRecalc] = useState(true);
  const [showRouting, setShowRouting] = useState(true);
  const [showDrops, setShowDrops] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [labelFilter, setLabelFilter] = useState<LabelFilter>({ socket: true, switch: false, light: false, junction: true, room: true });
  const [showTags, setShowTags] = useState(false);
  const [showBundles, setShowBundles] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showPointDims, setShowPointDims] = useState(true);
  const [mono, setMono] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [elevOpen, setElevOpen] = useState(false);
  const [isoOpen, setIsoOpen] = useState(false);
    const [snapOpen, setSnapOpen] = useState(false);
  const [hiddenCircuits, setHiddenCircuits] = useState<string[]>([]);
  const [hiddenKinds, setHiddenKinds] = useState<PointKind[]>([]);
  const [hidePointsWithCircuit, setHidePointsWithCircuit] = useState(true);
  const [bundleGap, setBundleGap] = useState(DEFAULT_BUNDLE_GAP);
  const [lineWidth, setLineWidth] = useState(DEFAULT_LINE_WIDTH);
  const [openSec, setOpenSec] = useState<Record<string, boolean>>({ tools: true, route: true, walls: false, points: true, lines: true, view: true, obj: false });
  const tog = (k: string) => setOpenSec((s) => ({ ...s, [k]: !s[k] }));
  const togCircuit = (id: string) => setHiddenCircuits((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const togKind = (k: PointKind) => setHiddenKinds((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const showAll = () => { setHiddenCircuits([]); setHiddenKinds([]); };
  const isolate = (id: string) => setHiddenCircuits((current?.data.circuits ?? []).filter((c) => c.id !== id).map((c) => c.id));

  const patchRoom = (id: string, patch: Partial<Room>) => updateCurrent((p) => ({
    ...p, data: {
      ...p.data, rooms: p.data.rooms.map((r) => {
        if (r.id !== id) return r;
        const nr: Room = { ...r, ...patch };
        if (r.rects && (patch.x !== undefined || patch.y !== undefined)) {
          const dx = (patch.x ?? r.x) - r.x, dy = (patch.y ?? r.y) - r.y;
          nr.rects = r.rects.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy }));
        }
        if (r.rects && (patch.w !== undefined || patch.h !== undefined)) nr.rects = undefined;
        if (patch.w !== undefined || patch.h !== undefined) nr.areaMm2 = (patch.w ?? nr.w) * (patch.h ?? nr.h);
        return nr;
      }),
    },
  }));
  const patchWall = (id: string, patch: Partial<Wall>) => updateCurrent((p) => {
    const walls = p.data.walls.map((w) => (w.id === id ? { ...w, ...patch } : w));
    return { ...p, data: { ...p.data, walls, points: rebindPoints(p.data.points, walls) } };
  });
  const patchWallsFn = (fn: (walls: Wall[]) => Wall[]) => updateCurrent((p) => {
    const walls = fn(p.data.walls);
    return { ...p, data: { ...p.data, walls, points: rebindPoints(p.data.points, walls) } };
  });
  const patchOpening = (id: string, patch: Partial<Opening>) => updateCurrent((p) => ({ ...p, data: { ...p.data, openings: p.data.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) } }));
  const patchPoint = (id: string, patch: Partial<ElecPoint>) => updateCurrent((p) => {
    const points = p.data.points.map((x) => (x.id === id ? { ...x, ...patch } : x));
    return { ...p, data: { ...p.data, points: rebindPoints(points, p.data.walls) } };
  });
  const patchCircuit = (id: string, patch: Partial<Circuit>) => updateCurrent((p) => ({ ...p, data: { ...p.data, circuits: p.data.circuits.map((c) => (c.id === id ? { ...c, ...patch } : c)) } }));
  const patchLink = (id: string, patch: Partial<Link>) => updateCurrent((p) => ({ ...p, data: { ...p.data, links: p.data.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) } }));
  const patchSettings = (patch: Partial<ProjectSettings>) => updateCurrent((p) => ({ ...p, data: { ...p.data, settings: { ...p.data.settings, ...patch } } }));

  /* Общий потолок применяется ко всем комнатам без индивидуальной высоты;
     светильники и коробки следуют потолку своей комнаты. */
  const applyGlobalCeiling = (v: number) => updateCurrent((p) => {
    const rooms = p.data.rooms.map((r) => (r.heightManual ? r : { ...r, heightMm: v }));
    const ceilOf = (rid: string) => rooms.find((r) => r.id === rid)?.heightMm ?? v;
    const points = p.data.points.map((pt) => (pt.kind === 'light' || pt.kind === 'junction' ? { ...pt, heightMm: ceilOf(pt.roomId) } : pt));
    return { ...p, data: { ...p.data, settings: { ...p.data.settings, ceilingMm: v }, rooms, points } };
  });
  const setRoomHeight = (id: string, v: number, manual: boolean) => updateCurrent((p) => {
    const rooms = p.data.rooms.map((r) => (r.id === id ? { ...r, heightMm: v, heightManual: manual } : r));
    const points = p.data.points.map((pt) => (pt.roomId === id && (pt.kind === 'light' || pt.kind === 'junction') ? { ...pt, heightMm: v } : pt));
    return { ...p, data: { ...p.data, rooms, points } };
  });

  const snapBox = (x: number, y: number) => {
    const d = current?.data;
    if (!d) return { x: Math.round(x), y: Math.round(y) };
    const devices = d.points.filter((q) => !q.auto && (q.kind === 'socket' || q.kind === 'switch' || q.kind === 'weak' || q.kind === 'bra'));
    const s = snapJunction(d.walls, devices, d.settings.wallOffsetMm, x, y);
    return { x: s.x, y: s.y };
  };

  const addWall = (x1: number, y1: number, x2: number, y2: number) => updateCurrent((p) => {
    const w: Wall = { id: newId(), name: 'Стена ' + (p.data.walls.length + 1), x1, y1, x2, y2, thickness: p.data.settings.newWallThicknessMm, type: p.data.settings.newWallType };
    const walls = [...p.data.walls, w];
    const rooms = splitRoomsByWall(p.data.rooms, w);
    const points = p.data.points.map((pt) => (pt.roomId && rooms.some((r) => r.id === pt.roomId) ? pt : { ...pt, roomId: roomsNearPoint(rooms, pt.x, pt.y, 150)[0] ?? '' }));
    return { ...p, data: { ...p.data, walls, rooms, points } };
  });
  const fillRoom = (x: number, y: number) => updateCurrent((p) => {
    const r = roomAtPoint(p.data.walls, x, y, p.data.settings.ceilingMm, Math.min(0.5, p.data.settings.minRoomAreaM2));
    if (!r) { setTimeout(() => alert('Точка не внутри замкнутого контура. Состыкуйте концы стен или нажмите «Комнаты из стен».'), 0); return p; }
    if (p.data.rooms.some((q) => rectsInterArea(q, r) > 0.5 * (r.areaMm2 ?? r.w * r.h))) { setTimeout(() => alert('Эта область уже покрыта существующей зоной.'), 0); return p; }
    const rooms = [...p.data.rooms, { ...r, manual: true, name: 'Комната ' + (p.data.rooms.length + 1) }];
    const points = p.data.points.map((pt) => (pt.roomId ? pt : { ...pt, roomId: roomsNearPoint(rooms, pt.x, pt.y, 150)[0] ?? '' }));
    return { ...p, data: { ...p.data, rooms, points } };
  });
  const fitRoomToWalls = (id: string) => updateCurrent((p) => {
    const r = p.data.rooms.find((q) => q.id === id);
    if (!r) return p;
    const nr = roomAtPoint(p.data.walls, r.x + r.w / 2, r.y + r.h / 2, p.data.settings.ceilingMm, Math.min(0.5, p.data.settings.minRoomAreaM2));
    if (!nr) { setTimeout(() => alert('Центр зоны не внутри замкнутого контура — подвиньте зону или достройте стены.'), 0); return p; }
    return { ...p, data: { ...p.data, rooms: p.data.rooms.map((q) => (q.id === id ? { ...q, x: nr.x, y: nr.y, w: nr.w, h: nr.h, areaMm2: nr.areaMm2, rects: nr.rects } : q)) } };
  });
  const addOpening = (kind: OpeningKind, wallId: string, along: number) => updateCurrent((p) => {
    const w = p.data.walls.find((q) => q.id === wallId);
    if (!w) return p;
    const width = kind === 'door' ? 900 : 1400;
    const o: Opening = { id: newId(), kind, wallId, along: Math.max(0, Math.min(along - width / 2, Math.max(0, wallLen(w) - width))), width };
    return { ...p, data: { ...p.data, openings: [...p.data.openings, o] } };
  });
  const addRoom = (x: number, y: number, w: number, h: number) => updateCurrent((p) => {
    const r: Room = { id: newId(), name: 'Комната ' + (p.data.rooms.length + 1), kind: 'living', manual: true, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), heightMm: p.data.settings.ceilingMm };
    return { ...p, data: { ...p.data, rooms: [...p.data.rooms, r] } };
  });
  const addPoint = (k: PointKind, x: number, y: number) => {
    const info = kindInfo(k);
    const preset = k === 'socket' && appliance ? appliancePreset(appliance) : undefined;
    const id = newId();
    const d0 = current?.data;
    let placed = { x: Math.round(x), y: Math.round(y) };
    let forcedRoom = '';
    if (k === 'junction') placed = snapBox(x, y);
    if (k === 'light' && d0 && d0.settings.snapCenter !== false) {
      const c = snapLightToCenter(d0.rooms, x, y);
      placed = { x: c.x, y: c.y };
      forcedRoom = c.roomId;
    }
    updateCurrent((p) => {
      const bind = k === 'socket' || k === 'switch' || k === 'weak' || k === 'bra' || k === 'panel' ? bindToWalls(p.data.walls, placed.x, placed.y, 500) : null;
      let pxv = placed.x, pyv = placed.y;
      if (bind) {
        const w = p.data.walls.find((q) => q.id === bind.wallId);
        if (w) { const L = wallLen(w) || 1; const t = Math.min(Math.max(bind.along, 0), L) / L; pxv = Math.round(w.x1 + (w.x2 - w.x1) * t); pyv = Math.round(w.y1 + (w.y2 - w.y1) * t); }
      }
      const near = roomsNearPoint(p.data.rooms, pxv, pyv, 150);
      const panels = p.data.points.filter((q) => q.kind === 'panel');
      let circuits = p.data.circuits;
      let circuitId = sel?.type === 'circuit' ? sel.id : '';
      if (preset) {
        const cid = newId();
        circuits = [...circuits, { id: cid, name: preset.label, type: 'dedicated' as CircuitType, panelId: panels[0]?.id ?? '', ks: 1, rcd: true, cableType: '', breakerA: null }];
        circuitId = cid;
      }
      const pt: ElecPoint = {
        id, kind: k, name: preset ? preset.label : info.label + ' ' + (p.data.points.filter((q) => q.kind === k).length + 1),
        x: pxv, y: pyv, powerW: preset ? preset.powerW : info.power, heightMm: k === 'junction' ? p.data.settings.ceilingMm : (preset ? preset.heightMm : info.height),
        circuitId, switchId: '', switchPost: 0, key: 1,
        posts: 1, postKeys: [1], postKinds: [k], postCircuits: [''], auto: false,
        wallId: bind ? bind.wallId : '', along: bind ? bind.along : 0, roomId: forcedRoom || near[0] || '',
      };
      return { ...p, data: { ...p.data, circuits, points: [...p.data.points, pt] } };
    });
    setSel({ type: 'point', id });
    if (preset) setAppliance(null);
  };
  /* Пресет прибора для уже существующей розетки: мощность + своя силовая линия. */
  const applyPresetToPoint = (pointId: string, presetId: string) => {
    const preset = appliancePreset(presetId);
    if (!preset) return;
    updateCurrent((p) => {
      const panels = p.data.points.filter((q) => q.kind === 'panel');
      let circuits = p.data.circuits;
      let cid = circuits.find((c) => c.type === 'dedicated' && c.name === preset.label)?.id ?? '';
      if (!cid) {
        cid = newId();
        circuits = [...circuits, { id: cid, name: preset.label, type: 'dedicated' as CircuitType, panelId: panels[0]?.id ?? '', ks: 1, rcd: true, cableType: '', breakerA: null }];
      }
      const points = p.data.points.map((x) => (x.id === pointId ? { ...x, powerW: preset.powerW, heightMm: preset.heightMm, name: preset.label, circuitId: cid } : x));
      return { ...p, data: { ...p.data, circuits, points: rebindPoints(points, p.data.walls) } };
    });
  };
  const cycleRoom = (pointId: string) => updateCurrent((p) => {
    const pt = p.data.points.find((x) => x.id === pointId);
    if (!pt) return p;
    const near = roomsNearPoint(p.data.rooms, pt.x, pt.y, 150);
    if (near.length < 2) { setTimeout(() => alert('Точка не на смежной стене: доступна только одна комната.'), 0); return p; }
    const next = near[(near.indexOf(pt.roomId) + 1) % near.length];
    return { ...p, data: { ...p.data, points: p.data.points.map((x) => (x.id === pointId ? { ...x, roomId: next } : x)) } };
  });
  const setFeed = (pointId: string, fromId: string) => updateCurrent((p) => {
    const pt = p.data.points.find((x) => x.id === pointId);
    if (!pt) return p;
    const links = p.data.links.filter((l) => l.toId !== pointId);
    let points = p.data.points;
    if (fromId) {
      const src = points.find((x) => x.id === fromId);
      const cid = pt.circuitId || src?.circuitId || '';
      if (!cid) { setTimeout(() => alert('Сначала создайте линию и назначьте её этой точке (или источнику питания).'), 0); return p; }
      if (!pt.circuitId) points = points.map((x) => (x.id === pointId ? { ...x, circuitId: cid } : x));
      if (src && src.kind === 'junction' && !src.circuitId) points = points.map((x) => (x.id === fromId ? { ...x, circuitId: cid, auto: false } : x));
      links.push({ id: newId(), circuitId: cid, fromId, toId: pointId, manual: true });
    }
    return { ...p, data: { ...p.data, links, points } };
  });
  const commitRoute = (linkId: string, pts: Pt[]) => {
    setEditLinkId(null);
    updateCurrent((p) => withRouting({ ...p, data: { ...p.data, links: p.data.links.map((l) => (l.id === linkId ? { ...l, path: pts } : l)) } }));
  };
  const freezeBoxes = () => updateCurrent((p) => ({ ...p, data: { ...p.data, points: p.data.points.map((x) => (x.kind === 'junction' && x.auto ? { ...x, auto: false, name: x.name.replace('КБ', 'Коробка') } : x)) } }));
  const dropOrphanLinks = () => updateCurrent((p) => {
    const ids = new Set(p.data.circuits.map((c) => c.id));
    return { ...p, data: { ...p.data, links: p.data.links.filter((l) => ids.has(l.circuitId)), routing: null } };
  });
  const removeSel = () => {
    if (!sel) return;
    const t = sel;
    updateCurrent((p) => {
      if (t.type === 'room') return { ...p, data: { ...p.data, rooms: p.data.rooms.filter((r) => r.id !== t.id) } };
      if (t.type === 'wall') return { ...p, data: { ...p.data, walls: p.data.walls.filter((w) => w.id !== t.id), openings: p.data.openings.filter((o) => o.wallId !== t.id), points: p.data.points.map((x) => (x.wallId === t.id ? { ...x, wallId: '', along: 0 } : x)) } };
      if (t.type === 'opening') return { ...p, data: { ...p.data, openings: p.data.openings.filter((o) => o.id !== t.id) } };
      if (t.type === 'link') return { ...p, data: { ...p.data, links: p.data.links.filter((l) => l.id !== t.id) } };
      if (t.type === 'point') return { ...p, data: { ...p.data, points: p.data.points.filter((x) => x.id !== t.id).map((x) => (x.switchId === t.id ? { ...x, switchId: '', switchPost: 0, key: 1 } : x)), links: p.data.links.filter((l) => l.fromId !== t.id && l.toId !== t.id) } };
      return { ...p, data: { ...p.data, circuits: p.data.circuits.filter((c) => c.id !== t.id), links: p.data.links.filter((l) => l.circuitId !== t.id), points: p.data.points.map((x) => (x.circuitId === t.id ? { ...x, circuitId: '', postCircuits: (x.postCircuits ?? []).map(() => '') } : { ...x, postCircuits: (x.postCircuits ?? []).map((cid) => (cid === t.id ? '' : cid)) })) } };
    });
    setSel(null);
  };

  const sig = useMemo(() => {
    const d = current?.data;
    if (!d) return '';
    const pts = d.points.filter((p) => !(p.kind === 'junction' && p.auto)).map((p) => [p.id, p.x, p.y, p.circuitId, p.roomId, p.switchId, p.key, p.posts, p.heightMm, p.powerW, (p.postCircuits ?? []).join(',')].join(':')).join('|');
    const wl = d.walls.map((w) => [w.id, w.x1, w.y1, w.x2, w.y2, w.thickness].join(':')).join('|');
    const op = d.openings.map((o) => [o.id, o.wallId, o.along, o.width, o.kind].join(':')).join('|');
    const rm = d.rooms.map((r) => [r.id, r.x, r.y, r.w, r.h, r.heightMm].join(':')).join('|');
    const cs = d.circuits.map((c) => [c.id, c.type, c.panelId].join(':')).join('|');
    const ml = d.links.filter((l) => l.manual).map((l) => [l.id, l.fromId, l.toId, l.circuitId, (l.path ?? []).map((q) => q.x + ',' + q.y).join(';')].join(':')).join('|');
    const s = d.settings;
    return [pts, wl, op, rm, cs, ml, s.routeMode, s.maxBoxCables, s.wallOffsetMm, s.ceilingMm].join('#');
  }, [current]);

  useEffect(() => {
    if (!autoRecalc || !current || current.data.circuits.length === 0) return;
    const t = window.setTimeout(() => updateCurrent((p) => withRouting(p)), 500);
    return () => window.clearTimeout(t);
  }, [sig, autoRecalc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ['input', 'select', 'textarea'].includes((document.activeElement?.tagName || '').toLowerCase());
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); void saveCurrent(); }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !typing) { e.preventDefault(); undo(); }
      if (e.key === 'Delete' && sel && !editLinkId && !typing) removeSel();
      if (e.key === 'Escape' && !editLinkId) { setTool('select'); setAppliance(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!current) return null;
  if (view === 'calc') return <Calc data={current.data} onBack={() => setView('edit')} />;
  if (view === 'panel') return <PanelBoard data={current.data} onBack={() => setView('edit')} />;

  const recalc = () => { try { updateCurrent((p) => withRouting(p)); } catch (e) { alert('Ошибка расчета: ' + (e instanceof Error ? e.message : String(e))); } };
    const clearRoutes = async () => {
    if (!confirm('Удалить все трассы, автосвязи и автокоробки? Ручные связи и ручные коробки останутся. Перед удалением будет сделан снимок проекта.')) return;
    if (dirty) await saveCurrent();
    await takeSnapshot('Перед очисткой трасс', 'pre-op');
    updateCurrent((p) => ({ ...p, data: { ...p.data, points: p.data.points.filter((x) => !(x.kind === 'junction' && x.auto)), links: p.data.links.filter((l) => l.manual), routing: null } }));
  };
  const makeRooms = async () => {
    if (!confirm('Пересобрать зоны комнат по замкнутым контурам стен? Текущие зоны будут заменены (имена и типы перенесутся). Перед пересборкой будет сделан снимок проекта.')) return;
    if (dirty) await saveCurrent();
    await takeSnapshot('Перед «Комнаты из стен»', 'pre-op');
    updateCurrent((p) => {
      const rooms = reconcileRooms(p.data.rooms, p.data.walls, p.data.settings.ceilingMm, true, p.data.settings.minRoomAreaM2);
      const points = p.data.points.map((pt) => (pt.roomId && rooms.some((r) => r.id === pt.roomId) ? pt : { ...pt, roomId: roomsNearPoint(rooms, pt.x, pt.y, 150)[0] ?? '' }));
      return { ...p, data: { ...p.data, rooms, points } };
    });
  };

  const selRoom = sel?.type === 'room' ? current.data.rooms.find((r) => r.id === sel.id) ?? null : null;
  const selWall = sel?.type === 'wall' ? current.data.walls.find((w) => w.id === sel.id) ?? null : null;
  const selOpening = sel?.type === 'opening' ? current.data.openings.find((o) => o.id === sel.id) ?? null : null;
  const selPoint = sel?.type === 'point' ? current.data.points.find((x) => x.id === sel.id) ?? null : null;
  const selCircuit = sel?.type === 'circuit' ? current.data.circuits.find((c) => c.id === sel.id) ?? null : null;
  const selLink = sel?.type === 'link' ? current.data.links.find((l) => l.id === sel.id) ?? null : null;
  const selSeg = selLink ? current.data.routing?.segments.find((s) => s.linkId === selLink.id) : undefined;
  const panels = current.data.points.filter((x) => x.kind === 'panel');
  const feedOptions = selPoint ? current.data.points.filter((x) => x.id !== selPoint.id && (x.kind === 'panel' || x.kind === 'junction' || x.circuitId === selPoint.circuitId)) : [];
  const currentFeed = selPoint ? current.data.links.find((l) => l.toId === selPoint.id) : undefined;
  const nameOf = (id: string) => current.data.points.find((x) => x.id === id)?.name ?? '—';
  const calcs = calcAll(current.data);
  const selCalc = selCircuit ? calcs.find((c) => c.circuit.id === selCircuit.id) : undefined;
  const selPointWall = selPoint?.wallId ? current.data.walls.find((w) => w.id === selPoint.wallId) : undefined;
  const selKinds = selPoint ? blockKinds(selPoint) : [];
  const selKeys = selPoint ? resizeKeys(selPoint.postKeys, blockPosts(selPoint)) : [];
  const selPostCircuits = selPoint ? fillStr(selPoint.postCircuits ?? [], blockPosts(selPoint)) : [];
  const selPointRooms = selPoint ? roomsNearPoint(current.data.rooms, selPoint.x, selPoint.y, 150) : [];
  const selSwitchPoint = selPoint && (selPoint.kind === 'light' || selPoint.kind === 'bra') ? current.data.points.find((x) => x.id === selPoint.switchId) ?? null : null;
  const selSwitchPosts = selSwitchPoint ? switchPostIndexes(selSwitchPoint) : [];
  const selSwitchPostIdx = selPoint ? Math.min(selPoint.switchPost || 0, Math.max(0, selSwitchPosts.length - 1)) : 0;
  const selSwitchKeys = selSwitchPoint ? (resizeKeys(selSwitchPoint.postKeys, blockPosts(selSwitchPoint))[selSwitchPosts[selSwitchPostIdx] ?? 0] ?? 1) : 3;
  const switchOptions = selPoint ? current.data.points.filter((x) => x.circuitId === selPoint.circuitId && isSwitchPoint(x)) : [];
  const autoBoxCount = current.data.points.filter((x) => x.kind === 'junction' && x.auto).length;
  const manualBoxCount = current.data.points.filter((x) => x.kind === 'junction' && !x.auto).length;
  const showTransit = current.data.settings.warnTransit === true;
  const warnCount = (current.data.routing?.warnings ?? []).filter((w) => showTransit || !isTransit(w)).length;
  const orphanLinks = current.data.links.filter((l) => !current.data.circuits.some((c) => c.id === l.circuitId)).length;
  const hiddenTotal = hiddenCircuits.length + hiddenKinds.length;
  const roomStats = (rid: string) => {
    const pts = current.data.points.filter((x) => x.roomId === rid);
    const cnt = (k: PointKind) => pts.filter((x) => x.kind === k).reduce((s, x) => s + (k === 'socket' || k === 'switch' || k === 'weak' ? blockPosts(x) : 1), 0);
    return { socket: cnt('socket'), switch: cnt('switch'), light: cnt('light') + cnt('bra') };
  };
  const selRoomBB = selRoom ? (() => {
    const rs = roomRects(selRoom);
    const x1 = Math.min(...rs.map((q) => q.x)), y1 = Math.min(...rs.map((q) => q.y));
    const x2 = Math.max(...rs.map((q) => q.x + q.w)), y2 = Math.max(...rs.map((q) => q.y + q.h));
    return { w: x2 - x1, h: y2 - y1 };
  })() : null;
  const selPointPreset = selPoint ? APPLIANCE_PRESETS.find((a) => a.powerW === selPoint.powerW && selPoint.kind === 'socket')?.id ?? '' : '';

  return (
    <div className="editor">
      <div className="topbar">
        <button className="btn" onClick={() => { if (dirty && !confirm('Сохранить перед выходом? ОК — сохранить, Отмена — выйти без сохранения.')) { closeProject(); return; } void saveCurrent().then(closeProject); }}>← Проекты</button>
        <div className="title">{current.name}{dirty ? ' *' : ''}</div>
        <div className="spacer" />
        <button className="btn" onClick={() => setHelpOpen(true)} title="Справка">?</button>
        <button className="btn" onClick={() => setSnapOpen(true)} title="Снимки проекта (история версий)">📸</button>
        <button className="btn" disabled={!canUndo} onClick={undo} title="Ctrl+Z">↶</button>
        <button className="btn" onClick={makeRooms}>Комнаты из стен</button>
        <button className="btn primary" onClick={recalc}>Рассчитать трассы</button>
        <button className="btn" onClick={() => setPrintOpen(true)}>Печать плана</button>
        <button className="btn" onClick={() => setElevOpen(true)}>Развертки</button>
        <button className="btn" onClick={() => setIsoOpen(true)}>3D-вид</button>
        <button className="btn" onClick={() => setView('panel')}>Щит</button>
        <button className="btn" onClick={() => setView('calc')}>Расчёты и смета{warnCount ? ' (' + warnCount + ')' : ''}</button>
        <button className="btn" onClick={() => void saveCurrent()}>Сохранить</button>
      </div>
      <div className="editor-body">
        <div className="toolbar">
          <Sec title="Инструменты" open={openSec.tools} onToggle={() => tog('tools')}>
            <button className={tool === 'select' ? 'btn tool active' : 'btn tool'} onClick={() => { setTool('select'); setAppliance(null); }}>Выбор / перемещение</button>
            <button className={tool === 'wall' ? 'btn tool active' : 'btn tool'} onClick={() => { setTool('wall'); setAppliance(null); }}>Стена (от руки)</button>
            <button className={tool === 'door' ? 'btn tool active' : 'btn tool'} onClick={() => { setTool('door'); setAppliance(null); }}>Дверь</button>
            <button className={tool === 'window' ? 'btn tool active' : 'btn tool'} onClick={() => { setTool('window'); setAppliance(null); }}>Окно</button>
            <button className={tool === 'room' ? 'btn tool active' : 'btn tool'} onClick={() => { setTool('room'); setAppliance(null); }}>Зона комнаты</button>
          </Sec>

          <Sec title="Трассировка" open={openSec.route} onToggle={() => tog('route')} count={warnCount ? '⚠ ' + warnCount : String(current.data.routing?.segments.length ?? 0)}>
            {ROUTE_MODES.map((m) => (
              <button key={m.mode} className={current.data.settings.routeMode === m.mode ? 'btn tool active' : 'btn tool'} onClick={() => patchSettings({ routeMode: m.mode as RouteMode })}>
                <span className="dot" style={{ background: m.mode === 'boxes' ? '#16a085' : m.mode === 'direct' ? '#2980b9' : '#8e44ad' }} />{m.label}
              </button>
            ))}
            <div className="muted small">{routeModeInfo(current.data.settings.routeMode).hint}</div>
            <label>Отступ от стен, мм
              <select value={current.data.settings.wallOffsetMm} onChange={(e) => patchSettings({ wallOffsetMm: Number(e.target.value) })}>
                {ROUTE_OFFSETS.map((o) => <option key={o} value={o}>{o} мм</option>)}
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={autoRecalc} onChange={(e) => setAutoRecalc(e.target.checked)} />Автопересчёт при правках</label>
            <label className="check"><input type="checkbox" checked={showTransit} onChange={(e) => patchSettings({ warnTransit: e.target.checked })} />Предупреждать о транзите через чужую коробку</label>
            <label>Кабелей в коробке<NumInput value={current.data.settings.maxBoxCables} min={3} max={6} integer onCommit={(v) => patchSettings({ maxBoxCables: v })} /></label>
            <label>Запас кабеля, %<NumInput value={current.data.settings.reservePercent} min={0} onCommit={(v) => patchSettings({ reservePercent: v })} /></label>
            <button className="btn" onClick={freezeBoxes} disabled={autoBoxCount === 0}>Закрепить автокоробки ({autoBoxCount})</button>
            <button className="btn danger" onClick={clearRoutes}>Сбросить трассы</button>
            {orphanLinks > 0 && <button className="btn" onClick={dropOrphanLinks}>Удалить связи без линии ({orphanLinks})</button>}
          </Sec>

          <Sec title="Стены" open={openSec.walls} onToggle={() => tog('walls')} count={String(current.data.walls.length)}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginBottom: 8 }}>
              {WALL_PRESETS.map((w) => (
                <button key={w.label} className={current.data.settings.newWallType === w.type && current.data.settings.newWallThicknessMm === w.thickness ? 'btn mini active' : 'btn mini'}
                  onClick={() => patchSettings({ newWallType: w.type, newWallThicknessMm: w.thickness })}>{w.label}</button>
              ))}
            </div>
            <label>Толщина новой, мм<NumInput value={current.data.settings.newWallThicknessMm} min={40} max={600} integer onCommit={(v) => patchSettings({ newWallThicknessMm: v })} /></label>
            <label>Тип
              <select value={current.data.settings.newWallType} onChange={(e) => patchSettings({ newWallType: e.target.value as WallType })}>
                <option value="partition">перегородка</option>
                <option value="bearing">несущая</option>
              </select>
            </label>
            <div className="muted small">Рисуйте стену: HUD вверху показывает привязку старта, ось/просвет/угол; поля «Длина + Угол» строят точно; стрелки — нудж 10 мм (Shift 100); Enter или двойной клик — завершить.</div>
          </Sec>

          <Sec title="Точки" open={openSec.points} onToggle={() => tog('points')} count={String(current.data.points.length)}>
            {POINT_KINDS.map((k) => (
              <button key={k.kind} className={tool === k.kind && !appliance ? 'btn tool active' : 'btn tool'} onClick={() => { setTool(k.kind); setAppliance(null); }}>
                <span className="dot" style={{ background: k.color }} />{k.label}
              </button>
            ))}
            <div className="tool-caption" style={{ marginTop: 8 }}>Силовые приборы — своя линия</div>
            <div className="form-col" style={{ gap: 2 }}>
              {APPLIANCE_PRESETS.map((a) => (
                <button key={a.id} className={appliance === a.id ? 'btn tool active' : 'btn tool'} onClick={() => { setAppliance(a.id); setTool('socket'); }}>
                  <span className="dot" style={{ background: '#c0392b' }} />{a.label} · {(a.powerW / 1000).toFixed(1)} кВт
                </button>
              ))}
            </div>
            <div className="muted small">Клик по плану ставит розетку прибора и создаёт отдельную силовую линию; сечение кабеля и автомат подбираются по току. Esc — сброс прибора.</div>
            <label className="check"><input type="checkbox" checked={current.data.settings.snapCenter !== false} onChange={(e) => patchSettings({ snapCenter: e.target.checked })} />Светильник — в центр комнаты</label>
            <div className="muted small">{selCircuit ? 'Новые точки получат линию «' + selCircuit.name + '».' : 'Выделите линию — новые точки сразу получат её.'}</div>
          </Sec>

          <Sec title="Линии и видимость" open={openSec.lines} onToggle={() => tog('lines')} count={hiddenCircuits.length ? current.data.circuits.length + ' · скрыто ' + hiddenCircuits.length : String(current.data.circuits.length)}>
            {current.data.circuits.length === 0 && (
              <div style={{ background: '#fdeeec', border: '1px solid #e0b4b4', borderRadius: 6, padding: 8, marginBottom: 8 }}>
                <div className="small">Линий нет: автотрассы не строятся. Создайте линию, назначьте щит, затем назначьте линию точкам.</div>
              </div>
            )}
            {current.data.circuits.map((c, i) => {
              const off = hiddenCircuits.includes(c.id);
              return (
                <div key={c.id} className="line-row">
                  <button className={sel?.type === 'circuit' && sel.id === c.id ? 'btn tool active' : 'btn tool'} style={off ? { opacity: 0.45 } : undefined} onClick={() => setSel({ type: 'circuit', id: c.id })}>
                    <span className="dot" style={{ background: circuitColor(i) }} />{c.name}
                  </button>
                  <button className="btn mini" title={off ? 'Показать линию' : 'Скрыть трассу линии'} onClick={() => togCircuit(c.id)}>{off ? '🚫' : '👁'}</button>
                  <button className="btn mini" title="Оставить только эту линию" onClick={() => isolate(c.id)}>◎</button>
                  <button className="btn mini" onClick={() => { setSel({ type: 'circuit', id: c.id }); setTimeout(removeSel, 0); }}>×</button>
                </div>
              );
            })}
            <input placeholder="Название линии" value={cName} onChange={(e) => setCName(e.target.value)} />
            <select value={cType} onChange={(e) => setCType(e.target.value as CircuitType)}>
              {CIRCUIT_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
            </select>
            <button className="btn" onClick={() => {
              const info = circuitInfo(cType);
              const id = newId();
              updateCurrent((p) => {
                const c: Circuit = { id, name: cName.trim() || 'Линия ' + (p.data.circuits.length + 1), type: cType, panelId: panels[0]?.id ?? '', ks: info.ks, rcd: info.rcd, cableType: info.weak ? 'UTP cat5e' : '', breakerA: null };
                return { ...p, data: { ...p.data, circuits: [...p.data.circuits, c] } };
              });
              setSel({ type: 'circuit', id });
              setCName('');
            }}>Добавить линию</button>
          </Sec>

          <Sec title="Вид и кабели" open={openSec.view} onToggle={() => tog('view')} count={hiddenTotal ? 'скрыто ' + hiddenTotal : undefined}>
            <label className="check"><input type="checkbox" checked={showRouting} onChange={(e) => setShowRouting(e.target.checked)} />Показывать трассы</label>
            <label className="check"><input type="checkbox" checked={hidePointsWithCircuit} onChange={(e) => setHidePointsWithCircuit(e.target.checked)} />Скрывать точки скрытых линий</label>
            <label className="check"><input type="checkbox" checked={showPointDims} onChange={(e) => setShowPointDims(e.target.checked)} />Размеры/привязки точек (см от края стены)</label>
            <div className="tool-caption" style={{ marginTop: 6 }}>Видимость типов точек</div>
            {POINT_KINDS.map((k) => (
              <label key={k.kind} className="check">
                <input type="checkbox" checked={!hiddenKinds.includes(k.kind)} onChange={() => togKind(k.kind)} />
                <span className="dot" style={{ background: k.color }} />{k.label}
              </label>
            ))}
            <button className="btn mini" onClick={showAll}>Показать всё</button>
            <div className="tool-caption" style={{ marginTop: 8 }}>Оформление</div>
            <label className="check"><input type="checkbox" checked={showDrops} onChange={(e) => setShowDrops(e.target.checked)} />Маркеры опусков (высота)</label>
            <label className="check"><input type="checkbox" checked={showBundles} onChange={(e) => setShowBundles(e.target.checked)} />Пучки и бирки ×N</label>
            <label className="check"><input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />Подписи (мастер)</label>
            <div className="form-col" style={{ marginLeft: 10, gap: 2 }}>
              <label className="check"><input type="checkbox" checked={labelFilter.room} onChange={(e) => setLabelFilter({ ...labelFilter, room: e.target.checked })} />подписи зон</label>
              <label className="check"><input type="checkbox" checked={labelFilter.socket} onChange={(e) => setLabelFilter({ ...labelFilter, socket: e.target.checked })} />подписи розеток</label>
              <label className="check"><input type="checkbox" checked={labelFilter.switch} onChange={(e) => setLabelFilter({ ...labelFilter, switch: e.target.checked })} />подписи выключателей</label>
              <label className="check"><input type="checkbox" checked={labelFilter.light} onChange={(e) => setLabelFilter({ ...labelFilter, light: e.target.checked })} />подписи света/бра</label>
              <label className="check"><input type="checkbox" checked={labelFilter.junction} onChange={(e) => setLabelFilter({ ...labelFilter, junction: e.target.checked })} />подписи коробок</label>
            </div>
            <label className="check"><input type="checkbox" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} />Имена линий у точек</label>
            <label className="check"><input type="checkbox" checked={showZones} onChange={(e) => setShowZones(e.target.checked)} />Зоны комнат</label>
            <label className="check"><input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />Сетка</label>
            <label className="check"><input type="checkbox" checked={mono} onChange={(e) => setMono(e.target.checked)} />Ч/Б режим (печать)</label>
            <label>Разнос кабелей, мм: {bundleGap}<input type="range" min={0} max={200} step={0.5} value={bundleGap} onChange={(e) => setBundleGap(Number(e.target.value))} /></label>
            <label>Толщина линии, px: {lineWidth}<input type="range" min={0.5} max={6} step={0.5} value={lineWidth} onChange={(e) => setLineWidth(Number(e.target.value))} /></label>
            <button className="btn mini" onClick={() => { setBundleGap(DEFAULT_BUNDLE_GAP); setLineWidth(DEFAULT_LINE_WIDTH); }}>Штатный вид: {DEFAULT_BUNDLE_GAP} мм / {DEFAULT_LINE_WIDTH} px</button>
            <div className="muted small">Коробки: ромб с точкой — розетки (КР-Р), с крестом — освещение (КР-О), с чертой — слаботочка (КР-С). Размеры точек: зелёные цепи за гранью стены = см от внутреннего края; светильники проецируются на две ближайшие стены.</div>
          </Sec>

          <Sec title="Параметры объекта" open={openSec.obj} onToggle={() => tog('obj')}>
            <label>Потолок, мм<NumInput value={current.data.settings.ceilingMm} min={2000} integer onCommit={(v) => applyGlobalCeiling(v)} /></label>
            <div className="muted small">Применяется ко всем комнатам без индивидуальной высоты; светильники и коробки следуют потолку своей комнаты.</div>
            <label>Напряжение, В<NumInput value={current.data.settings.voltage} min={100} integer onCommit={(v) => patchSettings({ voltage: v })} /></label>
            <label>Мин. площадь зоны, м²<NumInput value={current.data.settings.minRoomAreaM2} min={0.3} max={20} step={0.1} onCommit={(v) => patchSettings({ minRoomAreaM2: v })} /></label>
          </Sec>
        </div>
        <PlanSvg
          data={current.data} tool={tool} selectedId={sel?.type !== 'circuit' ? sel?.id ?? null : null}
          editLinkId={editLinkId} mono={mono}
          hiddenCircuits={hiddenCircuits} hiddenKinds={hiddenKinds} hidePointsWithCircuit={hidePointsWithCircuit}
          showRouting={showRouting} showDrops={showDrops} showLabels={showLabels} labelFilter={labelFilter} showCircuitTags={showTags} showBundles={showBundles} showGrid={showGrid} showZones={showZones}
          showPointDims={showPointDims}
          bundleGap={bundleGap} lineWidth={lineWidth}
          onSelect={(id, kind) => setSel(id ? { type: kind, id } : null)}
          onAddRoom={addRoom} onFillRoom={fillRoom} onAddWall={addWall} onAddOpening={addOpening} onAddPoint={addPoint}
          onMovePoint={(id, x, y) => updateCurrent((p) => {
            const target = p.data.points.find((q) => q.id === id);
            let pts = p.data.points;
            if (target?.auto) pts = pts.map((q) => (q.id === id ? { ...q, auto: false, name: q.name.replace('КБ', 'Коробка') } : q));
            if (target && target.kind === 'junction') {
              const devices = pts.filter((q) => q.id !== id && !q.auto && (q.kind === 'socket' || q.kind === 'switch' || q.kind === 'weak' || q.kind === 'bra'));
              const s = snapJunction(p.data.walls, devices, p.data.settings.wallOffsetMm, x, y);
              return { ...p, data: { ...p.data, points: pts.map((q) => (q.id === id ? { ...q, x: s.x, y: s.y } : q)) } };
            }
            return { ...p, data: { ...p.data, points: movePointSmart(pts, p.data.walls, id, x, y) } };
          })}
          onMoveRoom={(id, x, y) => patchRoom(id, { x, y })}
          onMoveWall={(id, patch) => patchWall(id, patch)}
          onMoveOpening={(id, along) => updateCurrent((p) => {
            const o = p.data.openings.find((q) => q.id === id);
            if (!o) return p;
            const w = p.data.walls.find((q) => q.id === o.wallId);
            const maxA = w ? Math.max(0, wallLen(w) - o.width) : along;
            return { ...p, data: { ...p.data, openings: p.data.openings.map((q) => (q.id === id ? { ...q, along: Math.max(0, Math.min(along - o.width / 2, maxA)) } : q)) } };
          })}
          onCommitRoute={commitRoute}
          onCancelRoute={() => setEditLinkId(null)}
        />
        <div className="rightpane">
          <div className="props">
            <h3>Свойства</h3>
            {selLink && (
              <div className="form-col" key={selLink.id}>
                <div className="muted small">Связь: {nameOf(selLink.fromId)} → {nameOf(selLink.toId)}</div>
                <div className="muted small">Линия: {current.data.circuits.find((c) => c.id === selLink.circuitId)?.name ?? 'БЕЗ ЛИНИИ'}</div>
                <div className="muted small">По плану: {selSeg ? ((selSeg.runMm ?? selSeg.lengthMm) / 1000).toFixed(2) : '—'} м · опуски: {selSeg ? ((selSeg.dropMm ?? 0) / 1000).toFixed(2) : '—'} м</div>
                <button className="btn primary" onClick={() => setEditLinkId(selLink.id)}>Изменить трассу вручную</button>
                {selLink.path && <button className="btn" onClick={() => { patchLink(selLink.id, { path: undefined }); updateCurrent((p) => withRouting(p)); }}>Сбросить трассу на авто</button>}
                <button className="btn danger" onClick={removeSel}>Удалить связь</button>
              </div>
            )}
            {selOpening && (
              <div className="form-col" key={selOpening.id}>
                <label>Тип
                  <select value={selOpening.kind} onChange={(e) => patchOpening(selOpening.id, { kind: e.target.value as OpeningKind })}>
                    <option value="door">дверь</option>
                    <option value="window">окно</option>
                  </select>
                </label>
                <label>Ширина проёма, мм<NumInput value={selOpening.width} min={300} integer onCommit={(v) => patchOpening(selOpening.id, { width: v })} /></label>
                <label>Позиция вдоль стены, мм<NumInput value={selOpening.along} min={0} integer onCommit={(v) => patchOpening(selOpening.id, { along: v })} /></label>
                <label>Низ проёма (порог), мм<NumInput value={selOpening.sillMm ?? (selOpening.kind === 'door' ? 0 : 900)} min={0} integer onCommit={(v) => patchOpening(selOpening.id, { sillMm: v })} /></label>
                <label>Верх проёма, мм<NumInput value={selOpening.headMm ?? (selOpening.kind === 'door' ? 2000 : 2100)} min={0} integer onCommit={(v) => patchOpening(selOpening.id, { headMm: v })} /></label>
                <button className="btn danger" onClick={removeSel}>Удалить проём</button>
              </div>
            )}
            {selWall && (
              <div className="form-col" key={selWall.id}>
                <label>Название<input value={selWall.name} onChange={(e) => patchWall(selWall.id, { name: e.target.value })} /></label>
                <label>Тип
                  <select value={selWall.type} onChange={(e) => patchWall(selWall.id, { type: e.target.value as WallType })}>
                    <option value="partition">перегородка</option>
                    <option value="bearing">несущая</option>
                  </select>
                </label>
                <label>Толщина, мм<NumInput value={selWall.thickness} min={40} max={600} integer onCommit={(v) => patchWall(selWall.id, { thickness: v })} /></label>
                <div className="tool-caption">Геометрия · внутренние размеры</div>
                <label>Просвет (внутр.), мм<NumInput value={Math.round(innerSpan(current.data.walls, selWall))} min={0} integer onCommit={(v) => patchWallsFn((ws) => setWallInnerLen(ws, selWall.id, v))} /></label>
                <label>Длина по осям, мм<NumInput value={Math.round(wallLen(selWall))} min={20} integer onCommit={(v) => patchWallsFn((ws) => setWallAxisLen(ws, selWall.id, v))} /></label>
                <label>Угол, °<NumInput value={wallAngleDeg(selWall)} min={-360} max={360} onCommit={(v) => patchWallsFn((ws) => setWallAngleDeg(ws, selWall.id, v))} /></label>
                <label>Начало X, мм<NumInput value={selWall.x1} integer onCommit={(v) => patchWallsFn((ws) => setWallStart(ws, selWall.id, v, selWall.y1))} /></label>
                <label>Начало Y, мм<NumInput value={selWall.y1} integer onCommit={(v) => patchWallsFn((ws) => setWallStart(ws, selWall.id, selWall.x1, v))} /></label>
                <div className="muted small">Просвет = ось минус половины толщин стен на концах: это внутренний размер помещения. Правьте просвет — конец стены сдвинется вдоль её направления.</div>
                <button className="btn danger" onClick={removeSel}>Удалить стену</button>
              </div>
            )}
            {selRoom && (
              <div className="form-col" key={selRoom.id}>
                <label>Название<input value={selRoom.name} onChange={(e) => patchRoom(selRoom.id, { name: e.target.value })} /></label>
                <label>Тип помещения
                  <select value={selRoom.kind ?? 'living'} onChange={(e) => patchRoom(selRoom.id, { kind: e.target.value as RoomKind })}>
                    {ROOM_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </label>
                <button className="btn" onClick={() => fitRoomToWalls(selRoom.id)}>Подогнать зону к стенам</button>
                <label>Высота потолка, мм<NumInput value={selRoom.heightMm} min={2000} integer onCommit={(v) => setRoomHeight(selRoom.id, v, true)} /></label>
                <div className="muted small">{selRoom.heightManual ? 'Индивидуальная высота комнаты.' : 'Высота следует общему потолку объекта (' + current.data.settings.ceilingMm + ' мм).'}</div>
                {selRoom.heightManual && <button className="btn" onClick={() => setRoomHeight(selRoom.id, current.data.settings.ceilingMm, false)}>Вернуть общий потолок</button>}
                <div className="muted">Площадь (внутр.): {roomAreaM2(selRoom).toFixed(2)} м²</div>
                {selRoomBB && <div className="muted small">Внутренние размеры: {(selRoomBB.w / 1000).toFixed(2)} × {(selRoomBB.h / 1000).toFixed(2)} м</div>}
                <button className="btn danger" onClick={removeSel}>Удалить зону</button>
              </div>
            )}
            {selPoint && (
              <div className="form-col" key={selPoint.id}>
                <label>Название<input value={selPoint.name} onChange={(e) => patchPoint(selPoint.id, { name: e.target.value })} /></label>
                <label>Тип
                  <select value={selPoint.kind} onChange={(e) => patchPoint(selPoint.id, { kind: e.target.value as PointKind })}>
                    {POINT_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                  </select>
                </label>
                {selPoint.kind === 'socket' && (
                  <label>Прибор (пресет мощности и линии)
                    <select value={selPointPreset} onChange={(e) => { if (e.target.value) applyPresetToPoint(selPoint.id, e.target.value); }}>
                      <option value="">— обычная розетка —</option>
                      {APPLIANCE_PRESETS.map((a) => <option key={a.id} value={a.id}>{a.label} · {(a.powerW / 1000).toFixed(1)} кВт</option>)}
                    </select>
                  </label>
                )}
                {selPoint.kind === 'junction' && (
                  <>
                    <div className="muted small">
                      Назначение: {(() => {
                        const t = current.data.circuits.find((c) => c.id === selPoint.circuitId)?.type;
                        return t === 'light' ? 'освещение (КР-О)' : t === 'weak' ? 'слаботочка (КР-С)' : t ? 'розетки (КР-Р)' : 'линия не назначена';
                      })()}
                    </div>
                    {selPoint.auto && <button className="btn" onClick={() => patchPoint(selPoint.id, { auto: false, name: selPoint.name.replace('КБ', 'Коробка') })}>Сделать ручной коробкой</button>}
                  </>
                )}
                {selPoint.kind !== 'panel' && (
                  <label>Линия
                    <select value={selPoint.circuitId} onChange={(e) => patchPoint(selPoint.id, { circuitId: e.target.value })}>
                      <option value="">— не назначена —</option>
                      {current.data.circuits.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                )}
                {selPoint.kind !== 'panel' && (
                  <label>Комната
                    <select value={selPoint.roomId || ''} onChange={(e) => patchPoint(selPoint.id, { roomId: e.target.value })}>
                      <option value="">— не указана —</option>
                      {current.data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                )}
                {selPointRooms.length > 1 && <button className="btn" onClick={() => cycleRoom(selPoint.id)}>Смежная комната ({selPointRooms.length})</button>}
                <label>X, мм<NumInput value={selPoint.x} integer onCommit={(v) => patchPoint(selPoint.id, { x: v, auto: false })} /></label>
                <label>Y, мм<NumInput value={selPoint.y} integer onCommit={(v) => patchPoint(selPoint.id, { y: v, auto: false })} /></label>
                {selPointWall && <div className="muted small">Стена: {selPointWall.name} · от начала {Math.round(selPoint.along)} мм · от конца {Math.round(wallLen(selPointWall) - selPoint.along)} мм</div>}
                {selPoint.kind === 'light' && (
                  <button className="btn" onClick={() => {
                    const r = current.data.rooms.find((q) => q.id === selPoint.roomId);
                    if (!r) { alert('Сначала назначьте комнату.'); return; }
                    const c = snapLightToCenter([r], r.x + r.w / 2, r.y + r.h / 2, 1e9);
                    patchPoint(selPoint.id, { x: c.x, y: c.y });
                  }}>Поставить в центр комнаты</button>
                )}
                <div className="tool-caption">Привязка к стене</div>
                <label>Стена
                  <select value={selPoint.wallId || ''} onChange={(e) => {
                    const wid = e.target.value;
                    if (!wid) { patchPoint(selPoint.id, { wallId: '', along: 0 }); return; }
                    const w = current.data.walls.find((q) => q.id === wid);
                    patchPoint(selPoint.id, { wallId: wid, along: w ? Math.round(wallLen(w) / 2) : 0 });
                  }}>
                    <option value="">— свободная точка —</option>
                    {current.data.walls.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </label>
                {selPoint.wallId && <label>Отступ вдоль стены, мм<NumInput value={selPoint.along} min={0} integer onCommit={(v) => patchPoint(selPoint.id, { along: v })} /></label>}
                {isBlockKind(selPoint.kind) && (
                  <>
                    <div className="tool-caption">Блок: посты и их линии</div>
                    <label>Постов (лунок)<NumInput value={blockPosts(selPoint)} min={1} max={6} integer onCommit={(n) => {
                      patchPoint(selPoint.id, { posts: n, postKeys: resizeKeys(selPoint.postKeys, n), postKinds: fillKinds(selKinds, n, selPoint.kind), postCircuits: fillStr(selPostCircuits, n) });
                    }} /></label>
                    {selKinds.map((k, i) => (
                      <div className="form-col" key={i} style={{ gap: 4 }}>
                        <label>Пост {i + 1}: тип
                          <select value={k} onChange={(e) => { const arr = fillKinds(selKinds, blockPosts(selPoint), selPoint.kind); arr[i] = e.target.value as PointKind; patchPoint(selPoint.id, { postKinds: arr }); }}>
                            <option value="socket">розетка</option>
                            <option value="switch">выключатель</option>
                            <option value="weak">слаботочка</option>
                          </select>
                        </label>
                        <label>Линия поста
                          <select value={selPostCircuits[i] || ''} onChange={(e) => { const arr = fillStr(selPostCircuits, blockPosts(selPoint)); arr[i] = e.target.value; patchPoint(selPoint.id, { postCircuits: arr }); }}>
                            <option value="">— линия точки —</option>
                            {current.data.circuits.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </label>
                        {k === 'switch' && (
                          <label>Клавиш
                            <select value={selKeys[i]} onChange={(e) => { const arr = resizeKeys(selPoint.postKeys, blockPosts(selPoint)); arr[i] = Number(e.target.value); patchPoint(selPoint.id, { postKeys: arr }); }}>
                              {[1, 2, 3].map((kk) => <option key={kk} value={kk}>{kk}</option>)}
                            </select>
                          </label>
                        )}
                      </div>
                    ))}
                  </>
                )}
                {(selPoint.kind === 'light' || selPoint.kind === 'bra') && (
                  <>
                    <div className="tool-caption">Управление светом</div>
                    <label>Выключатель
                      <select value={selPoint.switchId} onChange={(e) => patchPoint(selPoint.id, { switchId: e.target.value, switchPost: 0, key: 1 })}>
                        <option value="">— основной (первый) —</option>
                        {switchOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    {selSwitchPoint && selSwitchPosts.length > 1 && (
                      <label>Пост выключателя
                        <select value={selSwitchPostIdx} onChange={(e) => patchPoint(selPoint.id, { switchPost: Number(e.target.value), key: 1 })}>
                          {selSwitchPosts.map((absIdx, i) => <option key={absIdx} value={i}>пост {absIdx + 1}</option>)}
                        </select>
                      </label>
                    )}
                    <label>Клавиша
                      <select value={selPoint.key} onChange={(e) => patchPoint(selPoint.id, { key: Number(e.target.value) })}>
                        {Array.from({ length: Math.max(1, selSwitchPoint ? selSwitchKeys : 3) }, (_, i) => i + 1).map((k) => <option key={k} value={k}>{k}</option>)}
                      </select>
                    </label>
                  </>
                )}
                {selPoint.kind !== 'panel' && (
                  <label>Питание от (вручную)
                    <select value={currentFeed?.manual ? currentFeed.fromId : ''} onChange={(e) => setFeed(selPoint.id, e.target.value)}>
                      <option value="">— авто —</option>
                      {feedOptions.map((x) => <option key={x.id} value={x.id}>{x.name}{x.auto ? ' (авто)' : ''}</option>)}
                    </select>
                  </label>
                )}
                {currentFeed && !currentFeed.manual && <div className="muted small">Авто-питание от: {nameOf(currentFeed.fromId)}</div>}
                {selPoint.kind !== 'junction' && selPoint.kind !== 'panel' && <label>Мощность, Вт<NumInput value={selPoint.powerW} min={0} onCommit={(v) => patchPoint(selPoint.id, { powerW: v })} /></label>}
                <label>Высота, мм<NumInput value={selPoint.heightMm} min={0} integer onCommit={(v) => patchPoint(selPoint.id, { heightMm: v })} /></label>
                <button className="btn danger" onClick={removeSel}>Удалить точку</button>
              </div>
            )}
            {selCircuit && (
              <div className="form-col" key={selCircuit.id}>
                <label>Название<input value={selCircuit.name} onChange={(e) => patchCircuit(selCircuit.id, { name: e.target.value })} /></label>
                <label>Тип
                  <select value={selCircuit.type} onChange={(e) => patchCircuit(selCircuit.id, { type: e.target.value as CircuitType })}>
                    {CIRCUIT_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
                  </select>
                </label>
                <label>Щит
                  <select value={selCircuit.panelId} onChange={(e) => patchCircuit(selCircuit.id, { panelId: e.target.value })}>
                    <option value="">— не назначен —</option>
                    {panels.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </label>
                <label>Коэф. спроса<NumInput value={selCircuit.ks} min={0.05} max={1} step={0.05} onCommit={(v) => patchCircuit(selCircuit.id, { ks: v })} /></label>
                <label className="check"><input type="checkbox" checked={selCircuit.rcd} onChange={(e) => patchCircuit(selCircuit.id, { rcd: e.target.checked })} />УЗО</label>
                <button className="btn" onClick={() => togCircuit(selCircuit.id)}>{hiddenCircuits.includes(selCircuit.id) ? 'Показать трассу линии' : 'Скрыть трассу линии'}</button>
                <button className="btn" onClick={() => isolate(selCircuit.id)}>Изолировать (скрыть остальные)</button>
                {selCalc && selCircuit.type !== 'weak' && (
                  <>
                    <label>Автомат, А
                      <select value={selCircuit.breakerA ?? 0} onChange={(e) => patchCircuit(selCircuit.id, { breakerA: Number(e.target.value) || null })}>
                        <option value={0}>авто ({selCalc.breakerAuto} А)</option>
                        {BREAKER_OPTIONS.map((b) => <option key={b} value={b}>{b} А</option>)}
                      </select>
                    </label>
                    <div className="muted small">Ток {selCalc.currentA.toFixed(1)} А · {selCalc.cable} · план {selCalc.planMeters} м + опуски {selCalc.dropMeters} м + перемычки {selCalc.jumpMeters} м</div>
                    {selCalc.overload && <div className="small" style={{ color: '#c0392b', fontWeight: 600 }}>Нагрузка выше допуска кабеля.</div>}
                  </>
                )}
                <button className="btn danger" onClick={removeSel}>Удалить линию</button>
              </div>
            )}
            {!selRoom && !selPoint && !selCircuit && !selWall && !selOpening && !selLink && <p className="muted">Выберите стену, проём, зону, точку, коробку, линию или трассу.</p>}
          </div>
          <div className="legendcol">
            <h3>Легенда / наполнение</h3>
            <div className="tool-caption">Помещения</div>
            {current.data.rooms.map((r, i) => {
              const st = roomStats(r.id);
              const bx = current.data.points.filter((x) => x.kind === 'junction' && x.roomId === r.id).length;
              return (
                <div key={r.id} className="legend-row" onClick={() => setSel({ type: 'room', id: r.id })}>
                  <span className="dot" style={{ background: roomColor(i) }} />
                  <span className="legend-name">{r.name}</span>
                  <span className="legend-meta">{KIND_LABEL[r.kind ?? 'living']} · {roomAreaM2(r).toFixed(1)} м²</span>
                  <span className="legend-meta">роз {st.socket} · выкл {st.switch} · свет {st.light} · КБ {bx}</span>
                </div>
              );
            })}
            <div className="tool-caption">Линии</div>
            {current.data.circuits.map((c, i) => {
              const cc = calcs.find((x) => x.circuit.id === c.id);
              const off = hiddenCircuits.includes(c.id);
              return (
                <div key={c.id} className="legend-row" style={off ? { opacity: 0.45 } : undefined} onClick={() => setSel({ type: 'circuit', id: c.id })}>
                  <span className="dot" style={{ background: circuitColor(i) }} />
                  <span className="legend-name">{c.name}{off ? ' · скрыта' : ''}</span>
                  <span className="legend-meta">{circuitInfo(c.type).label} · точек {cc?.points ?? 0}</span>
                  <span className="legend-meta">{cc?.breaker ? 'А' + cc.breaker : '—'} · {cc?.meters ?? 0} м · КБ {cc?.boxes ?? 0}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="statusbar">
        Стен: {current.data.walls.length} · Проёмов: {current.data.openings.length} · Зон: {current.data.rooms.length} · Точек: {current.data.points.length} · Линий: {current.data.circuits.length} · Коробок: {autoBoxCount + manualBoxCount} · {routeModeInfo(current.data.settings.routeMode).label} · отступ {current.data.settings.wallOffsetMm} мм · разнос {bundleGap} мм
        {appliance ? ' · прибор: ' + (appliancePreset(appliance)?.label ?? '') + ' — клик по плану' : ''}
        {hiddenTotal ? ' · скрыто: линий ' + hiddenCircuits.length + ', типов ' + hiddenKinds.length : ''}
        {warnCount ? ' · предупреждений: ' + warnCount : ''}
      </div>
      {helpOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,26,33,.45)', zIndex: 60, display: 'grid', placeItems: 'center', padding: 20 }} onClick={() => setHelpOpen(false)}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 760, width: '100%', maxHeight: '86vh', overflow: 'auto', padding: '18px 22px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
              <b style={{ fontSize: 17 }}>Справка</b>
              <span style={{ flex: 1 }} />
              <button className="btn mini" onClick={() => setHelpOpen(false)}>Закрыть ✕</button>
            </div>
            {HELP.map((h) => (
              <div key={h.t} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', color: '#c2622c', borderBottom: '1px solid #e6dfd2', padding: '4px 0' }}>{h.t}</div>
                <table className="table" style={{ marginTop: 6 }}>
                  <tbody>{h.rows.map(([a, b]) => <tr key={a}><td style={{ width: 190, fontWeight: 600 }}>{a}</td><td>{b}</td></tr>)}</tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      )}
      {printOpen && <PrintSheet data={current.data} project={current.name} address={current.address} onClose={() => setPrintOpen(false)} />}
      {elevOpen && <Elevations data={current.data} project={current.name} onClose={() => setElevOpen(false)} />}
      {isoOpen && <Iso3d data={current.data} onClose={() => setIsoOpen(false)} />}
      {snapOpen && <Snapshots projectId={current.id} onClose={() => setSnapOpen(false)} />}
    </div>
  );
}
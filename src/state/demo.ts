import type { Circuit, ElecPoint, Link, Opening, PlanData, PointKind, ProjectFile, Room, Wall } from '../model/types';
import { newId } from '../model/helpers';
import { kindInfo } from '../model/constants';
import { normalizePlanData } from '../model/normalize';
import { buildRouting } from '../geometry/routing';

export function buildDemoProject(): ProjectFile {
  const now = Date.now();
  const W = (name: string, x1: number, y1: number, x2: number, y2: number, thickness: number, type: Wall['type']): Wall => ({ id: newId(), name, x1, y1, x2, y2, thickness, type });
  const wN = W('Наружная север', 0, 0, 8400, 0, 250, 'bearing');
  const wE = W('Наружная восток', 8400, 0, 8400, 6200, 250, 'bearing');
  const wS = W('Наружная юг', 8400, 6200, 0, 6200, 250, 'bearing');
  const wW = W('Наружная запад', 0, 6200, 0, 0, 250, 'bearing');
  const p1 = W('Перегородка гостиная/кухня', 4600, 0, 4600, 3600, 100, 'partition');
  const p2 = W('Перегородка верх/низ', 0, 3600, 8400, 3600, 100, 'partition');
  const p3 = W('Перегородка коридор/ванная', 3000, 3600, 3000, 6200, 100, 'partition');
  const p4 = W('Перегородка ванная/кладовая', 5200, 3600, 5200, 6200, 100, 'partition');
  const walls = [wN, wE, wS, wW, p1, p2, p3, p4];
  const O = (kind: Opening['kind'], wallId: string, along: number, width: number): Opening => ({ id: newId(), kind, wallId, along, width });
  const openings = [
    O('door', p2.id, 1500, 900), O('door', p1.id, 1500, 900), O('door', p2.id, 6200, 900),
    O('door', p3.id, 700, 900), O('door', p4.id, 700, 900),
    O('window', wN.id, 1200, 1400), O('window', wN.id, 5600, 1400), O('window', wE.id, 1500, 1400),
  ];
  const R = (name: string, kind: Room['kind'], x: number, y: number, w: number, h: number): Room => ({ id: newId(), name, kind, x, y, w, h, heightMm: 2700, manual: true, areaMm2: w * h });
  const living = R('Гостиная', 'living', 125, 125, 4425, 3425);
  const kitchen = R('Кухня', 'kitchen', 4650, 125, 3625, 3425);
  const corridor = R('Коридор', 'corridor', 125, 3650, 2825, 2425);
  const bath = R('Ванная', 'bath', 3050, 3650, 2100, 2425);
  const storage = R('Кладовая', 'storage', 5250, 3650, 3025, 2425);
  const rooms = [living, kitchen, corridor, bath, storage];

  const panel = newId();
  const cLight = newId(), cRooms = newId(), cKitchen = newId(), cOven = newId(), cWeak = newId();
  const circuits: Circuit[] = [
    { id: cLight, name: 'Свет квартиры', type: 'light', panelId: panel, ks: 0.9, rcd: false, cableType: '', breakerA: null },
    { id: cRooms, name: 'Розетки: комнаты', type: 'socket', panelId: panel, ks: 0.7, rcd: true, cableType: '', breakerA: null },
    { id: cKitchen, name: 'Розетки: кухня', type: 'socket', panelId: panel, ks: 0.7, rcd: true, cableType: '', breakerA: null },
    { id: cOven, name: 'Варочная панель', type: 'dedicated', panelId: panel, ks: 1, rcd: true, cableType: '', breakerA: null },
    { id: cWeak, name: 'Слаботочка', type: 'weak', panelId: panel, ks: 1, rcd: false, cableType: 'UTP cat5e', breakerA: null },
  ];
  const pts: ElecPoint[] = [];
  const P = (kind: PointKind, name: string, x: number, y: number, room: Room, circuitId: string, opts: Partial<ElecPoint> = {}) => {
    const info = kindInfo(kind);
    const p: ElecPoint = {
      id: newId(), kind, name, x, y, powerW: info.power, heightMm: info.height, circuitId, roomId: room.id,
      switchId: '', switchPost: 0, key: 1, posts: 1, postKeys: [1], postKinds: [kind], postCircuits: [''],
      auto: false, wallId: '', along: 0, ...opts,
    };
    pts.push(p);
    return p;
  };
  P('panel', 'Щит ВРУ', 0, 4500, corridor, '', { wallId: wW.id, along: 1700 });
  const sw1 = P('switch', 'Выключатель гостиная', 1300, 3600, living, cLight, { wallId: p2.id, along: 1300 });
  P('light', 'Люстра гостиная', 2300, 1800, living, cLight, { switchId: sw1.id, powerW: 120 });
  P('socket', 'Розетка ТВ', 900, 0, living, cRooms, { wallId: wN.id, along: 900 });
  P('socket', 'Блок розеток диван', 2800, 0, living, cRooms, { wallId: wN.id, along: 2800, posts: 3, postKinds: ['socket', 'socket', 'socket'], postKeys: [1, 1, 1], postCircuits: ['', '', ''] });
  P('socket', 'Розетка у окна', 0, 1300, living, cRooms, { wallId: wW.id, along: 4900 });
  P('weak', 'ТВ-розетка', 3600, 0, living, cWeak, { wallId: wN.id, along: 3600 });
  const sw2 = P('switch', 'Выключатель кухня', 4600, 1700, kitchen, cLight, { wallId: p1.id, along: 1700 });
  P('light', 'Свет кухня', 6400, 1800, kitchen, cLight, { switchId: sw2.id, powerW: 90 });
  P('socket', 'Розетка фартук 1', 5200, 0, kitchen, cKitchen, { wallId: wN.id, along: 5200 });
  P('socket', 'Розетка фартук 2', 6800, 0, kitchen, cKitchen, { wallId: wN.id, along: 6800 });
  P('socket', 'Розетка варочная', 8400, 1200, kitchen, cOven, { wallId: wE.id, along: 1200, powerW: 3500 });
  const sw3 = P('switch', 'Выключатель коридор', 0, 3800, corridor, cLight, { wallId: wW.id, along: 2400 });
  P('light', 'Свет коридор', 1500, 4800, corridor, cLight, { switchId: sw3.id });
  const sw4 = P('switch', 'Выключатель ванная (снаружи)', 5200, 4100, storage, cLight, { wallId: p4.id, along: 500 });
  P('light', 'Свет ванная', 4100, 4800, bath, cLight, { switchId: sw4.id });
  P('socket', 'Розетка зеркало', 3000, 5100, bath, cRooms, { wallId: p3.id, along: 1500 });
  const sw5 = P('switch', 'Выключатель кладовая', 5200, 5200, storage, cLight, { wallId: p4.id, along: 1600 });
  P('light', 'Свет кладовая', 6700, 4800, storage, cLight, { switchId: sw5.id });
  P('socket', 'Розетка кладовая', 6400, 6200, storage, cRooms, { wallId: wS.id, along: 2000 });
  P('junction', 'Коробка коридор (свет)', 1500, 4200, corridor, cLight);
  P('junction', 'Коробка гостиная (розетки)', 2300, 2600, living, cRooms);

  const links: Link[] = [];
  const raw: PlanData = {
    walls, openings, rooms, points: pts, circuits, links, routing: null,
    settings: { ceilingMm: 2700, wallOffsetMm: 200, reservePercent: 10, voltage: 230, maxBoxCables: 5, routeCellMm: 100, newWallThicknessMm: 100, newWallType: 'partition' },
  };
  const data = normalizePlanData(raw);
  const res = buildRouting(data);
  return {
    id: newId(), name: 'Демо: двушка 8.4×6.2', address: 'ул. Монтажная, 12, кв. 48', objectType: 'Квартира',
    createdAt: now, updatedAt: now,
    data: { ...data, links: res.links, routing: { segments: res.segments, warnings: res.warnings, calculatedAt: res.calculatedAt } },
  };
}
import type { Circuit, CircuitType, ElecPoint, Link, Opening, PanelConfig, PanelDeviceKind, PanelRail, PlanData, ProjectSettings, Room, RoomKind, RouteMode, Wall } from './types';
import { newId, resizeKeys } from './helpers';
import { circuitInfo, kindInfo } from './constants';
import { migrateWalls, rebindPoints, wallLen, weldWalls } from '../geometry/walls';
import { autoRooms, roomsNearPoint } from '../geometry/rooms';
import { getProjectDefaults } from '../state/projectDefaults';

const PANEL_KIND_SET: PanelDeviceKind[] = ['main', 'breaker', 'rcd', 'diff', 'spd', 'relay', 'meter', 'terminal', 'space'];
function normalizePanel(p: PanelConfig | undefined): PanelConfig | undefined {
  if (!p || !Array.isArray(p.rails)) return undefined;
  const rails: PanelRail[] = p.rails.filter(Boolean).map((r, i) => ({
    id: r.id || newId(),
    name: r.name || `Рейка ${i + 1}`,
    devices: (r.devices ?? []).filter(Boolean).map((d) => ({
      id: d.id || newId(),
      kind: PANEL_KIND_SET.includes(d.kind) ? d.kind : 'breaker',
      tag: String(d.tag ?? ''), name: String(d.name ?? ''), label: String(d.label ?? ''),
      modules: Math.min(6, Math.max(1, Math.round(Number(d.modules) || 1))),
      amps: Math.max(0, Number(d.amps) || 0),
      poles: Math.min(4, Math.max(1, Math.round(Number(d.poles) || 1))),
      ma: Math.max(0, Number(d.ma) || 0),
      circuitId: String(d.circuitId ?? ''), groupId: String(d.groupId ?? ''), note: String(d.note ?? ''),
      icon: String(d.icon ?? ''),
      manualAmps: Boolean(d.manualAmps), managed: d.managed !== false,
    })),
  }));
  return {
    rowModules: Math.min(54, Math.max(6, Math.round(Number(p.rowModules) || 12))),
    rails,
    mainA: Math.max(0, Number(p.mainA) || 0), mainManual: Boolean(p.mainManual),
    labelW: Math.min(60, Math.max(10, Number(p.labelW) || 18)),
    labelH: Math.min(40, Math.max(10, Number(p.labelH) || 12)),
    labelFont: Math.min(14, Math.max(5, Number(p.labelFont) || 7)),
    labelCable: p.labelCable !== false, labelLoad: p.labelLoad !== false,
    updatedAt: Number(p.updatedAt) || Date.now(),
    autoSync: p.autoSync !== false, sig: String(p.sig ?? ''), syncedAt: Number(p.syncedAt) || 0,
  };
}

export function normalizePlanData(d: Partial<PlanData> | undefined): PlanData {
  const s = d ?? {};
  const def = getProjectDefaults();
  const settings: ProjectSettings = {
    ceilingMm: def.ceilingMm, wallOffsetMm: def.wallOffsetMm, reservePercent: def.reservePercent, voltage: def.voltage, maxBoxCables: 4,
    routeMode: def.routeMode, routeCellMm: 100, newWallThicknessMm: def.newWallThicknessMm, newWallType: def.newWallType, minRoomAreaM2: def.minRoomAreaM2,
    ...(s.settings ?? {}),
  };
  settings.ceilingMm = Math.max(2000, Number(settings.ceilingMm) || def.ceilingMm);
  settings.voltage = Math.max(100, Number(settings.voltage) || def.voltage);
  settings.wallOffsetMm = Math.min(600, Math.max(50, Number(settings.wallOffsetMm) || def.wallOffsetMm));
  settings.reservePercent = Math.max(0, Number(settings.reservePercent) || 0);
  settings.routeCellMm = Math.min(200, Math.max(50, Number(settings.routeCellMm) || 100));
  settings.newWallThicknessMm = Math.max(40, Number(settings.newWallThicknessMm) || def.newWallThicknessMm);
  settings.maxBoxCables = Math.min(6, Math.max(3, Number(settings.maxBoxCables) || 4));
  settings.minRoomAreaM2 = Math.min(20, Math.max(0.3, Number(settings.minRoomAreaM2) || def.minRoomAreaM2));
  settings.routeMode = (['boxes', 'direct', 'manual'].includes(settings.routeMode) ? settings.routeMode : def.routeMode) as RouteMode;

  let rooms: Room[] = (s.rooms ?? []).filter(Boolean).map((r) => ({ ...{ heightMm: settings.ceilingMm, kind: 'living' as RoomKind }, ...r }));
  const raw: Wall[] = migrateWalls(rooms, s.walls).filter(Boolean).map((w) => ({
    ...w,
    type: w.type === 'bearing' ? 'bearing' : 'partition',
    thickness: Math.max(40, Math.round(Number(w.thickness) || 100)),
  }));
  const walls: Wall[] = weldWalls(raw, 40);
  if (rooms.length === 0 && walls.length > 0) rooms = autoRooms(walls, settings.ceilingMm, settings.minRoomAreaM2);

  const points: ElecPoint[] = rebindPoints(
    (s.points ?? []).filter(Boolean).map((p) => {
      const info = kindInfo(p.kind);
      const m: ElecPoint = {
        ...{
          switchId: '', switchPost: 0, key: 1, posts: 1, postKeys: [1], postKinds: [], postCircuits: [],
          auto: false, circuitId: '', wallId: '', along: 0, roomId: '',
          name: info.label, powerW: info.power, heightMm: info.height,
        },
        ...p,
      };
      m.x = Math.round(Number(m.x) || 0);
      m.y = Math.round(Number(m.y) || 0);
      m.powerW = Math.max(0, Number(m.powerW) || 0);
      m.heightMm = Math.max(0, Number(m.heightMm) || 0);
      m.posts = Math.min(6, Math.max(1, Math.round(m.posts) || 1));
      m.postKeys = resizeKeys(m.postKeys, m.posts).map((v) => Math.min(3, Math.max(1, Number(v) || 1)));
      const pk = (Array.isArray(m.postKinds) ? m.postKinds.slice(0, m.posts) : []) as ElecPoint['postKinds'];
      while (pk.length < m.posts) pk.push(m.kind);
      m.postKinds = pk;
      const pc = (Array.isArray(m.postCircuits) ? m.postCircuits.slice(0, m.posts) : []) as string[];
      while (pc.length < m.posts) pc.push('');
      m.postCircuits = pc.map((v) => String(v || ''));
      m.switchPost = Math.max(0, Math.floor(m.switchPost || 0));
      m.key = Math.min(3, Math.max(1, Math.round(m.key) || 1));
      if (!m.roomId) m.roomId = roomsNearPoint(rooms, m.x, m.y, 150)[0] ?? '';
      return m;
    }),
    walls,
  );

  const circuits: Circuit[] = (s.circuits ?? []).filter(Boolean).map((c, i) => {
    const type = (c.type ?? 'socket') as CircuitType;
    const info = circuitInfo(type);
    const m: Circuit = {
      ...{
        id: c.id || newId(), name: c.name || `Линия ${i + 1}`, type, panelId: c.panelId ?? '',
        ks: info.ks, rcd: info.rcd, cableType: info.weak ? 'UTP cat5e' : '', breakerA: null,
      },
      ...c,
    };
    if (!Number.isFinite(m.ks)) m.ks = info.ks;
    m.ks = Math.min(1, Math.max(0.05, m.ks));
    m.rcd = Boolean(m.rcd);
    m.cableType = String(m.cableType ?? '');
    m.panelId = String(m.panelId ?? '');
    m.breakerA = typeof m.breakerA === 'number' && m.breakerA > 0 ? m.breakerA : null;
    return m;
  });

  const wallById = new Map(walls.map((w) => [w.id, w]));
  const openings: Opening[] = (s.openings ?? []).filter((o) => o && o.wallId && wallById.has(o.wallId)).map((o) => {
    const w = wallById.get(o.wallId)!;
    const L = wallLen(w);
    const width = Math.min(Math.max(300, Number(o.width) || 900), Math.max(300, L));
    return { ...o, kind: o.kind === 'window' ? 'window' : 'door', width, along: Math.max(0, Math.min(Number(o.along) || 0, Math.max(0, L - width))) } as Opening;
  });

  const ids = new Set(points.map((p) => p.id));
  const links: Link[] = (s.links ?? []).filter((l) => l && l.fromId && l.toId && l.fromId !== l.toId && ids.has(l.fromId) && ids.has(l.toId))
    .map((l) => ({ ...l, id: l.id || newId(), circuitId: l.circuitId ?? '', manual: Boolean(l.manual) }));

  const byId = new Map(points.map((p) => [p.id, p]));
  const panelSingle = new Map<string, string>();
  for (const c of circuits) {
    if (!panelSingle.has(c.panelId)) panelSingle.set(c.panelId, c.id);
    else if (panelSingle.get(c.panelId) !== c.id) panelSingle.set(c.panelId, '');
  }
  const manualLinks = links.filter((l) => l.manual);
  for (let iter = 0; iter < 6; iter++) {
    let changed = false;
    for (const l of manualLinks) {
      if (l.circuitId) continue;
      const src = byId.get(l.fromId);
      let cid = src?.circuitId ?? '';
      if (!cid && src?.kind === 'panel') cid = panelSingle.get(src.id) ?? '';
      if (cid) {
        l.circuitId = cid;
        const tgt = byId.get(l.toId);
        if (tgt && tgt.kind === 'junction' && !tgt.circuitId) tgt.circuitId = cid;
        changed = true;
      }
    }
    if (!changed) break;
  }

  /* Блок сметы заказа (inputM, picked, manual, локальные цены/имена/скрытия) переносится как есть. */
  return {
    walls, openings, rooms, points, circuits, links, routing: s.routing ?? null, settings,
    panel: normalizePanel(s.panel),
    estimate: s.estimate ? { ...s.estimate } : undefined,
  };
}
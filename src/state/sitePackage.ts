import type { ProjectFile } from '../model/types';
import type { EstimateConfig } from './estimateStore';
import { calcAll } from '../calc/electric';
import { buildEstimate, composeEstimate } from '../calc/prices';
import { resolveEstimate } from './estimateStore';
import { buildFaces, faceAlong, openingHeights } from '../geometry/elevations';
import { pointDimsCm } from '../geometry/dims';
import { deviceRating, displayName, visibleDevices } from '../calc/panel';
import { circuitInfo, kindInfo, KIND_LABEL } from '../model/constants';
import { roomAreaM2 } from '../model/helpers';

/* Схема пакета для Android-приложения на объекте.
   Всё в мм / ₽ / штуках; коды типов дублируются label'ами.
   Версионируется полем schema: 'electrocalc.site.v1'. */
export const SITE_SCHEMA = 'electrocalc.site.v1';

export interface SitePackage {
  schema: string;
  app: string;
  exportedAt: string;
  project: { id: string; name: string; address: string; objectType: string; updatedAt: number; };
  settings: { ceilingMm: number; reservePercent: number; voltage: number; routeMode: string; wallOffsetMm: number; };
  plan: {
    rooms: { id: string; name: string; kind: string; kindLabel: string; areaM2: number; x: number; y: number; w: number; h: number; heightMm: number; }[];
    walls: { id: string; name: string; type: string; thickness: number; x1: number; y1: number; x2: number; y2: number; }[];
    openings: { id: string; kind: string; wallId: string; along: number; width: number; sillMm: number; headMm: number; }[];
    points: {
      id: string; name: string; kind: string; kindLabel: string; x: number; y: number; heightMm: number; powerW: number;
      roomId: string; roomName: string; wallId: string; along: number; posts: number; postKinds: string[]; postKeys: number[];
      circuitId: string; circuitName: string; switchId: string; switchPost: number; key: number;
    }[];
    circuits: {
      id: string; name: string; type: string; typeLabel: string; cable: string; breaker: number | null; rcd: boolean; rcdMa: number;
      ks: number; points: number; totalW: number; currentA: number; allowA: number;
      planM: number; dropM: number; commM: number; chaseM: number; jumpM: number; meters: number; boxes: number;
    }[];
    routing: { id: string; circuitId: string; fromId: string; toId: string; path: [number, number][]; lengthMm: number; runMm: number; dropMm: number; }[];
  };
  panel: {
    source: 'constructor' | 'calc';
    rows: { tag: string; name: string; cable: string; breaker: string; rcd: string; modules: number; }[];
    modulesTotal: number;
    enclosure: number;
  };
  estimate: {
    manual: boolean;
    lines: { section: 'mat' | 'work' | 'other'; key: string; name: string; unit: string; calcQty: number; qty: number; price: number; sum: number; }[];
    totals: { mat: number; work: number; other: number; markup: number; laborAdj: number; vat: number; total: number; };
    coefs: { markupPercent: number; laborK: number; vatPercent: number; roundQty: number; };
  };
  elevations: {
    key: string; title: string; roomId: string | null; roomName: string; span: number; H: number;
    pts: { id: string; name: string; kind: string; kindLabel: string; along: number; heightMm: number; circuitId: string; }[];
    ops: { id: string; kind: string; along: number; width: number; sill: number; head: number; }[];
  }[];
  dims: { id: string; name: string; onWall: boolean; wallName: string; c1: number; c2: number; heightMm: number; }[];
}

export function buildSitePackage(p: ProjectFile, cfg: EstimateConfig): SitePackage {
  const data = p.data;
  const calcs = calcAll(data);
  const eff = resolveEstimate(data.estimate, cfg);
  const comp = composeEstimate(data, calcs, eff);
  /* FIX: ручная смета заказа пуста (строки не выбирали) — Android получал нули.
     В этом случае кладём в пакет полный авторасчёт проекта. */
  const est = comp.lines.length > 0 ? comp : buildEstimate(data, calcs, eff);
  const faces = buildFaces(data);
  const roomName = (id: string) => data.rooms.find((r) => r.id === id)?.name ?? '';
  const circName = (id: string) => data.circuits.find((c) => c.id === id)?.name ?? '';

  const panelDevices = data.panel ? visibleDevices(data.panel) : [];
  const usePanel = panelDevices.length > 0;
  const panelLines = calcs.filter((c) => c.circuit.type !== 'weak' || c.meters > 0);
  const panelRows = usePanel
    ? panelDevices.filter((d) => d.kind !== 'space').map((d) => {
      const c = calcs.find((x) => x.circuit.id === d.circuitId);
      const grp = d.groupId ? panelDevices.find((g) => g.id === d.groupId) : undefined;
      return {
        tag: String(d.tag || d.name),
        name: String(displayName(d)),
        cable: String(c?.cable ?? (d.note || '—')),
        breaker: String(deviceRating(d)),
        rcd: (d.kind === 'rcd' || d.kind === 'diff') ? `${d.amps} А, ${d.ma} мА` : grp ? `${grp.amps} А, ${grp.ma} мА` : '—',
        modules: Number(d.modules) || 0,
      };
    })
    : panelLines.map((c, i) => ({
      tag: `QF${i + 1}${c.rcd ? ` + WD${i + 1}` : ''}`,
      name: String(c.circuit.name),
      cable: String(c.cable),
      breaker: `${c.breaker} А, 1P`,
      rcd: c.rcd ? `${c.breaker} А, ${c.rcdMa} мА` : '—',
      modules: 1 + (c.rcd ? 2 : 0),
    }));
  const modulesTotal = panelRows.reduce((s, r) => s + r.modules, 0);
  const enclosure = [12, 18, 24, 36, 54, 72].find((m) => m >= modulesTotal + 4) ?? 72;

  return {
    schema: SITE_SCHEMA,
    app: 'electrocalc',
    exportedAt: new Date().toISOString(),
    project: { id: p.id, name: p.name, address: p.address, objectType: p.objectType, updatedAt: p.updatedAt },
    settings: {
      ceilingMm: Number(data.settings.ceilingMm) || 2700,
      reservePercent: Number(data.settings.reservePercent) || 0,
      voltage: Number(data.settings.voltage) || 230,
      routeMode: String(data.settings.routeMode ?? 'boxes'),
      wallOffsetMm: Number(data.settings.wallOffsetMm) || 200,
    },
    plan: {
      rooms: data.rooms.map((r) => ({
        id: r.id, name: r.name, kind: String(r.kind ?? 'living'), kindLabel: KIND_LABEL[r.kind ?? 'living'],
        areaM2: Math.round(roomAreaM2(r) * 10) / 10, x: Number(r.x) || 0, y: Number(r.y) || 0, w: Number(r.w) || 0, h: Number(r.h) || 0, heightMm: Number(r.heightMm) || 0,
      })),
      walls: data.walls.map((w) => ({
        id: w.id, name: String(w.name ?? ''), type: String(w.type), thickness: Number(w.thickness) || 100,
        x1: Number(w.x1) || 0, y1: Number(w.y1) || 0, x2: Number(w.x2) || 0, y2: Number(w.y2) || 0,
      })),
      openings: data.openings.map((o) => ({
        id: o.id, kind: String(o.kind), wallId: o.wallId, along: Number(o.along) || 0, width: Number(o.width) || 0,
        sillMm: Number(o.sillMm) || 0, headMm: Number(o.headMm) || 0,
      })),
      points: data.points.map((pt) => ({
        id: pt.id, name: pt.name, kind: String(pt.kind), kindLabel: kindInfo(pt.kind).label,
        x: Number(pt.x) || 0, y: Number(pt.y) || 0, heightMm: Number(pt.heightMm) || 0, powerW: Number(pt.powerW) || 0,
        roomId: pt.roomId, roomName: roomName(pt.roomId), wallId: pt.wallId, along: Number(pt.along) || 0,
        posts: Number(pt.posts) || 1, postKinds: (pt.postKinds ?? []).map(String), postKeys: (pt.postKeys ?? []).map((k) => Number(k) || 1),
        circuitId: pt.circuitId, circuitName: circName(pt.circuitId),
        switchId: pt.switchId, switchPost: Number(pt.switchPost) || 0, key: Number(pt.key) || 1,
      })),
      /* Явные приведения типов: поля CircuitCalc приводятся к интерфейсу пакета
         независимо от версий electric.ts; ks берётся с линии (c.circuit.ks). */
      circuits: calcs.map((c) => ({
        id: c.circuit.id,
        name: String(c.circuit.name),
        type: String(c.circuit.type),
        typeLabel: circuitInfo(c.circuit.type).label,
        cable: String(c.cable ?? ''),
        breaker: typeof c.breaker === 'number' ? c.breaker : null,
        rcd: Boolean(c.rcd),
        rcdMa: Number(c.rcdMa) || 0,
        ks: Number(c.circuit.ks) || 0,
        points: Number(c.points) || 0,
        totalW: Number(c.totalW) || 0,
        currentA: Math.round((Number(c.currentA) || 0) * 10) / 10,
        allowA: Number(c.allowA) || 0,
        planM: Number(c.planMeters) || 0,
        dropM: Number(c.dropMeters) || 0,
        commM: Number(c.commutationMeters) || 0,
        chaseM: Number(c.chaseMeters) || 0,
        jumpM: Number(c.jumpMeters) || 0,
        meters: Number(c.meters) || 0,
        boxes: Number(c.boxes) || 0,
      })),
      routing: (data.routing?.segments ?? []).map((s) => ({
        id: s.id, circuitId: s.circuitId, fromId: s.fromId, toId: s.toId,
        path: (s.path ?? []).map((q) => [Number(q.x) || 0, Number(q.y) || 0] as [number, number]),
        lengthMm: Number(s.lengthMm) || 0, runMm: Number(s.runMm) || 0, dropMm: Number(s.dropMm) || 0,
      })),
    },
    panel: { source: usePanel ? 'constructor' : 'calc', rows: panelRows, modulesTotal, enclosure },
    estimate: {
      manual: data.estimate?.manual !== false,
      lines: est.lines.map((l) => ({
        section: l.section, key: l.key, name: l.name, unit: l.unit,
        calcQty: Number(l.calcQty) || 0, qty: Number(l.qty) || 0, price: Number(l.price) || 0, sum: Math.round((Number(l.sum) || 0) * 100) / 100,
      })),
      totals: {
        mat: Math.round(est.totals.mat), work: Math.round(est.totals.work), other: Math.round(est.totals.other),
        markup: Math.round(est.totals.markup), laborAdj: Math.round(est.totals.laborAdj), vat: Math.round(est.totals.vat), total: Math.round(est.totals.total),
      },
      coefs: { markupPercent: eff.markupPercent, laborK: eff.laborK, vatPercent: eff.vatPercent, roundQty: eff.roundQty },
    },
    elevations: faces.map((f) => ({
      key: f.key, title: f.title, roomId: f.room?.id ?? null, roomName: f.room ? f.room.name : 'наружная',
      span: Number(f.span) || 0, H: Number(f.H) || 0,
      pts: f.pts.map((pt) => ({
        id: pt.id, name: pt.name, kind: String(pt.kind), kindLabel: kindInfo(pt.kind).label,
        along: Math.round(faceAlong(f, pt)), heightMm: Number(pt.heightMm) || 0, circuitId: pt.circuitId,
      })),
      ops: f.ops.map((o) => {
        const hh = openingHeights(o);
        return { id: o.id, kind: String(o.kind), along: Number(o.along) || 0, width: Number(o.width) || 0, sill: Number(hh.sill) || 0, head: Number(hh.head) || 0 };
      }),
    })),
    dims: data.points.filter((pt) => pt.kind !== 'junction').map((pt) => {
      const d = pointDimsCm(data, pt);
      return { id: pt.id, name: pt.name, onWall: Boolean(d.onWall), wallName: String(d.wallName ?? ''), c1: Number(d.c1) || 0, c2: Number(d.c2) || 0, heightMm: Number(pt.heightMm) || 0 };
    }),
  };
}

export const siteFileName = (name: string) => 'electrocalc-site-' + name.replace(/[/:*?"<>|]/g, '-') + '.json';
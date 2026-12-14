import type { Circuit, ElecPoint, PlanData, RoomKind } from '../model/types';
import { BREAKER_OPTIONS, WET_KINDS, circuitInfo } from '../model/constants';
import { blockPosts, resizeKeys } from '../model/helpers';

const ALLOW: [number, number][] = [[1.5, 19], [2.5, 27], [4, 38], [6, 46], [10, 70]];
const RCDS = [16, 25, 40, 63, 80];
const BLOCK_JUMPER_MM = 300;
const CORES_PER_CABLE = 3;
/* запас кабеля на коммутацию в потолочной коробке, мм на коробку */
const BOX_COMMUTATION_MM = 350;
/* запас кабеля на разделку каждой линии в щите, мм на линию */
const PANEL_COMMUTATION_MM = 500;
/* варочная поверхность и любая нагрузка ≥6 кВт — кабель 6 мм² */
const HOB_POWER_W = 6000;
const HOB_SEC = 6;

export const switchPostIdx = (p: ElecPoint): number[] => {
  const n = blockPosts(p);
  const kinds = p.postKinds ?? [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) if ((kinds[i] ?? p.kind) === 'switch') out.push(i);
  return out;
};
export const postKeys = (p: ElecPoint, i: number): number => resizeKeys(p.postKeys, blockPosts(p))[i] ?? 1;
export const postCircuitOf = (p: ElecPoint, i: number): string => (p.postCircuits?.[i] || p.circuitId || '');
const ceilOf = (data: PlanData, p: ElecPoint) => data.rooms.find((r) => r.id === p.roomId)?.heightMm ?? data.settings.ceilingMm;
const memberOf = (p: ElecPoint, cid: string) => p.circuitId === cid || (p.postCircuits ?? []).includes(cid);

export interface PointDrop {
  point: ElecPoint; roomName: string; ceilingMm: number; heightMm: number;
  downMm: number; chaseMm: number; cores: number; cables: number; cableMm: number;
  posts: number; keys: number; ownerCircuitId: string;
  circuitId: string; circuitName: string; assigned: boolean;
}

export function pointDrops(data: PlanData): PointDrop[] {
  const cName = (id: string) => data.circuits.find((c) => c.id === id)?.name ?? '';
  return (data.points ?? []).map((p) => {
    const ceiling = ceilOf(data, p);
    const height = p.heightMm ?? 0;
    const down = Math.max(0, ceiling - height);
    const sw = switchPostIdx(p);
    const keys = sw.reduce((s, i) => s + postKeys(p, i), 0);
    let cores = 0, cables = 0, owner = p.circuitId || '';
    if (sw.length) {
      cores = 1 + keys;
      cables = down > 0 ? Math.ceil(cores / CORES_PER_CABLE) : 0;
      owner = postCircuitOf(p, sw[0]) || p.circuitId || '';
    } else if (p.kind === 'panel') {
      const outs = data.circuits.filter((c) => c.panelId === p.id);
      cores = 0;
      cables = down > 0 ? Math.max(1, outs.length) : 0;
      owner = outs[0]?.id ?? p.circuitId ?? '';
    } else {
      cores = down > 0 ? CORES_PER_CABLE : 0;
      cables = down > 0 ? 1 : 0;
      owner = p.circuitId || (p.postCircuits ?? []).find(Boolean) || '';
    }
    const cid = p.circuitId || (p.postCircuits ?? []).find(Boolean) || '';
    return {
      point: p,
      roomName: data.rooms.find((r) => r.id === p.roomId)?.name ?? '—',
      ceilingMm: ceiling, heightMm: height,
      downMm: down, chaseMm: down, cores, cables, cableMm: down * cables,
      posts: sw.length, keys, ownerCircuitId: owner,
      circuitId: cid, circuitName: cName(cid), assigned: !!cid,
    };
  });
}

export interface CircuitDrops { cableMm: number; chaseMm: number; points: number; }
export function circuitDrops(data: PlanData, cid: string, rows?: PointDrop[]): CircuitDrops {
  const list = rows ?? pointDrops(data);
  let cableMm = 0, chaseMm = 0, points = 0;
  for (const r of list) {
    const p = r.point;
    if (r.ownerCircuitId === cid && r.chaseMm > 0) { chaseMm += r.chaseMm; points++; }
    if (r.downMm <= 0) continue;
    const sw = switchPostIdx(p);
    if (sw.length) {
      const mine = sw.filter((i) => postCircuitOf(p, i) === cid);
      if (!mine.length) continue;
      const k = mine.reduce((s, i) => s + postKeys(p, i), 0);
      cableMm += r.downMm * Math.ceil((1 + k) / CORES_PER_CABLE);
    } else if (p.kind === 'panel') {
      if (data.circuits.some((c) => c.id === cid && c.panelId === p.id)) cableMm += r.downMm;
    } else if (memberOf(p, cid)) {
      cableMm += r.downMm;
    }
  }
  return { cableMm, chaseMm, points };
}

export interface ChaseTotals {
  chaseMm: number; cableMm: number; assignedChaseMm: number; unassignedChaseMm: number;
  points: number; unassignedPoints: number;
}
export function chaseTotals(data: PlanData): ChaseTotals {
  const rows = pointDrops(data);
  const chaseMm = rows.reduce((s, r) => s + r.chaseMm, 0);
  const cableMm = rows.reduce((s, r) => s + r.cableMm, 0);
  const assignedChaseMm = rows.filter((r) => r.assigned).reduce((s, r) => s + r.chaseMm, 0);
  return {
    chaseMm, cableMm, assignedChaseMm, unassignedChaseMm: chaseMm - assignedChaseMm,
    points: rows.filter((r) => r.chaseMm > 0).length,
    unassignedPoints: rows.filter((r) => !r.assigned && r.chaseMm > 0).length,
  };
}

export interface CircuitCalc {
  circuit: Circuit; points: number; totalW: number; currentA: number; cable: string;
  breaker: number; breakerAuto: number; allowA: number; breakerManual: boolean;
  rcd: string | null; rcdMa: number; meters: number; planMeters: number; dropMeters: number; chaseMeters: number;
  jumpMeters: number; commutationMeters: number; boxes: number; overload: boolean; dropPointCount: number;
}

export function calcAll(data: PlanData): CircuitCalc[] {
  const reserve = 1 + (data.settings.reservePercent || 0) / 100;
  const roomKindOf = (p: ElecPoint): RoomKind => data.rooms.find((r) => r.id === p.roomId)?.kind ?? 'other';
  const rows = pointDrops(data);
  return (data.circuits ?? []).map((c) => {
    const info = circuitInfo(c.type);
    const postsIn = (p: ElecPoint): number => {
      if (p.kind === 'panel' || p.kind === 'junction') return 0;
      if (p.kind === 'light') return p.circuitId === c.id ? 1 : 0;
      const n = Math.max(1, p.posts || 1);
      let cnt = 0;
      for (let i = 0; i < n; i++) if (((p.postCircuits && p.postCircuits[i]) || p.circuitId) === c.id) cnt++;
      return cnt;
    };
    const consumers = (data.points ?? []).map((p) => ({ p, n: postsIn(p) })).filter((x) => x.n > 0);
    const points = consumers.reduce((s, x) => s + x.n, 0);
    const totalW = consumers.reduce((s, x) => s + x.n * (x.p.powerW || 0), 0);
    const segs = (data.routing?.segments ?? []).filter((s) => s.circuitId === c.id);
    const runMm = segs.reduce((s, x) => s + (x.runMm ?? x.lengthMm), 0);
    const dr = circuitDrops(data, c.id, rows);
    const jumpMm = consumers.reduce((s, x) => s + Math.max(0, x.n - 1) * BLOCK_JUMPER_MM, 0);
    const myBoxes = (data.points ?? []).filter((p) => p.kind === 'junction' && p.circuitId === c.id).length;
    const hasPanel = (data.points ?? []).some((p) => p.kind === 'panel' && p.id === c.panelId);
    const commMm = myBoxes * BOX_COMMUTATION_MM + (hasPanel ? PANEL_COMMUTATION_MM : 0);
    const planMeters = Math.ceil((runMm / 1000) * reserve);
    const dropMeters = Math.ceil((dr.cableMm / 1000) * reserve);
    const chaseMeters = Math.ceil(dr.chaseMm / 1000);
    const jumpMeters = Math.ceil(jumpMm / 1000);
    const commutationMeters = Math.ceil((commMm / 1000) * reserve);
    const meters = planMeters + dropMeters + jumpMeters + commutationMeters;
    const boxes = myBoxes;
    const wet = consumers.some((x) => WET_KINDS.includes(roomKindOf(x.p)));
    const rcdMa = wet ? 10 : 30;
    const dropPointCount = dr.points;
    if (info.weak) return { circuit: c, points, totalW, currentA: 0, cable: c.cableType || 'UTP cat5e', breaker: 0, breakerAuto: 0, allowA: 0, breakerManual: false, rcd: null, rcdMa: 0, meters, planMeters, dropMeters, chaseMeters, jumpMeters, commutationMeters, boxes, overload: false, dropPointCount };
    const ks = Number.isFinite(c.ks) ? c.ks : info.ks;
    const cur = (totalW * ks) / (data.settings.voltage || 230);
    /* варочная поверхность (≥6 кВт) всегда 6 мм²; остальные приборы — базовое сечение типа линии (2,5) */
    const minSec = Math.max(info.minSec, consumers.some((x) => x.p.powerW >= HOB_POWER_W) ? HOB_SEC : 0);
    let sec = ALLOW.find(([s, a]) => s >= minSec && a >= cur)?.[0] ?? 10;
    if (sec < minSec) sec = minSec;
    const allowA = ALLOW.find(([s]) => s === sec)?.[1] ?? 70;
    const breakerAuto = BREAKER_OPTIONS.find((b) => b >= cur && b <= allowA) ?? [...BREAKER_OPTIONS].reverse().find((b) => b <= allowA) ?? 6;
    const manual = typeof c.breakerA === 'number' && c.breakerA > 0;
    const breaker = manual ? (c.breakerA as number) : breakerAuto;
    const rcd = c.rcd ? `${RCDS.find((r) => r >= breaker) ?? 80} А ${rcdMa} мА` : null;
    return { circuit: c, points, totalW, currentA: cur, cable: `ВВГнг(А)-LS 3×${sec}`, breaker, breakerAuto, allowA, breakerManual: manual, rcd, rcdMa, meters, planMeters, dropMeters, chaseMeters, jumpMeters, commutationMeters, boxes, overload: cur > allowA, dropPointCount };
  });
}
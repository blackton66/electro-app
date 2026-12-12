import type { Circuit, ElecPoint, PlanData, RoomKind } from '../model/types';
import { BREAKER_OPTIONS, WET_KINDS, circuitInfo } from '../model/constants';

const ALLOW: [number, number][] = [[1.5, 19], [2.5, 27], [4, 38], [6, 46], [10, 70]];
const RCDS = [16, 25, 40, 63, 80];
/* запас провода на расключение постов внутри блока розеток:
   к блоку из коробки приходит ОДИН кабель, посты соединяются перемычками */
const BLOCK_JUMPER_MM = 300;

export interface CircuitCalc {
  circuit: Circuit; points: number; totalW: number; currentA: number; cable: string;
  breaker: number; breakerAuto: number; allowA: number; breakerManual: boolean;
  rcd: string | null; rcdMa: number; meters: number; planMeters: number; dropMeters: number; jumpMeters: number; boxes: number; overload: boolean;
}

export function calcAll(data: PlanData): CircuitCalc[] {
  const reserve = 1 + (data.settings.reservePercent || 0) / 100;
  const roomKindOf = (p: ElecPoint): RoomKind => data.rooms.find((r) => r.id === p.roomId)?.kind ?? 'other';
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
    const dropMm = segs.reduce((s, x) => s + (x.dropMm ?? 0), 0);
    const jumpMm = consumers.reduce((s, x) => s + Math.max(0, x.n - 1) * BLOCK_JUMPER_MM, 0);
    const planMeters = Math.ceil((runMm / 1000) * reserve);
    const dropMeters = Math.ceil((dropMm / 1000) * reserve);
    const jumpMeters = Math.ceil(jumpMm / 1000);
    const meters = planMeters + dropMeters + jumpMeters;
    const boxes = (data.points ?? []).filter((p) => p.kind === 'junction' && p.circuitId === c.id).length;
    const wet = consumers.some((x) => WET_KINDS.includes(roomKindOf(x.p)));
    const rcdMa = wet ? 10 : 30;
    if (info.weak) return { circuit: c, points, totalW, currentA: 0, cable: c.cableType || 'UTP cat5e', breaker: 0, breakerAuto: 0, allowA: 0, breakerManual: false, rcd: null, rcdMa: 0, meters, planMeters, dropMeters, jumpMeters, boxes, overload: false };
    const ks = Number.isFinite(c.ks) ? c.ks : info.ks;
    const cur = (totalW * ks) / (data.settings.voltage || 230);
    let sec = ALLOW.find(([s, a]) => s >= info.minSec && a >= cur)?.[0] ?? 10;
    if (sec < info.minSec) sec = info.minSec;
    const allowA = ALLOW.find(([s]) => s === sec)?.[1] ?? 70;
    const breakerAuto = BREAKER_OPTIONS.find((b) => b >= cur && b <= allowA) ?? [...BREAKER_OPTIONS].reverse().find((b) => b <= allowA) ?? 6;
    const manual = typeof c.breakerA === 'number' && c.breakerA > 0;
    const breaker = manual ? (c.breakerA as number) : breakerAuto;
    const rcd = c.rcd ? `${RCDS.find((r) => r >= breaker) ?? 80} А ${rcdMa} мА` : null;
    return { circuit: c, points, totalW, currentA: cur, cable: `ВВГнг(А)-LS 3×${sec}`, breaker, breakerAuto, allowA, breakerManual: manual, rcd, rcdMa, meters, planMeters, dropMeters, jumpMeters, boxes, overload: cur > allowA };
  });
}
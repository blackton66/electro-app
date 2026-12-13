import type { ElecPoint, Opening, PlanData, Room, Wall } from '../model/types';
import { endAllowance, innerSpan, projectOnWall, wallLen } from './walls';
import { roomRects } from './rooms';

/* Высоты проёма: дверь 0–2000, окно 900–2100, если не заданы вручную. */
export const openingHeights = (o: Opening): { sill: number; head: number } =>
  o.kind === 'door'
    ? { sill: o.sillMm ?? 0, head: o.headMm ?? 2000 }
    : { sill: o.sillMm ?? 900, head: o.headMm ?? 2100 };

export interface ElevFace {
  key: string; title: string; wall: Wall; side: 1 | -1; room: Room | null;
  cs: number; span: number; H: number; pts: ElecPoint[]; ops: Opening[];
}

/* Грани стен: по одной с каждой стороны, где есть комната; размеры от внутреннего края (просвета). */
export function buildFaces(data: PlanData): ElevFace[] {
  const out: ElevFace[] = [];
  for (const w of data.walls) {
    const L = wallLen(w); if (L < 1) continue;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux;
    const cs = endAllowance(data.walls, w.x1, w.y1, w.id);
    const span = innerSpan(data.walls, w);
    if (span < 50) continue;
    const mx = w.x1 + ux * L / 2, my = w.y1 + uy * L / 2, probe = w.thickness / 2 + 300;
    for (const side of [1, -1] as const) {
      const px = mx + nx * side * probe, py = my + ny * side * probe;
      const room = data.rooms.find((r) => roomRects(r).some((q) => px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h)) ?? null;
      const pts = data.points.filter((p) => p.wallId === w.id && (!room || p.roomId === room.id));
      const ops = data.openings.filter((o) => o.wallId === w.id);
      if (!pts.length && !ops.length) continue;
      out.push({
        key: w.id + ':' + (room ? room.id : 'ext'),
        title: w.name + (room ? ' · ' + room.name : ' · наружная'),
        wall: w, side, room, cs, span,
        H: room ? room.heightMm : data.settings.ceilingMm,
        pts, ops,
      });
    }
  }
  return out;
}

/* Положение точки на грани: мм от внутреннего края стены. */
export const faceAlong = (f: ElevFace, p: ElecPoint): number =>
  Math.max(0, Math.min(f.span, projectOnWall(f.wall, p.x, p.y) - f.cs));
export type PointKind = 'socket' | 'switch' | 'light' | 'bra' | 'panel' | 'junction' | 'weak';
export type Tool = 'select' | 'room' | 'wall' | 'door' | 'window' | PointKind;
export type CircuitType = 'light' | 'socket' | 'dedicated' | 'weak';
export type WallType = 'bearing' | 'partition';
export type OpeningKind = 'door' | 'window';
export type RoomKind = 'living' | 'kitchen' | 'corridor' | 'bath' | 'wc' | 'storage' | 'balcony' | 'office' | 'other';
export type RouteMode = 'boxes' | 'direct' | 'manual';
export interface Pt { x: number; y: number; }
export interface Rect { x: number; y: number; w: number; h: number; }
export interface Wall { id: string; name: string; x1: number; y1: number; x2: number; y2: number; thickness: number; type: WallType; }
export interface Opening { id: string; kind: OpeningKind; wallId: string; along: number; width: number; sillMm?: number; headMm?: number; }
export interface Room { id: string; name: string; kind: RoomKind; x: number; y: number; w: number; h: number; heightMm: number; heightManual?: boolean; areaMm2?: number; manual?: boolean; rects?: Rect[]; }
export interface ElecPoint {
  id: string; kind: PointKind; name: string; x: number; y: number;
  powerW: number; heightMm: number; circuitId: string; roomId: string;
  switchId: string; switchPost: number; key: number;
  posts: number; postKeys: number[]; postKinds: PointKind[]; postCircuits: string[];
  auto: boolean; wallId: string; along: number;
}
export interface Circuit { id: string; name: string; type: CircuitType; panelId: string; ks: number; rcd: boolean; cableType: string; breakerA: number | null; }
export interface Link { id: string; circuitId: string; fromId: string; toId: string; manual: boolean; path?: Pt[]; }
export interface RouteSegment {
  id: string; linkId: string; circuitId: string; fromId: string; toId: string;
  path: Pt[]; lengthMm: number; runMm: number; dropMm: number; dropFromMm: number; dropToMm: number;
}
export interface RoutingResult { segments: RouteSegment[]; warnings: string[]; calculatedAt: number; }
export interface EstimateRow { id: string; section: 'mat' | 'work'; name: string; unit: string; qty: number; price: number; }
export interface Estimate {
  prices?: Record<string, number>;
  workPrices?: Record<string, number>;
  buy?: Record<string, number>;
  workBuy?: Record<string, number>;
  hidden?: string[];
  custom?: EstimateRow[];
  renames?: Record<string, string>;
  markupPercent?: number;
  laborK?: number;
  vatPercent?: number;
  roundQty?: number;
  /* Сборка сметы вручную: по умолчанию смета пуста, строки добавляются из расчёта проекта. */
  manual?: boolean;
  picked?: string[];
  /* Ключи избранных (★) позиций, исключённые из состава ЭТОГО заказа
     (единичные случаи: кабель не нужен на объекте и т.п.). Глобальное избранное не меняется. */
  exclude?: string[];
  /* Ручная длина вводного кабеля (подъездный щит → квартирный), м; кабель всегда 6 мм². */
  inputM?: number;
}
export interface ProjectSettings {
  ceilingMm: number; wallOffsetMm: number; reservePercent: number; voltage: number; maxBoxCables: number;
  routeMode: RouteMode; routeCellMm: number; newWallThicknessMm: number; newWallType: WallType; minRoomAreaM2: number;
  warnTransit?: boolean; snapCenter?: boolean;
}
export type PanelDeviceKind = 'main' | 'breaker' | 'rcd' | 'diff' | 'spd' | 'relay' | 'meter' | 'terminal' | 'space';
export interface PanelDevice {
  id: string; kind: PanelDeviceKind; tag: string; name: string; label: string;
  modules: number; amps: number; poles: number; ma: number;
  circuitId: string; groupId: string; note: string; icon: string;
  manualAmps?: boolean; managed?: boolean;
}
export interface PanelRail { id: string; name: string; devices: PanelDevice[]; }
export interface PanelConfig {
  rowModules: number; rails: PanelRail[]; mainA: number; mainManual: boolean;
  labelW: number; labelH: number; labelFont: number; labelCable: boolean; labelLoad: boolean; updatedAt: number;
  autoSync?: boolean; sig?: string; syncedAt?: number;
}
export interface PlanData {
  walls: Wall[]; openings: Opening[]; rooms: Room[]; points: ElecPoint[]; circuits: Circuit[]; links: Link[];
  routing: RoutingResult | null; settings: ProjectSettings; estimate?: Estimate; panel?: PanelConfig;
}
export interface ProjectFile { id: string; name: string; address: string; objectType: string; createdAt: number; updatedAt: number; data: PlanData; }
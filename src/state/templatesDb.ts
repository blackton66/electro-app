import Dexie, { type Table } from 'dexie';
import type { Opening, ProjectSettings, Room, Wall } from '../model/types';
import { getProjectDefaults } from './projectDefaults';

/* Шаблон проекта = геометрия (стены/проёмы/зоны) + параметры объекта.
   Точки, линии, трассы, смета и щит в шаблон НЕ входят (каждый проект индивидуален). */
export interface ProjectTemplate {
  id?: number;
  name: string;
  createdAt: number;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  settings: ProjectSettings;
}

class TemplatesDb extends Dexie {
  templates!: Table<ProjectTemplate, number>;
  constructor() {
    super('electrocalc-templates');
    this.version(1).stores({ templates: '++id, name, createdAt' });
  }
}

export const templatesDb = new TemplatesDb();

export function defaultSettings(): ProjectSettings {
  const d = getProjectDefaults();
  return {
    ceilingMm: d.ceilingMm, wallOffsetMm: d.wallOffsetMm, reservePercent: d.reservePercent,
    voltage: d.voltage, maxBoxCables: 4, routeMode: d.routeMode, routeCellMm: 100,
    newWallThicknessMm: d.newWallThicknessMm, newWallType: d.newWallType, minRoomAreaM2: d.minRoomAreaM2,
  };
}
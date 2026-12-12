import Dexie, { type Table } from 'dexie';
import type { ProjectFile } from '../model/types';

class AppDB extends Dexie {
  projects!: Table<ProjectFile, string>;
  constructor() { super('electrocalc-db'); this.version(1).stores({ projects: 'id, name, updatedAt' }); }
}
export const db = new AppDB();
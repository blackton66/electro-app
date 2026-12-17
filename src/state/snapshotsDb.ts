import Dexie, { type Table } from 'dexie';
import type { ProjectFile } from '../model/types';

/* Отдельная база для истории версий проектов (не трогает основную схему db.ts).
   kind: auto — периодический, named — именованный пользователем, pre-op — перед опасной операцией. */
export interface ProjectSnapshot {
  id?: number;
  projectId: string;
  createdAt: number;
  label: string;
  kind: 'auto' | 'named' | 'pre-op';
  project: ProjectFile;
}

class SnapshotsDb extends Dexie {
  snapshots!: Table<ProjectSnapshot, number>;
  constructor() {
    super('electrocalc-snapshots');
    this.version(1).stores({
      snapshots: '++id, projectId, createdAt, [projectId+createdAt]',
    });
  }
}

export const snapshotsDb = new SnapshotsDb();
import { db } from './db';

/* Ключи localStorage, входящие в полный бэкап. */
const LS_KEYS = [
  'electrocalc.estimate.global.v1',
  'electrocalc.telegram',
  'electrocalc.telegram.recipients',
  'electrocalc.estimate.doc.v1',
];

export interface BackupFile {
  app: 'electrocalc';
  version: 1;
  createdAt: string;
  projects: unknown[];
  local: Record<string, string>;
}

/* Один JSON: все проекты (IndexedDB) + все настройки (localStorage). */
export async function exportBackup(): Promise<string> {
  const projects = await db.projects.toArray();
  const local: Record<string, string> = {};
  LS_KEYS.forEach((k) => {
    const v = localStorage.getItem(k);
    if (v) local[k] = v;
  });
  const b: BackupFile = { app: 'electrocalc', version: 1, createdAt: new Date().toISOString(), projects, local };
  return JSON.stringify(b, null, 2);
}

export async function importBackup(text: string): Promise<{ projects: number }> {
  const b = JSON.parse(text) as Partial<BackupFile>;
  if (!b || b.app !== 'electrocalc' || !Array.isArray(b.projects)) throw new Error('Файл не является бэкапом ElectroCalc');
  await db.projects.bulkPut(b.projects as never[]);
  Object.entries(b.local ?? {}).forEach(([k, v]) => {
    if (LS_KEYS.includes(k) && typeof v === 'string') localStorage.setItem(k, v);
  });
  return { projects: b.projects.length };
}

export const backupFileName = () => 'electrocalc-backup-' + new Date().toISOString().slice(0, 10) + '.json';
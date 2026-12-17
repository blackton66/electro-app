import { create } from 'zustand';
import type { PlanData, ProjectFile } from '../model/types';
import { newId } from '../model/helpers';
import { normalizePlanData } from '../model/normalize';
import { db } from './db';
import { snapshotsDb, type ProjectSnapshot } from './snapshotsDb';

const AUTO_SAVE_MS = 1500;
const AUTO_SNAP_MS = 5 * 60 * 1000;
const RING = 20;
const NAMED_CAP = 100;

let autosaveTimer: number | undefined;
const lastAutoSnap = new Map<string, number>();

interface AppState {
  projects: ProjectFile[]; current: ProjectFile | null; dirty: boolean;
  past: PlanData[]; future: PlanData[]; lastPush: number; lastDeleted: ProjectFile | null;
  loadList: () => Promise<void>;
  createProject: (n: string, a: string, t: string) => Promise<string>;
  openProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  restoreDeleted: () => Promise<void>;
  importProject: (p: ProjectFile) => Promise<void>;
  saveCurrent: () => Promise<void>;
  closeProject: () => void;
  updateCurrent: (u: (p: ProjectFile) => ProjectFile) => void;
  undo: () => void;
  redo: () => void;
  takeSnapshot: (label: string, kind?: 'auto' | 'named' | 'pre-op', project?: ProjectFile | null) => Promise<void>;
  listSnapshots: (projectId: string) => Promise<ProjectSnapshot[]>;
  restoreSnapshot: (id: number) => Promise<void>;
  deleteSnapshot: (id: number) => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  projects: [], current: null, dirty: false, past: [], future: [], lastPush: 0, lastDeleted: null,

  loadList: async () => set({ projects: await db.projects.orderBy('updatedAt').reverse().toArray() }),

  createProject: async (n, a, t) => {
    const now = Date.now();
    const p: ProjectFile = { id: newId(), name: n, address: a, objectType: t, createdAt: now, updatedAt: now, data: normalizePlanData(undefined) };
    await db.projects.put(p);
    await get().loadList();
    return p.id;
  },

  openProject: async (id) => {
    const p = await db.projects.get(id);
    if (p) set({ current: { ...p, data: normalizePlanData(p.data) }, dirty: false, past: [], future: [], lastPush: 0 });
  },

  deleteProject: async (id) => {
    const p = get().projects.find((x) => x.id === id) ?? (await db.projects.get(id)) ?? null;
    await db.projects.delete(id);
    set({ lastDeleted: p });
    await get().loadList();
  },

  restoreDeleted: async () => {
    const p = get().lastDeleted;
    if (!p) return;
    await db.projects.put(p);
    set({ lastDeleted: null });
    await get().loadList();
  },

  importProject: async (p) => {
    const id = p.id || newId();
    const existing = await db.projects.get(id);
    if (existing) await get().takeSnapshot('Перед импортом (перезапись)', 'pre-op', existing);
    await db.projects.put({ ...p, id, name: p.name || 'Импорт', createdAt: p.createdAt || Date.now(), updatedAt: Date.now(), data: normalizePlanData(p.data) });
    await get().loadList();
  },

  saveCurrent: async () => {
    const c = get().current;
    if (!c) return;
    const p = { ...c, updatedAt: Date.now() };
    await db.projects.put(p);
    set({ current: p, dirty: false });
    await get().loadList();
    const now = Date.now();
    if (now - (lastAutoSnap.get(p.id) ?? 0) > AUTO_SNAP_MS) {
      lastAutoSnap.set(p.id, now);
      await get().takeSnapshot('Авто', 'auto', p);
    }
  },

  closeProject: () => set({ current: null, dirty: false, past: [], future: [], lastPush: 0 }),

  updateCurrent: (u) => {
    const c = get().current;
    if (!c) return;
    const now = Date.now();
    const coalesce = now - get().lastPush < 800;
    const past = coalesce ? get().past : [...get().past.slice(-99), c.data];
    set({ current: u(c), dirty: true, past, future: [], lastPush: now });
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => { if (get().dirty) void get().saveCurrent(); }, AUTO_SAVE_MS);
  },

  undo: () => {
    const c = get().current;
    const past = get().past;
    if (!c || past.length === 0) return;
    const prev = past[past.length - 1];
    set({ current: { ...c, data: prev }, past: past.slice(0, -1), future: [...get().future.slice(-99), c.data], dirty: true, lastPush: 0 });
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => { if (get().dirty) void get().saveCurrent(); }, AUTO_SAVE_MS);
  },

  redo: () => {
    const c = get().current;
    const future = get().future;
    if (!c || future.length === 0) return;
    const next = future[future.length - 1];
    set({ current: { ...c, data: next }, future: future.slice(0, -1), past: [...get().past.slice(-99), c.data], dirty: true, lastPush: 0 });
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => { if (get().dirty) void get().saveCurrent(); }, AUTO_SAVE_MS);
  },

  /* ---------- снимки ---------- */
  takeSnapshot: async (label, kind = 'named', project) => {
    const p = project ?? get().current;
    if (!p) return;
    await snapshotsDb.snapshots.add({ projectId: p.id, createdAt: Date.now(), label, kind, project: p });
    const all = (await snapshotsDb.snapshots.where('projectId').equals(p.id).toArray())
      .sort((a, b) => b.createdAt - a.createdAt);
    const auto = all.filter((s) => s.kind !== 'named');
    const named = all.filter((s) => s.kind === 'named');
    const toDelete = [
      ...auto.slice(RING).map((s) => s.id!),
      ...named.slice(NAMED_CAP).map((s) => s.id!),
    ];
    if (toDelete.length) await snapshotsDb.snapshots.bulkDelete(toDelete);
  },

  listSnapshots: async (projectId) => {
    return (await snapshotsDb.snapshots.where('projectId').equals(projectId).toArray())
      .sort((a, b) => b.createdAt - a.createdAt);
  },

  restoreSnapshot: async (id) => {
    const s = await snapshotsDb.snapshots.get(id);
    if (!s) return;
    const existing = await db.projects.get(s.projectId);
    if (existing) await get().takeSnapshot('Перед восстановлением снимка', 'pre-op', existing);
    const restored: ProjectFile = { ...s.project, updatedAt: Date.now() };
    await db.projects.put(restored);
    if (get().current?.id === s.projectId) {
      set({ current: restored, dirty: false, past: [], future: [], lastPush: 0 });
    }
    await get().loadList();
  },

  deleteSnapshot: async (id) => {
    await snapshotsDb.snapshots.delete(id);
  },
}));
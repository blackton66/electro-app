/* Синхронизация с Supabase БЕЗ SDK: чистый fetch к GoTrue (/auth/v1) и
   PostgREST (/rest/v1). Нет npm-зависимости — работает в браузере и Electron.
   Требуется: таблица projects (id, user_id, data, site, updated_at, deleted),
   GRANT-права ролям и включённый Anonymous sign-in.
   deleteProject — мягкая пометка; restoreProject — возврат из корзины;
   purgeProject/purgeDeleted — полное удаление; реестр стёртых id не даёт воскресить. */

const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {});
const SUPABASE_URL = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY ?? '';
const TOKEN_KEY = 'electrocalc.sb.token';
const PURGED_KEY = 'electrocalc.sb.purged';

export interface SyncProject {
  id: string;
  user_id: string;
  updated_at: string;
  deleted: boolean;
}

export interface SyncAllResult {
  uploaded: number;
  downloaded: unknown[];
  errors: number;
}

export class SupabaseSync {
  private token: string | null = null;
  private userId: string | null = null;
  private lastError = '';
  private opError = '';

  configured(): boolean {
    return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
  }

  getLastError(): string { return this.lastError; }
  getOpError(): string { return this.opError; }
  getUserId(): string | null { return this.userId; }

  private h(token?: string | null): Record<string, string> {
    const t = token ?? this.token ?? SUPABASE_ANON_KEY;
    return { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
  }

  /* ---------- реестр стёртых ---------- */
  private readPurged(): string[] {
    try {
      const a = JSON.parse(localStorage.getItem(PURGED_KEY) || '[]') as unknown;
      return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
    } catch { return []; }
  }
  private writePurged(ids: string[]): void {
    try { localStorage.setItem(PURGED_KEY, JSON.stringify(ids)); } catch { /* quota */ }
  }
  isPurged(id: string): boolean { return this.readPurged().includes(id); }
  purgedCount(): number { return this.readPurged().length; }
  clearPurged(): void { this.writePurged([]); }
  private addPurged(ids: string[]): void {
    const s = new Set(this.readPurged()); ids.forEach((i) => s.add(i)); this.writePurged([...s]);
  }
  private removePurged(id: string): void { this.writePurged(this.readPurged().filter((x) => x !== id)); }

  private async probe(): Promise<string> {
    try {
      const r = await fetch(SUPABASE_URL + '/auth/v1/health', { headers: this.h() });
      return 'auth health: HTTP ' + r.status;
    } catch (e) {
      return 'auth health: сеть недоступна (' + (e instanceof Error ? e.message : String(e)) + ')';
    }
  }

  async init(): Promise<boolean> {
    this.lastError = '';
    this.opError = '';
    if (!this.configured()) {
      this.lastError = 'не заданы VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY в .env';
      return false;
    }
    const diag: string[] = [];
    diag.push(await this.probe());

    const saved = (() => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } })();
    if (saved) {
      try {
        const r = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: this.h(saved) });
        if (r.ok) {
          const u = (await r.json().catch(() => null)) as { id?: string } | null;
          if (u && u.id) {
            this.token = saved;
            this.userId = u.id;
            return true;
          }
          diag.push('сохранённый токен без user.id');
        } else {
          diag.push('проверка сохранённого токена: HTTP ' + r.status);
        }
      } catch (e) {
        diag.push('проверка сохранённого токена: сеть (' + (e instanceof Error ? e.message : String(e)) + ')');
      }
    }

    const bodies = ['{}', '{"data":{}}'];
    for (const b of bodies) {
      let r: Response | null = null;
      try {
        r = await fetch(SUPABASE_URL + '/auth/v1/signup', { method: 'POST', headers: this.h(), body: b });
      } catch (e) {
        diag.push('signup: сеть (' + (e instanceof Error ? e.message : String(e)) + ')');
        continue;
      }
      const text = await r.text().catch(() => '');
      if (r.ok) {
        const j = JSON.parse(text || 'null') as { access_token?: string; user?: { id?: string } } | null;
        if (j && j.access_token && j.user && j.user.id) {
          this.token = j.access_token;
          this.userId = j.user.id;
          try { localStorage.setItem(TOKEN_KEY, this.token); } catch { /* quota */ }
          return true;
        }
        diag.push('signup HTTP 200, но нет access_token/user.id в ответе');
      } else {
        diag.push('signup HTTP ' + r.status + ': ' + text.slice(0, 160));
      }
    }

    this.lastError = diag.join(' | ');
    return false;
  }

  /* Выход из текущей anon-сессии (токен сбрасывается). */
  async signOut(): Promise<void> {
    const t = this.token;
    this.token = null;
    this.userId = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    if (t) {
      try { await fetch(SUPABASE_URL + '/auth/v1/logout', { method: 'POST', headers: this.h(t) }); } catch { /* ignore */ }
    }
  }

  async uploadProject(project: unknown, siteJson?: string | null): Promise<boolean> {
    this.opError = '';
    if (!this.userId) { this.opError = 'нет сессии (init не выполнен)'; return false; }
    const id = (project as { id?: string }).id;
    if (!id) { this.opError = 'у проекта нет id'; return false; }
    const body = {
      id,
      user_id: this.userId,
      data: JSON.stringify(project),
      site: siteJson ?? null,
      updated_at: new Date().toISOString(),
      deleted: false,
    };
    let r: Response | null = null;
    try {
      r = await fetch(SUPABASE_URL + '/rest/v1/projects?on_conflict=id', {
        method: 'POST',
        headers: { ...this.h(), Prefer: 'return=minimal,resolution=merge-duplicates' },
        body: JSON.stringify(body),
      });
    } catch (e) {
      this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e));
      return false;
    }
    if (r.ok) { this.removePurged(id); return true; }
    const text = await r.text().catch(() => '');
    this.opError = 'upsert HTTP ' + r.status + ': ' + text.slice(0, 220);
    return false;
  }

  async downloadProject(id: string): Promise<unknown | null> {
    this.opError = '';
    if (!this.userId) return null;
    const url = SUPABASE_URL + '/rest/v1/projects?select=data'
      + '&id=eq.' + encodeURIComponent(id)
      + '&deleted=eq.false';
    let r: Response | null = null;
    try { r = await fetch(url, { headers: this.h() }); } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return null; }
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      this.opError = 'select HTTP ' + r.status + ': ' + text.slice(0, 220);
      return null;
    }
    const arr = (await r.json().catch(() => null)) as { data: string }[] | null;
    if (!Array.isArray(arr) || !arr.length) { this.opError = 'проект не найден в облаке'; return null; }
    try { return JSON.parse(arr[0].data); } catch { this.opError = 'битый JSON в колонке data'; return null; }
  }

  async listProjects(): Promise<SyncProject[]> {
    this.opError = '';
    if (!this.userId) return [];
    const url = SUPABASE_URL + '/rest/v1/projects?select=id,user_id,updated_at,deleted'
      + '&order=updated_at.desc';
    let r: Response | null = null;
    try { r = await fetch(url, { headers: this.h() }); } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return []; }
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      this.opError = 'list HTTP ' + r.status + ': ' + text.slice(0, 220);
      return [];
    }
    const arr = (await r.json().catch(() => null)) as SyncProject[] | null;
    return Array.isArray(arr) ? arr : [];
  }

  /* Мягкое удаление (корзина). */
  async deleteProject(id: string): Promise<boolean> {
    this.opError = '';
    if (!this.userId) return false;
    const url = SUPABASE_URL + '/rest/v1/projects?id=eq.' + encodeURIComponent(id);
    let r: Response | null = null;
    try {
      r = await fetch(url, {
        method: 'PATCH',
        headers: { ...this.h(), Prefer: 'return=minimal' },
        body: JSON.stringify({ deleted: true, updated_at: new Date().toISOString() }),
      });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return false; }
    if (r.ok) return true;
    const text = await r.text().catch(() => '');
    this.opError = 'patch HTTP ' + r.status + ': ' + text.slice(0, 220);
    return false;
  }

  /* Возврат из корзины. */
  async restoreProject(id: string): Promise<boolean> {
    this.opError = '';
    if (!this.userId) return false;
    const url = SUPABASE_URL + '/rest/v1/projects?id=eq.' + encodeURIComponent(id);
    let r: Response | null = null;
    try {
      r = await fetch(url, {
        method: 'PATCH',
        headers: { ...this.h(), Prefer: 'return=minimal' },
        body: JSON.stringify({ deleted: false, updated_at: new Date().toISOString() }),
      });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return false; }
    if (r.ok) { this.removePurged(id); return true; }
    const text = await r.text().catch(() => '');
    this.opError = 'patch HTTP ' + r.status + ': ' + text.slice(0, 220);
    return false;
  }

  async purgeProject(id: string): Promise<boolean> {
    this.opError = '';
    if (!this.userId) { this.opError = 'нет сессии (init не выполнен)'; return false; }
    const url = SUPABASE_URL + '/rest/v1/projects?id=eq.' + encodeURIComponent(id);
    let r: Response | null = null;
    try {
      r = await fetch(url, { method: 'DELETE', headers: { ...this.h(), Prefer: 'return=minimal' } });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return false; }
    if (r.ok) { this.addPurged([id]); return true; }
    const text = await r.text().catch(() => '');
    this.opError = 'delete HTTP ' + r.status + ': ' + text.slice(0, 220);
    return false;
  }

  async purgeDeleted(): Promise<number> {
    this.opError = '';
    if (!this.userId) { this.opError = 'нет сессии (init не выполнен)'; return -1; }
    const list = await this.listProjects();
    if (this.opError) return -1;
    const ids = list.filter((p) => p.deleted).map((p) => p.id);
    if (!ids.length) return 0;
    const url = SUPABASE_URL + '/rest/v1/projects?id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
    let r: Response | null = null;
    try {
      r = await fetch(url, { method: 'DELETE', headers: { ...this.h(), Prefer: 'return=minimal' } });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return -1; }
    if (r.ok) { this.addPurged(ids); return ids.length; }
    const text = await r.text().catch(() => '');
    this.opError = 'delete HTTP ' + r.status + ': ' + text.slice(0, 220);
    return -1;
  }

  async syncAll(
    localProjects: { id: string; updatedAt: number }[],
    siteOf?: (p: unknown) => string | null,
  ): Promise<SyncAllResult> {
    if (!this.userId) return { uploaded: 0, downloaded: [], errors: 1 };
    const remoteList = await this.listProjects();
    const remoteMap = new Map(remoteList.map((r) => [r.id, r]));
    const localMap = new Map(localProjects.map((p) => [p.id, p]));
    let uploaded = 0;
    let errors = 0;
    const downloaded: unknown[] = [];
    for (const local of localProjects) {
      if (this.isPurged(local.id)) continue;
      const rem = remoteMap.get(local.id);
      const isNewer = !rem || new Date(local.updatedAt).getTime() > new Date(rem.updated_at).getTime();
      if (!rem || isNewer) {
        const site = siteOf ? siteOf(local) : null;
        const ok = await this.uploadProject(local, site);
        if (ok) uploaded++; else errors++;
      }
    }
    for (const rem of remoteList) {
      if (!localMap.has(rem.id) && !rem.deleted) {
        const project = await this.downloadProject(rem.id);
        if (project) downloaded.push(project); else errors++;
      }
    }
    return { uploaded, downloaded, errors };
  }
}

export const supabaseSync = new SupabaseSync();
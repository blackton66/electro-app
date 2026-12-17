/* Учёт работ в Supabase (таблица works). Использует ту же anon-сессию, что и
   синхронизация проектов (токен из localStorage), поэтому отдельный login не нужен.
   Web — владелец данных; Android позже читает эту таблицу read-only. */

const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {});
const SUPABASE_URL = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY ?? '';
const TOKEN_KEY = 'electrocalc.sb.token';

export interface WorkRow {
  id: string;
  date: string;            // ISO yyyy-mm-dd
  date_text: string;
  address: string;
  source: string;
  works: string;
  area_m2: number | null;
  income: number;
  expense: number;
  client: string;
  project_id: string | null;
  note: string;
  updated_at?: string;
}

export const makeWorkId = (): string =>
  'w-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

class WorksCloud {
  private opError = '';
  getOpError(): string { return this.opError; }

  configured(): boolean { return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY); }
  ready(): boolean { return this.configured() && Boolean(this.token()); }

  private token(): string | null {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  }
  private h(): Record<string, string> {
    const t = this.token() ?? SUPABASE_ANON_KEY;
    return { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
  }

  async list(): Promise<WorkRow[]> {
    this.opError = '';
    if (!this.ready()) { this.opError = 'нет сессии: откройте «☁️ Синхронизация» один раз'; return []; }
    let r: Response | null = null;
    try {
      r = await fetch(SUPABASE_URL + '/rest/v1/works?select=*&order=date.desc', { headers: this.h() });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return []; }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      this.opError = 'list works HTTP ' + r.status + ': ' + t.slice(0, 220);
      return [];
    }
    const arr = (await r.json().catch(() => null)) as WorkRow[] | null;
    return Array.isArray(arr) ? arr : [];
  }

  async upsert(rows: WorkRow[]): Promise<boolean> {
    this.opError = '';
    if (!this.ready()) { this.opError = 'нет сессии: откройте «☁️ Синхронизация» один раз'; return false; }
    if (!rows.length) return true;
    let r: Response | null = null;
    try {
      r = await fetch(SUPABASE_URL + '/rest/v1/works?on_conflict=id', {
        method: 'POST',
        headers: { ...this.h(), Prefer: 'return=minimal,resolution=merge-duplicates' },
        body: JSON.stringify(rows),
      });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return false; }
    if (r.ok) return true;
    const t = await r.text().catch(() => '');
    this.opError = 'upsert works HTTP ' + r.status + ': ' + t.slice(0, 220);
    return false;
  }

  async remove(id: string): Promise<boolean> {
    this.opError = '';
    if (!this.ready()) { this.opError = 'нет сессии: откройте «☁️ Синхронизация» один раз'; return false; }
    let r: Response | null = null;
    try {
      r = await fetch(SUPABASE_URL + '/rest/v1/works?id=eq.' + encodeURIComponent(id), {
        method: 'DELETE', headers: { ...this.h(), Prefer: 'return=minimal' },
      });
    } catch (e) { this.opError = 'сеть: ' + (e instanceof Error ? e.message : String(e)); return false; }
    if (r.ok) return true;
    const t = await r.text().catch(() => '');
    this.opError = 'delete works HTTP ' + r.status + ': ' + t.slice(0, 220);
    return false;
  }
}

export const worksCloud = new WorksCloud();
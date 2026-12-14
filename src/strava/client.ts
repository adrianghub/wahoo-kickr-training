import type { WorkoutSession } from '../utils/workoutSession';
export type Encoder = (session: WorkoutSession) => Promise<Uint8Array>;
export interface Upload { id: string; status: string; message?: string; activityId?: number }
export interface Status { connected: boolean; retryAt: number | null; uploads: Upload[]; csrf: string }
export class StravaClient {
  private csrf = '';
  constructor(private base = 'http://localhost:8787') {}
  async status(): Promise<Status> {
    const result = await this.request('/status'); this.csrf = result.csrf; return result;
  }
  private async request(path: string, body?: Uint8Array, post = false, extraHeaders: Record<string, string> = {}) {
    const response = await fetch(this.base + path, {
      method: post ? 'POST' : 'GET', credentials: 'omit',
      headers: post ? { 'X-Strava-CSRF': this.csrf, 'Content-Type': body ? 'application/octet-stream' : 'application/json', ...extraHeaders } : {},
      body: body ? new Blob([new Uint8Array(body)]) : undefined,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Strava service unavailable.');
    return data;
  }
  async authorize(): Promise<string> { await this.status(); return (await this.request('/authorize', undefined, true)).url; }
  async disconnect() { await this.status(); await this.request('/disconnect', undefined, true); }
  async upload(id: string, bytes: Uint8Array, retryFailed = false, meta?: { name?: string; description?: string }): Promise<Upload> {
    await this.status();
    const headers: Record<string, string> = {};
    if (meta?.name) headers['X-Strava-Name'] = meta.name;
    if (meta?.description) headers['X-Strava-Description'] = meta.description;
    return this.request(`/uploads/${encodeURIComponent(id)}${retryFailed ? "?retry=1" : ""}`, bytes, true, headers);
  }
  async poll(id: string): Promise<Upload> { await this.status(); return this.request(`/uploads/${encodeURIComponent(id)}/poll`, undefined, true); }
}
export interface Pending { remoteId?: string; id: string; name: string; description?: string; session?: WorkoutSession; status: string; message?: string }
export interface QueueStorage { load(): Promise<Pending[]>; save(items: Pending[]): Promise<void> }
export function indexedQueueStorage(): QueueStorage {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('kickr-strava-queue', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('queue');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return {
    async load() {
      const db = await open();
      try { return await new Promise<Pending[]>((resolve, reject) => {
        const request = db.transaction('queue').objectStore('queue').get('items');
        request.onsuccess = () => resolve(request.result || []); request.onerror = () => reject(request.error);
      }); } finally { db.close(); }
    },
    async save(items) {
      const db = await open();
      try { await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite'); tx.objectStore('queue').put(items, 'items');
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      }); } finally { db.close(); }
    }
  };
}
export function isFinalized(session: WorkoutSession): boolean {
  return session?.schemaVersion === 1 && typeof session.id === 'string' && Number.isFinite(session.endedAt)
    && ['completed', 'manually-ended', 'interrupted'].includes(session.status)
    && Array.isArray(session.events) && session.events.some(e => e.type === 'end' && e.reason === session.status && e.timestamp === session.endedAt);
}
export class UploadQueue {
  items: Pending[] = [];
  auto = false;
  storageError = '';
  readonly ready: Promise<void>;
  private busy = new Set<string>();
  private writable = true;
  private writes: Promise<boolean> = Promise.resolve(true);
  constructor(private storage: QueueStorage, private client: Pick<StravaClient, 'upload' | 'poll'>, private encoder?: Encoder, private changed = () => {}, private preference?: Pick<Storage, 'getItem' | 'setItem'>) {
    try { this.auto = preference?.getItem('strava-auto-upload') === 'true'; } catch { this.auto = false; }
    this.ready = this.load();
  }
  private async load() {
    try {
      const items = await this.storage.load();
      if (!Array.isArray(items) || items.some(i => !i || typeof i.id !== 'string' || typeof i.status !== 'string' || (!['complete', 'deleted'].includes(i.status) && !isFinalized(i.session!)))) throw new Error('Invalid queue');
      this.items = items;
    } catch { this.auto = false; this.writable = false; this.storageError = 'Pending storage unavailable or corrupt. Automatic uploads disabled; recorded activities remain in the recording library.'; }
    this.changed();
  }
  private async save(): Promise<boolean> {
    if (!this.writable) { this.changed(); return false; }
    const snapshot = structuredClone(this.items);
    this.writes = this.writes.then(async () => {
      try { await this.storage.save(snapshot); this.storageError = ''; return true; }
      catch { this.auto = false; this.storageError = 'Could not persist the upload queue. Upload paused; keep this page open. The original recording is unchanged.'; return false; }
    });
    const ok = await this.writes; this.changed(); return ok;
  }
  setAuto(value: boolean) {
    this.auto = value && this.writable;
    try { this.preference?.setItem('strava-auto-upload', String(this.auto)); }
    catch { this.auto = false; this.storageError = 'Could not save automatic upload preference. Automatic upload is disabled.'; }
    this.changed();
  }
  async discard(id: string) {
    await this.ready;
    if (this.busy.has(id)) throw new Error('An upload request is in progress. Wait for it to finish, then delete the recording.');
    const item = this.items.find(item => item.id === id);
    if (!item) return;
    const previous = { ...item };
    item.status = 'deleted'; delete item.session; delete item.message;
    if (!await this.save()) { Object.assign(item, previous); this.changed(); throw new Error('Could not remove the pending upload. Recording kept; retry deletion.'); }
  }
  isBusy(id: string) { return this.busy.has(id); }
  async uploadSession(session: WorkoutSession, meta?: { name?: string; description?: string }) {
    const updated = await this.finalized(session, false, meta);
    if (updated) await this.retry(session.id);
  }
  async finalized(session: WorkoutSession, automatic = true, meta?: { name?: string; description?: string }) {
    await this.ready;
    if (!isFinalized(session)) return false;
    const isNew = !this.items.some(i => i.id === session.id);
    if (isNew) this.items.push({ id: session.id, name: meta?.name ?? session.name, description: meta?.description, session, status: 'pending' });
    else if (meta) {
      const item = this.items.find(i => i.id === session.id);
      if (item) { if (meta.name !== undefined) item.name = meta.name; if (meta.description !== undefined) item.description = meta.description; }
    }
    if (!await this.save()) return false;
    // Only fully-completed sessions auto-upload. Stopped-early workouts and
// free rides (manually-ended) stay local until the user explicitly uploads.
if (isNew && automatic && this.auto && session.status === 'completed') await this.retry(session.id, false);
    return true;
  }
  async retry(id: string, retryFailed = true) {
    await this.ready;
    const item = this.items.find(i => i.id === id);
    if (!item || this.busy.has(id) || ['complete', 'uncertain', 'deleted'].includes(item.status) || (!retryFailed && item.status === 'failed')) return;
    this.busy.add(id); this.changed();
    try {
      if (!await this.save()) return;
      let result: Upload;
      if (item.status === 'processing') result = await this.client.poll(item.remoteId || id);
      else {
        if (!this.encoder) { item.status = 'encoder-unavailable'; item.message = 'FIT encoder unavailable. Activity retained for later upload.'; return; }
        const bytes = await this.encoder(item.session!);
        result = await this.client.upload(id, bytes, retryFailed, { name: item.name, description: item.description });
      }
      item.remoteId = result.id;
      item.status = result.status; item.message = result.message;
      if (item.status === 'complete') delete item.session;
    } catch (error) { if (item.status !== 'processing') item.status = 'retryable'; item.message = error instanceof Error ? error.message : 'Upload failed; activity retained.'; }
    finally { this.busy.delete(id); await this.save(); }
  }
  setActivityMeta(id: string, meta: { name?: string; description?: string }): Promise<boolean> {
    const item = this.items.find(i => i.id === id);
    if (!item) return Promise.resolve(false);
    if (meta.name !== undefined) item.name = meta.name;
    if (meta.description !== undefined) item.description = meta.description;
    return this.save();
  }
}

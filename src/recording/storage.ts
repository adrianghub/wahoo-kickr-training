import { WorkoutSession } from '../utils/workoutSession';

export interface SessionStore { put(session: WorkoutSession): Promise<void>; list(): Promise<WorkoutSession[]> }
export class IndexedSessionStore implements SessionStore {
  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('kickr-workout-recordings', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('sessions', { keyPath: 'id' });
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Close other app tabs to enable workout storage.'));
      request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
    });
  }
  async put(session: WorkoutSession) {
    const db = await this.open();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('sessions', 'readwrite');
        tx.objectStore('sessions').put(session);
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted.')); tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  async delete(id: string | string[]) {
    const db = await this.open();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('sessions', 'readwrite');
        const store = tx.objectStore('sessions');
        for (const key of Array.isArray(id) ? id : [id]) store.delete(key);
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  async list(): Promise<WorkoutSession[]> {
    const db = await this.open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('sessions', 'readonly');
        const request = tx.objectStore('sessions').getAll();
        tx.oncomplete = () => resolve(request.result); tx.onabort = () => reject(tx.error); tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
}
/** Serializes writes; a failed write remains available for retry, with newer snapshots replacing it. */
export class SessionWriter {
  readonly pending = new Map<string, WorkoutSession>();
  private queue = Promise.resolve();
  constructor(private store: SessionStore, private saved: (session: WorkoutSession) => void, private failed: (error: unknown) => void) {}
  save(session: WorkoutSession) { this.pending.set(session.id, structuredClone(session)); return this.flush(); }
  flush() {
    this.queue = this.queue.then(async () => {
      for (const [id, session] of this.pending) {
        try {
          await this.store.put(session);
          if (this.pending.get(id) === session) this.pending.delete(id);
          this.saved(session);
        } catch (error) { this.failed(error); break; }
      }
    });
    return this.queue;
  }
}

'use client';

import { supabase } from './assistant';

/**
 * Keeps the app's browser state in step across devices through HybridLog's Supabase (table `jedlokos_state`, one row
 * per user and key). The app keeps reading and writing localStorage as before; this engine notices changes by
 * comparing what it last sent, pushes them, and pulls newer rows from other devices. Last write wins per key.
 */
const SYNCED = ['settings', 'plan', 'swaps', 'feedback', 'ownRecipes', 'fridgeIdeas', 'fridgeNote', 'fridgeWish', 'fridgeWeek', 'checked', 'printParts'];
const PREFIX = 'jedlokos.';
const META = 'jedlokos.syncMeta';
const WATCH_MS = 2000;
const PULL_MS = 60000;
/** Fired on window with `detail: string[]` (the localStorage keys a pull replaced) so open screens re-read them. */
export const SYNCED_EVENT = 'jedlokos:synced';

export type SyncStatus = { state: 'off' } | { state: 'syncing' } | { state: 'ok'; at: number } | { state: 'error'; message: string };

interface Meta { user: string | null; keys: Record<string, { at: number; sent: string | null }> }

function readMeta(): Meta {
  try {
    const meta = JSON.parse(localStorage.getItem(META) ?? 'null') as Meta | null;
    if (meta && typeof meta === 'object' && meta.keys) return meta;
  } catch {
    // A broken record only means the next pull compares everything again.
  }
  return { user: null, keys: {} };
}

class SyncEngine {
  private user: string | null = null;
  private meta: Meta = { user: null, keys: {} };
  private timers: ReturnType<typeof setInterval>[] = [];
  private busy = false;
  private status: SyncStatus = { state: 'off' };
  private listeners = new Set<(status: SyncStatus) => void>();

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private set(status: SyncStatus) {
    this.status = status;
    for (const listener of this.listeners) listener(status);
  }

  private save() {
    try {
      localStorage.setItem(META, JSON.stringify(this.meta));
    } catch {
      // Storage full: syncing still works for this session.
    }
  }

  start(user: string) {
    if (this.user === user) return;
    this.stop();
    this.user = user;
    this.meta = readMeta();
    // Another account on this device: everything is compared from scratch, the newer server copy wins.
    if (this.meta.user !== user) this.meta = { user, keys: {} };
    this.save();
    this.timers.push(setInterval(() => void this.pushChanges(), WATCH_MS), setInterval(() => void this.pull(), PULL_MS));
    window.addEventListener('focus', this.onFocus);
    document.addEventListener('visibilitychange', this.onFocus);
    void this.pull();
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.user = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', this.onFocus);
      document.removeEventListener('visibilitychange', this.onFocus);
    }
    this.set({ state: 'off' });
  }

  private onFocus = () => {
    if (document.visibilityState === 'visible') void this.pull();
  };

  /** Fetches every row and reconciles it with this device, newest write winning. */
  async pull(): Promise<void> {
    if (!this.user || this.busy) return;
    this.busy = true;
    this.set({ state: 'syncing' });
    try {
      const { data, error } = await supabase().from('jedlokos_state').select('key, value, updated_at');
      if (error) throw new Error(error.message);
      const remote = new Map((data ?? []).map((row) => [row.key as string, row as { key: string; value: unknown; updated_at: string }]));
      const replaced: string[] = [];
      for (const key of SYNCED) {
        const storageKey = PREFIX + key;
        const local = localStorage.getItem(storageKey);
        const known = this.meta.keys[key];
        const row = remote.get(key);
        const remoteAt = row ? Date.parse(row.updated_at) : 0;
        // A local change not sent yet counts from when it was noticed; untouched old data counts as oldest.
        const localAt = known ? (local !== known.sent ? Date.now() : known.at) : 0;
        if (row && remoteAt > localAt) {
          const value = JSON.stringify(row.value);
          if (value !== local) {
            localStorage.setItem(storageKey, value);
            replaced.push(storageKey);
          }
          this.meta.keys[key] = { at: remoteAt, sent: value };
        } else if (local !== null && (!row || local !== JSON.stringify(row.value))) {
          await this.push(key, local, localAt || Date.now());
        } else if (local !== null) {
          this.meta.keys[key] = { at: remoteAt, sent: local };
        }
      }
      this.save();
      if (replaced.length) window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: replaced }));
      this.set({ state: 'ok', at: Date.now() });
    } catch (e) {
      this.set({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.busy = false;
    }
  }

  private async push(key: string, raw: string | null, at: number) {
    if (raw === null) {
      const { error } = await supabase().from('jedlokos_state').delete().eq('key', key);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase().from('jedlokos_state')
        .upsert({ key, value: JSON.parse(raw) as unknown, updated_at: new Date(at).toISOString() }, { onConflict: 'user_id,key' });
      if (error) throw new Error(error.message);
    }
    this.meta.keys[key] = { at, sent: raw };
  }

  /** Sends what changed on this device since the last sync. */
  private async pushChanges() {
    if (!this.user || this.busy) return;
    const changed = SYNCED.filter((key) => {
      const local = localStorage.getItem(PREFIX + key);
      const known = this.meta.keys[key];
      return known ? local !== known.sent : local !== null;
    });
    if (!changed.length) return;
    this.busy = true;
    this.set({ state: 'syncing' });
    try {
      for (const key of changed) await this.push(key, localStorage.getItem(PREFIX + key), Date.now());
      this.save();
      this.set({ state: 'ok', at: Date.now() });
    } catch (e) {
      this.set({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.busy = false;
    }
  }
}

export const sync = new SyncEngine();

/** My crates. Held in memory, written to this browser after every change. Every change gives back the whole new state for the store. */
import type { Backup, Kept, MyCrate, Rec } from '@shared/types';
import { done, tx } from './db';
import * as read from './read';

export type Mine = { crates: MyCrate[]; kept: Kept[]; target: string | null };
/** Colors a crate can have. */
export const COLORS = ['#e4572e', '#f2a541', '#d9c36c', '#7fb069', '#3fa7a3', '#5b8def', '#a679d6', '#e07a9b'] as const;
let mine: Mine | null = null;

const newId = (): string => crypto.randomUUID();
const now = (): string => new Date().toISOString();
/** Now, but always later than `last`: what I save and make stays in that order. */
const after = (last: string | undefined): string => new Date(Math.max(Date.now(), last ? Date.parse(last) + 1 : 0)).toISOString();
const wire = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('world-crate');
/** Another tab changed something. */
export const onOtherTab = (f: () => void): void => { wire?.addEventListener('message', () => { mine = null; f(); }); };

export async function load(): Promise<Mine> {
  if (mine) return mine;
  const [crates, kept, target] = await tx(['crates', 'kept', 'meta'], 'readonly', (at) => Promise.all([done<MyCrate[]>(at('crates').getAll()), done<Kept[]>(at('kept').getAll()), done<{ value: string } | undefined>(at('meta').get('target'))]));
  crates.sort((a, b) => a.createdAt.localeCompare(b.createdAt)); kept.sort((a, b) => b.at.localeCompare(a.at)); // newest record first
  if (!crates.length) { // the first visit: something to save into at once
    const at0 = Date.now(); crates.push(...['Songs', 'Samples'].map((name, i) => ({ id: newId(), name, color: COLORS[i === 0 ? 0 : 4], createdAt: new Date(at0 + i).toISOString() })));
    await tx(['crates'], 'readwrite', (at) => { for (const c of crates) at('crates').put(c); });
  }
  mine = { crates, kept, target: crates.some((c) => c.id === target?.value) ? target!.value : crates[0].id };
  void copyOfToday();
  return mine;
}
/** One change at a time: first to the disk, then to memory. If the browser refuses, nothing has changed. */
let line: Promise<unknown> = Promise.resolve();
function change(next: (m: Mine) => Mine): Promise<Mine> {
  const run = async (): Promise<Mine> => {
    const was = await load(), is = next(was);
    await tx(['crates', 'kept', 'meta'], 'readwrite', (at) => {
      for (const [store, a, b] of [['crates', was.crates, is.crates], ['kept', was.kept, is.kept]] as const) {
        if (a === b) continue;
        const old = new Map<string, unknown>(a.map((x) => [x.id, x]));
        for (const x of b) { if (old.get(x.id) !== x) at(store).put(x); old.delete(x.id); }
        for (const gone of old.keys()) at(store).delete(gone);
      }
      if (was.target !== is.target) at('meta').put({ key: 'target', value: is.target });
    });
    mine = is; wire?.postMessage('changed');
    // Ask the browser not to clear this when it runs out of room.
    if (typeof navigator !== 'undefined') void navigator.storage?.persisted?.().then((yes) => { if (!yes) return navigator.storage.persist(); }).catch(() => {});
    return is;
  };
  const p = line.then(run, run); line = p.catch(() => {}); return p;
}

export const add = (crateId: string, rec: Rec): Promise<Mine> => change((m) => ({ ...m, target: crateId, kept: [{ id: newId(), crateId, rec, at: after(m.kept[0]?.at), note: '', bpm: null, key: null, oldCover: null }, ...m.kept] }));
export const remove = (id: string): Promise<Mine> => change((m) => ({ ...m, kept: m.kept.filter((k) => k.id !== id) }));
/** Undo of remove: back where it was. */
export const putBack = (k: Kept): Promise<Mine> => change((m) => (m.kept.some((x) => x.id === k.id) ? m : { ...m, kept: [...m.kept, k].sort((a, b) => b.at.localeCompare(a.at)) }));
export const edit = (id: string, p: Partial<Pick<Kept, 'note' | 'bpm' | 'key' | 'crateId'>>): Promise<Mine> => change((m) => ({ ...m, kept: m.kept.map((k) => (k.id === id ? { ...k, ...p } : k)) }));
export const aim = (crateId: string): Promise<Mine> => change((m) => ({ ...m, target: crateId }));
export const newCrate = (name: string, color?: string): Promise<Mine> => change((m) => { const c: MyCrate = { id: newId(), name: name.trim().slice(0, 80) || 'New crate', color: color ?? COLORS[m.crates.length % COLORS.length], createdAt: after(m.crates.at(-1)?.createdAt) }; return { ...m, crates: [...m.crates, c], target: c.id }; });
export const editCrate = (id: string, p: Partial<Pick<MyCrate, 'name' | 'color'>>): Promise<Mine> => change((m) => ({ ...m, crates: m.crates.map((c) => (c.id === id ? { ...c, ...p, name: (p.name ?? c.name).trim().slice(0, 80) || c.name } : c)) }));
/** Takes a crate and its records away. `undo` brings all of it back. The last crate cannot go. */
export async function dropCrate(id: string): Promise<{ mine: Mine; undo: () => Promise<Mine> }> {
  const was = await load(); if (was.crates.length < 2) throw new Error('This is your only crate.');
  const crate = was.crates.find((c) => c.id === id), records = was.kept.filter((k) => k.crateId === id);
  const left = await change((m) => { const crates = m.crates.filter((c) => c.id !== id); return { crates, kept: m.kept.filter((k) => k.crateId !== id), target: m.target === id ? crates[0].id : m.target }; });
  return { mine: left, undo: () => change((m) => (crate && !m.crates.some((c) => c.id === id) ? { ...m, crates: [...m.crates, crate].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), kept: [...m.kept, ...records].sort((a, b) => b.at.localeCompare(a.at)) } : m)) };
}

// ---------- Backup ----------
export const day = (d = new Date()): string => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
export const makeBackup = async (): Promise<Backup> => { const { crates, kept } = await load(); return { app: 'world-crate', version: 2, exportedAt: now(), crates, kept }; };
/** Replaces everything by what is in the backup. `undo` brings back what was there. */
export async function restore(file: unknown): Promise<{ mine: Mine; undo: () => Promise<Mine>; crates: number; records: number }> {
  const b = read.backup(file), was = await load();
  if (!b.crates.length) throw new Error('There are no crates in this backup.');
  await keepCopy('before-restore');
  const kept = [...b.kept].sort((x, y) => y.at.localeCompare(x.at)), mine = await change(() => ({ crates: b.crates, kept, target: b.crates[0].id }));
  return { mine, undo: () => change(() => was), crates: b.crates.length, records: kept.length };
}
/** A copy per day I open the site, the newest 14, inside this browser. */
export type Copy = { name: string; savedAt: string; crates: number; records: number };
const keepCopy = async (name: string): Promise<void> => {
  const backup = await makeBackup(); if (!backup.kept.length) return; // nothing worth keeping
  await tx(['backups'], 'readwrite', async (at) => {
    const s = at('backups'); s.put({ name, backup });
    for (const k of (await done(s.getAllKeys())).map(String).filter((k) => k.startsWith('daily-')).sort().reverse().slice(14)) s.delete(k);
  });
};
export async function copyOfToday(d = new Date()): Promise<void> {
  const name = `daily-${day(d)}`;
  try { if (!(await tx(['backups'], 'readonly', (at) => done(at('backups').getKey(name))))) await keepCopy(name); } catch { /* the crates themselves are what matters */ }
}
export const copies = async (): Promise<Copy[]> => (await tx(['backups'], 'readonly', (at) => done<{ name: string; backup: Record<string, unknown> }[]>(at('backups').getAll())))
  .map(({ name, backup: b }) => ({ name, savedAt: String(b.exportedAt), crates: ((b.crates ?? b.playlists) as unknown[])?.length ?? 0, records: ((b.kept ?? b.entries) as unknown[])?.length ?? 0 })).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
export const copy = async (name: string): Promise<unknown> => (await tx(['backups'], 'readonly', (at) => done<{ backup: unknown } | undefined>(at('backups').get(name))))?.backup;

/** Hands a file to the browser's downloads. */
export function saveFile(name: string, type: string, body: string): void {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
export { toCsv } from './csv';
/** For tests: forget what is in memory, as a reload would. */
export const _forget = (): void => { mine = null; };

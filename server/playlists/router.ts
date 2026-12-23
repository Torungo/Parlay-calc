/**
 * Routes for playlists, exactly as listed under "Agent D" in shared/api.ts.
 *
 * POST /playlists/:id/entries answers 201 with the new Entry. When the same record and track are already in that crate it
 * answers 200 with the entry that was there, plus `existing: true`. That extra field is how the client can tell.
 */
import { Router, type Response } from 'express';
import type { Entry } from '../../shared/types';
import { day, makeBackup, restore, startDailyBackup } from './backup';
import { toCsv } from './csv';
import * as store from './store';
import * as check from './validate';

store.purge();
startDailyBackup();

export const playlistRouter = Router();
const r = playlistRouter;

r.get('/playlists', (_q, s) => { s.json(store.listPlaylists()); });
r.post('/playlists', (q, s) => { s.status(201).json(store.createPlaylist(check.newPlaylist(q.body))); });
r.put('/playlists/order', (q, s) => { store.orderPlaylists(check.ids(q.body)); s.status(204).end(); });
r.patch('/playlists/:id', (q, s) => { s.json(store.updatePlaylist(q.params.id, check.playlistPatch(q.body))); });
r.delete('/playlists/:id', (q, s) => { store.deletePlaylist(q.params.id); s.status(204).end(); });
r.post('/playlists/:id/restore', (q, s) => { s.json(store.restorePlaylist(q.params.id)); });
r.post('/playlists/:id/duplicate', (q, s) => { s.status(201).json(store.duplicatePlaylist(q.params.id)); });

r.get('/playlists/:id/entries', (q, s) => { s.json(store.listEntries(q.params.id)); });
r.post('/playlists/:id/entries', (q, s) => {
  const { entry, existing } = store.addEntry(q.params.id, check.newEntry(q.body));
  if (existing) s.json({ ...entry, existing: true } satisfies Entry & { existing: true });
  else s.status(201).json(entry);
});
r.put('/playlists/:id/order', (q, s) => { store.orderEntries(q.params.id, check.ids(q.body)); s.status(204).end(); });

r.get('/entries', (q, s) => { s.json(store.searchEntries(check.entryQuery(q.query))); });
r.patch('/entries/:id', (q, s) => { s.json(store.updateEntry(q.params.id, check.entryPatch(q.body))); });
r.delete('/entries/:id', (q, s) => { store.deleteEntry(q.params.id); s.status(204).end(); });
r.post('/entries/:id/restore', (q, s) => { s.json(store.restoreEntry(q.params.id)); });

const download = (s: Response, name: string, type: string): void => {
  const plain = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  s.setHeader('Content-Type', `${type}; charset=utf-8`);
  s.setHeader('Content-Disposition', `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name.replace(/[\\/:*?"<>|]+/g, ' ')).replace(/['()]/g, escape)}`);
  s.setHeader('Cache-Control', 'no-store');
};
r.get('/export.csv', (q, s) => {
  const { playlist } = q.query;
  if (playlist !== undefined && typeof playlist !== 'string') throw check.bad('Send playlist only once.');
  const lists = playlist ? [store.getPlaylist(playlist)] : store.listPlaylists();
  const csv = toCsv(lists, playlist ? store.listEntries(playlist) : store.searchEntries({}));
  download(s, `World Crate ${playlist ? `${lists[0].name} ` : ''}${day()}.csv`, 'text/csv');
  s.send(csv);
});
r.get('/backup.json', (_q, s) => { download(s, `World Crate backup ${day()}.json`, 'application/json'); s.send(JSON.stringify(makeBackup(), null, 1)); });
r.post('/restore', (q, s) => { s.json(restore(check.backup(q.body))); });

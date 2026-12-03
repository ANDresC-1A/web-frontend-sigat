import type { Farm, SessionUser } from '@/data/models/types';
import { checkDraft } from './draftStore';
import { newDraft, type Collection } from './types';

export const OFFLINE_TTL = 24 * 60 * 60 * 1000;
const DB = 'sigat-mapas-offline';
const SESSION = 'sigat.offline-session.v1';
export interface OfflineMap { key: string; ownerId: string; role: SessionUser['role']; farm: Farm; collection: Collection; savedAt: number; expiresAt: number }
export interface BasemapFile { key: string; ownerId: string; farmId: string; name: string; file: Blob; savedAt: number; attribution: string }
const key = (owner: string, farm: string) => JSON.stringify([owner, farm]);
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const name of ['maps', 'basemaps']) r.result.createObjectStore(name, { keyPath: 'key' }).createIndex('ownerId', 'ownerId'); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(new Error('No se pudo abrir el almacenamiento offline.'));
  });
}
async function run<T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode); const r = action(tx.objectStore(store)); let result: T;
    r.onsuccess = () => { result = r.result; };
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = () => { db.close(); reject(new Error('No se pudo guardar o leer la descarga. Revisa el espacio del dispositivo.')); };
  });
}
export function rememberOfflineSession(user: SessionUser, now = Date.now()) {
  // Identity only; never credentials. This is a bounded local reading session, not server authorization.
  localStorage.setItem(SESSION, JSON.stringify({ user, expiresAt: now + OFFLINE_TTL }));
}
export function readOfflineSession(now = Date.now()): SessionUser | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION) || 'null');
    if (!s || typeof s.expiresAt !== 'number' || !Number.isFinite(s.expiresAt) || s.expiresAt <= now || s.expiresAt > now + OFFLINE_TTL || !s.user?.id || !['ADMIN', 'AGRONOMO', 'PRODUCTOR'].includes(s.user.role)) return null;
    return s.user as SessionUser;
  } catch { return null; }
}
export function clearOfflineSession() { localStorage.removeItem(SESSION); }
export async function saveOfflineMap(user: SessionUser, farm: Farm, collection: Collection): Promise<OfflineMap> {
  const draft = newDraft(user.id); draft.collection = collection; checkDraft(draft, user.id);
  if (farm.active === false) throw new Error('La finca está inactiva; no se puede descargar para trabajo offline.');
  const now = Date.now();
  const row: OfflineMap = { key: key(user.id, farm.id), ownerId: user.id, role: user.role, farm, collection: structuredClone(collection), savedAt: now, expiresAt: now + OFFLINE_TTL };
  await run('maps', 'readwrite', s => s.put(row)); rememberOfflineSession(user, now); return row;
}
export async function listOfflineMaps(user: SessionUser, now = Date.now()): Promise<OfflineMap[]> {
  const rows = await run<OfflineMap[]>('maps', 'readonly', s => s.index('ownerId').getAll(user.id));
  return rows.filter(r => r.ownerId === user.id && r.role === user.role && r.expiresAt > now && r.farm.active !== false);
}
export async function deleteOfflineMap(ownerId: string, farmId: string) {
  await run('maps', 'readwrite', s => s.delete(key(ownerId, farmId)));
  await run('basemaps', 'readwrite', s => s.delete(key(ownerId, farmId)));
}
export async function reconcileOfflineMaps(user: SessionUser, visible: Farm[]) {
  const rows = await run<OfflineMap[]>('maps', 'readonly', s => s.index('ownerId').getAll(user.id));
  const ids = new Set(visible.filter(f => f.active !== false).map(f => f.id));
  for (const row of rows) if (!ids.has(row.farm.id) || row.role !== user.role || row.expiresAt <= Date.now()) await deleteOfflineMap(user.id, row.farm.id);
}
export async function purgeOfflineAccount(ownerId: string) {
  for (const store of ['maps', 'basemaps']) {
    const rows = await run<{ key: string }[]>(store, 'readonly', s => s.index('ownerId').getAll(ownerId));
    for (const row of rows) await run(store, 'readwrite', s => s.delete(row.key));
  }
}
export async function saveBasemap(row: Omit<BasemapFile, 'key' | 'savedAt'>) {
  await run('basemaps', 'readwrite', s => s.put({ ...row, key: key(row.ownerId, row.farmId), savedAt: Date.now() }));
}
export async function getBasemap(ownerId: string, farmId: string): Promise<BasemapFile | undefined> { return run('basemaps', 'readonly', s => s.get(key(ownerId, farmId))); }
export async function deleteBasemap(ownerId: string, farmId: string) { await run('basemaps', 'readwrite', s => s.delete(key(ownerId, farmId))); }

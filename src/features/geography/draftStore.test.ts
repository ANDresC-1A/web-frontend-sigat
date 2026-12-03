import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteDraft, listDrafts, saveDraft } from './draftStore';
import { newDraft } from './types';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
describe('borradores persistentes', () => {
  it('recupera un borrador y sus atributos después de guardar', async () => {
    const d = newDraft('user-1', 'Finca pendiente');
    expect(await saveDraft(d)).toBe(1);
    const stored = await listDrafts('user-1'); expect(stored[0].title).toBe(d.title); expect(stored[0].revision).toBe(1);
  });
  it('aísla las cuentas incluso si tienen el mismo id de borrador', async () => {
    const a = newDraft('a'); const b = { ...newDraft('b'), id: a.id };
    await saveDraft(a); await saveDraft(b); await deleteDraft('a', a.id);
    expect(await listDrafts('a')).toEqual([]); expect((await listDrafts('b'))[0].ownerId).toBe('b');
  });
  it('rechaza una actualización obsoleta sin sobrescribir el trabajo de otra pestaña', async () => {
    const first = newDraft('owner'); await saveDraft(first);
    const tab1 = (await listDrafts('owner'))[0]; const tab2 = structuredClone(tab1);
    tab1.title = 'Cambios de la primera pestaña'; await saveDraft(tab1);
    tab2.title = 'Cambios obsoletos'; await expect(saveDraft(tab2)).rejects.toThrow('Otra pestaña');
    expect((await listDrafts('owner'))[0].title).toBe(tab1.title);
  });
  it('no persiste coordenadas corruptas ni cambia el registro anterior', async () => {
    const d = newDraft('owner'); await saveDraft(d); d.revision = 1;
    d.collection.features.push({ type: 'Feature', id: 'bad', properties: { kind: 'entrada', name: 'Entrada' }, geometry: { type: 'Point', coordinates: [900, 0] } });
    await expect(saveDraft(d)).rejects.toThrow(); expect((await listDrafts('owner'))[0].collection.features).toEqual([]);
  });
  it('quita caminos y zonas de interés de borradores antiguos al abrirlos', async () => {
    const old = newDraft('owner');
    const obsolete = ['camino', 'zona'].map((kind, n) => ({
      type: 'Feature', id: `old-${n}`, properties: { kind, name: kind },
      geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    }));
    const entry = { type: 'Feature', id: 'entry', properties: { kind: 'entrada', name: 'Acceso' }, geometry: { type: 'Point', coordinates: [0, 0] } };
    old.collection.features = [...obsolete, entry] as unknown as typeof old.collection.features;
    old.baseline.features = [...obsolete] as unknown as typeof old.baseline.features;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sigat-geografia', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('borradores', { keyPath: 'key' }).createIndex('ownerId', 'ownerId');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('borradores', 'readwrite');
      tx.objectStore('borradores').put({ key: JSON.stringify(['owner', old.id]), ownerId: 'owner', data: old });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    });
    const [migrated] = await listDrafts('owner');
    expect(migrated.collection.features.map(f => f.properties.kind)).toEqual(['entrada']);
    expect(migrated.baseline.features).toEqual([]);
    expect(migrated.revision).toBe(1);
  });
});

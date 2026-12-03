import { geometryError, LIMITS, positions } from './geometry';
import { KINDS, type Draft } from './types';

const DATABASE = 'sigat-geografia';
const TABLE = 'borradores';
interface Row { key: string; ownerId: string; data: Draft }
const key = (ownerId: string, id: string) => JSON.stringify([ownerId, id]);

export function checkDraft(value: unknown, ownerId: string): Draft {
  const d = value as Draft;
  if (!d || d.schema !== 1 || d.ownerId !== ownerId || typeof d.id !== 'string' || typeof d.title !== 'string' || !['server', 'demo', 'new'].includes(d.source) || !Number.isSafeInteger(d.revision) || d.revision < 0) throw new Error('El borrador no es válido o pertenece a otra cuenta.');
  for (const collection of [d.collection, d.baseline]) {
    if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features) || collection.features.length > LIMITS.features) throw new Error('El borrador tiene demasiados elementos o está dañado.');
    const ids = new Set<string>(); let count = 0;
    for (const f of collection.features) {
      if (typeof f.id !== 'string' || ids.has(f.id) || !f.properties || !KINDS.includes(f.properties.kind) || typeof f.properties.name !== 'string') throw new Error('Los identificadores o atributos del borrador no son válidos.');
      const error = geometryError(f.geometry);
      if (error) throw new Error(error);
      count += positions(f.geometry).length;
      ids.add(f.id);
    }
    if (count > LIMITS.vertices) throw new Error('El borrador supera el límite de vértices.');
  }
  if (!Array.isArray(d.gpsPoints) || d.gpsPoints.length > LIMITS.vertices || d.gpsPoints.some(p => ![p.longitude, p.latitude, p.accuracy, p.timestamp, p.segment].every(Number.isFinite))) throw new Error('El recorrido GPS del borrador está dañado.');
  return d;
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Este navegador no permite guardar borradores. Exporta GeoJSON antes de salir.')); return; }
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = event => {
      const store = event.oldVersion === 0
        ? request.result.createObjectStore(TABLE, { keyPath: 'key' })
        : request.transaction!.objectStore(TABLE);
      if (event.oldVersion === 0) store.createIndex('ownerId', 'ownerId');
      if (event.oldVersion < 2) {
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result?.value as Row | undefined;
          if (!row || !cursor.result) return;
          let changed = false;
          for (const collection of [row.data.collection, row.data.baseline]) {
            if (!Array.isArray(collection?.features)) continue;
            const kept = collection.features.filter(f => !['camino', 'zona'].includes(f.properties?.kind));
            if (kept.length !== collection.features.length) { collection.features = kept; changed = true; }
          }
          if (changed) { row.data.revision += 1; cursor.result.update(row); }
          cursor.result.continue();
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('No se pudo abrir el almacenamiento local. Exporta tu trabajo.'));
    request.onblocked = () => reject(new Error('Cierra otras pestañas de SIGAT para abrir los borradores.'));
  });
}
export async function listDrafts(ownerId: string): Promise<Draft[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TABLE); const request = tx.objectStore(TABLE).index('ownerId').getAll(ownerId);
    request.onsuccess = () => {
      try { resolve((request.result as Row[]).map(r => checkDraft(r.data, ownerId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))); }
      catch (e) { reject(e); }
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
export async function saveDraft(draft: Draft): Promise<number> {
  checkDraft(draft, draft.ownerId);
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TABLE, 'readwrite');
    const store = tx.objectStore(TABLE); const request = store.get(key(draft.ownerId, draft.id));
    let conflict = false;
    request.onsuccess = () => {
      const previous = request.result as Row | undefined;
      if ((previous?.data.revision ?? 0) !== draft.revision) { conflict = true; tx.abort(); return; }
      store.put({ key: key(draft.ownerId, draft.id), ownerId: draft.ownerId, data: { ...draft, revision: draft.revision + 1 } } satisfies Row);
    };
    tx.oncomplete = () => { db.close(); resolve(draft.revision + 1); };
    tx.onabort = () => { db.close(); reject(new Error(conflict ? 'Otra pestaña modificó este borrador. Exporta tu trabajo y vuelve a abrir el borrador.' : 'No se pudo guardar el borrador; puede faltar espacio. Exporta tu trabajo.')); };
    tx.onerror = () => { /* onabort reports the failure */ };
  });
}
export async function deleteDraft(ownerId: string, id: string): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TABLE, 'readwrite'); tx.objectStore(TABLE).delete(key(ownerId, id));
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(new Error('No se pudo eliminar el borrador.')); };
  });
}

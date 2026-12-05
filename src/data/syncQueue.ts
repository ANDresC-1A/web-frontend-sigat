/**
 * Cola de operaciones pendientes por cuenta.
 * Solo se encola lo que el backend acepta de forma idempotente (misma clave = mismo resultado).
 */
import { ApiError, isConnectionFailure } from './http/client';

export type QueueState = 'pendiente' | 'enviando' | 'confirmada' | 'conflicto';
export type QueueKind = 'publicacion-finca';

export interface NewOperation {
  id: string; // clave de idempotencia (operacion_id)
  ownerId: string;
  farmId: string | null;
  kind: QueueKind;
  payload: unknown;
  capturedAt?: string;
}
export interface QueueOperation extends Omit<NewOperation, 'capturedAt'> {
  capturedAt: string;
  state: QueueState;
  attempts: number;
  lastError?: string;
  result?: unknown;
}

const DATABASE = 'sigat-sincronizacion';
const TABLE = 'operaciones';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Este navegador no permite guardar operaciones pendientes.'));
      return;
    }
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(TABLE, { keyPath: 'id' });
      store.createIndex('ownerId', 'ownerId');
      store.createIndex('state', 'state');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('No se pudo abrir la cola de sincronización.'));
    request.onblocked = () => reject(new Error('Cierra otras pestañas de SIGAT y vuelve a intentarlo.'));
  });
}

function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(TABLE, mode);
    let value: T;
    const request = action(tx.objectStore(TABLE));
    request.onsuccess = () => { value = request.result; };
    tx.oncomplete = () => { db.close(); resolve(value); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('No se pudo guardar la operación pendiente.')); };
  }));
}

/** Encola una operación. Repetir la misma operación (misma clave y datos) no duplica nada. */
export async function enqueue(op: NewOperation): Promise<void> {
  if (!op.ownerId || !op.id) throw new Error('La operación pendiente no tiene identificadores válidos.');
  const existing = await transaction<QueueOperation | undefined>('readonly', (s) => s.get(op.id));
  if (existing) {
    if (existing.ownerId !== op.ownerId || JSON.stringify(existing.payload) !== JSON.stringify(op.payload)) {
      throw new Error('Ya existe una operación pendiente con el mismo identificador y otros datos.');
    }
    return;
  }
  await transaction('readwrite', (s) => s.put({
    ...op,
    capturedAt: op.capturedAt ?? new Date().toISOString(),
    state: 'pendiente',
    attempts: 0,
  } satisfies QueueOperation));
}

export async function listOperations(ownerId: string): Promise<QueueOperation[]> {
  const rows = await transaction<QueueOperation[]>('readonly', (s) => s.index('ownerId').getAll(ownerId));
  return rows.filter((row) => row.ownerId === ownerId).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

async function update(id: string, change: Partial<QueueOperation>): Promise<void> {
  const row = await transaction<QueueOperation | undefined>('readonly', (s) => s.get(id));
  if (row) await transaction('readwrite', (s) => s.put({ ...row, ...change }));
}
export async function markSending(id: string): Promise<void> {
  const row = await transaction<QueueOperation | undefined>('readonly', (s) => s.get(id));
  if (row) await transaction('readwrite', (s) => s.put({ ...row, state: 'enviando', attempts: row.attempts + 1 }));
}
export const markConfirmed = (id: string, result: unknown) => update(id, { state: 'confirmada', result, lastError: undefined });
export const markConflict = (id: string, lastError: string) => update(id, { state: 'conflicto', lastError });
export const markPending = (id: string, lastError: string) => update(id, { state: 'pendiente', lastError });
export const retryOperation = (id: string) => update(id, { state: 'pendiente', lastError: undefined });
export const discardOperation = (id: string) => transaction('readwrite', (s) => s.delete(id));

export interface SyncSummary { enviadas: number; pendientes: number; conflictos: number; mensaje?: string }
export type SyncHandlers = Record<QueueKind, (op: QueueOperation) => Promise<unknown>>;

/** Estados del servidor que no se arreglan reintentando: quedan en conflicto para revisión humana. */
const CONFLICT_STATUS = [401, 403, 409, 422, 501];

/**
 * Envía las operaciones pendientes en orden. Nunca borra una operación por un fallo:
 * la deja pendiente (reintento) o en conflicto (revisión del usuario).
 */
export async function syncQueue(ownerId: string, handlers: SyncHandlers): Promise<SyncSummary> {
  if (!navigator.onLine) {
    const rows = await listOperations(ownerId);
    return {
      enviadas: 0,
      pendientes: rows.filter((r) => r.state === 'pendiente').length,
      conflictos: rows.filter((r) => r.state === 'conflicto').length,
      mensaje: 'Sin conexión.',
    };
  }
  const run = async (): Promise<SyncSummary> => {
    let enviadas = 0;
    let conflictos = 0;
    let mensaje: string | undefined;
    // Una pestaña cerrada a mitad de envío deja 'enviando': se reintenta.
    for (const row of await listOperations(ownerId)) {
      if (row.state === 'enviando') await markPending(row.id, 'Reintento tras cierre inesperado.');
    }
    for (const op of (await listOperations(ownerId)).filter((o) => o.state === 'pendiente')) {
      await markSending(op.id);
      try {
        const result = await handlers[op.kind](op);
        await markConfirmed(op.id, result);
        enviadas++;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (error instanceof ApiError && CONFLICT_STATUS.includes(error.status)) {
          await markConflict(op.id, text);
          conflictos++;
          continue;
        }
        await markPending(op.id, text);
        mensaje = isConnectionFailure(error) ? 'Sin conexión. Se reintentará.' : text;
        break;
      }
    }
    const rows = await listOperations(ownerId);
    return { enviadas, pendientes: rows.filter((r) => r.state === 'pendiente').length, conflictos, mensaje };
  };
  // Evita que dos pestañas envíen la misma operación a la vez.
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request('sigat-sincronizacion', run) : run();
}

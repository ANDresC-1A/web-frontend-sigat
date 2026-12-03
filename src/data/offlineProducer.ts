import type { Lot } from './models/types';
import type { ProducerRepository } from './repositories/contracts';
import { services } from './services';

export interface OfflineUnit { id: number; descripcion: string; atributos: { unid_simbolo?: string; unid_magnitud?: string } }
export interface FormContext { ownerId: string; lots: Lot[]; units: OfflineUnit[]; savedAt: number }
type ApplicationInput = Parameters<ProducerRepository['registerApplication']>[0];
type HarvestInput = Parameters<ProducerRepository['saveHarvest']>[0];
export type PendingReport = { id: string; ownerId: string; kind: 'aplicacion'; lotId: string; capturedAt: string; payload: ApplicationInput; error?: string }
  | { id: string; ownerId: string; kind: 'cosecha'; lotId: string; capturedAt: string; payload: HarvestInput; error?: string };

const DB = 'sigat-productor-offline';
const MAX_AGE = 24 * 60 * 60 * 1000;
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('context', { keyPath: 'ownerId' });
      r.result.createObjectStore('pending', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error('No se pudo abrir el almacenamiento de registros pendientes.'));
    r.onblocked = () => reject(new Error('Cierra las otras pestañas de SIGAT y vuelve a intentarlo.'));
  });
}
async function operation<T>(store: 'context' | 'pending', mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode); const r = action(tx.objectStore(store)); let value: T;
    r.onsuccess = () => { value = r.result; };
    tx.oncomplete = () => { db.close(); resolve(value); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('No se pudo guardar el registro local.')); };
  });
}
export const saveFormContext = (ownerId: string, lots: Lot[], units: OfflineUnit[]) =>
  operation('context', 'readwrite', s => s.put({ ownerId, lots, units, savedAt: Date.now() } satisfies FormContext));
export async function loadFormContext(ownerId: string): Promise<FormContext> {
  const context = await operation<FormContext | undefined>('context', 'readonly', s => s.get(ownerId));
  if (!context || context.ownerId !== ownerId || Date.now() - context.savedAt > MAX_AGE) throw new Error('Prepara los formularios con conexión antes de salir a campo.');
  return context;
}
export function queueReport(row: PendingReport) {
  if (!row.ownerId || !row.lotId || row.id !== row.payload.registrationId) throw new Error('El registro pendiente no tiene identificadores válidos.');
  if (row.kind === 'cosecha' && row.payload.recordId) throw new Error('La corrección de una cosecha requiere conexión.');
  return operation('pending', 'readwrite', s => s.put(row));
}
export async function pendingReports(ownerId: string): Promise<PendingReport[]> {
  const rows = await operation<PendingReport[]>('pending', 'readonly', s => s.index('ownerId').getAll(ownerId));
  return rows.filter(r => r.ownerId === ownerId).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}
export const removeReport = (id: string) => operation('pending', 'readwrite', s => s.delete(id));
export async function purgeProducerOffline(ownerId: string) {
  await operation('context', 'readwrite', s => s.delete(ownerId));
  for (const row of await pendingReports(ownerId)) await removeReport(row.id);
}
export async function syncProducerReports(ownerId: string): Promise<{ sent: number; pending: number; message?: string }> {
  let sent = 0; let message: string | undefined;
  for (const row of await pendingReports(ownerId)) {
    try {
      await services.lots.get(row.lotId); // El servidor comprueba la asignación actual, incluso en otra finca.
      if (row.kind === 'aplicacion') await services.producer.registerApplication(row.payload);
      else await services.producer.saveHarvest(row.payload);
      await removeReport(row.id); sent++;
    } catch (error) {
      message = error instanceof Error ? error.message : 'No se pudo sincronizar el registro.';
      break;
    }
  }
  return { sent, pending: (await pendingReports(ownerId)).length, message };
}

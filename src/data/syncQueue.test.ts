import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ApiError } from './http/client';
import { enqueue, listOperations, syncQueue } from './syncQueue';

let sequence = 0;
const owner = () => `cuenta-${++sequence}`;
const operation = (ownerId: string) => ({
  id: `operacion-${++sequence}`,
  ownerId,
  farmId: null,
  kind: 'publicacion-finca' as const,
  payload: { titulo: 'Finca 1' },
});

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

describe('cola de sincronización web', () => {
  it('no duplica la misma operación', async () => {
    const cuenta = owner();
    const op = operation(cuenta);
    await enqueue(op);
    await enqueue(op);
    expect(await listOperations(cuenta)).toHaveLength(1);
  });

  it('separa las operaciones por cuenta', async () => {
    const ana = owner();
    await enqueue(operation(ana));
    expect(await listOperations(owner())).toEqual([]);
    expect(await listOperations(ana)).toHaveLength(1);
  });

  it('confirma una operación enviada una sola vez', async () => {
    const cuenta = owner();
    await enqueue(operation(cuenta));
    const handler = vi.fn(async () => ({ pred_id: 1, revision: 'r1', mensaje: 'ok' }));
    const summary = await syncQueue(cuenta, { 'publicacion-finca': handler });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(summary.enviadas).toBe(1);
    expect((await listOperations(cuenta))[0].state).toBe('confirmada');
  });

  it('mantiene pendiente si se pierde la conexión', async () => {
    const cuenta = owner();
    await enqueue(operation(cuenta));
    const summary = await syncQueue(cuenta, {
      'publicacion-finca': async () => { throw new ApiError('sin red', 0); },
    });
    expect(summary.pendientes).toBe(1);
    expect((await listOperations(cuenta))[0].state).toBe('pendiente');
  });

  it('marca conflicto si el servidor rechaza por permiso, versión o función no disponible', async () => {
    const cuenta = owner();
    await enqueue(operation(cuenta));
    await syncQueue(cuenta, {
      'publicacion-finca': async () => { throw new ApiError('La finca cambió', 409); },
    });
    expect((await listOperations(cuenta))[0].state).toBe('conflicto');
  });
});

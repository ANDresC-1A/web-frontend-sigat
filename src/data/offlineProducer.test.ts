import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { Lot } from './models/types';
import { services } from './services';
import { loadFormContext, pendingReports, queueReport, saveFormContext, syncProducerReports } from './offlineProducer';

const lot = { id: '7', name: 'Norte' } as Lot;
const payload = { registrationId: '97139a60-156c-4c9e-bd4d-8844606fa0e8', lotId: '7', at: '2026-12-01T12:00:00', product: 'Prueba', dose: '1', doseValue: 1, doseUnitId: 2, areaUnitId: 3, areaHa: 1, responsible: 'Productor' };
const report = { id: payload.registrationId, ownerId: 'ana', kind: 'aplicacion' as const, lotId: '7', capturedAt: '2026-12-01T14:00:00Z', payload };

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); vi.restoreAllMocks(); });
describe('autorreportes web sin conexión', () => {
  it('separa el contexto y los pendientes por cuenta', async () => {
    await saveFormContext('ana', [lot], [{id:2,descripcion:'kg',atributos:{unid_simbolo:'kg'}}]);
    await queueReport(report);
    expect((await loadFormContext('ana')).lots[0].id).toBe('7');
    await expect(loadFormContext('bruno')).rejects.toThrow('Prepara los formularios');
    expect(await pendingReports('bruno')).toEqual([]);
    expect((await pendingReports('ana')).map(r=>r.id)).toEqual([report.id]);
  });
  it('envía con el mismo identificador y retira solo tras respuesta exitosa', async () => {
    await queueReport(report);
    vi.spyOn(services.lots, 'get').mockResolvedValue(lot);
    const send=vi.spyOn(services.producer, 'registerApplication').mockResolvedValue({id:'1',lotLabel:'Norte',...payload});
    expect(await syncProducerReports('ana')).toMatchObject({sent:1,pending:0});
    expect(send).toHaveBeenCalledWith(expect.objectContaining({registrationId:report.id}));
  });
  it('conserva el registro si el lote fue revocado o el servidor falla', async () => {
    await queueReport(report);
    vi.spyOn(services.lots, 'get').mockRejectedValueOnce(new Error('Lote sin permiso')).mockResolvedValueOnce(lot);
    const send=vi.spyOn(services.producer, 'registerApplication').mockRejectedValue(new Error('Servidor sin conexión'));
    expect((await syncProducerReports('ana')).sent).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect((await syncProducerReports('ana')).pending).toBe(1);
    expect((await pendingReports('ana')).length).toBe(1);
  });
});

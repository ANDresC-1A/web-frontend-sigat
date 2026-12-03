import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearOfflineSession, getBasemap, listOfflineMaps, OFFLINE_TTL, purgeOfflineAccount, readOfflineSession, reconcileOfflineMaps, saveBasemap, saveOfflineMap } from './offlineStore';
import type { SessionUser } from '@/data/models/types';
import { emptyCollection } from './types';
const a: SessionUser = { id: 'a', name: 'Productor A', role: 'PRODUCTOR', roleLabel: 'Productor', initials: 'PA', email: '' };
const b: SessionUser = { ...a, id: 'b' };
const farm = { id: '1', name: 'El Mirador', extensionHa: 12, lotCount: 3, active: true };
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); localStorage.clear(); });
describe('descargas geográficas y autorización offline', () => {
  it('separa cuentas que descargan el mismo predio y elimina únicamente la cuenta que cierra sesión', async () => {
    await saveOfflineMap(a, farm, emptyCollection()); await saveOfflineMap(b, farm, emptyCollection());
    await saveBasemap({ ownerId: 'a', farmId: '1', file: new Blob(['fixture']), name: 'a.pmtiles', attribution: 'demo' });
    await purgeOfflineAccount('a'); clearOfflineSession();
    expect(await listOfflineMaps(a)).toEqual([]); expect(await getBasemap('a', '1')).toBeUndefined();
    expect((await listOfflineMaps(b)).length).toBe(1); expect(readOfflineSession()).toBeNull();
  });
  it('no ofrece una descarga vencida ni la identidad offline después de 24 horas', async () => {
    const row = await saveOfflineMap(a, farm, emptyCollection());
    expect(await listOfflineMaps(a, row.savedAt + OFFLINE_TTL)).toEqual([]);
    expect(readOfflineSession(row.savedAt + OFFLINE_TTL + 1)).toBeNull();
  });
  it('purga mapa y cartografía cuando el servidor retira la finca del alcance', async () => {
    await saveOfflineMap(a, farm, emptyCollection());
    await saveBasemap({ ownerId: a.id, farmId: farm.id, file: new Blob(['map']), name: 'region.pmtiles', attribution: 'demo' });
    await reconcileOfflineMaps(a, []);
    expect(await listOfflineMaps(a)).toEqual([]); expect(await getBasemap(a.id, farm.id)).toBeUndefined();
  });
  it('retira descargas al desactivar una finca o cambiar el rol de la cuenta', async () => {
    await saveOfflineMap(a, farm, emptyCollection()); await reconcileOfflineMaps(a, [{ ...farm, active: false }]);
    expect(await listOfflineMaps(a)).toEqual([]);
    await saveOfflineMap(a, farm, emptyCollection()); await reconcileOfflineMaps({ ...a, role: 'AGRONOMO' }, [farm]);
    expect(await listOfflineMaps(a)).toEqual([]);
  });
  it('rechaza descargar una finca inactiva y una geometría dañada sin reemplazar una descarga válida', async () => {
    await saveOfflineMap(a, farm, emptyCollection());
    await expect(saveOfflineMap(a, { ...farm, active: false }, emptyCollection())).rejects.toThrow('inactiva');
    const broken = { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, id: 'x', properties: { kind: 'lote' as const, name: 'Roto' }, geometry: { type: 'Point' as const, coordinates: [999, 999] } }] };
    await expect(saveOfflineMap(a, farm, broken)).rejects.toThrow();
    expect((await listOfflineMaps(a))[0].collection.features).toEqual([]);
  });
  it('no guarda contraseñas ni tokens al habilitar la identidad de lectura offline', async () => {
    await saveOfflineMap(a, farm, emptyCollection());
    const stored = localStorage.getItem('sigat.offline-session.v1')!;
    expect(stored).not.toMatch(/token|password|contrasena/i); expect(readOfflineSession()?.id).toBe('a');
  });
});

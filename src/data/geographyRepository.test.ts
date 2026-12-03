import { beforeEach, describe, expect, it, vi } from 'vitest';
import { farmFromApi, farmPatch, geographyRepository } from './geographyRepository';
import { http } from './http/client';
import { fromMap } from '@/features/geography/geometry';
import type { MapPayload } from '@/features/geography/types';

vi.mock('./http/client', () => ({ http: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } }));
const apiFarm = { pred_id: 2, pred_nombre: 'Segunda finca', pred_codigo: 'P2', pred_area: '12.4500', total_lotes: 3, municipio: 'Pamplona', departamento: 'Norte de Santander' };
beforeEach(() => vi.clearAllMocks());
describe('contratos cartográficos existentes', () => {
  it('convierte los nombres y los decimales del backend', () => {
    expect(farmFromApi(apiFarm)).toMatchObject({ id: '2', name: 'Segunda finca', extensionHa: 12.45, lotCount: 3 });
  });
  it('envía solo los atributos que admite ActualizacionPredio', () => {
    expect(farmPatch(farmFromApi(apiFarm))).toEqual({ pred_nombre: 'Segunda finca', pred_codigo: 'P2', pred_area: 12.45 });
  });
  it('impide enviar áreas no numéricas', () => expect(() => farmPatch({ ...farmFromApi(apiFarm), extensionHa: NaN })).toThrow());
  it('no guarda sobre un límite que cambió en el servidor', async () => {
    const payload: MapPayload = { predio: { type: 'Feature', id: 2, properties: { pred_id: 2, pred_nombre: 'Finca' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] } }, lotes: { type: 'FeatureCollection', features: [] }, celdas: { type: 'FeatureCollection', features: [] }, trampas: { type: 'FeatureCollection', features: [] } };
    const baseline = fromMap(payload); const changed = structuredClone(payload); changed.predio.geometry = { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 3], [0, 0]]] };
    vi.mocked(http.get).mockResolvedValueOnce(changed).mockResolvedValueOnce([]);
    await expect(geographyRepository.saveGeometry('2', baseline.features[0], baseline, 'Medición nueva')).rejects.toThrow('cambió');
    expect(http.put).not.toHaveBeenCalled(); expect(http.post).not.toHaveBeenCalled();
  });
});

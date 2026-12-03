import { describe, expect, it } from 'vitest';
import { lotFromApi, trapFromApi } from '@/data/domainAdapter';
import type { FieldRecord } from '@/data/models/types';
import { colombiaDay, coverageCollection, summarizeCoverage } from './coverage';
import type { Collection } from './types';
const lot = lotFromApi({ lote_id: 1, pred_id: 3, lote_codigo: 'N', lote_descripcion: 'Norte', lote_area: 2, pred_nombre: 'Finca', productor: 'Ana', cultivo: null, vigilancia_activa: true, trampas_vigentes: 2 });
const trap = trapFromApi({ tram_id: 10, tram_codigo: 'T1', lote_id: 1, pred_id: 3, tipo: 'Jackson', estado: 'activo', longitud: -73, latitud: 7 });
const traps = [trap, { ...trap, serverId: 11, code: 'T2' }];
const reading: FieldRecord = { id: 'r1', type: 'Inspección', detail: '', lotId: '1', lotLabel: 'Norte', user: 'Técnico', userName: 'Luis', observedAt: '2026-12-01T23:59:00-05:00', receivedAt: '2026-12-05T12:00:00Z', state: 'Confirmado', read: true, trapCode: 'T1', captures: 0, versions: [] };
const range = { from: '2026-12-01', to: '2026-12-01', technician: 'todos' };
describe('cobertura de lecturas recibidas', () => {
  it('usa la fecha de trabajo en Colombia y no la fecha de sincronización', () => {
    expect(colombiaDay('2026-12-02T04:59:00Z')).toBe('2026-12-01');
    expect(summarizeCoverage([lot], traps, [reading], range)[0]).toMatchObject({ read: 1, total: 2, coverage: 'parcial' });
  });
  it('cuenta una sola vez cada trampa y conserva su última lectura, incluidas cero capturas', () => {
    const earlier = { ...reading, id: 'old', observedAt: '2026-12-01T10:00:00-05:00', captures: 12 };
    const result = summarizeCoverage([lot], traps, [reading, earlier, { ...reading, id: 'r2', trapCode: 'T2' }], range)[0];
    expect(result).toMatchObject({ read: 2, coverage: 'completo' }); expect(result.byTrap.get('T1')?.captures).toBe(0);
  });
  it('no cuenta rechazos, trampas no leídas, otros lotes ni trampas inactivas', () => {
    const rows = [{ ...reading, state: 'Rechazado' as const }, { ...reading, read: false }, { ...reading, lotId: '9' }, { ...reading, trapCode: 'T3' }];
    const result = summarizeCoverage([lot], [...traps, { ...trap, code: 'T3', status: 'Inactiva' as const }], rows, range)[0];
    expect(result).toMatchObject({ read: 0, total: 2, coverage: 'sin_visitar' });
  });
  it('separa las lecturas sin verificar de la cobertura y filtra por quien las registró', () => {
    const result = summarizeCoverage([lot], traps, [{ ...reading, state: 'Sin verificar', warning: 'Deriva de reloj' }], range)[0];
    expect(result).toMatchObject({ read: 1, unverified: 1, needsReview: 1 });
    expect(summarizeCoverage([lot], traps, [reading], { ...range, technician: 'Marta' })[0].read).toBe(0);
  });
  it('no considera completo un lote sin trampas ni admite un rango invertido', () => {
    expect(summarizeCoverage([lot], [], [reading], range)[0].coverage).toBe('sin_visitar');
    expect(summarizeCoverage([lot], traps, [reading], { ...range, from: '2026-12-02' })[0].read).toBe(0);
  });
  it('colorea las geometrías reales sin modificar el GeoJSON original', () => {
    const collection: Collection = { type: 'FeatureCollection', features: [{ type: 'Feature', id: 'lote:1', properties: { kind: 'lote', name: 'Norte', serverId: 1 }, geometry: { type: 'Polygon', coordinates: [[[-73, 7], [-72.9, 7], [-72.9, 7.1], [-73, 7]]] } }] };
    const result = coverageCollection(collection, summarizeCoverage([lot], traps, [reading], range), 'cobertura');
    expect(result.features[0].properties.coverageColor).toBe('#a1cdb0');
    expect(collection.features[0].properties.coverageColor).toBeUndefined(); expect(result.features[0].geometry).toEqual(collection.features[0].geometry);
  });
});

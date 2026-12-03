import { describe, expect, it } from 'vitest';
import { addVertex, areaHa, bounds, changeVertex, fromMap, geometryError, importGeoJSON, mergeImport, validateCollection, vertexPaths } from './geometry';
import { clone, type Collection, type Element, type MapPayload, type Shape } from './types';

const square: Shape = { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]] };
const feature = (id: string, kind: Element['properties']['kind'], geometry: Shape = clone(square)): Element => ({ type: 'Feature', id, geometry, properties: { kind, name: id, code: id, serverId: 1 } });
const collection = (...features: Element[]): Collection => ({ type: 'FeatureCollection', features });
describe('validación e intercambio geográfico', () => {
  it.each([null, { type: 'GeometryCollection', geometries: [] }, { type: 'Point', coordinates: [181, 3] }, { type: 'Point', coordinates: [1, 91] }, { type: 'Point', coordinates: ['1', 2] }, { type: 'Point', coordinates: [NaN, 2] }, { type: 'Point', coordinates: [Infinity, 2] }, { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [2, 2]]] }])('rechaza entradas inválidas %#', geometry => expect(geometryError(geometry)).not.toBeNull());
  it('detecta una autointersección', () => expect(geometryError({ type: 'Polygon', coordinates: [[[0, 0], [2, 2], [0, 2], [2, 0], [0, 0]]] })).not.toBeNull());
  it('acepta un MultiPolygon con partes separadas y conserva sus coordenadas', () => {
    const multi: Shape = { type: 'MultiPolygon', coordinates: [(square as GeoJSON.Polygon).coordinates, [[[5, 5], [6, 5], [6, 6], [5, 5]]]] };
    expect(geometryError(multi)).toBeNull(); expect(importGeoJSON(multi).features[0].geometry).toEqual(multi);
  });
  it('distingue el área de un polígono con hueco', () => {
    const withHole: Shape = { type: 'Polygon', coordinates: [...(square as GeoJSON.Polygon).coordinates, [[1, 1], [1, 2], [2, 2], [2, 1], [1, 1]]] };
    expect(areaHa(feature('hole', 'lote', withHole))).toBeLessThan(areaHa(feature('solid', 'lote'))!);
  });
  it('comprueba la contención real y detecta el lote que quedaría fuera al reducir la finca', () => {
    const smaller: Shape = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };
    expect(validateCollection(collection(feature('farm', 'predio'), feature('lot', 'lote', smaller))).filter(i => i.level === 'error')).toEqual([]);
    expect(validateCollection(collection(feature('farm', 'predio', smaller), feature('lot', 'lote'))).some(i => i.message.includes('dentro'))).toBe(true);
  });
  it('no confunde la entrada con una trampa y requiere asociarla a un lote', () => {
    const entrance = feature('gate', 'entrada', { type: 'Point', coordinates: [2, 2] });
    const issues = validateCollection(collection(feature('farm', 'predio'), entrance));
    expect(issues.some(i => i.message.includes('Asocia'))).toBe(true); expect(issues.some(i => i.message.includes('ICA'))).toBe(false);
  });
  it('detecta códigos de trampa duplicados y paridad incorrecta', () => {
    const one = feature('a', 'trampa', { type: 'Point', coordinates: [2, 2] });
    one.properties = { ...one.properties, code: '54518-A-002', trapType: 'Jackson', installedAt: '2026-11-26', lotId: 'lot' };
    const two = clone(one); two.id = 'b';
    const messages = validateCollection(collection(feature('farm', 'predio'), feature('lot', 'lote'), one, two)).map(i => i.message);
    expect(messages.some(m => m.includes('impar'))).toBe(true); expect(messages.some(m => m.includes('mismo código'))).toBe(true);
  });
  it('no convierte un id externo importado en autorización para modificar registros de servidor', () => {
    const raw = { ...feature('lote:99', 'lote'), properties: { kind: 'lote', name: '<img src=x onerror=alert(1)>', serverId: 99, secret: { __proto__: {} } } };
    const f = importGeoJSON(raw).features[0];
    expect(f.id).not.toBe('lote:99'); expect(f.properties.serverId).toBeUndefined(); expect(f.properties.secret).toBeUndefined(); expect(f.properties.name).toContain('<img');
  });
  it('remapea la relación entre lote y trampa de un mismo archivo', () => {
    const lot = feature('external-lot', 'lote'); const trap = feature('external-trap', 'trampa', { type: 'Point', coordinates: [2, 2] });
    trap.properties.lotId = lot.id;
    const result = importGeoJSON(collection(lot, trap)); expect(result.features[1].properties.lotId).toBe(result.features[0].id);
  });
  it('rechaza CRS explícito y archivos de formas no soportadas', () => {
    expect(() => importGeoJSON({ type: 'FeatureCollection', crs: {}, features: [] })).toThrow('WGS84');
    expect(() => importGeoJSON({ type: 'MultiPoint', coordinates: [[0, 0]] })).toThrow('Point');
  });
  it('no importa caminos ni zonas de interés, aunque vengan con un tipo alternativo', () => {
    for (const kind of ['camino', 'zona', 'road', 'zone']) {
      const raw = { type: 'Feature', geometry: square, properties: { kind, name: kind } };
      expect(() => importGeoJSON(raw)).toThrow('no admite caminos ni zonas');
    }
    expect(() => importGeoJSON({ type: 'LineString', coordinates: [[0, 0], [1, 1]] })).toThrow('Point, Polygon');
  });
  it('no duplica un archivo al importarlo por segunda vez', () => {
    const raw = feature('original', 'lote');
    expect(() => mergeImport(importGeoJSON(raw), importGeoJSON(raw))).toThrow('Ya existe');
  });
  it('mantiene cerrado el primer anillo al mover o quitar su primer vértice', () => {
    const moved = changeVertex(square, [0, 0], [-1, 0]) as GeoJSON.Polygon;
    expect(moved.coordinates[0][0]).toEqual(moved.coordinates[0].at(-1));
    const removed = changeVertex(square, [0, 0], undefined, true) as GeoJSON.Polygon;
    expect(removed.coordinates[0][0]).toEqual(removed.coordinates[0].at(-1)); expect(removed.coordinates[0]).toHaveLength(4);
    expect(() => changeVertex(removed, [0, 0], undefined, true)).toThrow();
  });
  it('edita un hueco de una parte MultiPolygon sin modificar el exterior', () => {
    const g: Shape = { type: 'MultiPolygon', coordinates: [[(square as GeoJSON.Polygon).coordinates[0], [[1, 1], [2, 1], [1, 2], [1, 1]]]] };
    const moved = changeVertex(g, [0, 1, 0], [1.1, 1.1]) as GeoJSON.MultiPolygon;
    expect(moved.coordinates[0][0]).toEqual(g.coordinates[0][0]); expect(moved.coordinates[0][1][0]).toEqual(moved.coordinates[0][1].at(-1));
    expect(vertexPaths(moved)).toHaveLength(7); expect(vertexPaths(addVertex(g, [0, 0, 0]))).toHaveLength(8);
  });
  it('adapta capas nulas y usa el identificador propio de cada entidad', () => {
    const payload: MapPayload = { predio: { type: 'Feature', geometry: null, properties: { pred_id: 7 } }, lotes: { type: 'FeatureCollection', features: [{ ...feature('x', 'lote'), properties: { lote_id: 9, pred_id: 7, lote_codigo: 'L9', lote_descripcion: 'Lote 9' } }] }, celdas: { type: 'FeatureCollection', features: [] }, trampas: { type: 'FeatureCollection', features: [] } };
    const result = fromMap(payload); expect(result.features[0].id).toBe('lote:9'); expect(result.features[0].properties.serverId).toBe(9);
    expect(bounds(result)).toEqual([0, 0, 4, 4]);
  });
  it('acepta la extensión de entradas sin cambiar las cuatro capas originales', () => {
    const payload: MapPayload = { predio: { type: 'Feature', geometry: null, properties: {} }, lotes: { type: 'FeatureCollection', features: [] }, celdas: { type: 'FeatureCollection', features: [] }, trampas: { type: 'FeatureCollection', features: [] }, elementos: { type: 'FeatureCollection', features: [{ type: 'Feature', id: 6, properties: { elem_id: 6, tipo_elemento: 'entrada', nombre: 'Portón', lote_id: 3, tipo_acceso: 'mixto' }, geometry: { type: 'Point', coordinates: [1, 1] } }] } };
    const result = fromMap(payload);
    expect(result.features[0]).toMatchObject({ id: 'entrada:6', properties: { serverId: 6, kind: 'entrada', lotId: 'lote:3', accessType: 'mixto' } });
  });
});

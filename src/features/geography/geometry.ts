import area from '@turf/area';
import booleanValid from '@turf/boolean-valid';
import booleanWithin from '@turf/boolean-within';
import kinks from '@turf/kinks';
import type { Feature, Geometry, Position } from 'geojson';
import { pointDistanceMeters, polygonsOverlap } from './spatial';
import { KINDS, LABELS, clone, emptyCollection, uid, type Collection, type Element, type Kind, type MapPayload, type Shape } from './types';

export const LIMITS = { bytes: 5 * 1024 * 1024, features: 500, vertices: 20_000 } as const;
export interface Issue { id: string; message: string; level: 'error' | 'warning'; relatedIds?: string[] }

export function positions(geometry: Shape): Position[] {
  switch (geometry.type) {
    case 'Point': return [geometry.coordinates];
    case 'Polygon': return geometry.coordinates.flat();
    case 'MultiPolygon': return geometry.coordinates.flat(2);
  }
}
export function geometryError(value: unknown): string | null {
  if (!value || typeof value !== 'object') return 'Falta la geometría.';
  const g = value as Shape;
  if (!['Point', 'Polygon', 'MultiPolygon'].includes(g.type)) return 'Solo se admiten Point, Polygon y MultiPolygon.';
  let count = 0;
  const pos = (p: unknown): p is Position => {
    count++;
    return Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every(v => typeof v === 'number' && Number.isFinite(v)) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  };
  const ring = (r: unknown): boolean => Array.isArray(r) && r.length >= 4 && r.length <= LIMITS.vertices && r.every(pos)
    && r[0][0] === r.at(-1)![0] && r[0][1] === r.at(-1)![1]
    && new Set(r.slice(0, -1).map((p: Position) => `${p[0]},${p[1]}`)).size >= 3;
  const poly = (p: unknown): boolean => Array.isArray(p) && p.length > 0 && p.length <= 100 && p.every(ring);
  let valid = false;
  if (g.type === 'Point') valid = pos(g.coordinates);
  if (g.type === 'Polygon') valid = poly(g.coordinates);
  if (g.type === 'MultiPolygon') valid = Array.isArray(g.coordinates) && g.coordinates.length > 0 && g.coordinates.length <= 100 && g.coordinates.every(poly);
  if (!valid || count > LIMITS.vertices) return 'Coordenadas WGS84 (longitud, latitud) inválidas, anillos abiertos o demasiados vértices.';
  try {
    if (!booleanValid(g)) return 'La geometría no es válida.';
    if ((g.type === 'Polygon' || g.type === 'MultiPolygon') && kinks(g).features.length) return 'El polígono se cruza consigo mismo. Corrige sus vértices.';
  } catch { return 'No se pudo validar la geometría.'; }
  return null;
}
export function areaHa(element: Element): number | null {
  return element.geometry.type === 'Polygon' || element.geometry.type === 'MultiPolygon' ? area(element) / 10_000 : null;
}
export function bounds(collection: Collection): [number, number, number, number] | null {
  const points = collection.features.flatMap(f => positions(f.geometry));
  if (!points.length) return null;
  const b: [number, number, number, number] = [180, 90, -180, -90];
  for (const p of points) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
  return b;
}
function coveredByLot(element: Element, parent: Element): boolean {
  if (parent.geometry.type !== 'Polygon' && parent.geometry.type !== 'MultiPolygon') return false;
  // Turf handles most cases, including concave boundaries. Check polygon components separately.
  const parents = parent.geometry.type === 'Polygon' ? [parent.geometry] : parent.geometry.coordinates.map(coordinates => ({ type: 'Polygon' as const, coordinates }));
  const children = element.geometry.type === 'MultiPolygon' ? element.geometry.coordinates.map(coordinates => ({ type: 'Polygon' as const, coordinates })) : [element.geometry];
  return children.every(child => parents.some(p => booleanWithin(child, p)));
}
export function validateCollection(collection: Collection): Issue[] {
  const issues: Issue[] = [];
  const farms = collection.features.filter(f => f.properties.kind === 'predio');
  if (!farms.length) issues.push({ id: '', level: 'error', message: 'Dibuja el límite de la finca.' });
  if (farms.length > 1) issues.push({ id: '', level: 'error', message: 'Un levantamiento debe contener una sola finca.' });
  const codes = new Set<string>();
  for (const f of collection.features) {
    const add = (message: string, level: Issue['level'] = 'error') => issues.push({ id: f.id, message, level });
    const error = geometryError(f.geometry);
    if (error) { add(error); continue; }
    if (!f.properties.name.trim()) add('Completa el nombre del elemento.');
    const { kind, lotId, code } = f.properties;
    const polygon = f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon';
    if (['predio', 'lote', 'celda'].includes(kind) && !polygon) add(`${LABELS[kind]} requiere un polígono.`);
    if (['entrada', 'trampa'].includes(kind) && f.geometry.type !== 'Point') add(`${LABELS[kind]} requiere un punto.`);
    if (kind === 'predio' && !f.properties.serverId) {
      if (!f.properties.municipalityId) add('Selecciona el municipio de la finca.');
      if (!f.properties.producerUserId) add('Selecciona el productor responsable.');
      if (!Number.isFinite(Number(f.properties.declaredAreaHa)) || Number(f.properties.declaredAreaHa) <= 0) add('Completa el área declarada de la finca.');
    }
    if (kind === 'lote' && !code?.trim()) add('Completa el código del lote.');
    if (kind === 'lote' && farms.length === 1) {
      try { if (!coveredByLot(f, farms[0])) add('El lote no está completamente dentro de la finca.'); }
      catch { add('No se pudo comprobar la relación espacial con la finca.'); }
    }
    if (kind === 'trampa') {
      if (!code || !/^\d{5}-[\dA-Za-z]{1,10}-\d{1,4}$/.test(code)) add('El código ICA debe tener formato 54518-A-001.');
      if (code && codes.has(code.toUpperCase())) add('Hay otra trampa con el mismo código ICA.');
      if (code) codes.add(code.toUpperCase());
      const num = Number(code?.split('-').at(-1));
      if (code && f.properties.trapType && Number.isInteger(num) && ((f.properties.trapType === 'Jackson' && num % 2 === 0) || (f.properties.trapType === 'McPhail' && num % 2 !== 0))) add('Jackson usa número impar; McPhail usa número par.');
      if (!f.properties.trapType) add('Selecciona el tipo de trampa.');
      if (!f.properties.installedAt && !f.properties.serverId) add('Completa la fecha de instalación.');
      if (!f.properties.serverId && (!f.properties.attractantId || !f.properties.vigilanceId || !f.properties.technicianUserId)) add('Completa atrayente, vigilancia y responsable de instalación con los catálogos del servidor.');
    }
    if (kind === 'entrada' || kind === 'trampa') {
      const lot = collection.features.find(p => p.id === lotId && p.properties.kind === 'lote');
      if (!lot) add('Asocia este elemento con un lote.');
      else {
        try { if (!coveredByLot(f, lot)) add('El punto está fuera o sobre el borde del lote; revisa su ubicación.', 'warning'); }
        catch { add('No se pudo comprobar la ubicación en el lote.', 'warning'); }
      }
    }
  }
  const lots = collection.features.filter(f => f.properties.kind === 'lote');
  for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) {
    try {
      if (polygonsOverlap(lots[i].geometry, lots[j].geometry)) {
        issues.push({ id: lots[i].id, relatedIds: [lots[j].id], level: 'error', message: `Los lotes «${lots[i].properties.name}» y «${lots[j].properties.name}» se sobreponen. Ajusta sus límites.` });
      }
    } catch { issues.push({ id: lots[i].id, level: 'warning', message: 'No se pudo comprobar el solape entre lotes.' }); }
  }
  const points = collection.features.filter(f => f.properties.kind === 'trampa' || f.properties.kind === 'entrada');
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const a = points[i]; const b = points[j];
    if (a.properties.kind !== b.properties.kind) continue;
    if (a.geometry.type !== 'Point' || b.geometry.type !== 'Point') continue;
    try {
      if (pointDistanceMeters(a.geometry.coordinates, b.geometry.coordinates) < 1) {
        issues.push({ id: b.id, relatedIds: [a.id], level: 'error', message: `Hay dos ${LABELS[b.properties.kind].toLowerCase()} en el mismo punto («${a.properties.name}» y «${b.properties.name}»). Sepáralas.` });
      }
    } catch { issues.push({ id: b.id, level: 'warning', message: 'No se pudo comprobar la separación entre puntos.' }); }
  }
  return issues;
}

export function fromMap(payload: MapPayload): Collection {
  const result = emptyCollection();
  result.revision=payload.revision;
  const groups: [Kind, Feature<Shape | null>[]][] = [
    ['predio', [payload.predio]], ['lote', payload.lotes.features], ['celda', payload.celdas.features], ['trampa', payload.trampas.features],
  ];
  groups.push(['entrada', (payload.elementos?.features ?? []).filter(f => (f.properties?.tipo_elemento ?? f.properties?.kind) === 'entrada')]);
  for (const [kind, features] of groups) for (const f of features) {
    if (!f?.geometry) continue;
    const error = geometryError(f.geometry);
    if (error) throw new Error(`El servidor devolvió una geometría inválida (${kind}): ${error}`);
    const p = f.properties ?? {};
    const serverId = Number(p.pred_id ?? (kind === 'lote' ? p.lote_id : kind === 'celda' ? p.retc_id : p.tram_id) ?? f.id);
    const actualId = kind === 'predio' ? Number(p.pred_id ?? f.id) : kind === 'lote' ? Number(p.lote_id ?? f.id) : kind === 'celda' ? Number(p.retc_id ?? f.id) : kind === 'trampa' ? Number(p.tram_id ?? f.id) : Number(p.elem_id ?? f.id);
    result.features.push({ type: 'Feature', id: `${kind}:${actualId}`, geometry: clone(f.geometry), properties: {
      ...p, kind, name: String(p.pred_nombre ?? p.lote_descripcion ?? p.nombre ?? p.name ?? p.tram_codigo ?? p.retc_codigo ?? LABELS[kind]),
      code: String(p.pred_codigo ?? p.lote_codigo ?? p.tram_codigo ?? p.retc_codigo ?? p.codigo ?? p.code ?? ''),
      serverId: Number.isSafeInteger(actualId) ? actualId : serverId,
      lotId: ['trampa', 'entrada'].includes(kind) && p.lote_id != null ? `lote:${p.lote_id}` : undefined,
      notes: String(p.observaciones ?? p.notes ?? ''), accessType: String(p.tipo_acceso ?? p.accessType ?? ''),
    } });
  }
  return result;
}

const aliases: Record<string, Kind> = { farm: 'predio', finca: 'predio', parcel: 'lote', parcela: 'lote', trap: 'trampa', entrance: 'entrada', cell: 'celda' };
export function importGeoJSON(value: unknown, fallback: Kind = 'lote'): Collection {
  if (!value || typeof value !== 'object') throw new Error('El archivo no contiene GeoJSON.');
  const root = value as Record<string, unknown>;
  if ('crs' in root) throw new Error('Exporta el archivo en WGS84 / EPSG:4326 sin miembro crs; no se reproyectan coordenadas.');
  const raw = root.type === 'FeatureCollection' ? root.features : root.type === 'Feature' ? [root] : [{ type: 'Feature', properties: {}, geometry: root }];
  if (!Array.isArray(raw) || !raw.length || raw.length > LIMITS.features) throw new Error(`Importa entre 1 y ${LIMITS.features} elementos.`);
  let vertices = 0;
  const identity = new Map<string, string>();
  const features = raw.map((v: unknown, index): Element => {
    if (!v || typeof v !== 'object') throw new Error(`Elemento ${index + 1}: Feature inválido.`);
    const f = v as Record<string, unknown>;
    if (f.type !== 'Feature' || 'crs' in f) throw new Error(`Elemento ${index + 1}: Feature inválido o sistema de coordenadas no admitido.`);
    const error = geometryError(f.geometry);
    if (error) throw new Error(`Elemento ${index + 1}: ${error}`);
    const geometry = clone(f.geometry as Shape);
    vertices += positions(geometry).length;
    if (vertices > LIMITS.vertices) throw new Error(`Máximo ${LIMITS.vertices} vértices por importación.`);
    const p = f.properties && typeof f.properties === 'object' && !Array.isArray(f.properties) ? f.properties as Record<string, unknown> : {};
    const text = (...keys: string[]) => { const v = keys.map(k => p[k]).find(v => typeof v === 'string' || typeof v === 'number'); return v == null ? '' : String(v).slice(0, 300); };
    const hinted = text('kind', 'tipo_elemento', 'type').toLowerCase();
    if (['camino', 'zona', 'road', 'zone'].includes(hinted)) throw new Error('El editor ya no admite caminos ni zonas de interés. Retíralos del archivo antes de importarlo.');
    const kind = KINDS.includes(hinted as Kind) ? hinted as Kind : aliases[hinted] ?? fallback;
    if ((geometry.type === 'Point') !== (kind === 'trampa' || kind === 'entrada')) throw new Error(`Elemento ${index + 1}: la geometría no corresponde al tipo ${kind}.`);
    const id = uid();
    if (f.id != null || p.id != null) identity.set(`${kind}:${f.id ?? p.id}`, id);
    const references: Record<string, string | number> = {};
    for (const key of ['departmentId', 'municipalityId', 'producerUserId', 'registrationTechnicianUserId', 'gridResolutionM', 'technicianUserId', 'attractantId', 'vigilanceId', 'trapTypeId', 'speciesId']) {
      if ((typeof p[key] === 'number' || typeof p[key] === 'string') && Number.isSafeInteger(Number(p[key])) && Number(p[key]) > 0) references[key] = Number(p[key]);
      if (typeof p[`${key}Label`] === 'string') references[`${key}Label`] = String(p[`${key}Label`]).slice(0, 150);
    }
    if (typeof p.declaredAreaHa === 'string' || typeof p.declaredAreaHa === 'number') references.declaredAreaHa = String(p.declaredAreaHa).slice(0, 30);
    return { type: 'Feature', id, geometry, properties: {
      ...references,
      kind, name: text('name', 'nombre', 'pred_nombre', 'lote_descripcion', 'etiqueta') || `${LABELS[kind]} ${index + 1}`,
      code: text('code', 'codigo_ica', 'codigo', 'tram_codigo', 'lote_codigo', 'retc_codigo'),
      lotId: text('lotId', 'lote_id', 'parcela_id') || undefined,
      crop: text('crop', 'cultivo'), trapType: text('trapType', 'tipo'), status: text('status', 'estado'),
      installedAt: text('installedAt', 'fecha_instalacion'), notes: text('notes', 'observaciones'), accessType: text('accessType', 'tipo_acceso'),
    } };
  });
  for (const f of features) if (f.properties.lotId) f.properties.lotId = identity.get(`lote:${f.properties.lotId}`) ?? f.properties.lotId;
  return { type: 'FeatureCollection', features };
}
export function mergeImport(current: Collection, imported: Collection): Collection {
  if (current.features.length + imported.features.length > LIMITS.features) throw new Error(`Máximo ${LIMITS.features} elementos por levantamiento.`);
  const key = (f: Element) => JSON.stringify([f.properties.kind, f.geometry]);
  const keys = new Set(current.features.map(key));
  const ids = new Set(current.features.map(f => f.id));
  for (const f of imported.features) {
    if (keys.has(key(f))) throw new Error('Ya existe una geometría del mismo tipo. Revisa la importación para evitar duplicados.');
    if (ids.has(f.id)) throw new Error('Identificador duplicado.');
    keys.add(key(f)); ids.add(f.id);
  }
  const merged = { type: 'FeatureCollection' as const, features: [...current.features, ...imported.features] };
  if (merged.features.reduce((n, f) => n + positions(f.geometry).length, 0) > LIMITS.vertices) throw new Error('El levantamiento supera el límite de vértices.');
  return merged;
}

/** Coordinate paths permit editing holes and MultiPolygon parts without flattening them. */
export function vertexPaths(g: Shape): number[][] {
  if (g.type === 'Point') return [[]];
  if (g.type === 'Polygon') return g.coordinates.flatMap((r, a) => r.slice(0, -1).map((_, b) => [a, b]));
  return g.coordinates.flatMap((p, a) => p.flatMap((r, b) => r.slice(0, -1).map((_, c) => [a, b, c])));
}
export function vertexAt(g: Shape, path: number[]): Position {
  let node: unknown = g.coordinates;
  for (const i of path) node = (node as unknown[])[i];
  return node as Position;
}
export function changeVertex(g: Shape, path: number[], position?: Position, remove = false): Shape {
  const copy = clone(g);
  if (!path.length) { if (position && copy.type === 'Point') copy.coordinates = position; return copy; }
  let parent: unknown = copy.coordinates;
  for (const i of path.slice(0, -1)) parent = (parent as unknown[])[i];
  const ring = parent as Position[];
  const at = path.at(-1)!;
  if (remove) {
    if (ring.length <= 4) throw new Error('No se pueden quitar más vértices de esta geometría.');
    ring.splice(at, 1);
  } else if (position) ring[at] = position;
  ring[ring.length - 1] = [...ring[0]];
  return copy;
}
export function addVertex(g: Shape, path: number[]): Shape {
  if (!path.length) return clone(g);
  const copy = clone(g);
  let node: unknown = copy.coordinates;
  for (const i of path.slice(0, -1)) node = (node as unknown[])[i];
  const ring = node as Position[];
  const i = path.at(-1)!;
  const a = ring[i]; const b = ring[i + 1] ?? a;
  ring.splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  return copy;
}
export function featureFromGeometry(geometry: Geometry, kind: Kind): Element {
  const error = geometryError(geometry);
  if (error) throw new Error(error);
  return { type: 'Feature', id: uid(), geometry: clone(geometry as Shape), properties: { kind, name: LABELS[kind], code: '', status: kind === 'trampa' ? 'activa' : undefined } };
}

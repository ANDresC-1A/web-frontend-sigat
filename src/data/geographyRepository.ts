import { http } from './http/client';
import { API } from './http/endpoints';
import type { Farm } from './models/types';
import { fromMap } from '@/features/geography/geometry';
import { clone, type Collection, type Draft, type Element, type MapPayload } from '@/features/geography/types';

export interface ApiFarm {
  pred_id: number; pred_nombre: string; pred_codigo: string | null; pred_area: number | string;
  total_lotes: number; municipio: string; departamento: string; responsable_tecnico?: string | null;
  productor?: string; pred_activo?: boolean;
}
export const farmFromApi = (p: ApiFarm): Farm => ({
  id: String(p.pred_id), name: p.pred_nombre, code: p.pred_codigo, extensionHa: Number(p.pred_area),
  lotCount: p.total_lotes, municipality: p.municipio, department: p.departamento, responsible: p.responsable_tecnico,
  producer: p.productor, active: p.pred_activo,
});
export function farmPatch(f: Farm) {
  if (!f.name.trim() || f.extensionHa == null || !Number.isFinite(f.extensionHa) || f.extensionHa <= 0) throw new Error('Completa el nombre y un área declarada mayor que cero.');
  return { pred_nombre: f.name.trim(), pred_codigo: f.code?.trim() || null, pred_area: f.extensionHa };
}
export interface PublicationRequest {
  operacion_id: string;
  pred_id: number | null;
  version_contrato: 1;
  titulo: string;
  mapa_base_revision: string;
  geojson: Collection;
  recorrido_gps: Draft['gpsPoints'];
}
export interface PublicationResult { pred_id: number; revision: string; mensaje: string }
export interface GeoOption { id: number; label: string }
export async function geographicUsers(role: 'TECNICO' | 'PRODUCTOR'): Promise<GeoOption[]> {
  const options: GeoOption[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const result = await http.get<{ items: { usua_id: number; nombre_completo: string }[]; siguiente: string | null }>(API.users, { rol: role, activo: true, cursor });
    options.push(...result.items.map(u => ({ id: u.usua_id, label: u.nombre_completo })));
    if (!result.siguiente) return options;
    cursor = result.siguiente;
  }
  throw new Error('Hay demasiados usuarios para el selector; consulta al administrador.');
}
export const geographicCatalog = async (code: string): Promise<GeoOption[]> => (await http.get<{ id: number; descripcion: string; activo: boolean }[]>(API.catalogItems(code))).filter(i => i.activo).map(i => ({ id: i.id, label: i.descripcion }));
export function publicationRequest(draft: Draft): PublicationRequest {
  return { operacion_id: draft.id, pred_id: draft.farmId == null ? null : Number(draft.farmId), version_contrato: 1,
    titulo: draft.title, mapa_base_revision: draft.baseline.revision ?? '', geojson: clone(draft.collection), recorrido_gps: clone(draft.gpsPoints) };
}
export const geographyRepository = {
  async publicationAvailable(): Promise<boolean> {
    return (await http.get<{ publicacion_disponible: boolean }>('/levantamientos/capacidad')).publicacion_disponible === true;
  },
  async farms(): Promise<Farm[]> { return (await http.get<ApiFarm[]>(API.farms)).map(farmFromApi); },
  async updateFarm(farm: Farm): Promise<Farm> { return farmFromApi(await http.patch<ApiFarm>(API.farmById(farm.id), farmPatch(farm))); },
  async map(farmId: string): Promise<Collection> {
    const collection = fromMap(await http.get<MapPayload>(API.farmMap(farmId)));
    // MapPayload provides geometry; the catalogue of visible traps supplies its domain attributes.
    const traps = await http.get<{ tram_id: number; tipo: string; estado: string; atrayente?: string }[]>(API.traps, { pred_id: farmId });
    for (const f of collection.features) if (f.properties.kind === 'trampa') {
      const trap = traps.find(t => t.tram_id === f.properties.serverId);
      if (trap) Object.assign(f.properties, { trapType: trap.tipo, status: trap.estado, attractant: trap.atrayente ?? '' });
    }
    return collection;
  },
  async saveGeometry(farmId: string, element: Element, baseline: Collection, reason: string): Promise<void> {
    if (reason.trim().length < 5) throw new Error('Escribe el motivo del cambio (mínimo 5 caracteres).');
    if (!element.properties.serverId || !['predio', 'lote'].includes(element.properties.kind)) throw new Error('Esta operación solo guarda el límite de una finca o lote existente.');
    const current = await geographyRepository.map(farmId);
    const original = baseline.features.find(f => f.id === element.id);
    const live = current.features.find(f => f.id === element.id);
    if (!original || !live || JSON.stringify(original.geometry) !== JSON.stringify(live.geometry)) throw new Error('El límite cambió en el servidor. Guarda tu borrador y vuelve a cargar la versión actual antes de continuar.');
    const body = { geometria: element.geometry, fuente: 'digitalizacion', motivo: reason.trim(), vigente_desde: new Date().toISOString() };
    if (element.properties.kind === 'predio') await http.put(`/predios/${encodeURIComponent(farmId)}/geometria`, body);
    else await http.post(`/lotes/${element.properties.serverId}/geometrias`, body);
  },
  publish(request: PublicationRequest): Promise<PublicationResult> {
    return http.post('/levantamientos/confirmacion', request);
  },
};

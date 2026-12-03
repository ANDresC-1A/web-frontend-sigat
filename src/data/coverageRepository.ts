import { http } from './http/client';
import { API } from './http/endpoints';
import { lotFromApi, trapFromApi, type ApiLot, type ApiTrap } from './domainAdapter';
import { revisionFromApi, type ApiRevision } from './reviewAdapter';

interface VisitRow { visi_id: string; pred_id: number }
async function visits(farmId: string, estado: string): Promise<VisitRow[]> {
  const rows: VisitRow[] = []; const seen = new Set<string>(); let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const result = await http.get<{ items: VisitRow[]; siguiente: string | null }>(API.reviews, { estado, cursor });
    rows.push(...result.items.filter(v => String(v.pred_id) === farmId));
    if (!result.siguiente) return rows;
    if (seen.has(result.siguiente)) throw new Error('El servidor repitió el cursor de visitas.');
    seen.add(result.siguiente); cursor = result.siguiente;
  }
  throw new Error('Hay demasiadas visitas para completar la consulta de cobertura.');
}

async function readingsForFarm(farmId: string) {
  // Sin estado, /revisiones devuelve solo pendientes. Las aceptadas también cuentan.
  const pages = await Promise.all(['pendiente', 'en_revision', 'aceptado'].map(state => visits(farmId, state)));
  const ids = [...new Set(pages.flat().map(v => v.visi_id))];
  const readings: ReturnType<typeof revisionFromApi> = [];
  // Evita lanzar una petición simultánea por cada visita del historial.
  for (let offset = 0; offset < ids.length; offset += 6) {
    const details = await Promise.all(ids.slice(offset, offset + 6).map(id => http.get<ApiRevision>(API.review(id))));
    readings.push(...details.flatMap(revisionFromApi));
  }
  return readings;
}

/** La lista de revisiones recorre los cursores y obtiene las lecturas vigentes de cada visita. */
export async function loadCoverage(farmId: string) {
  const [lots, traps, readings] = await Promise.all([
    http.get<ApiLot[]>(API.lots, { pred_id: farmId }),
    http.get<ApiTrap[]>(API.traps, { pred_id: farmId }),
    readingsForFarm(farmId),
  ]);
  const ids = new Set(lots.map(l => String(l.lote_id)));
  return { lots: lots.map(lotFromApi), traps: traps.filter(t => ids.has(String(t.lote_id))).map(trapFromApi),
    readings: readings.filter(r => r.lotId != null && ids.has(r.lotId)), receivedAt: new Date().toISOString() };
}

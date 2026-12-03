import type { FieldRecord, Lot, Trap } from '@/data/models/types';
import type { Collection } from './types';

export const COVERAGE_COLORS = { completo: '#368958', parcial: '#a1cdb0', sin_visitar: '#e2e8e4' };
export const REVIEW_COLOR = '#d68b17';
/** Las fechas de campo se comparan en Colombia, independientemente de la zona del equipo. */
export function colombiaDay(timestamp: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)?.value).join('-');
}
export interface CoverageFilters { from: string; to: string; technician: string }
export function summarizeCoverage(lots: Lot[], traps: Trap[], readings: FieldRecord[], filters: CoverageFilters) {
  const validRange = !!filters.from && !!filters.to && filters.from <= filters.to;
  const scoped = validRange ? readings.filter(r => {
    const day = colombiaDay(r.observedAt);
    return r.type === 'Inspección' && r.read !== false && r.state !== 'Rechazado' && day >= filters.from && day <= filters.to
      && (filters.technician === 'todos' || r.userName === filters.technician);
  }) : [];
  return lots.map(lot => {
    const active = traps.filter(t => t.lotId === lot.id && t.status === 'Activa');
    const keys = new Set(active.map(t => t.code));
    const records = scoped.filter(r => r.lotId === lot.id && r.trapCode && keys.has(r.trapCode));
    const byTrap = new Map<string, FieldRecord>();
    for (const reading of records) {
      const previous = byTrap.get(reading.trapCode!);
      if (!previous || Date.parse(reading.observedAt) > Date.parse(previous.observedAt)
        || (Date.parse(reading.observedAt) === Date.parse(previous.observedAt) && Date.parse(reading.receivedAt ?? '') > Date.parse(previous.receivedAt ?? ''))) byTrap.set(reading.trapCode!, reading);
    }
    const read = byTrap.size;
    const coverage: Lot['coverage'] = read === 0 ? 'sin_visitar' : read === active.length ? 'completo' : 'parcial';
    const latest = [...byTrap.values()].sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
    return { lot, traps: active, byTrap, read, total: active.length, coverage, latest,
      unverified: records.filter(r => r.state === 'Sin verificar').length,
      needsReview: active.filter(t => t.config === 'Revisar' || !!byTrap.get(t.code)?.warning).length };
  });
}
export type LotCoverageSummary = ReturnType<typeof summarizeCoverage>[number];
/** Añade estilos de consulta a una copia; nunca altera las geometrías guardadas o descargadas. */
export function coverageCollection(collection: Collection, summaries: LotCoverageSummary[], layer: 'cobertura' | 'capturas'): Collection {
  const lots = new Map(summaries.map(s => [s.lot.id, s]));
  return { ...collection, features: collection.features.map(f => {
    if (f.properties.kind === 'lote') {
      const summary = lots.get(String(f.properties.serverId));
      return { ...f, properties: { ...f.properties, coverageColor: summary ? COVERAGE_COLORS[summary.coverage] : '#e2e8e4' } };
    }
    if (f.properties.kind !== 'trampa') return f;
    const summary = lots.get(String(f.properties.lotId?.replace(/^lote:/, '')));
    const trap = summary?.traps.find(t => t.serverId === f.properties.serverId);
    const reading = trap && summary?.byTrap.get(trap.code);
    return { ...f, properties: { ...f.properties,
      coverageColor: trap?.config === 'Revisar' || reading?.warning ? REVIEW_COLOR : reading ? '#226344' : '#ffffff',
      coverageStroke: reading ? '#ffffff' : '#708578',
      coverageRadius: layer === 'capturas' && reading ? 7 + Math.min(Math.sqrt(reading.captures ?? 0), 8) : 7,
    } };
  }) };
}

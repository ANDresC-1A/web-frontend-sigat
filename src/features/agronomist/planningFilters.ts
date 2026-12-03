import type { Planning } from '@/data/models/types';

export interface PlanningFilters { kind: string; status: string; recipient: string; from: string; to: string; search: string }
const normalized = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
/** El intervalo incluye ambos extremos y contempla actividades que abarcan varios días. */
export function filterPlannings(rows: Planning[], filters: PlanningFilters): Planning[] {
  if (filters.from && filters.to && filters.from > filters.to) return [];
  return rows.filter(p => (filters.kind === 'todos' || p.kind === filters.kind)
    && (filters.status === 'todos' || p.status === filters.status)
    && (filters.recipient === 'todos' || p.recipientId === filters.recipient)
    && (!filters.from || (p.dateEnd || p.date).slice(0, 10) >= filters.from)
    && (!filters.to || p.date.slice(0, 10) <= filters.to)
    && normalized(p.recipientName).includes(normalized(filters.search.trim())));
}

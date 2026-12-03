import { describe, expect, it } from 'vitest';
import type { Planning } from '@/data/models/types';
import { filterPlannings, type PlanningFilters } from './planningFilters';
const base: Planning = { id: '1', kind: 'productor', activity: 'Trabajo', date: '2026-12-01', dateEnd: '2026-12-10', recipientId: 'ana', recipientName: 'Ana María', recipientRole: 'productor', createdById: 'g', createdByName: 'Agrónomo', status: 'Aceptada', lotIds: ['1'] };
const filters: PlanningFilters = { kind: 'todos', status: 'todos', recipient: 'todos', from: '', to: '', search: '' };
describe('filtros combinados de planeaciones', () => {
  it('incluye actividades que atraviesan el rango y sus extremos, pero excluye las disjuntas', () => {
    const rows = [base, { ...base, id: '2', date: '2026-12-11', dateEnd: undefined }];
    expect(filterPlannings(rows, { ...filters, from: '2026-12-10', to: '2026-12-10' }).map(p => p.id)).toEqual(['1']);
  });
  it('combina destinatario, tipo, estado y búsqueda sin depender de tildes', () => {
    const other = { ...base, id: '2', recipientId: 'otra' };
    expect(filterPlannings([base, other], { ...filters, kind: 'productor', status: 'Aceptada', recipient: 'ana', search: ' maria ' })).toEqual([base]);
    expect(filterPlannings([base], { ...filters, kind: 'tecnico' })).toEqual([]);
  });
  it('no muestra coincidencias con fechas invertidas y admite un solo límite', () => {
    expect(filterPlannings([base], { ...filters, from: '2026-12-02', to: '2026-12-01' })).toEqual([]);
    expect(filterPlannings([base], { ...filters, from: '2026-12-09' })).toEqual([base]);
  });
});

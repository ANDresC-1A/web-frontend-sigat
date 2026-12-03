import { describe, expect, it } from 'vitest';
import { planningFromApi, planningRequest, type ApiPlanning } from './planningAdapter';
describe('asignación de lotes con contrato del backend', () => {
  it('exige origen aprobado para enviar una actividad a un técnico', () => {
    expect(() => planningRequest({ kind: 'tecnico', recipientId: '2', date: '2026-12-01', lotIds: ['1'] })).toThrow('aprobada');
  });
  it('envía identificadores reales, origen y fechas sin ampliar el alcance a otros lotes', () => {
    expect(planningRequest({ kind: 'tecnico', originId: 'plan-aprobado', recipientId: '2', date: '2026-12-01', dateEnd: '2026-12-03', lotIds: ['8', '9'], activity: 'Inspección' })).toMatchObject({ usua_id_destinatario: 2, plan_id_origen: 'plan-aprobado', lote_ids: [8, 9], plan_fecha_fin: '2026-12-03' });
  });
  it('conserva el resultado y la referencia offline sin confundir una actividad completada con ejecución exitosa', () => {
    const api: ApiPlanning = { plan_id: 'plan', tipo: 'tecnico', plan_actividad: 'Inspección', plan_fecha_inicio: '2026-12-01', plan_fecha_fin: null, plan_estado: 'completada', usua_id_destinatario: 2, destinatario: 'Técnico', usua_id_creador: 3, creador: 'Agrónomo', plan_id_origen: 'origen', lote_ids: [8], plan_observaciones: null, plan_observacion_respuesta: null, plan_respondida_en: null, resultados_lote: [{ lote_id: 8, lote_codigo: 'L8', plal_estado: 'no_ejecutada', plal_observacion: 'Acceso cerrado', plal_resuelta_en: null, visi_id: null, evidencias: 0, plal_sync_id: 'sync-id' }] };
    const value = planningFromApi(api); expect(value.status).toBe('Completada'); expect(value.results?.[0].plal_estado).toBe('no_ejecutada'); expect(value.originId).toBe('origen');
  });
});

import type { NewPlanningInput, Planning, PlanningStatus } from './models/types';
export interface ApiPlanning {
  plan_id: string; tipo: 'productor' | 'tecnico'; plan_actividad: string; plan_fecha_inicio: string; plan_fecha_fin: string | null;
  plan_hora_desde?: string | null; plan_hora_hasta?: string | null; usua_id_destinatario: number; destinatario: string;
  usua_id_creador: number; creador: string; plan_estado: 'pendiente' | 'aceptada' | 'rechazada' | 'completada';
  plan_id_origen: string | null; lote_ids: number[]; plan_observaciones: string | null; plan_observacion_respuesta: string | null; plan_respondida_en: string | null;
  resultados_lote?: { lote_id: number; lote_codigo: string | null; plal_estado: string; plal_observacion: string | null; plal_resuelta_en: string | null; plal_trabajo_en?: string | null; fuera_de_fecha?: boolean; visi_id: string | null; evidencias: number; plal_sync_id: string }[];
}
const states: Record<ApiPlanning['plan_estado'], PlanningStatus> = { pendiente: 'Pendiente', aceptada: 'Aceptada', rechazada: 'Rechazada', completada: 'Completada' };
export function planningFromApi(p: ApiPlanning): Planning {
  return { id: p.plan_id, kind: p.tipo, activity: p.plan_actividad, date: p.plan_fecha_inicio, dateEnd: p.plan_fecha_fin ?? undefined,
    recipientId: String(p.usua_id_destinatario), recipientName: p.destinatario, recipientRole: p.tipo === 'tecnico' ? 'técnico' : 'productor',
    createdById: String(p.usua_id_creador), createdByName: p.creador, status: states[p.plan_estado], lotIds: p.lote_ids.map(String),
    observations: p.plan_observaciones ?? undefined, rejectionReason: p.plan_observacion_respuesta ?? undefined, respondedAt: p.plan_respondida_en ?? undefined,
    originId: p.plan_id_origen ?? undefined, results: p.resultados_lote,
    schedule: p.plan_hora_desde && p.plan_hora_hasta ? `${p.plan_hora_desde.slice(0,5)} – ${p.plan_hora_hasta.slice(0,5)}` : undefined };
}
export function planningRequest(p: NewPlanningInput) {
  if (p.kind === 'tecnico' && !p.originId) throw new Error('Selecciona la planificación aprobada por el productor.');
  if (!p.lotIds.length) throw new Error('Selecciona los lotes de la planificación.');
  if (p.lotIds.some(id => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw new Error('Hay identificadores de lote inválidos.');
  return { usua_id_destinatario: Number(p.recipientId), plan_actividad: p.activity?.trim() || 'Actividad de campo', plan_fecha_inicio: p.date,
    plan_fecha_fin: p.dateEnd || null, lote_ids: p.lotIds.map(Number), plan_observaciones: p.observations?.trim() || null, plan_id_origen: p.kind === 'tecnico' ? p.originId : null };
}

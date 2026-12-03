import { http } from './http/client';
import { farmFromApi, type ApiFarm } from './geographyRepository';
export interface FarmAssignment { usup_id: number; usua_id: number; pred_id: number; pred_nombre: string; desde: string; hasta: string | null; asignado_por: number | null }
export interface FarmUser { usua_id: number; nombre_completo: string; rol_codigo?: string }
export interface FarmStatusPreview { pred_id: number; activo: boolean; actividades_pendientes: number; revision: string }
export async function farmUsers(role: 'PRODUCTOR' | 'AGRONOMO_SUPERVISOR' | 'TECNICO'): Promise<FarmUser[]> {
  const all: FarmUser[] = []; let cursor: string | undefined;
  for (let n = 0; n < 50; n++) {
    const page = await http.get<{ items: FarmUser[]; siguiente: string | null }>('/usuarios', { rol: role, activo: true, cursor });
    all.push(...page.items); if (!page.siguiente) return all; cursor = page.siguiente;
  }
  throw new Error('Demasiados usuarios. Acota la consulta con el administrador.');
}
export const farmManagement = {
  assignments: (userId: number) => http.get<FarmAssignment[]>(`/usuarios/${userId}/predios`),
  assign: (userId: number, farmId: string, desde: string, hasta: string | null) => http.post<FarmAssignment>(`/usuarios/${userId}/predios`, { pred_id: Number(farmId), desde, hasta }),
  revoke: (userId: number, assignmentId: number) => http.delete<void>(`/usuarios/${userId}/predios/${assignmentId}`),
  async linkProducer(farmId: string, userId: number, reason: string) {
    return farmFromApi(await http.post<ApiFarm>(`/predios/${encodeURIComponent(farmId)}/productor`, { usua_id: userId, motivo: reason.trim() }));
  },
  preview: (farmId: string) => http.get<FarmStatusPreview>(`/predios/${encodeURIComponent(farmId)}/estado/previsualizacion`),
  async status(farmId: string, active: boolean, reason: string, revision: string) {
    if (reason.trim().length < 10) throw new Error('Explica el motivo con al menos 10 caracteres.');
    const value = await http.post<ApiFarm>(`/predios/${encodeURIComponent(farmId)}/estado`, { activo: active, motivo: reason.trim(), revision });
    if (value.pred_activo !== active) throw new Error('El servidor no confirmó el estado solicitado. Actualiza el listado antes de reintentar.');
    return farmFromApi(value);
  },
};

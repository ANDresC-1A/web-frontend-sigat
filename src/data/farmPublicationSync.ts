import { geographyRepository, type PublicationRequest, type PublicationResult } from './geographyRepository';
import type { QueueOperation } from './syncQueue';

/**
 * Envía una publicación de finca pendiente.
 * El servidor es quien valida permisos y `mapa_base_revision`; aquí no se inventan reglas.
 * La clave `operacion_id` es la misma del intento original, así que un reintento no duplica.
 */
export async function syncFarmPublication(op: QueueOperation): Promise<PublicationResult> {
  const payload = op.payload as PublicationRequest;
  const result = await geographyRepository.publish(payload);
  if (!result || !Number.isSafeInteger(result.pred_id) || typeof result.revision !== 'string') {
    throw new Error('El servidor no confirmó una revisión válida. La operación sigue pendiente.');
  }
  return result;
}

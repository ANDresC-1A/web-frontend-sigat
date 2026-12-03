import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http } from './http/client';
import { farmManagement } from './farmManagement';
vi.mock('./http/client', () => ({ http: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());
describe('cambios de finca confirmados por el backend', () => {
  it('rechaza una respuesta antigua que no confirma el estado activo/inactivo', async () => {
    vi.mocked(http.post).mockResolvedValue({ pred_id: 1, pred_nombre: 'Finca' });
    await expect(farmManagement.status('1', false, 'Ya no se utiliza', 'r1')).rejects.toThrow('no confirmó');
  });
  it('envía versión y motivo y conserva el rechazo de concurrencia del servidor', async () => {
    const conflict = new Error('Otra persona cambió la finca'); vi.mocked(http.post).mockRejectedValue(conflict);
    await expect(farmManagement.status('1', false, '  Ya no se utiliza  ', 'r2')).rejects.toBe(conflict);
    expect(http.post).toHaveBeenCalledWith('/predios/1/estado', { activo: false, motivo: 'Ya no se utiliza', revision: 'r2' });
  });
  it('cierra una asignación mediante su ruta existente, sin borrar la finca', async () => {
    await farmManagement.revoke(9, 32); expect(http.delete).toHaveBeenCalledWith('/usuarios/9/predios/32');
  });
});

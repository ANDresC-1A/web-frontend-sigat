import { afterEach, describe, expect, it, vi } from 'vitest';
import { http } from './http/client';
import { loadCoverage } from './coverageRepository';
vi.mock('./http/client', () => ({ http: { get: vi.fn() } }));
afterEach(() => vi.clearAllMocks());
describe('contrato de cobertura', () => {
  it('incluye visitas aceptadas, recorre cursores y solo pide detalles de la finca seleccionada', async () => {
    vi.mocked(http.get).mockImplementation(async (path, query) => {
      if (path === '/lotes' || path === '/trampas') return [];
      if (path === '/revisiones') {
        if (query?.estado === 'aceptado') return { items: [{ visi_id: 'accepted', pred_id: 3 }, { visi_id: 'other', pred_id: 4 }], siguiente: null };
        if (query?.estado === 'pendiente' && !query.cursor) return { items: [], siguiente: 'next' };
        return { items: [], siguiente: null };
      }
      if (path === '/revisiones/accepted') return { visi_id: 'accepted', tecnico: 'Luis', lotes: [], lecturas: [], advertencias: [] };
      throw new Error(`Petición inesperada: ${path}`);
    });
    await loadCoverage('3');
    expect(http.get).toHaveBeenCalledWith('/revisiones', { estado: 'aceptado', cursor: undefined });
    expect(http.get).toHaveBeenCalledWith('/revisiones', { estado: 'pendiente', cursor: 'next' });
    expect(http.get).toHaveBeenCalledWith('/revisiones/accepted');
    expect(http.get).not.toHaveBeenCalledWith('/revisiones/other');
  });
  it('muestra un error en lugar de cobertura parcial si un cursor se repite', async () => {
    vi.mocked(http.get).mockImplementation(async path => path === '/revisiones' ? { items: [], siguiente: 'repeat' } : []);
    await expect(loadCoverage('3')).rejects.toThrow('repitió el cursor');
  });
});

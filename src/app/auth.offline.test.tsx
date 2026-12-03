import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { AuthProvider, useAuth } from './auth';
import { services } from '@/data/services';
import { listOfflineMaps, OFFLINE_TTL, rememberOfflineSession, saveOfflineMap } from '@/features/geography/offlineStore';
import type { SessionUser } from '@/data/models/types';
import { emptyCollection } from '@/features/geography/types';
import { ApiError, CONNECTION_RETRY_EVENT } from '@/data/http/client';
vi.mock('@/data/services', () => ({ services: { auth: { current: vi.fn(), login: vi.fn(), logout: vi.fn() } } }));
const user: SessionUser = { id: 'producer', role: 'PRODUCTOR', name: 'Productor', initials: 'P', email: '', roleLabel: 'Productor' };
let root: Root; let container: HTMLDivElement;
function Probe() { const auth = useAuth(); return <div><span>{auth.loading ? 'loading' : auth.user ? `${auth.user.id}:${auth.offline}` : 'signed-out'}</span><button onClick={() => void auth.logout()}>logout</button></div>; }
async function render(children: ReactNode = <Probe />) { await act(async () => { root.render(<QueryClientProvider client={new QueryClient()}><AuthProvider>{children}</AuthProvider></QueryClientProvider>); }); }
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); globalThis.indexedDB = new IDBFactory(); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); });
describe('restauración de sesión de lectura offline', () => {
  it.each([0, 503])('reabre mapas si el navegador tiene red pero SIGAT no responde (%s)', async status => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await saveOfflineMap(user, { id: '1', name: 'Finca', extensionHa: 1, lotCount: 1 }, emptyCollection());
    vi.mocked(services.auth.current).mockRejectedValue(new ApiError('Sin conexión', status));
    await render();
    expect(container.textContent).toContain('producer:true');
    expect(await listOfflineMaps(user)).toHaveLength(1);
  });
  it('al reconectar elimina las descargas si la sesión fue revocada', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await saveOfflineMap(user, { id: '1', name: 'Finca', extensionHa: 1, lotCount: 1 }, emptyCollection());
    vi.mocked(services.auth.current).mockRejectedValueOnce(new ApiError('Sin conexión', 0)).mockResolvedValue(null);
    await render(); expect(container.textContent).toContain('producer:true');
    await act(async () => { window.dispatchEvent(new Event(CONNECTION_RETRY_EVENT)); });
    expect(container.textContent).toContain('signed-out');
    await vi.waitFor(async () => expect(await listOfflineMaps(user)).toEqual([]));
  });
  it('no usa el modo offline para ocultar una configuración de API inválida', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); rememberOfflineSession(user);
    vi.mocked(services.auth.current).mockRejectedValue(new ApiError('Configuración', 0, { codigo: 'CONFIGURACION_API_INVALIDA' }));
    await render(); expect(container.textContent).toContain('signed-out');
  });
  it('recupera la sesión en línea al reintentar después de una caída', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); rememberOfflineSession(user);
    vi.mocked(services.auth.current).mockRejectedValueOnce(new ApiError('Sin conexión', 0)).mockResolvedValue(user);
    await render(); expect(container.textContent).toContain('producer:true');
    await act(async () => { window.dispatchEvent(new Event(CONNECTION_RETRY_EVENT)); });
    expect(container.textContent).toContain('producer:false');
  });
  it('reabre una cuenta preparada sin pedir credenciales ni consultar al servidor cuando no hay red', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); rememberOfflineSession(user);
    await render(); expect(container.textContent).toContain('producer:true'); expect(services.auth.current).not.toHaveBeenCalled();
  });
  it('no recupera la sesión offline si el servidor rechaza la sesión cuando hay conexión', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); rememberOfflineSession(user); vi.mocked(services.auth.current).mockResolvedValue(null);
    await render(); await vi.waitFor(async () => { await act(async () => {}); expect(container.textContent).toContain('signed-out'); }); expect(localStorage.getItem('sigat.offline-session.v1')).toBeNull();
  });
  it('no abre descargas de una sesión local vencida', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); rememberOfflineSession(user, Date.now() - OFFLINE_TTL - 1);
    await render(); expect(container.textContent).toContain('signed-out');
  });
  it('el cierre de sesión retira la identidad offline y los mapas descargados', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await saveOfflineMap(user, { id: '1', name: 'Finca', extensionHa: 1, lotCount: 1 }, emptyCollection());
    await render(); await act(async () => { container.querySelector('button')!.click(); });
    expect(container.textContent).toContain('signed-out'); await vi.waitFor(async () => expect(await listOfflineMaps(user)).toEqual([]));
  });
});

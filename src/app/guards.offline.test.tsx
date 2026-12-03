import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleGuard } from './guards';

vi.mock('./auth', () => ({
  HOME: { ADMIN: '/admin/inicio', AGRONOMO: '/agronomo/inicio', PRODUCTOR: '/productor/inicio' },
  useAuth: () => ({ user: { id: 'admin', role: 'ADMIN' }, loading: false, offline: false }),
}));

let root: Root;
let container: HTMLDivElement;
function CurrentPath() { return <span>{useLocation().pathname}</span>; }

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('rutas del administrador sin conexión', () => {
  it('sale de Inicio en cuanto el navegador pierde la red', async () => {
    let connected = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => connected);
    await act(async () => root.render(<MemoryRouter initialEntries={['/admin/inicio']}>
      <Routes>
        <Route element={<RoleGuard role="ADMIN" />}>
          <Route path="/admin/inicio" element={<div>Resumen en línea</div>} />
          <Route path="/admin/mapas" element={<CurrentPath />} />
        </Route>
      </Routes>
    </MemoryRouter>));
    expect(container.textContent).toContain('Resumen en línea');
    connected = false;
    await act(async () => window.dispatchEvent(new Event('offline')));
    expect(container.textContent).toContain('/admin/mapas');
    expect(container.textContent).not.toContain('Resumen en línea');
  });
});

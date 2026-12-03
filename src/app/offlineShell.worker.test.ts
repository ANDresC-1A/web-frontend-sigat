/// <reference types="node" />
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { offlineShellPlugin } from '../../build/offlinePlugin';

function worker() {
  let source = '';
  const plugin = offlineShellPlugin(); const hook = plugin.generateBundle!; const handler = typeof hook === 'function' ? hook : hook.handler;
  handler.call({ emitFile: (file: { source: string }) => { source = file.source; } } as never, {} as never, { 'index.html': {} as never, 'assets/app.js': {} as never, 'assets/map-worker.js': {} as never }, false);
  const listeners = new Map<string, (event: unknown) => void>(); const cache = { addAll: vi.fn(), match: vi.fn(async (path: string) => `cached:${path}`) };
  const fetch = vi.fn(() => Promise.reject(new Error('offline')));
  runInNewContext(source, { URL, fetch, caches: { open: async () => cache, keys: async () => [], delete: vi.fn() }, self: { location: { origin: 'https://sigat.test' }, clients: { claim: vi.fn() }, addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener) } });
  return { listeners, cache, fetch };
}
describe('aplicación disponible sin conexión', () => {
  it('precarga las pantallas y el worker del mapa, sin datos privados', async () => {
    const w = worker(); let done: Promise<unknown> | undefined;
    w.listeners.get('install')!({ waitUntil: (p: Promise<unknown>) => { done = p; } }); await done;
    expect(w.cache.addAll).toHaveBeenCalledWith(expect.arrayContaining(['/index.html', '/assets/app.js', '/assets/map-worker.js']));
    expect(JSON.stringify(w.cache.addAll.mock.calls)).not.toContain('/api/');
  });
  it('reabre una ruta del productor desde el shell cuando fetch falla', async () => {
    const w = worker(); let response: Promise<string> | undefined;
    w.listeners.get('fetch')!({ request: { url: 'https://sigat.test/productor/mapa', method: 'GET', mode: 'navigate', headers: { has: () => false } }, respondWith: (p: Promise<string>) => { response = p; } });
    expect(await response).toBe('cached:/index.html');
  });
  it('no intercepta API autenticada, escrituras ni cartografía externa', () => {
    const w = worker(); const respondWith = vi.fn();
    for (const request of [
      { url: 'https://sigat.test/api/v1/predios', method: 'GET' },
      { url: 'https://sigat.test/api/v1/predios/1/estado', method: 'POST' },
      { url: 'https://tiles.example.test/1.pbf', method: 'GET' },
    ]) w.listeners.get('fetch')!({ request: { ...request, headers: { has: () => false } }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
  });
});

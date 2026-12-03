/// <reference types="node" />
import { File as NativeFile } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PMTiles, FileSource } from 'pmtiles';
import { inspectBasemap, localBasemapStyle } from './offlineBasemap';
import { emptyCollection } from './types';
vi.mock('maplibre-gl', () => ({ default: { addProtocol: vi.fn() } }));
// Minimal real PMTiles v3 archive, one PNG tile. Synthetic QA fixture, not geographic data.
function archive(maxLon = 180, type = 2): File {
  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=', 'base64'));
  const root = new Uint8Array([1, 0, 1, png.length, 1]); const metadata = new TextEncoder().encode('{}');
  const bytes = new Uint8Array(127 + root.length + metadata.length + png.length); const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('PMTiles')); bytes[7] = 3;
  for (const [offset, value] of [[8, 127], [16, root.length], [24, 127 + root.length], [32, metadata.length], [56, 127 + root.length + metadata.length], [64, png.length], [72, 1], [80, 1], [88, 1]]) view.setBigUint64(offset, BigInt(value), true);
  bytes[96] = 1; bytes[97] = 1; bytes[98] = 1; bytes[99] = type;
  view.setInt32(102, -180e7, true); view.setInt32(106, -85e7, true); view.setInt32(110, maxLon * 1e7, true); view.setInt32(114, 85e7, true);
  bytes.set(root, 127); bytes.set(metadata, 127 + root.length); bytes.set(png, 127 + root.length + metadata.length);
  return new NativeFile([bytes], 'region.pmtiles') as unknown as File;
}
afterEach(() => vi.unstubAllGlobals());
describe('cartografía local real PMTiles', () => {
  it('valida y lee una tesela sin peticiones de red', async () => {
    vi.stubGlobal('File', NativeFile);
    const file = archive(); const { header } = await inspectBasemap(file, emptyCollection()); expect(header.tileType).toBe(2);
    const pmtiles = new PMTiles(new FileSource(file)); expect((await pmtiles.getZxy(0, 0, 0))?.data.byteLength).toBeGreaterThan(0);
    const style = await localBasemapStyle({ key: 'owner:1', ownerId: 'owner', farmId: '1', file, name: file.name, savedAt: 1, attribution: 'Synthetic test' });
    expect(style.layers.some(layer => layer.type === 'raster')).toBe(true); expect(JSON.stringify(style)).not.toContain('https://');
  });
  it('rechaza una región que no contiene los límites de la finca', async () => {
    const collection = { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, id: 'finca', properties: { kind: 'predio' as const, name: 'Finca' }, geometry: { type: 'Point' as const, coordinates: [2, 0] } }] };
    await expect(inspectBasemap(archive(1), collection)).rejects.toThrow('no cubre');
  });
  it('rechaza un archivo vectorial sin catálogo de capas', async () => {
    await expect(inspectBasemap(archive(180, 1), emptyCollection())).rejects.toThrow('vector_layers');
  });
});

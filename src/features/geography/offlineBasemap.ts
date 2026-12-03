import maplibregl, { type StyleSpecification, type LayerSpecification } from 'maplibre-gl';
import { PMTiles, Protocol, FileSource, TileType } from 'pmtiles';
import { bounds } from './geometry';
import type { Collection } from './types';
import type { BasemapFile } from './offlineStore';

const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);
export const MAX_BASEMAP_BYTES = 100 * 1024 * 1024;
export async function inspectBasemap(file: File, collection: Collection) {
  if (!/\.pmtiles$/i.test(file.name) || file.size < 127 || file.size > MAX_BASEMAP_BYTES) throw new Error('Selecciona un PMTiles válido, de hasta 100 MB.');
  const archive = new PMTiles(new FileSource(file)); const header = await archive.getHeader();
  if (![TileType.Mvt, TileType.Png, TileType.Jpeg, TileType.Webp].includes(header.tileType)) throw new Error('Se admiten mapas vectoriales o imágenes PNG/JPEG/WebP; no modelos de elevación.');
  const b = bounds(collection);
  if (b && (header.minLon > b[0] || header.minLat > b[1] || header.maxLon < b[2] || header.maxLat < b[3])) throw new Error('El archivo no cubre toda la finca. Selecciona una región que contenga sus límites.');
  const metadata = await archive.getMetadata() as { attribution?: string; vector_layers?: { id: string }[] };
  if (header.tileType === TileType.Mvt && !metadata.vector_layers?.length) throw new Error('El archivo vectorial debe declarar sus capas en vector_layers.');
  return { header, metadata };
}
export async function localBasemapStyle(row: BasemapFile): Promise<StyleSpecification> {
  const name = `sigat-${encodeURIComponent(row.key)}-${row.savedAt}.pmtiles`;
  const file = new File([row.file], name); const archive = new PMTiles(new FileSource(file));
  const header = await archive.getHeader(); const metadata = await archive.getMetadata() as { vector_layers?: { id: string }[] };
  protocol.add(archive);
  const source = { url: `pmtiles://${name}`, attribution: row.attribution, minzoom: header.minZoom, maxzoom: header.maxZoom };
  const layers: LayerSpecification[] = [{ id: 'fondo-offline', type: 'background', paint: { 'background-color': '#edf1e9' } }];
  if (header.tileType === TileType.Mvt) {
    for (const [n, layer] of (metadata.vector_layers ?? []).entries()) {
      const water = /water|agua/i.test(layer.id); const road = /road|transport|calle/i.test(layer.id);
      layers.push({ id: `offline-fill-${n}`, type: 'fill', source: 'region', 'source-layer': layer.id, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': water ? '#b9d9ed' : /building/i.test(layer.id) ? '#d5cdc2' : '#dfe9d5', 'fill-opacity': 0.7 } });
      layers.push({ id: `offline-line-${n}`, type: 'line', source: 'region', 'source-layer': layer.id, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': water ? '#90bddc' : road ? '#b3a58c' : '#c8cfc4', 'line-width': road ? 2 : 1 } });
    }
    return { version: 8, sources: { region: { type: 'vector', ...source } }, layers };
  }
  layers.push({ id: 'offline-raster', type: 'raster', source: 'region' });
  return { version: 8, sources: { region: { type: 'raster', tileSize: 256, ...source } }, layers };
}

window.addEventListener('sigat:clear-offline-basemaps', () => protocol.tiles.clear());

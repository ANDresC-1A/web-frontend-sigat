import { MAX_BASEMAP_BYTES } from './offlineBasemap';
export function regionUrl(template: string, farmId: string, origin: string): URL {
  if (!template.includes('{pred_id}')) throw new Error('La URL regional debe incluir {pred_id}.');
  const url = new URL(template.replaceAll('{pred_id}', encodeURIComponent(farmId)), origin);
  if (url.origin !== origin || url.username || url.password || url.hash) throw new Error('La cartografía descargable debe estar alojada en el mismo origen que SIGAT.');
  return url;
}
export async function downloadRegion(template: string, farmId: string): Promise<File> {
  const url = regionUrl(template, farmId, window.location.origin);
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(url, { credentials: 'same-origin', redirect: 'error', signal: controller.signal });
    if (!response.ok) throw new Error(`No se pudo descargar la región (${response.status}). Conserva tu descarga anterior.`);
    if (Number(response.headers.get('Content-Length')) > MAX_BASEMAP_BYTES) throw new Error('La región supera 100 MB. Prepara una zona más pequeña.');
    if (!response.body) throw new Error('El servidor no devolvió un archivo cartográfico.');
    const reader = response.body.getReader(); const parts: Uint8Array<ArrayBuffer>[] = []; let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read(); if (done) break; total += value.byteLength;
        if (total > MAX_BASEMAP_BYTES) { await reader.cancel(); throw new Error('La región supera 100 MB.'); }
        parts.push(new Uint8Array(value));
      }
    } finally { reader.releaseLock(); }
    return new File(parts, `finca-${farmId}.pmtiles`, { type: 'application/octet-stream' });
  } finally { clearTimeout(timeout); }
}

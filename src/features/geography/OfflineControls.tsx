import { useEffect, useState } from 'react';
import type { StyleSpecification } from 'maplibre-gl';
import { Button, Field, Input } from '@/core/ui';
import type { Farm, SessionUser } from '@/data/models/types';
import { deleteBasemap, deleteOfflineMap, getBasemap, saveBasemap, type OfflineMap } from './offlineStore';
import { env } from '@/config/env';
import { downloadRegion } from './downloadRegion';
import { inspectBasemap, localBasemapStyle } from './offlineBasemap';
import type { Collection } from './types';

export function useLocalBasemap(ownerId: string, farmId: string | null, revision = 0) {
  const [style, setStyle] = useState<StyleSpecification>(); const [name, setName] = useState(''); const [error, setError] = useState('');
  useEffect(() => {
    let alive = true; setStyle(undefined); setName(''); setError('');
    if (farmId) void getBasemap(ownerId, farmId).then(async row => {
      if (!row) return; const s = await localBasemapStyle(row); if (alive) { setStyle(s); setName(row.name); }
    }).catch(e => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [ownerId, farmId, revision]);
  return { style, name, error };
}
export function OfflineControls({ user, farm, collection, cached, online, onDownload, onChange }: {
  user: SessionUser; farm: Farm; collection: Collection; cached?: OfflineMap; online: boolean; onDownload(): Promise<void>; onChange(): void;
}) {
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [attribution, setAttribution] = useState('© OpenStreetMap contributors · ODbL');
  const run = async (action: () => Promise<void>) => { setBusy(true); setMessage(''); try { await action(); onChange(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); } };
  return <section className="geo-offline-panel" aria-label="Descargas sin conexión">
    <h3>Preparar esta finca sin conexión</h3>
    <p>{cached ? `Datos guardados el ${new Date(cached.savedAt).toLocaleString('es-CO')}. Disponibles hasta ${new Date(cached.expiresAt).toLocaleString('es-CO')}.` : 'Descarga los límites, lotes, celdas, accesos y trampas autorizados para tu cuenta.'}</p>
    <div className="geo-management-actions"><Button disabled={busy || !online || farm.active === false} onClick={() => void run(async () => { await onDownload(); await navigator.storage?.persist?.(); setMessage('Datos de la finca guardados. El mapa de calles se prepara por separado.'); })}>{busy ? 'Procesando…' : cached ? 'Actualizar descarga' : 'Descargar datos de la finca'}</Button>
    {cached && <Button variant="secondary" disabled={busy} onClick={() => { if (window.confirm('¿Quitar la descarga y su cartografía de este dispositivo? Los borradores se conservan.')) void run(async () => { await deleteOfflineMap(user.id, farm.id); setMessage('Descarga retirada de este dispositivo.'); }); }}>Quitar descarga</Button>}</div>
    <details><summary>Mapa de calles sin internet</summary>
      {env.offlineRegionUrl && <Button disabled={busy || !cached || !online || !attribution.trim()} onClick={() => void run(async () => {
        const file = await downloadRegion(env.offlineRegionUrl, farm.id); await inspectBasemap(file, collection);
        await saveBasemap({ ownerId: user.id, farmId: farm.id, file, name: file.name, attribution: attribution.trim() }); setMessage('Región descargada. Selecciona Región descargada en el mapa.');
      })}>Descargar cartografía de esta finca</Button>}
      <p>Importa un archivo PMTiles de tu zona que cubra la finca (máximo 100 MB), preparado por el proyecto o de una fuente que permita su uso. No se descargan teselas masivamente del proveedor público. Los mapas vectoriales usan un estilo local sencillo, sin etiquetas de calles.</p>
      <Field label="Atribución y licencia del mapa"><Input aria-label="Atribución del mapa offline" value={attribution} maxLength={300} onChange={e => setAttribution(e.target.value)} /></Field>
      <label className="geo-file-label">Importar cartografía PMTiles<input type="file" aria-label="Archivo cartográfico PMTiles" accept=".pmtiles" disabled={busy || !cached || !attribution.trim()} onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
        void run(async () => { await inspectBasemap(file, collection); const storage = await navigator.storage?.estimate?.(); if (storage?.quota && storage.usage && storage.quota - storage.usage < file.size * 1.1) throw new Error('No hay espacio suficiente para esta cartografía.'); await saveBasemap({ ownerId: user.id, farmId: farm.id, file, name: file.name, attribution: attribution.trim() }); setMessage('Cartografía guardada. Selecciona Región descargada en el mapa.'); });
      }} /></label>{!cached && <p>Primero descarga los datos de la finca.</p>}
      <Button variant="ghost" disabled={busy} onClick={() => void run(async () => { await deleteBasemap(user.id, farm.id); setMessage('Cartografía local retirada.'); })}>Quitar solo cartografía</Button>
    </details>
    <p>La consulta offline dura hasta 24 horas desde su validación. Al reconectar se revisan las asignaciones. Cerrar sesión retira las descargas de la cuenta; los borradores de edición se conservan separados.</p>
    {message && <p role="status">{message}</p>}
  </section>;
}

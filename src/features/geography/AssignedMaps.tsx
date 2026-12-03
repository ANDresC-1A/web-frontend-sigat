import { selectFarm } from '@/data/farmSelection';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { usePageMeta } from '@/app/pageMeta';
import { useActiveLot } from '@/app/activeLot';
import { Badge, Button, ErrorBox, Field, Select, Tabs } from '@/core/ui';
import CoverageMap from './CoverageMap';
import { geographyRepository } from '@/data/geographyRepository';
import { ApiError } from '@/data/http/client';
import type { Farm } from '@/data/models/types';
import { GeographicMap } from './GeographicMap';
import { useOnline } from './connectivity';
import { deleteOfflineMap, listOfflineMaps, reconcileOfflineMaps, saveOfflineMap, type OfflineMap } from './offlineStore';
import { OfflineControls, useLocalBasemap } from './OfflineControls';
import { COLORS, LABELS, emptyCollection, type Collection, type Kind } from './types';
import './geography.css';

export default function AssignedMaps() {
  const [params] = useSearchParams(); const qc=useQueryClient();
  const { user, offline } = useAuth(); const online = useOnline() && !offline;
  const [farms, setFarms] = useState<Farm[]>([]); const [downloads, setDownloads] = useState<OfflineMap[]>([]); const [farmId, setFarmId] = useState('');
  const [collection, setCollection] = useState<Collection>(emptyCollection); const [selected, setSelected] = useState<string | null>(null);
  const [background, setBackground] = useState<'online' | 'local' | 'offline'>('local'); const [hidden, setHidden] = useState<Kind[]>([]);
  const [view, setView] = useState<'mapa' | 'cobertura'>('mapa');
  const [error, setError] = useState<unknown>(); const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0); const [notice, setNotice] = useState('');
  const sequence = useRef(0); const local = useLocalBasemap(user?.id ?? '', farmId, revision); const activeLot = useActiveLot(online);
  usePageMeta('Mis mapas', 'Solo las fincas autorizadas para tu cuenta');
  const refresh = useCallback(async () => {
    if (!user) return; setBusy(true); setError(undefined); setCollection(emptyCollection()); setSelected(null); setFarmId(''); setFarms([]);
    try {
      if (online) { const list = await geographyRepository.farms(); await reconcileOfflineMaps(user, list); setFarms(list.filter(f => user.role === 'ADMIN' || f.active !== false)); }
      const saved = await listOfflineMaps(user); setDownloads(saved); if (!online) setFarms(saved.map(d => d.farm));
    } catch (e) { setError(e); } finally { setBusy(false); }
  }, [online, user]);
  useEffect(() => { void refresh(); return () => { sequence.current++; }; }, [refresh]);
  const load = async (id: string) => {
    if (!user) return; if(id && online){ selectFarm(id); void qc.invalidateQueries({queryKey:['farm']}); void qc.invalidateQueries({queryKey:['lots']}); } const seq = ++sequence.current; setFarmId(id); setSelected(null); setCollection(emptyCollection()); setError(undefined); setNotice('');
    if (!id) return; setBusy(true);
    try {
      const saved = downloads.find(d => d.farm.id === id); const value = online ? await geographyRepository.map(id) : saved?.collection;
      if (!value) throw new Error('Esta finca no está descargada o la autorización offline venció. Conéctate para descargarla.');
      if (seq !== sequence.current) return; setCollection(value); setBackground(online ? 'online' : 'local');
      if (!online) setNotice('Consulta de la última descarga. No se puede comprobar una revocación remota mientras no hay conexión.');
    } catch (e) {
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) { await deleteOfflineMap(user.id, id); setDownloads(await listOfflineMaps(user)); }
      if (seq === sequence.current) setError(e);
    } finally { if (seq === sequence.current) setBusy(false); }
  };
  useEffect(() => { const requested = params.get('predio'); if (requested && !farmId && farms.some(f => f.id === requested)) void load(requested); }, [farms, farmId, params]);
  useEffect(() => {
    if (online || !user) return;
    const timer = window.setInterval(() => {
      const cached = downloads.find(d => d.farm.id === farmId);
      if (cached && cached.expiresAt <= Date.now()) {
        setCollection(emptyCollection()); setFarmId(''); setNotice('La descarga venció. Conéctate para validar de nuevo el acceso.');
        void listOfflineMaps(user).then(rows => { setDownloads(rows); setFarms(rows.map(r => r.farm)); });
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [online, user, downloads, farmId]);
  const farm = farms.find(f => f.id === farmId); const element = collection.features.find(f => f.id === selected);
  return <div className="geo-assigned">
    <section className="geo-access-intro"><div><span className="geo-eyebrow">Tu territorio</span><h2>Las fincas que tienes asignadas</h2><p>Consulta límites, lotes, accesos y trampas. Descarga cada finca antes de salir a campo.</p></div><Badge tone={online ? 'ok' : 'warn'}>{online ? 'En línea' : 'Consulta sin conexión'}</Badge></section>
    <div className="geo-management-actions"><Field label="Finca autorizada"><Select aria-label="Seleccionar finca autorizada" value={farmId} disabled={busy} onChange={e => void load(e.target.value)}><option value="">Selecciona una finca</option>{farms.map(f => <option key={f.id} value={f.id}>{f.name}{f.active === false ? ' · Inactiva (consulta)' : ''}</option>)}</Select></Field><Button variant="secondary" disabled={busy} onClick={() => void refresh()}>Actualizar asignaciones</Button></div>
    {error != null && <ErrorBox error={error} />}{busy && <p role="status">Cargando…</p>}{notice && <p className="geo-notice">{notice}</p>}
    {!busy && !farms.length && <div className="geo-empty"><h3>{online ? 'No tienes fincas activas disponibles' : 'No hay mapas descargados vigentes'}</h3><p>{online ? 'Solicita al administrador que revise la vinculación o asignación de tu cuenta.' : 'Conéctate con tu cuenta y descarga las fincas antes de trabajar sin señal.'}</p></div>}
    {farm && collection.features.length > 0 && <>
      {user?.role === 'AGRONOMO' && online && <Tabs value={view} onChange={setView} items={[{ value: 'mapa', label: 'Cartografía y descargas' }, { value: 'cobertura', label: 'Cobertura de visitas' }]} />}
      {user?.role === 'AGRONOMO' && online && view === 'cobertura' ? <CoverageMap key={farm.id} farm={farm} collection={collection} /> : <>
      <div className="geo-editor-grid"><section className="geo-map-section">
        <GeographicMap collection={collection} selectedId={selected} drawing={null} editVertices={false} hidden={hidden} background={background} offlineStyle={local.style} gpsPoints={[]} onSelect={id => { setSelected(id); const f = collection.features.find(v => v.id === id); if (user?.role === 'AGRONOMO' && f?.properties.kind === 'lote' && f.properties.serverId) activeLot.setLotId(String(f.properties.serverId)); }} onCreate={() => {}} onGeometry={() => {}} onError={message => { setNotice(message); if (background === 'online') setBackground('local'); }} onCoordinate={() => {}} />
        <div className="geo-map-top"><Badge>{farm.name}</Badge><select aria-label="Fondo del mapa asignado" value={background} onChange={e => setBackground(e.target.value as typeof background)}><option value="online" disabled={!online}>Mapa convencional</option><option value="local">Fondo local</option><option value="offline" disabled={!local.style}>Región descargada</option></select></div>
      </section><aside className="geo-access-details"><h3>Capas y elementos</h3>{Object.entries(LABELS).map(([k, label]) => <label className="geo-layer-choice" key={k}><input type="checkbox" checked={!hidden.includes(k as Kind)} onChange={() => setHidden(v => v.includes(k as Kind) ? v.filter(a => a !== k) : [...v, k as Kind])} /><span style={{ background: COLORS[k as Kind] }} className="geo-kind-dot" />{label}</label>)}
        <Field label="Consultar elemento"><Select aria-label="Consultar elemento del mapa" value={selected ?? ''} onChange={e => setSelected(e.target.value || null)}><option value="">Seleccionar</option>{collection.features.map(f => <option key={f.id} value={f.id}>{LABELS[f.properties.kind]} · {f.properties.name}</option>)}</Select></Field>
        {element && <div><h3>{element.properties.name}</h3><p>{LABELS[element.properties.kind]} · {element.properties.code || 'Sin código'}</p><p>{element.properties.notes || 'Sin observaciones'}</p><p>Modo consulta: no modifica los límites ni las asignaciones.</p></div>}
        {local.name && <p>Cartografía local: {local.name}</p>}{local.error && <p role="alert">{local.error}</p>}
        {user?.role === 'ADMIN' && farm.active !== false && online && <Link to={`/admin/cartografia/${farm.id}`}>Abrir editor administrativo</Link>}
      </aside></div>
      {user && <OfflineControls user={user} farm={farm} collection={collection} cached={downloads.find(d => d.farm.id === farmId)} online={online} onDownload={async () => {
        // Revalidate both membership and geometry immediately before saving; never copy an unsaved draft.
        const allowed = await geographyRepository.farms(); const current = allowed.find(f => f.id === farmId && f.active !== false);
        if (!current) { await deleteOfflineMap(user.id, farmId); throw new Error('La finca ya no está activa o no tienes acceso.'); }
        const fresh = await geographyRepository.map(farmId); await saveOfflineMap(user, current, fresh); setDownloads(await listOfflineMaps(user)); setCollection(fresh);
      }} onChange={() => { setRevision(n => n + 1); void listOfflineMaps(user).then(setDownloads); }} />}
      </>}
    </>}
  </div>;
}

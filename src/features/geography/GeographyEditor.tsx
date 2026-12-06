import { useAuth } from '@/app/auth';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker } from 'react-router-dom';
import { ArrowLeft, Check, Download, Footprints, Layers, LocateFixed, MousePointer2, Plus, Redo2, Save, Undo2, Upload, X } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, Select } from '@/core/ui';
import { geographyRepository, publicationRequest, type PublicationRequest } from '@/data/geographyRepository';
import { isConnectionFailure } from '@/data/http/client';
import { enqueue } from '@/data/syncQueue';
import { env } from '@/config/env';
import { ElementForm } from './ElementForm';
import { GeographicMap, type MapActions } from './GeographicMap';
import { geometryError, importGeoJSON, LIMITS, mergeImport, validateCollection } from './geometry';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { saveDraft } from './draftStore';
import { useGps } from './useGps';
import { COLORS, KINDS, LABELS, clone, uid, type Collection, type Draft, type Element, type Kind, type Shape } from './types';
import { useLocalBasemap } from './OfflineControls';
import './geography.css';

function downloadJSON(value: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/geo+json' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const contentKey = (d: Draft) => JSON.stringify([d.title, d.collection, d.gpsPoints, d.baseline]);
export function GeographyEditor({ initial, onClose, onSaved }: { initial: Draft; onClose(): void; onSaved(): void }) {
  const qc=useQueryClient(); const {offline}=useAuth();
  const [draft, setDraft] = useState(() => clone(initial));
  const current = useRef(draft); current.current = draft;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<Kind | null>(null);
  const [editing, setEditing] = useState(false);
  const [hidden, setHidden] = useState<Kind[]>([]);
  const [layerPanel, setLayerPanel] = useState(false);
  const [background, setBackground] = useState<'online' | 'local' | 'offline'>(navigator.onLine ? 'online' : 'offline');
  const [networkOnline, setOnline] = useState(navigator.onLine);
  const online = networkOnline && !offline;
  const capability = useQuery({ queryKey: ['geography-publication-capability'], queryFn: geographyRepository.publicationAvailable, enabled: online && env.geographyPublication, staleTime: 60_000, retry: false });
  const canPublish = online && env.geographyPublication && capability.data === true;
  const [message, setMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState(initial.revision ? 'Borrador recuperado' : 'Sin guardar');
  const [unsaved, setUnsaved] = useState(false);
  const savedContent = useRef(initial.revision ? contentKey(initial) : '');
  const revision = useRef(initial.revision);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const alive = useRef(true);
  const [working, setWorking] = useState(false);
  const [review, setReview] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [gpsPanel, setGpsPanel] = useState(false);
  const [gpsTarget, setGpsTarget] = useState<'predio' | 'lote'>('predio');
  const [joinSegments, setJoinSegments] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState(false);
  const [importKind, setImportKind] = useState<Kind>('lote');
  const [imported, setImported] = useState<Collection | null>(null);
  const [importFilename, setImportFilename] = useState('');
  const [reason, setReason] = useState('');
  const [saveElementOpen, setSaveElementOpen] = useState(false);
  const [coordinate, setCoordinate] = useState('Longitud, latitud · WGS84');
  const localBasemap = useLocalBasemap(initial.ownerId, initial.farmId);
  const map = useRef<MapActions>(null);
  const history = useRef<{ past: Collection[]; future: Collection[]; events: string[] }>({ past: [], future: [], events: [] });
  const [, updateHistory] = useState(0);
  const selected = draft.collection.features.find(f => f.id === selectedId);
  const issues = useMemo(() => validateCollection(draft.collection), [draft.collection]);
  const errors = issues.filter(i => i.level === 'error');
  const selectedError = selected ? issues.find(i => i.level === 'error' && (i.id === selected.id || i.relatedIds?.includes(selected.id)))?.message : undefined;
  const acceptedGps = draft.gpsPoints.filter(p => p.accepted);
  const segmentCount = new Set(acceptedGps.map(p => p.segment)).size;
  const updatePoints = useCallback((gpsPoints: Draft['gpsPoints']) => setDraft(d => ({ ...d, gpsPoints, updatedAt: new Date().toISOString() })), []);
  const gps = useGps(draft.gpsPoints, updatePoints, setMessage);
  const recordingRef = useRef(gps.state); recordingRef.current = gps.state;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (unsaved || gps.state === 'recording') && currentLocation.pathname !== nextLocation.pathname);

  const commit = useCallback((collection: Collection, event: string) => {
    if (collection.features.length > LIMITS.features) { setMessage(`Máximo ${LIMITS.features} elementos por levantamiento.`); return; }
    const before = current.current.collection;
    if (JSON.stringify(before) === JSON.stringify(collection)) return;
    history.current.past = [...history.current.past.slice(-19), clone(before)];
    history.current.future = [];
    history.current.events = [...history.current.events.slice(-49), `${new Date().toLocaleTimeString('es-CO')} · ${event}`];
    setDraft(d => ({ ...d, collection, updatedAt: new Date().toISOString() })); updateHistory(n => n + 1);
  }, []);
  const setGeometry = useCallback((id: string, geometry: Shape) => {
    const error = geometryError(geometry); if (error) { setMessage(error); return; }
    const collection = clone(current.current.collection);
    const f = collection.features.find(f => f.id === id); if (!f) return;
    f.geometry = geometry; commit(collection, `Geometría de ${f.properties.name}`);
  }, [commit]);
  const create = useCallback((element: Element) => {
    const collection = clone(current.current.collection);
    if (element.properties.kind === 'predio' && collection.features.some(f => f.properties.kind === 'predio')) { setMessage('Ya existe una finca. Selecciónala para editar sus vértices.'); setDrawing(null); return; }
    if (element.properties.kind === 'predio') element.properties.name = current.current.title;
    if (element.properties.kind === 'trampa' || element.properties.kind === 'entrada') {
      const lots = collection.features.filter(f => f.properties.kind === 'lote');
      if (lots.length === 1) element.properties.lotId = lots[0].id;
    }
    collection.features.push(element); commit(collection, `Crear ${LABELS[element.properties.kind].toLowerCase()}`);
    setSelectedId(element.id); setDrawing(null); setEditing(false);
  }, [commit]);
  const persist = useCallback((snapshot: Draft) => {
    const task = queue.current.catch(() => {}).then(async () => {
      if (alive.current) setSaveStatus('Guardando…');
      const next = await saveDraft({ ...snapshot, revision: revision.current });
      revision.current = next; savedContent.current = contentKey(snapshot);
      if (alive.current) { setSaveStatus(`Guardado local · ${new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`); setUnsaved(contentKey(current.current) !== savedContent.current); onSaved(); }
      return next;
    });
    queue.current = task;
    return task;
  }, [onSaved]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    setUnsaved(contentKey(draft) !== savedContent.current);
    const timer = window.setTimeout(() => { if (contentKey(draft) !== savedContent.current) void persist(clone(draft)).catch(e => { if (alive.current) { setMessage((e as Error).message); setSaveStatus('No guardado'); } }); }, 1000);
    return () => clearTimeout(timer);
  }, [draft, persist]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => { if (contentKey(current.current) !== savedContent.current || recordingRef.current === 'recording') { e.preventDefault(); e.returnValue = ''; } };
    const on = () => setOnline(true); const off = () => { setOnline(false); setMessage('Sin conexión. El borrador local sigue disponible. Puedes usar Fondo local.'); };
    window.addEventListener('beforeunload', before); window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('beforeunload', before); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const travel = (direction: 'undo' | 'redo') => {
    setDrawing(null); setEditing(false);
    const h = history.current;
    const next = direction === 'undo' ? h.past.pop() : h.future.pop(); if (!next) return;
    if (direction === 'undo') h.future.push(clone(draft.collection)); else h.past.push(clone(draft.collection));
    setDraft(d => ({ ...d, collection: next, updatedAt: new Date().toISOString() })); updateHistory(n => n + 1);
  };
  const close = () => { if ((unsaved || gps.state === 'recording') && !window.confirm('Hay cambios locales sin guardar o un recorrido activo. ¿Salir del editor?')) return; gps.finish(); onClose(); };
  const loadImport = async (file?: File) => {
    if (!file) return;
    try {
      setImported(null);
      if (!/\.(geojson|json)$/i.test(file.name)) throw new Error('Selecciona un archivo .geojson o .json.');
      if (file.size > LIMITS.bytes) throw new Error('El archivo supera el límite de 5 MB.');
      const value = JSON.parse(await file.text());
      setImported(importGeoJSON(value, importKind)); setImportFilename(file.name);
    } catch (e) { setMessage((e as Error).message); }
  };
  const addImported = () => {
    if (!imported) return;
    try { commit(mergeImport(draft.collection, imported), `Importar ${importFilename}`); setImportOpen(false); setImportPreview(false); setImported(null); window.setTimeout(() => map.current?.fit(), 0); }
    catch (e) { setMessage((e as Error).message); }
  };
  const finishGps = () => {
    gps.finish();
    if (segmentCount > 1 && !joinSegments) { setMessage('Hay pausas o pérdidas de señal. Revisa el recorrido y autoriza conectar los segmentos para generar el polígono.'); return; }
    const coordinates = acceptedGps.map(p => [p.longitude, p.latitude]);
    if (new Set(coordinates.map(p => p.join(','))).size < 3) { setMessage('Se necesitan al menos tres posiciones distintas con precisión suficiente.'); return; }
    coordinates.push([...coordinates[0]]);
    const geometry: Shape = { type: 'Polygon', coordinates: [coordinates] };
    const error = geometryError(geometry); if (error) { setMessage(error); return; }
    create({ type: 'Feature', id: uid(), geometry, properties: { kind: gpsTarget, name: gpsTarget === 'predio' ? draft.title : 'Lote capturado por GPS', source: 'gps_dispositivo' } });
    setMessage('Contorno GPS agregado al borrador. Revisa el cierre, los vértices y la superficie antes de confirmar.');
  };
  const locate = () => {
    if (!navigator.geolocation || !isSecureContext) { setMessage('La ubicación requiere HTTPS o localhost.'); return; }
    navigator.geolocation.getCurrentPosition(p => {
      const coordinate: Element = { type: 'Feature', id: 'ubicacion-actual', properties: { kind: 'entrada', name: 'Ubicación actual' }, geometry: { type: 'Point', coordinates: [p.coords.longitude, p.coords.latitude] } };
      map.current?.focus(coordinate); setMessage(`Ubicación obtenida. Precisión reportada: ±${Math.round(p.coords.accuracy)} m.`);
    }, () => setMessage('No se pudo obtener tu ubicación. Revisa los permisos del navegador.'), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  };
  const pointFromGps = (kind: 'entrada' | 'trampa') => {
    if (!navigator.geolocation || !isSecureContext) { setMessage('La ubicación requiere HTTPS o localhost.'); return; }
    navigator.geolocation.getCurrentPosition(p => {
      if (p.coords.accuracy > gps.maxAccuracy) { setMessage(`Precisión insuficiente: ±${Math.round(p.coords.accuracy)} m. Ajusta el filtro o coloca el punto manualmente.`); return; }
      const f: Element = { type: 'Feature', id: uid(), properties: { kind, name: LABELS[kind], accuracy: p.coords.accuracy, capturedAt: new Date(p.timestamp).toISOString(), source: 'gps_dispositivo' }, geometry: { type: 'Point', coordinates: [p.coords.longitude, p.coords.latitude] } };
      create(f); map.current?.focus(f);
    }, () => setMessage('No se pudo obtener la ubicación GPS.'), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  };
  const saveSelected = async () => {
    if (!selected || !draft.farmId || !online) return;
    setWorking(true);
    try {
      await persist(clone(draft));
      const relevant = errors.filter(i => i.id === selected.id || (!i.id) || (selected.properties.kind === 'predio' && draft.collection.features.find(f => f.id === i.id)?.properties.kind === 'lote'));
      if (relevant.length) throw new Error(relevant[0].message);
      // A boundary must also retain all server lots, including those removed only in the local draft.
      if (selected.properties.kind === 'predio') {
        const live = await geographyRepository.map(draft.farmId);
        const finalServerShape = { ...live, features: live.features.map(f => f.id === selected.id ? selected : f) };
        const outside = validateCollection(finalServerShape).find(i => i.level === 'error' && i.message.includes('dentro'));
        if (outside) throw new Error('El nuevo límite dejaría fuera un lote guardado en el servidor. Confirma los cambios conjuntos cuando ese servicio esté disponible.');
      }
      await geographyRepository.saveGeometry(draft.farmId, selected, draft.baseline, reason);
      const next = clone(draft);
      const original = next.baseline.features.find(f => f.id === selected.id);
      if (original) original.geometry = clone(selected.geometry);
      next.updatedAt = new Date().toISOString(); setDraft(next); await persist(next);
      setSaveElementOpen(false); setReason(''); setMessage('Límite guardado en el servidor. Los demás cambios siguen en el borrador local.');
    } catch (e) { setMessage((e as Error).message); }
    finally { setWorking(false); }
  };
  const publicationPayload = async (): Promise<PublicationRequest> => {
    const payload = publicationRequest(draft);
    // Deterministic operation identifier: retries of this same revision keep the same key.
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    payload.operacion_id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    return payload;
  };
  const enqueuePublication = async (payload: PublicationRequest, offlineMessage: string) => {
    await enqueue({ id: payload.operacion_id, ownerId: draft.ownerId, farmId: draft.farmId, kind: 'publicacion-finca', payload });
    setMessage(offlineMessage);
    setReview(false);
  };
  const publish = async () => {
    if (!canPublish || draft.source === 'demo' || errors.length || gps.state !== 'idle') return;
    setWorking(true);
    let payload: PublicationRequest | undefined;
    try {
      await persist(draft);
      payload = await publicationPayload();
      const result = await geographyRepository.publish(payload);
      if (!result || !Number.isSafeInteger(result.pred_id) || typeof result.revision !== 'string') throw new Error('El servidor no confirmó una revisión válida. Conservamos el borrador; verifica el resultado antes de reintentar.');
      // Start a fresh baseline only from the server; never claim local-only additions were persisted.
      setMessage(`El servidor confirmó el guardado. Estamos cargando los elementos registrados para que puedas revisarlos.`);
      const confirmed=await geographyRepository.map(String(result.pred_id));
      const next={...draft,farmId:String(result.pred_id),source:'server' as const,title:confirmed.features.find(f=>f.properties.kind==='predio')?.properties.name ?? draft.title,collection:confirmed,baseline:clone(confirmed)};
      setDraft(next); await persist(next); onSaved(); await qc.invalidateQueries({queryKey:['farms']});
      setReview(false);
    } catch (e) {
      if (payload && isConnectionFailure(e)) {
        await enqueuePublication(payload, 'Sin conexión: el levantamiento quedó pendiente y se enviará automáticamente al reconectar.');
      } else setMessage((e as Error).message);
    }
    finally { setWorking(false); }
  };
  const queuePublish = async () => {
    if (draft.source === 'demo' || errors.length || gps.state !== 'idle') return;
    setWorking(true);
    try {
      await persist(draft);
      const payload = await publicationPayload();
      await enqueuePublication(payload, 'Levantamiento guardado como pendiente. Se enviará automáticamente cuando vuelva la conexión.');
    } catch (e) { setMessage((e as Error).message); }
    finally { setWorking(false); }
  };
  const baselineSelected = selected && draft.baseline.features.find(f => f.id === selected.id);
  const canSaveGeometry = !!(selected && baselineSelected && draft.farmId && draft.source === 'server' && ['predio', 'lote'].includes(selected.properties.kind) && JSON.stringify(selected.geometry) !== JSON.stringify(baselineSelected.geometry));
  const mapCollection = imported && (importOpen || importPreview) ? imported : draft.collection;
  const title = draft.source === 'demo' ? 'Demostración · sin envío al servidor' : draft.farmId ? 'Edición de predio existente' : 'Nuevo levantamiento · borrador';

  return <div className="geo-editor">
    <div className="geo-workspace-header">
      <button className="geo-back" onClick={close}><ArrowLeft size={17} /> Volver a predios</button>
      <div className="geo-state"><Badge tone={online ? 'ok' : 'warn'}>{online ? 'En línea' : 'Sin conexión'}</Badge><span role="status">{saveStatus}</span></div>
    </div>
    <div className="geo-title-row"><div><p className="geo-eyebrow">{title}</p><h2>{draft.title}</h2><p>Delimita el terreno y organiza sus accesos, lotes y trampas.</p></div><div className="geo-title-actions"><Button variant="secondary" disabled={working} onClick={() => void persist(draft).catch(e => setMessage((e as Error).message))}><Save size={15} /> Guardar borrador</Button><Button disabled={working || gps.state !== 'idle'} onClick={() => { setMessage(''); setReview(true); }}><Check size={15} /> Revisar y confirmar</Button></div></div>
    {message && <div className="geo-notice" role="status"><span>{message}</span><button aria-label="Cerrar aviso" onClick={() => setMessage('')}><X size={16} /></button></div>}
    {importPreview && imported && <div className="geo-import-banner"><span>Previsualización: {importFilename} · {imported.features.length} elementos. Todavía no se han agregado.</span><Button variant="secondary" onClick={() => { setImported(null); setImportPreview(false); }}>Cancelar</Button><Button onClick={addImported}>Agregar al borrador</Button></div>}
    <div className="geo-actionbar" inert={working || importPreview}><div className="geo-tool-row"><button className={!drawing ? 'is-active' : ''} onClick={() => { setDrawing(null); setEditing(false); }}><MousePointer2 size={15} /> Seleccionar</button>{KINDS.filter(k => k !== 'celda').map(kind => <button key={kind} className={drawing === kind ? 'is-active' : ''} onClick={() => { setDrawing(kind); setEditing(false); }}><span style={{ background: COLORS[kind] }} className="geo-kind-dot" />{LABELS[kind]}</button>)}</div><div className="geo-small-actions"><button aria-label="Deshacer" title="Deshacer" disabled={!history.current.past.length} onClick={() => travel('undo')}><Undo2 size={17} /></button><button aria-label="Rehacer" title="Rehacer" disabled={!history.current.future.length} onClick={() => travel('redo')}><Redo2 size={17} /></button><button title="Importar GeoJSON" onClick={() => { setMessage(''); setImportOpen(true); setDrawing(null); }}><Upload size={17} /><span>Importar</span></button><button title="Exportar borrador GeoJSON" onClick={() => downloadJSON(draft.collection, `sigat-borrador-${draft.id}.geojson`)}><Download size={17} /><span>Exportar</span></button><button onClick={() => setGpsPanel(v => !v)} className={gpsPanel ? 'is-active' : ''}><Footprints size={17} /><span>GPS</span></button></div></div>
    <div className="geo-editor-grid" inert={working}>
      <div className="geo-map-section">
        <GeographicMap ref={map} collection={mapCollection} selectedId={selectedId} drawing={drawing} editVertices={editing} hidden={importPreview || importOpen ? [] : hidden} background={background} offlineStyle={localBasemap.style} gpsPoints={draft.gpsPoints} onSelect={id => { setSelectedId(id); setEditing(false); }} onCreate={create} onGeometry={setGeometry} onError={message => { setMessage(message); if (background === 'online') setBackground('local'); }} onCoordinate={setCoordinate} />
        <div className="geo-map-top"><Badge tone="neutral">WGS84 · {draft.collection.features.length} elementos</Badge><select aria-label="Mapa de fondo" value={background} onChange={e => { setDrawing(null); setBackground(e.target.value as 'online' | 'local' | 'offline'); }}><option value="online" disabled={!online}>Mapa convencional</option><option value="local">Fondo local</option><option value="offline" disabled={!localBasemap.style}>Región descargada</option></select></div>
        {drawing && <div className="geo-draw-instruction" role="status">{drawing === 'trampa' || drawing === 'entrada' ? 'Haz clic para colocar el punto.' : 'Marca los vértices y haz clic en el primero para cerrar.'}<button onClick={() => setDrawing(null)}>Cancelar</button></div>}
        <div className="geo-map-controls"><button aria-label="Acercar mapa" onClick={() => map.current?.zoom(1)}><Plus size={20} /></button><button aria-label="Alejar mapa" onClick={() => map.current?.zoom(-1)}>−</button><button aria-label="Encuadrar finca" title="Encuadrar finca" onClick={() => map.current?.fit()}>⌖</button><button aria-label="Mi ubicación" title="Mi ubicación" onClick={locate}><LocateFixed size={19} /></button><button aria-label="Mostrar capas" title="Capas" onClick={() => setLayerPanel(v => !v)}><Layers size={19} /></button></div>
        {layerPanel && <div className="geo-layer-panel"><strong>Capas del levantamiento</strong>{KINDS.map(kind => <label key={kind}><input type="checkbox" checked={!hidden.includes(kind)} onChange={() => setHidden(v => v.includes(kind) ? v.filter(k => k !== kind) : [...v, kind])} /><span className="geo-kind-dot" style={{ background: COLORS[kind] }} />{LABELS[kind]}</label>)}</div>}
        <div className="geo-map-footer"><span>{coordinate}</span><span>{background === 'online' ? 'Cartografía convencional' : background === 'offline' && localBasemap.style ? 'Cartografía descargada' : 'Fondo local · sin cartografía descargada'}</span></div>
      </div>
      <aside className="geo-sidebar">
        <div className="geo-sidebar-title"><strong>Elementos del mapa</strong><span>{draft.collection.features.length}</span></div>
        <div className="geo-element-list">{!draft.collection.features.length ? <div className="geo-empty-small"><Layers size={25} /><strong>Empieza por la finca</strong><p>Selecciona Finca en la barra y dibuja el contorno sobre el mapa.</p></div> : draft.collection.features.map(f => <button key={f.id} className={selectedId === f.id ? 'is-selected' : ''} onClick={() => { setSelectedId(f.id); setDrawing(null); setEditing(false); }}><span className="geo-kind-dot" style={{ background: COLORS[f.properties.kind] }} /><span><strong>{f.properties.name || 'Sin nombre'}</strong><small>{LABELS[f.properties.kind]}{f.properties.code ? ` · ${f.properties.code}` : ''}</small></span>{issues.some(i => i.id === f.id && i.level === 'error') && <span className="geo-error-dot" title="Requiere revisión">!</span>}</button>)}</div>
        {selected ? <ElementForm element={selected} collection={draft.collection} editing={editing} error={selectedError} onChange={properties => { const collection = clone(draft.collection); const item = collection.features.find(f => f.id === selected.id)!; item.properties = properties; commit(collection, `Atributos de ${properties.name || LABELS[properties.kind]}`); }} onGeometry={geometry => setGeometry(selected.id, geometry)} onEdit={() => { setDrawing(null); setEditing(v => !v); }} onFocus={() => map.current?.focus(selected)} onDelete={() => { if (window.confirm('¿Quitar este elemento del borrador? Los registros del servidor se conservan.')) { commit({ ...draft.collection, features: draft.collection.features.filter(f => f.id !== selected.id) }, `Quitar ${selected.properties.name}`); setSelectedId(null); } }} /> : <div className="geo-attributes"><Field label="Nombre del levantamiento"><Input aria-label="Nombre del levantamiento" value={draft.title} maxLength={150} onChange={e => setDraft(d => ({ ...d, title: e.target.value, updatedAt: new Date().toISOString() }))} /></Field><p className="geo-help">Selecciona un elemento del listado o del mapa para consultar sus atributos y editarlo.</p></div>}
        {canSaveGeometry && <div className="geo-individual-save"><Button variant="secondary" block disabled={!online || working || gps.state !== 'idle'} onClick={() => { setMessage(''); setSaveElementOpen(true); }}>Guardar solo este límite en servidor</Button><p>Operación individual disponible para predios y lotes existentes.</p></div>}
        {draft.farmId && <Link className="geo-details-link" to={`/admin/cartografia/${draft.farmId}/datos`}>Ver o editar datos básicos del predio →</Link>}
      </aside>
    </div>
    {gpsPanel && <section className="geo-gps-panel" inert={working || importPreview}><div><h3>Captura de perímetro GPS</h3><p>Mantén esta página visible. Los puntos y su precisión se conservan con el borrador.</p></div><div className="geo-gps-fields"><Field label="Delimitar"><Select aria-label="Elemento a delimitar por GPS" value={gpsTarget} disabled={gps.state !== 'idle'} onChange={e => setGpsTarget(e.target.value as 'predio' | 'lote')}><option value="predio">Finca</option><option value="lote">Lote</option></Select></Field><Field label="Precisión máxima (m)"><Input aria-label="Precisión máxima GPS" type="number" min={1} max={100} value={gps.maxAccuracy} onChange={e => gps.setMaxAccuracy(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} /></Field><Field label="Distancia mínima (m)"><Input aria-label="Distancia mínima GPS" type="number" min={1} max={100} value={gps.minDistance} onChange={e => gps.setMinDistance(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} /></Field></div><div className="geo-gps-actions"><Badge tone={gps.state === 'recording' ? 'info' : 'neutral'}>{gps.state === 'recording' ? 'Registrando' : gps.state === 'paused' ? 'Pausado' : 'Detenido'}</Badge><span>{acceptedGps.length} aceptados · {draft.gpsPoints.length - acceptedGps.length} filtrados{gps.accuracy != null ? ` · ±${Math.round(gps.accuracy)} m` : ''}</span>{gps.state !== 'recording' ? <Button onClick={gps.start}>{gps.state === 'paused' ? 'Reanudar' : 'Iniciar recorrido'}</Button> : <Button variant="secondary" onClick={gps.pause}>Pausar</Button>}<Button variant="secondary" disabled={!acceptedGps.length} onClick={finishGps}>Finalizar y previsualizar contorno</Button><Button variant="ghost" disabled={gps.state === 'recording' || !draft.gpsPoints.length} onClick={() => { if (window.confirm('¿Descartar los puntos GPS de este borrador?')) { gps.finish(); updatePoints([]); } }}>Descartar recorrido</Button></div>{segmentCount > 1 && <label className="geo-checkbox"><input type="checkbox" checked={joinSegments} onChange={e => setJoinSegments(e.target.checked)} />Revisé las pausas y autorizo unir los segmentos para cerrar el contorno.</label>}<div className="geo-gps-actions"><button className="geo-text-button" onClick={() => pointFromGps('entrada')}>Marcar entrada con GPS</button><button className="geo-text-button" onClick={() => pointFromGps('trampa')}>Marcar trampa con GPS</button></div></section>}
    <div className="geo-editor-bottom"><span>{errors.length ? `${errors.length} aspectos por completar antes de confirmar` : 'Sin errores detectados en la revisión local'} · {issues.filter(i => i.level === 'warning').length} advertencias</span><button className="geo-text-button" onClick={() => setHistoryOpen(true)}>Historial de esta sesión</button></div>
    <Modal open={review} onClose={() => !working && setReview(false)} title="Revisar levantamiento" subtitle="El borrador y el guardado definitivo son operaciones diferentes." width="max-w-[650px]">
      {message && <p className="geo-error" role="alert">{message}</p>}<div className="geo-review-counts">{KINDS.map(k => <div key={k}><strong>{draft.collection.features.filter(f => f.properties.kind === k).length}</strong><span>{LABELS[k]}</span></div>)}</div>
      <div className="geo-review-issues">{issues.length ? issues.map((i, n) => <button key={n} className={i.level === 'error' ? 'geo-error' : 'geo-warning'} onClick={() => { if (i.id) { setSelectedId(i.id); setReview(false); } }}>{i.id ? `${draft.collection.features.find(f => f.id === i.id)?.properties.name || 'Elemento'}: ` : ''}{i.message}</button>) : <p className="geo-success">Revisión local completada. El servidor volverá a validar antes de guardar.</p>}</div>
      {!canPublish && <p className="geo-notice">{capability.isPending && online ? 'Comprobando si el servidor permite guardar el levantamiento…' : 'El guardado conjunto todavía no está disponible en el servidor. Puedes conservar el borrador, exportarlo o guardar individualmente un límite existente desde su ficha.'}</p>}
      {draft.source === 'demo' && <p className="geo-warning">Este es un ejemplo de demostración. No se enviará al servidor.</p>}
      <div className="geo-modal-actions"><Button variant="secondary" onClick={() => void persist(draft).then(() => setReview(false)).catch(e => setMessage((e as Error).message))}>Guardar borrador</Button><Button variant="secondary" onClick={() => downloadJSON(draft.collection, `sigat-borrador-${draft.id}.geojson`)}>Exportar GeoJSON</Button>{!online && <Button variant="secondary" disabled={working || errors.length > 0 || draft.source === 'demo' || gps.state !== 'idle'} onClick={() => void queuePublish()}>Guardar pendiente</Button>}<Button disabled={!canPublish || working || errors.length > 0 || draft.source === 'demo' || gps.state !== 'idle'} onClick={() => void publish()}>{working ? 'Guardando…' : 'Confirmar y guardar'}</Button></div>
    </Modal>
    <Modal open={importOpen} onClose={() => { setImportOpen(false); setImported(null); }} title="Importar GeoJSON al borrador" subtitle="Previsualiza las geometrías antes de agregarlas. No se guarda nada en el servidor." width="max-w-[600px]">
      {message && <p className="geo-error" role="alert">{message}</p>}<div className="geo-form-stack"><Field label="Tipo para elementos sin categoría"><Select aria-label="Tipo de elementos importados" value={importKind} onChange={e => { setImportKind(e.target.value as Kind); setImported(null); }}>{KINDS.map(k => <option key={k} value={k}>{LABELS[k]}</option>)}</Select></Field><Field label="Archivo GeoJSON o JSON" hint="WGS84 · hasta 5 MB, 500 elementos y 20.000 vértices"><input aria-label="Archivo GeoJSON" type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void loadImport(file); }} /></Field>{imported && <><p>{importFilename}: {imported.features.length} elementos válidos. Cierra esta ventana para volver al mapa actual o agrégalos al borrador.</p><div className="geo-import-preview">{imported.features.slice(0, 20).map(f => <div key={f.id}><span className="geo-kind-dot" style={{ background: COLORS[f.properties.kind] }} />{LABELS[f.properties.kind]} · {f.properties.name}</div>)}</div><Button variant="secondary" onClick={() => { setImportOpen(false); setImportPreview(true); window.setTimeout(() => map.current?.fit(), 50); }}>Previsualizar en el mapa</Button><p className="geo-help">Se conservan las geometrías; los identificadores del archivo se tratan como referencias externas. Revisa nombres, tipos y asociaciones después de importar.</p></>}<div className="geo-modal-actions"><Button variant="secondary" onClick={() => { setImportOpen(false); setImported(null); }}>Cancelar</Button><Button disabled={!imported} onClick={addImported}>Agregar al borrador</Button></div></div>
    </Modal>
    <Modal open={saveElementOpen} onClose={() => !working && setSaveElementOpen(false)} title="Guardar un límite existente" subtitle="Solo se enviará la geometría seleccionada. Los atributos, otros elementos y eliminaciones siguen en el borrador.">
      {message && <p className="geo-error" role="alert">{message}</p>}<Field label="Motivo del cambio"><Input aria-label="Motivo del cambio geométrico" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} /></Field><div className="geo-modal-actions"><Button variant="secondary" disabled={working} onClick={() => setSaveElementOpen(false)}>Cancelar</Button><Button disabled={working || reason.trim().length < 5} onClick={() => void saveSelected()}>{working ? 'Guardando…' : 'Guardar límite'}</Button></div>
    </Modal>
    <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title="Historial de esta sesión" subtitle="Los cambios definitivos del servidor se consultan en Auditoría."><div className="geo-history">{history.current.events.length ? [...history.current.events].reverse().map((s, i) => <p key={i}>{s}</p>) : <p>Todavía no has modificado elementos en esta sesión.</p>}</div><Link className="geo-text-button" to="/admin/auditoria">Abrir auditoría del servidor →</Link></Modal>
    <Modal open={blocker.state === 'blocked'} onClose={() => blocker.state === 'blocked' && blocker.reset()} title="Cambios pendientes" subtitle="Guarda el borrador antes de salir. Si hay un recorrido activo, primero debes pausarlo."><div className="geo-modal-actions"><Button variant="secondary" onClick={() => blocker.state === 'blocked' && blocker.reset()}>Seguir editando</Button><Button variant="danger" onClick={() => { gps.finish(); if (blocker.state === 'blocked') blocker.proceed(); }}>Salir sin guardar</Button></div></Modal>
  </div>;
}

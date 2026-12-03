import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FolderOpen, Map, MapPin, Plus, Search, Trash2 } from 'lucide-react';
import { Badge, Button, Card, CardTitle, ErrorBox, Field, Input } from '@/core/ui';
import { BackLink } from '@/core/ui/PageHeader';
import { usePageMeta } from '@/app/pageMeta';
import { useAuth } from '@/app/auth';
import { geographyRepository } from '@/data/geographyRepository';
import type { Farm } from '@/data/models/types';
import { GeographyEditor } from '@/features/geography/GeographyEditor';
import { deleteDraft, listDrafts } from '@/features/geography/draftStore';
import { clone, newDraft, type Draft } from '@/features/geography/types';
import { useOnline } from '@/features/geography/connectivity';
import { listOfflineMaps } from '@/features/geography/offlineStore';
import type { SessionUser } from '@/data/models/types';
import '@/features/geography/geography.css';

export function CartographyList() {
  usePageMeta('Gestión geográfica', 'Fincas, lotes, accesos y trampas');
  const { user } = useAuth();
  return user ? <GeographyPage key={user.id} user={user} /> : null;
}
function GeographyPage({ user }: { user: SessionUser }) {
  const ownerId = user.id; const {offline}=useAuth(); const online = useOnline() && !offline;
  const { id } = useParams(); const navigate = useNavigate();
  const farms = useQuery({ queryKey: ['farms', ownerId, online], queryFn: async () => online ? (await geographyRepository.farms()).filter(f => f.active !== false) : (await listOfflineMaps(user)).map(d => d.farm), retry: false, refetchOnWindowFocus: false });
  const openedRoute = useRef<string | null>(null);
  const [search, setSearch] = useState(''); const [drafts, setDrafts] = useState<Draft[]>([]);
  const [active, setActive] = useState<Draft | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState('');
  const refreshDrafts = useCallback(() => { void listDrafts(ownerId).then(setDrafts).catch(e => setError((e as Error).message)); }, [ownerId]);
  useEffect(refreshDrafts, [refreshDrafts]);
  useEffect(() => {
    if (!id) { openedRoute.current = null; return; }
    if (openedRoute.current === id) return;
    let alive = true;
    if (id === 'nuevo') { openedRoute.current = id; setActive(newDraft(ownerId)); return; }
    if (!farms.data) return;
    const farm = farms.data.find(f => f.id === id);
    if (!farm) { setError('No se encontró el predio solicitado o no tienes acceso.'); return; }
    setLoading(true); setActive(null); setError('');
    (online ? geographyRepository.map(id) : listOfflineMaps(user).then(rows => { const row = rows.find(r => r.farm.id === id); if (!row) throw new Error('Esta finca no está descargada o venció su autorización offline.'); return row.collection; })).then(collection => {
      if (alive) { openedRoute.current = id; setActive({ ...newDraft(ownerId, farm.name), farmId: id, source: 'server', collection, baseline: clone(collection) }); }
    }).catch(e => { if (alive) setError((e as Error).message); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id, farms.data, ownerId, online, user]);
  const close = () => { setActive(null); navigate('/admin/cartografia'); refreshDrafts(); };
  if (active) return <GeographyEditor key={active.id} initial={active} onClose={close} onSaved={refreshDrafts} />;
  return <div className="geo-dashboard">
    <section className="geo-hero"><div><span className="geo-eyebrow">Territorio SIGAT</span><h2>Tu finca, punto por punto.</h2><p>Consulta los límites y organiza lotes, entradas y trampas en un solo mapa.</p><div className="geo-hero-actions"><Link to="/admin/fincas">Gestionar personas y estado</Link><Link to="/admin/mapas">Preparar mapas sin conexión</Link><Button onClick={() => navigate('/admin/cartografia/nuevo')}><Plus size={17} /> Nuevo levantamiento</Button></div></div><div className="geo-hero-illustration" aria-hidden="true"><div className="geo-parcel one" /><div className="geo-parcel two" /><div className="geo-parcel three" /><MapPin size={33} className="geo-hero-pin" /><span className="geo-hero-coordinate">WGS84 · lon, lat</span></div></section>
    {error && <div className="geo-notice" role="alert">{error}</div>}{farms.error && <ErrorBox error={farms.error} />}{loading && <div className="geo-loading" role="status">Cargando capas del predio…</div>}
    <div className="geo-section-heading"><div><h3>Predios guardados</h3><p>{online ? 'Información disponible desde el servidor.' : 'Últimas descargas autorizadas de esta cuenta.'}</p></div><div className="geo-search"><Search size={16} /><input aria-label="Buscar predios" placeholder="Buscar por nombre o código" value={search} onChange={e => setSearch(e.target.value)} /></div></div>
    {farms.isPending ? <p role="status">Consultando predios…</p> : !farms.data?.length ? <div className="geo-empty"><Map size={32} /><h3>{farms.error ? 'No se pudo consultar el servidor' : 'Todavía no hay predios registrados'}</h3><p>Puedes comenzar un levantamiento local y publicarlo cuando tengas conexión.</p><Button variant="secondary" onClick={() => void farms.refetch()}>Actualizar predios</Button></div> : <div className="geo-farm-grid">{farms.data.filter(f => `${f.name} ${f.code ?? ''}`.toLowerCase().includes(search.toLowerCase())).map(f => <article key={f.id} className="geo-farm-card"><div className="geo-farm-icon"><Map size={23} /></div><Badge tone="ok">{online ? 'Servidor' : 'Descarga local'}</Badge><h3>{f.name}</h3><p>{[f.municipality, f.department].filter(Boolean).join(' · ') || 'Sin ubicación administrativa'}</p><div className="geo-farm-stats"><div><strong>{f.extensionHa?.toLocaleString('es-CO') ?? '—'} ha</strong><span>Área declarada</span></div><div><strong>{f.lotCount ?? '—'}</strong><span>Lotes registrados</span></div></div><div className="geo-farm-actions">{online ? <Link to={`/admin/cartografia/${f.id}/datos`}>Datos del predio</Link> : <span title="Los datos básicos requieren conexión">Datos del predio · requiere conexión</span>}<Button variant="secondary" onClick={() => navigate(`/admin/cartografia/${f.id}`)}>Abrir mapa <ArrowRight size={14} /></Button></div></article>)}</div>}
    <div className="geo-section-heading"><div><h3>Borradores en este dispositivo</h3><p>Solo visibles para tu cuenta. No son registros definitivos del servidor.</p></div><Badge>{drafts.length} guardados</Badge></div>
    <div className="geo-draft-list">{drafts.length ? drafts.map(d => <div key={d.id} className="geo-draft-row"><FolderOpen size={23} /><div><strong>{d.title}</strong><span>{d.collection.features.length} elementos · {new Date(d.updatedAt).toLocaleString('es-CO')}{d.source === 'demo' ? ' · Demostración' : ''}</span></div><Button variant="secondary" onClick={() => setActive(d)}>Continuar</Button><button aria-label={`Eliminar borrador ${d.title}`} title="Eliminar borrador local" className="geo-delete-draft" onClick={() => { if (window.confirm('¿Eliminar este borrador local? No se modificará ningún registro del servidor.')) void deleteDraft(ownerId, d.id).then(refreshDrafts).catch(e => setError((e as Error).message)); }}><Trash2 size={17} /></button></div>) : <div className="geo-draft-empty">Los levantamientos que guardes como borrador aparecerán aquí.</div>}</div>
    <p className="geo-help">Puedes trabajar con un fondo local si la cartografía de internet no está disponible. Guardar un borrador solo conserva una copia en este dispositivo. Para publicar el levantamiento, abre el mapa y confirma el guardado cuando el servidor esté disponible.</p>
  </div>;
}

export function CartographyMetadata() {
  usePageMeta('Datos del predio', 'Información básica de la finca');
  const { id } = useParams(); const navigate = useNavigate(); const qc = useQueryClient();
  const { user, offline } = useAuth(); const online = useOnline() && !offline;
  const q = useQuery({ queryKey: ['farms', user?.id], queryFn: () => geographyRepository.farms(), enabled: online });
  const [farm, setFarm] = useState<Farm | null>(null);
  useEffect(() => { setFarm(q.data?.find(f => f.id === id) ?? null); }, [q.data, id]);
  const mutation = useMutation({ mutationFn: () => geographyRepository.updateFarm(farm!), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['farms'] }); void qc.invalidateQueries({ queryKey: ['farm'] }); void qc.invalidateQueries({ queryKey: ['audit'] }); navigate('/admin/cartografia'); } });
  if (!online) return <div><BackLink to="/admin/cartografia">Volver a gestión geográfica</BackLink><p role="status">Los datos básicos del predio requieren conexión para consultarse y modificarse. Puedes abrir el mapa descargado y seguir con un borrador local.</p></div>;
  return <div><BackLink to="/admin/cartografia">Volver a gestión geográfica</BackLink>{q.error && <ErrorBox error={q.error} />}{q.isPending && <p role="status">Cargando…</p>}{!q.isPending && !q.error && !farm && <p role="alert">El predio no existe o no es visible para tu cuenta.</p>}{farm && <Card className="max-w-[650px]"><CardTitle>Datos de {farm.name}</CardTitle><form className="geo-form-stack" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}><Field label="Nombre"><Input aria-label="Nombre del predio" required maxLength={150} value={farm.name} onChange={e => setFarm({ ...farm, name: e.target.value })} /></Field><Field label="Código"><Input aria-label="Código del predio" maxLength={30} value={farm.code ?? ''} onChange={e => setFarm({ ...farm, code: e.target.value })} /></Field><Field label="Área declarada (ha)" hint="El área geométrica se consulta en el editor y no sustituye automáticamente el área declarada."><Input aria-label="Área declarada" type="number" min={0.0001} step="any" required value={farm.extensionHa ?? ''} onChange={e => setFarm({ ...farm, extensionHa: Number(e.target.value) })} /></Field><dl className="geo-metadata"><div><dt>Lotes</dt><dd>{farm.lotCount ?? '—'} · calculados por el servidor</dd></div><div><dt>Municipio</dt><dd>{farm.municipality || 'Sin definir'}</dd></div><div><dt>Departamento</dt><dd>{farm.department || 'Sin definir'}</dd></div><div><dt>Técnico que registró el predio</dt><dd>{farm.responsible || 'Sin definir'}</dd></div></dl>{mutation.error && <ErrorBox error={mutation.error} />}<div className="geo-modal-actions"><Button type="button" variant="secondary" onClick={() => navigate('/admin/cartografia')}>Cancelar</Button><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Guardando…' : 'Guardar datos en servidor'}</Button></div></form></Card>}</div>;
}

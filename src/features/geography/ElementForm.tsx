import { Field, Input, Select, Textarea, Button } from '@/core/ui';
import { useQuery } from '@tanstack/react-query';
import { geographicCatalog, geographicUsers, type GeoOption } from '@/data/geographyRepository';
import { http } from '@/data/http/client';
import { addVertex, areaHa, changeVertex, vertexPaths } from './geometry';
import { LABELS, type Attributes, type Collection, type Element, type Shape } from './types';

interface Props {
  element: Element; collection: Collection; editing: boolean; error?: string;
  onChange(attributes: Attributes): void; onGeometry(geometry: Shape): void; onEdit(): void; onDelete(): void; onFocus(): void;
}
export function ElementForm({ element: f, collection, editing, error, onChange, onGeometry, onEdit, onDelete, onFocus }: Props) {
  const p = f.properties;
  const set = (name: keyof Attributes, value: string) => onChange({ ...p, [name]: value });
  const hectares = areaHa(f);
  const paths = vertexPaths(f.geometry);
  const technicians = useQuery({ queryKey: ['geo-technicians'], queryFn: () => geographicUsers('TECNICO'), enabled: p.kind === 'trampa' || p.kind === 'predio', retry: false, staleTime: 60_000 });
  const producers = useQuery({ queryKey: ['geo-producers'], queryFn: () => geographicUsers('PRODUCTOR'), enabled: p.kind === 'predio', retry: false, staleTime: 60_000 });
  const attractants = useQuery({ queryKey: ['geo-catalog', 'atrayente'], queryFn: () => geographicCatalog('atrayente'), enabled: p.kind === 'trampa', retry: false, staleTime: 60_000 });
  const vigilances = useQuery({ queryKey: ['geo-catalog', 'vigilancia'], queryFn: () => geographicCatalog('vigilancia'), enabled: p.kind === 'trampa', retry: false, staleTime: 60_000 });
  const departments = useQuery({ queryKey: ['geo-departments'], queryFn: async () => (await http.get<{ depa_id: number; depa_descripcion: string }[]>('/geografia/departamentos')).map(v => ({ id: v.depa_id, label: v.depa_descripcion })), enabled: p.kind === 'predio', retry: false, staleTime: 60_000 });
  const municipalities = useQuery({ queryKey: ['geo-municipalities', p.departmentId], queryFn: async () => (await http.get<{ muni_id: number; muni_descripcion: string }[]>('/geografia/municipios', { depa_id: String(p.departmentId) })).map(v => ({ id: v.muni_id, label: v.muni_descripcion })), enabled: p.kind === 'predio' && !!p.departmentId, retry: false, staleTime: 60_000 });
  const optionsField = (label: string, name: string, options: GeoOption[] | undefined, error?: unknown) => <Field label={label} hint={error ? 'No se pudo cargar este catálogo. Conserva el borrador y vuelve a intentar con conexión.' : !options?.length ? 'No hay opciones disponibles en el servidor.' : undefined}><Select aria-label={label} value={String(p[name] ?? '')} onChange={e => {
    const option = options?.find(v => String(v.id) === e.target.value);
    onChange({ ...p, [name]: option?.id, [`${name}Label`]: option?.label ?? '', ...(name === 'departmentId' ? { municipalityId: undefined, municipalityIdLabel: '' } : {}) });
  }}><option value="">Seleccionar</option>{p[name] && !options?.some(o => o.id === p[name]) && <option value={String(p[name])}>{String(p[`${name}Label`] ?? 'Referencia guardada')}</option>}{options?.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>;
  return <div className="geo-attributes">
    <div className="geo-panel-heading"><div><span className="geo-eyebrow">Elemento seleccionado</span><h3>{LABELS[p.kind]}</h3></div><button className="geo-text-button" onClick={onFocus}>Encuadrar</button></div>
    {error && <p className="geo-error" role="alert">{error}</p>}
    <Field label="Nombre"><Input aria-label="Nombre del elemento" maxLength={150} value={p.name} onChange={e => set('name', e.target.value)} /></Field>
    <Field label={p.kind === 'trampa' ? 'Código ICA' : 'Código'}><Input aria-label="Código del elemento" maxLength={50} value={p.code ?? ''} placeholder={p.kind === 'trampa' ? '54518-A-001' : 'Opcional'} onChange={e => set('code', e.target.value)} /></Field>
    {p.kind === 'predio' && <>
      {optionsField('Departamento', 'departmentId', departments.data, departments.error)}
      {optionsField('Municipio', 'municipalityId', municipalities.data, municipalities.error)}
      {optionsField('Productor responsable', 'producerUserId', producers.data, producers.error)}
      {!p.serverId && optionsField('Técnico de registro', 'registrationTechnicianUserId', technicians.data, technicians.error)}
      <Field label="Área declarada (ha)" hint="Se conserva separada de la superficie calculada."><Input aria-label="Área declarada de la finca" type="number" min={0.0001} step="any" value={String(p.declaredAreaHa ?? '')} onChange={e => set('declaredAreaHa', e.target.value)} /></Field>
      {collection.features.some(f=>f.properties.kind==='celda' && !f.properties.serverId) && <Field label="Resolución de retícula (m)"><Input type="number" min={1} value={String(p.gridResolutionM ?? '')} onChange={e=>set('gridResolutionM',e.target.value)}/></Field>}
      {hectares != null && <button className="geo-text-button" onClick={() => set('declaredAreaHa', hectares.toFixed(4))}>Usar superficie calculada como área declarada</button>}
    </>}
    {['entrada', 'trampa'].includes(p.kind) && <Field label="Lote asociado"><Select aria-label="Lote asociado" value={p.lotId ?? ''} onChange={e => set('lotId', e.target.value)}><option value="">Seleccionar lote</option>{collection.features.filter(x => x.properties.kind === 'lote').map(x => <option key={x.id} value={x.id}>{x.properties.code ? `${x.properties.code} · ` : ''}{x.properties.name}</option>)}</Select></Field>}
    {p.kind === 'lote' && <Field label="Cultivo"><Input aria-label="Cultivo" maxLength={100} value={p.crop ?? ''} placeholder="Ej. Durazno" onChange={e => set('crop', e.target.value)} /></Field>}
    {p.kind === 'entrada' && <Field label="Tipo de acceso"><Select aria-label="Tipo de acceso" value={String(p.accessType ?? 'peatonal')} onChange={e => set('accessType', e.target.value)}><option value="peatonal">Peatonal</option><option value="vehicular">Vehicular</option><option value="mixto">Mixto</option></Select></Field>}
    {p.kind === 'trampa' && <>
      <Field label="Tipo de trampa"><Select aria-label="Tipo de trampa" value={p.trapType ?? ''} onChange={e => set('trapType', e.target.value)}><option value="">Seleccionar tipo</option><option>Jackson</option><option>McPhail</option></Select></Field>
      <Field label="Estado"><Select aria-label="Estado de la trampa" value={p.status ?? ''} onChange={e => set('status', e.target.value)}><option value="">Seleccionar estado</option><option value="activa">Activa</option><option value="inactiva">Inactiva</option></Select></Field>
      <Field label="Fecha de instalación" hint={p.serverId && !p.installedAt ? 'El mapa recibido no incluye esta fecha; consulta la ficha de la trampa.' : undefined}><Input aria-label="Fecha de instalación" type="date" value={p.installedAt ?? ''} onChange={e => set('installedAt', e.target.value)} /></Field>
      <Field label="Atrayente"><Input aria-label="Atrayente" value={String(p.attractant ?? '')} maxLength={100} onChange={e => set('attractant', e.target.value)} /></Field>
      {optionsField('Atrayente del catálogo', 'attractantId', attractants.data, attractants.error)}
      {optionsField('Tipo de vigilancia', 'vigilanceId', vigilances.data, vigilances.error)}
      {optionsField('Responsable de instalación', 'technicianUserId', technicians.data, technicians.error)}
    </>}
    <Field label="Observaciones"><Textarea aria-label="Observaciones" rows={2} maxLength={300} value={p.notes ?? ''} onChange={e => set('notes', e.target.value)} /></Field>
    <div className="geo-measure">{hectares != null ? <><strong>{hectares.toLocaleString('es-CO', { maximumFractionDigits: 3 })} ha</strong><span>Superficie geométrica estimada</span></> : f.geometry.type === 'Point' ? <><strong>{f.geometry.coordinates.slice(0, 2).map(n => n.toFixed(6)).join(', ')}</strong><span>Longitud, latitud · WGS84</span></> : null}</div>
    <Button variant={editing ? 'primary' : 'secondary'} block onClick={onEdit}>{editing ? 'Terminar edición de vértices' : f.geometry.type === 'Point' ? 'Mover punto en el mapa' : 'Editar vértices en el mapa'}</Button>
    {editing && <><p className="geo-help">Arrastra los puntos blancos. Usa + para insertar un vértice y − para quitarlo. Se conservan los huecos y las partes del polígono.</p>{paths.length > 300 && <p className="geo-warning">Se muestran los primeros 300 controles de un total de {paths.length} vértices.</p>}<div className="geo-vertex-list">{paths.slice(0, 300).map((path, index) => <div key={path.join('.')}><span>Vértice {index + 1}</span>{f.geometry.type !== 'Point' && <><button title="Insertar vértice después" aria-label={`Insertar después del vértice ${index + 1}`} onClick={() => onGeometry(addVertex(f.geometry, path))}>+</button><button title="Quitar vértice" aria-label={`Quitar vértice ${index + 1}`} onClick={() => { try { onGeometry(changeVertex(f.geometry, path, undefined, true)); } catch (e) { window.alert((e as Error).message); } }}>−</button></>}</div>)}</div></>}
    <Button variant="dangerSoft" block onClick={onDelete}>Quitar del borrador</Button>
    {p.serverId && <p className="geo-help">Los cambios de atributos y las eliminaciones permanecen en este borrador hasta confirmar el conjunto. No se borran registros del servidor.</p>}
  </div>;
}

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { usePageMeta } from '@/app/pageMeta';
import { Badge, Button, ErrorBox, Field, Input, Modal, Select, Textarea } from '@/core/ui';
import { geographyRepository } from '@/data/geographyRepository';
import { farmManagement, farmUsers } from '@/data/farmManagement';
import type { Farm } from '@/data/models/types';
import { ApiError } from '@/data/http/client';
import { todayIso } from '@/core/utils/format';
import { useOnline } from '@/features/geography/connectivity';
import '@/features/geography/geography.css';

function backendMessage(error: unknown) {
  return error instanceof ApiError && [404, 501].includes(error.status)
    ? new Error('Este servicio todavía no está disponible en el backend conectado. No se ha cambiado ningún permiso ni estado. El contrato está documentado para su integración.') : error;
}
export default function FarmManagement() {
  const { user } = useAuth(); const online = useOnline(); const qc = useQueryClient();
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('activas'); const [farm, setFarm] = useState<Farm | null>(null);
  const [role, setRole] = useState<'PRODUCTOR' | 'AGRONOMO_SUPERVISOR' | 'TECNICO'>('AGRONOMO_SUPERVISOR'); const [userId, setUserId] = useState('');
  const [from, setFrom] = useState(todayIso()); const [until, setUntil] = useState(''); const [reason, setReason] = useState(''); const [name, setName] = useState('');
  const [statusFarm, setStatusFarm] = useState<Farm | null>(null); const [statusTarget, setStatusTarget] = useState(false); const [message, setMessage] = useState('');
  usePageMeta('Fincas y accesos', 'Vinculación, supervisión y estado de las fincas');
  const farms = useQuery({ queryKey: ['farms', user?.id], queryFn: () => geographyRepository.farms(), enabled: !!user && online, retry: false });
  const users = useQuery({ queryKey: ['farm-users', role], queryFn: () => farmUsers(role), enabled: !!farm && online, retry: false });
  const assignments = useQuery({ queryKey: ['farm-assignments', userId], queryFn: () => farmManagement.assignments(Number(userId)), enabled: !!userId && !!farm && online, retry: false });
  const preview = useQuery({ queryKey: ['farm-state-preview', statusFarm?.id], queryFn: () => farmManagement.preview(statusFarm!.id), enabled: !!statusFarm && online, retry: false, staleTime: 0 });
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['farms'] }); await qc.invalidateQueries({ queryKey: ['farm-assignments'] }); await qc.invalidateQueries({ queryKey: ['audit'] }); };
  const mutation = useMutation({ mutationFn: async (action: 'assign' | 'producer' | number) => {
    if (!farm || !online || !userId) throw new Error('Selecciona una finca y una persona con conexión.');
    if (action === 'producer') { if (reason.trim().length < 10) throw new Error('Explica la vinculación con al menos 10 caracteres.'); await farmManagement.linkProducer(farm.id, Number(userId), reason); }
    else if (action === 'assign') { if (!from || (until && until <= from)) throw new Error('La fecha final debe ser posterior a la inicial; el último día es exclusivo.'); await farmManagement.assign(Number(userId), farm.id, from, until || null); }
    else await farmManagement.revoke(Number(userId), action);
  }, onSuccess: async () => { setMessage('El servidor confirmó el cambio de vinculación o acceso.'); await refresh(); }, onError: () => setMessage('') });
  const status = useMutation({ mutationFn: async () => {
    if (!statusFarm || !preview.data || !online) throw new Error('No se pudo comprobar el estado de la finca.');
    if (name.trim() !== statusFarm.name) throw new Error('Escribe exactamente el nombre de la finca para confirmar.');
    if (!statusTarget && preview.data.actividades_pendientes > 0) throw new Error('Resuelve o cancela las actividades pendientes antes de desactivar.');
    await farmManagement.status(statusFarm.id, statusTarget, reason, preview.data.revision);
  }, onSuccess: async () => { setMessage(statusTarget ? 'Finca reactivada y confirmada por el servidor.' : 'Finca desactivada. El historial se conserva.'); setStatusFarm(null); await refresh(); } });
  return <div className="geo-assigned">
    <section className="geo-access-intro"><div><span className="geo-eyebrow">Administración</span><h2>Personas y fincas, con el acceso correcto</h2><p>Vincula al productor y asigna la supervisión. Habilita al técnico en la finca para que el agrónomo pueda asignarle tareas. Su mapa solo mostrará los lotes de sus actividades vigentes.</p></div><Link to="/admin/cartografia/nuevo">Crear levantamiento</Link></section>
    {!online && <p className="geo-notice">Las asignaciones y el estado solo se modifican con conexión y confirmación del servidor.</p>}
    <div className="geo-management-actions"><Field label="Buscar finca"><Input aria-label="Buscar finca por nombre" value={search} onChange={e => setSearch(e.target.value)} /></Field><Field label="Estado"><Select aria-label="Filtrar fincas por estado" value={filter} onChange={e => setFilter(e.target.value)}><option value="activas">Activas y sin estado informado</option><option value="inactivas">Inactivas</option><option value="todas">Todas</option></Select></Field><Button variant="secondary" disabled={!online || farms.isFetching} onClick={() => void farms.refetch()}>Actualizar fincas</Button></div>
    {farms.error && <ErrorBox error={farms.error} />}{message && <p className="geo-notice" role="status">{message}</p>}
    <div className="geo-farm-grid">{farms.data?.filter(f => f.name.toLowerCase().includes(search.toLowerCase()) && (filter === 'todas' || filter === 'inactivas' ? filter === 'todas' || f.active === false : f.active !== false)).map(f => <article className="geo-farm-card" key={f.id}>
      <Badge tone={f.active === false ? 'neutral' : 'ok'}>{f.active == null ? 'Estado no informado' : f.active ? 'Activa' : 'Inactiva'}</Badge><h3>{f.name}</h3><p>{f.municipality} · {f.department}</p><p>Productor: {f.producer || 'No informado por el servidor'}</p>
      <div className="geo-management-actions"><Button disabled={!online} variant="secondary" onClick={() => { setFarm(f); setUserId(''); setReason(''); mutation.reset(); }}>Personas y accesos</Button><Button disabled={!online || f.active == null} variant={f.active === false ? 'secondary' : 'dangerSoft'} onClick={() => { setStatusFarm(f); setStatusTarget(f.active === false); setReason(''); setName(''); status.reset(); }}>{f.active === false ? 'Reactivar finca' : 'Desactivar finca'}</Button><Link to={`/admin/mapas?predio=${f.id}`}>Ver mapa</Link></div>
      {f.active == null && <p className="geo-notice">El esquema actual no informa el estado de la finca. La activación y desactivación requieren una definición aprobada.</p>}
    </article>)}</div>
    {!farms.isPending && !farms.error && !farms.data?.length && <p>No hay fincas disponibles.</p>}
    <Modal open={!!farm} onClose={() => !mutation.isPending && setFarm(null)} title={`Personas y accesos · ${farm?.name ?? ''}`} subtitle="El servidor valida el rol, la vigencia y el alcance. No se otorgan permisos solo en el navegador.">
      <div className="geo-form-stack"><Field label="Relación con la finca"><Select aria-label="Tipo de vinculación" value={role} onChange={e => { setRole(e.target.value as typeof role); setUserId(''); mutation.reset(); }}><option value="TECNICO">Técnico (habilitar planificación)</option><option value="AGRONOMO_SUPERVISOR">Agrónomo supervisor</option><option value="PRODUCTOR">Productor de la finca</option></Select></Field>
      {users.error && <ErrorBox error={users.error} />}<Field label="Persona"><Select aria-label="Persona a vincular" value={userId} onChange={e => { setUserId(e.target.value); mutation.reset(); }}><option value="">Seleccionar persona</option>{users.data?.map(u => <option value={u.usua_id} key={u.usua_id}>{u.nombre_completo}</option>)}</Select></Field>
      {role === 'PRODUCTOR' ? <><p>Vincular al productor actualiza la relación de propiedad. Retirar un acceso adicional no elimina la propiedad; el backend debe tratar ambas relaciones por separado.</p><Field label="Motivo de vinculación"><Textarea aria-label="Motivo de vinculación" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} /></Field><Button disabled={!userId || mutation.isPending || farm?.active === false || reason.trim().length < 10} onClick={() => { if (window.confirm(`¿Vincular a esta persona como productor de ${farm?.name}?`)) mutation.mutate('producer'); }}>Vincular productor</Button></> : <><Field label="Desde"><Input type="date" aria-label="Inicio del acceso" value={from} onChange={e => setFrom(e.target.value)} /></Field><Field label="Hasta (opcional, día exclusivo)"><Input type="date" aria-label="Fin del acceso" value={until} min={from} onChange={e => setUntil(e.target.value)} /></Field><Button disabled={!userId || mutation.isPending || farm?.active === false} onClick={() => mutation.mutate('assign')}>Asignar supervisión</Button></>}
      {userId && <section><h3>Asignaciones registradas de esta persona</h3>{assignments.isPending && <p>Consultando…</p>}{assignments.error && <ErrorBox error={backendMessage(assignments.error)} />}{assignments.data?.filter(a => String(a.pred_id) === farm?.id).map(a => <div className="geo-assignment-row" key={a.usup_id}><p>Desde {a.desde} · hasta {a.hasta ?? 'sin fecha final'}</p>{(!a.hasta || a.hasta > todayIso()) && <Button variant="dangerSoft" disabled={mutation.isPending} onClick={() => { if (window.confirm('¿Cerrar esta asignación? Se conserva su historial.')) mutation.mutate(a.usup_id); }}>Retirar asignación</Button>}</div>)}</section>}
      <p>Los lotes y tareas del técnico se asignan desde Planeación en la cuenta del agrónomo. Dar acceso general al predio no sustituye esa asignación.</p>
      {mutation.error && <ErrorBox error={backendMessage(mutation.error)} />}{message && <p role="status">{message}</p>}</div>
    </Modal>
    <Modal open={!!statusFarm} onClose={() => !status.isPending && setStatusFarm(null)} title={statusTarget ? 'Reactivar finca' : 'Desactivar finca'} subtitle="Se conserva el historial. No se elimina físicamente la finca.">
      {preview.isPending && <p>Comprobando actividades pendientes y versión actual…</p>}{preview.error && <ErrorBox error={backendMessage(preview.error)} />}
      {preview.data && <div className="geo-form-stack"><p>{preview.data.actividades_pendientes} actividades pendientes. {statusTarget ? 'La finca volverá a estar disponible para sus usuarios autorizados.' : 'La finca dejará de admitir nuevas operaciones. Los registros offline pendientes deberán revisarse al sincronizar, sin perderlos.'}</p><Field label="Motivo"><Textarea aria-label="Motivo del cambio de estado" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} /></Field><Field label={`Escribe ${statusFarm?.name} para confirmar`}><Input aria-label="Nombre de finca para confirmar" value={name} onChange={e => setName(e.target.value)} /></Field><Button variant={statusTarget ? 'primary' : 'danger'} disabled={status.isPending || !online || name.trim() !== statusFarm?.name || reason.trim().length < 10 || (!statusTarget && preview.data.actividades_pendientes > 0)} onClick={() => status.mutate()}>{status.isPending ? 'Confirmando…' : statusTarget ? 'Confirmar reactivación' : 'Confirmar desactivación'}</Button></div>}
      {status.error && <ErrorBox error={backendMessage(status.error)} />}
    </Modal>
  </div>;
}

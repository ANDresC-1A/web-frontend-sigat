import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Card, ErrorBox, Field, Input, Select, Textarea } from '@/core/ui';
import { usePageMeta } from '@/app/pageMeta';
import { useAuth } from '@/app/auth';
import { services } from '@/data/services';
import { http } from '@/data/http/client';
import { todayIso } from '@/core/utils/format';
import { useOnline } from '@/features/geography/connectivity';

export interface AssignableLot { lote_id: number; lote_codigo: string | null; lote_descripcion: string; pred_id: number; pred_nombre: string }
export default function TechnicalAssignments() {
  const { user } = useAuth(); const online = useOnline(); const nav = useNavigate();
  const [originId, setOriginId] = useState(''); const [technician, setTechnician] = useState(''); const [ids, setIds] = useState<string[]>([]);
  const [activity, setActivity] = useState('Inspección de lotes y trampas'); const [from, setFrom] = useState(todayIso()); const [to, setTo] = useState(''); const [notes, setNotes] = useState('');
  usePageMeta('Asignar lotes al técnico', 'Desde una planificación aprobada por el productor');
  const plans = useQuery({ queryKey: ['plannings', user?.id], queryFn: () => services.planning.list(), enabled: online, retry: false });
  const technicians = useQuery({ queryKey: ['recipients', 'tecnico', user?.id], queryFn: () => services.planning.recipients('tecnico'), enabled: online, retry: false });
  const lots = useQuery({ queryKey: ['assignable-lots', user?.id, technician], queryFn: () => http.get<AssignableLot[]>('/planificaciones/lotes-asignables', { destinatario: Number(technician) }), enabled: !!technician && online, retry: false });
  const roots = plans.data?.filter(p => p.kind === 'productor' && p.status === 'Aceptada') ?? []; const origin = roots.find(p => p.id === originId);
  const available = lots.data?.filter(l => origin?.lotIds.includes(String(l.lote_id))) ?? [];
  const create = useMutation({ mutationFn: async () => {
    if (!online || !origin || !technician || !ids.length) throw new Error('Selecciona plan aprobado, técnico y lotes.');
    if (from < origin.date || (to && to < from) || (origin.dateEnd && (to || from) > origin.dateEnd)) throw new Error('Las fechas deben estar dentro del período aprobado.');
    if (ids.some(id => !available.some(l => String(l.lote_id) === id))) throw new Error('Algún lote no pertenece al plan o al alcance del técnico.');
    return services.planning.create({ kind: 'tecnico', recipientId: technician, originId, activity, date: from, dateEnd: to || undefined, lotIds: ids, observations: notes });
  }, onSuccess: () => nav('/agronomo/planeacion') });
  return <Card><div className="geo-form-stack"><h2 className="text-lg font-bold">Asignar únicamente los lotes autorizados</h2><p>La asignación crea una actividad para el técnico. No le concede acceso a todas las fincas ni a otros lotes del predio.</p>
    <Field label="Planificación aprobada"><Select aria-label="Planificación aprobada de origen" value={originId} onChange={e => { setOriginId(e.target.value); setIds([]); const p = roots.find(v => v.id === e.target.value); if (p) { setFrom(p.date); setTo(p.dateEnd || ''); } }}><option value="">Seleccionar plan aprobado</option>{roots.map(p => <option key={p.id} value={p.id}>{p.activity} · {p.recipientName} · {p.date}</option>)}</Select></Field>
    <Field label="Técnico"><Select aria-label="Técnico destinatario" value={technician} onChange={e => { setTechnician(e.target.value); setIds([]); }}><option value="">Seleccionar técnico</option>{technicians.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
    <Field label="Actividad"><Input aria-label="Actividad del técnico" value={activity} minLength={3} maxLength={200} onChange={e => setActivity(e.target.value)} /></Field>
    <div className="geo-management-actions"><Field label="Desde"><Input type="date" aria-label="Inicio de la actividad" min={origin?.date} max={origin?.dateEnd} value={from} onChange={e => setFrom(e.target.value)} /></Field><Field label="Hasta"><Input type="date" aria-label="Fin de la actividad" min={from} max={origin?.dateEnd} value={to} onChange={e => setTo(e.target.value)} /></Field></div>
    <fieldset><legend>Lotes del plan accesibles al técnico</legend>{available.map(l => <label className="geo-layer-choice" key={l.lote_id}><input type="checkbox" checked={ids.includes(String(l.lote_id))} onChange={e => setIds(v => e.target.checked ? [...v, String(l.lote_id)] : v.filter(id => id !== String(l.lote_id)))} />{l.pred_nombre} · {l.lote_codigo} · {l.lote_descripcion}</label>)}{!available.length && <p>Selecciona un plan y un técnico. Solo aparecerán los lotes que el servidor permita asignar.</p>}</fieldset>
    <Field label="Observaciones"><Textarea value={notes} maxLength={2000} onChange={e => setNotes(e.target.value)} /></Field>
    {[plans.error, technicians.error, lots.error, create.error].filter(Boolean).map((e, i) => <ErrorBox error={e} key={i} />)}
    <div className="geo-management-actions"><Button disabled={!online || create.isPending || !origin || !technician || !ids.length || activity.trim().length < 3} onClick={() => create.mutate()}>Confirmar asignación</Button><Button variant="secondary" onClick={() => nav('/agronomo/planeacion')}>Volver</Button></div>
  </div></Card>;
}

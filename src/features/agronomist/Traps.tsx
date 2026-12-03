import { LotTrapMap } from '@/features/geography/LotTrapMap';
import { http } from '@/data/http/client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Button, Card, DataTable, ErrorBox, Field, Input, Modal, Select, StateBadge, Tabs, useToast } from '@/core/ui';
import { services } from '@/data/services';
import { usePageMeta } from '@/app/pageMeta';
import { useLot, useTraps } from '@/data/hooks';
import { WithActiveLot } from '@/app/activeLot';
import { fNumericTime, plural } from '@/core/utils/format';
import { Q } from '@/features/shared/Query';
import type { Trap, TrapInput } from '@/data/models/types';
import { errorCodigoTrampa, tipoPorNumero } from '@/core/utils/validaciones';

export default function Traps() {
  return <WithActiveLot>{id => <TrapsView lotId={id} />}</WithActiveLot>;
}

function TrapsView({ lotId }: { lotId: string }) {
  const lot = useLot(lotId); const traps = useTraps(lotId); const toast = useToast(); const qc = useQueryClient();
  const [view, setView] = useState<'lista' | 'mapa'>('lista'); const [q, setQ] = useState(''); const [detail, setDetail] = useState<Trap | null>(null); const [form, setForm] = useState<{ edit?: Trap } | null>(null);
  usePageMeta('Trampas', `Trampas del ${lot.data?.name ?? ''}`);
  return (
    <Q q={traps}>{ts => {
      const rows = ts.filter(t => t.code.toLowerCase().includes(q.toLowerCase()));
      return (
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative w-64"><Search size={14} className="absolute left-3 top-3 text-ink-3" /><Input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar" className="pl-9" aria-label="Buscar trampa" /></div>
            <Tabs variant="pill" value={view} onChange={setView} items={[{ value: 'lista', label: 'Lista' }, { value: 'mapa', label: 'Mapa' }]} />
            <Button className="ml-auto" onClick={() => setForm({})}>Agregar trampa</Button>
          </div>
          {view === 'lista' ? (
            <DataTable rows={rows} rowKey={t => t.code} noun="registros" footnote={`${plural(ts.length, 'trampa', 'trampas')} · todas pertenecen al ${lot.data?.name}`}
              columns={[
                { header: 'Código ICA', cell: t => <b>{t.code}</b> }, { header: 'Estado', cell: t => <StateBadge s={t.status} /> },
                { header: 'Última lectura', cell: t => t.observedAt ? plural(t.lastReadingCaptures, 'captura', 'capturas') : 'Sin lectura disponible' }, { header: 'Fecha de observación', cell: t => t.observedAt ? fNumericTime(t.observedAt).replace(/(\d{4}) /, '$1 · ') : 'Sin lectura disponible' },
                { header: 'Configuración', cell: t => <StateBadge s={t.config} /> },
                { header: 'Acciones', cell: t => <span className="flex gap-3 text-[12px] font-semibold text-brand"><button onClick={() => setDetail(t)}>Ver</button><button onClick={() => setForm({ edit: t })}>Editar</button></span> },
              ]} />
          ) : (
            <LotTrapMap farmId={lot.data?.farmId ?? ''} lotId={lotId}/>
          )}
          <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.code} subtitle="Datos de la trampa">
            {detail && <dl className="space-y-2 text-[13px]">{[['Estado', detail.status], ['Última lectura', plural(detail.lastReadingCaptures, 'captura', 'capturas')], ['Observada', detail.observedAt ? fNumericTime(detail.observedAt) : 'Sin lectura disponible'], ['Configuración', detail.config], ['Atrayente', detail.attractant ?? 'Sin definir'], ['Tipo', detail.type ?? '—']].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-ink-2">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>}
          </Modal>
          {form && <TrapForm lotId={lotId} edit={form.edit} onClose={() => setForm(null)} onDone={msg => { setForm(null); qc.invalidateQueries(); toast(msg); }} />}
        </Card>
      );
    }}</Q>
  );
}

function TrapForm({ lotId, edit, onClose, onDone }: { lotId: string; edit?: Trap; onClose: () => void; onDone: (m: string) => void }) {
  const attr = useQuery({ queryKey: ['catalogItems', 'atrayentes'], queryFn: () => services.program.catalogItems('atrayente') });
  const choices=useQuery({queryKey:['trap-options',lotId],queryFn:()=>http.get<{tecnicos:{id:number;label:string}[]}>(`/lotes/${lotId}/opciones-trampa`)});
  const vigilance=useQuery({queryKey:['vigilance-options'],queryFn:()=>http.get<{id:number;descripcion:string}[]>('/catalogos/vigilancia')});
  const [f, setF] = useState<TrapInput>({ code: edit?.code ?? '', type: edit?.type ?? 'Jackson', lotId, status: edit?.status ?? 'Activa', attractant: edit?.attractant ?? '', config: edit?.config ?? 'Correcta', longitude:edit?.longitude,latitude:edit?.latitude,installedAt:new Date().toISOString().slice(0,10) }); const [err, setErr] = useState('');
  const avisoCodigo = !edit && f.code.trim().length >= 9 ? errorCodigoTrampa(f.code, f.type) : null;
  const m = useMutation({
    mutationFn: () => edit ? services.lots.updateTrap(edit.code, { status: f.status, attractant: f.attractant, config: f.config, technicianId:f.technicianId }) : services.lots.createTrap(f),
    onSuccess: () => onDone(edit ? 'Trampa actualizada.' : 'Trampa creada.'),
  });
  return (
    <Modal open onClose={onClose} title={edit ? `Editar ${edit.code}` : 'Agregar trampa'} subtitle="Registro de trampas">
      <div className="space-y-3">
        <Field label="Código ICA" hint="Divipola (5 dígitos) - ruta - número, como está impreso en la trampa" error={avisoCodigo ?? undefined}>
          <Input value={f.code} disabled={!!edit} placeholder="54518-602-017" onChange={e => { const code = e.target.value; setErr(''); setF({ ...f, code, type: /[0-9]$/.test(code) ? tipoPorNumero(code) : f.type }); }} />
        </Field>
        <Field label="Tipo de trampa" hint="RN-005: Jackson lleva número impar y McPhail número par.">
          <Select value={f.type} disabled={!!edit} onChange={e => { setErr(''); setF({ ...f, type: e.target.value as TrapInput['type'] }); }}><option>Jackson</option><option>McPhail</option></Select>
        </Field>
        <Field label="Estado"><Select value={f.status} onChange={e => setF({ ...f, status: e.target.value as TrapInput['status'] })}><option>Activa</option><option>Inactiva</option><option>En mantenimiento</option></Select></Field>
        <Field label="Atrayente"><Select value={f.attractant} onChange={e => setF({ ...f, attractant: e.target.value })}>{!f.attractant && <option value="">Selecciona un atrayente</option>}{[...new Set([...(attr.data ?? []).filter(a=>a.activo).map(a=>a.descripcion), ...(f.attractant ? [f.attractant] : [])])].map(a => <option key={a}>{a}</option>)}</Select></Field>
        <Field label="Técnico responsable"><Select value={f.technicianId ?? ''} onChange={e=>setF({...f,technicianId:Number(e.target.value)})}><option value="">Seleccionar</option>{choices.data?.tecnicos.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
        {!edit && <><Field label="Vigilancia"><Select value={f.vigilanceId ?? ''} onChange={e=>setF({...f,vigilanceId:Number(e.target.value)})}><option value="">Seleccionar</option>{vigilance.data?.map(t=><option key={t.id} value={t.id}>{t.descripcion}</option>)}</Select></Field>
          <Field label="Fecha de instalación"><Input type="date" value={f.installedAt ?? ''} onChange={e=>setF({...f,installedAt:e.target.value})}/></Field>
          <Field label="Longitud"><Input type="number" step="0.00001" value={f.longitude ?? ''} onChange={e=>setF({...f,longitude:e.target.value===''?undefined:Number(e.target.value)})}/></Field>
          <Field label="Latitud"><Input type="number" step="0.00001" value={f.latitude ?? ''} onChange={e=>setF({...f,latitude:e.target.value===''?undefined:Number(e.target.value)})}/></Field></>}
        {(choices.error || vigilance.error) && <ErrorBox error={choices.error ?? vigilance.error}/>}

        {(err || m.error) && <ErrorBox error={err ? new Error(err) : m.error} />}
        <Button block disabled={m.isPending} onClick={() => {
          if (!edit) { const e = errorCodigoTrampa(f.code, f.type); if (e) return setErr(e); }
          if(!f.technicianId) return setErr('Selecciona el técnico responsable.');
          if(!edit && (!f.vigilanceId || f.longitude==null || f.latitude==null)) return setErr('Completa la vigilancia y las coordenadas.');
          if (!f.attractant) return setErr('Selecciona el atrayente.');
          setErr(''); m.mutate();
        }}>{edit ? 'Guardar cambios' : 'Crear trampa'}</Button>
        <Button block variant="secondary" onClick={onClose}>Cancelar</Button>
      </div>
    </Modal>
  );
}

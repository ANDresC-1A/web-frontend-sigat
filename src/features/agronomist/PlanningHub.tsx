import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck, ClipboardList, Search } from 'lucide-react';
import { Button, Card, DataTable, Field, FilterSelect, Input, StateBadge } from '@/core/ui';
import { usePageMeta } from '@/app/pageMeta';
import { usePlannings } from '@/data/hooks';
import { fNumeric } from '@/core/utils/format';
import { Q } from '@/features/shared/Query';
import { filterPlannings } from './planningFilters';

export default function PlanningHub() {
  const q = usePlannings(); const nav = useNavigate();
  const [tipo, setTipo] = useState('todos'); const [estado, setEstado] = useState('todos'); const [search, setSearch] = useState('');
  const [recipient, setRecipient] = useState('todos'); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const recipients = [...new Map((q.data ?? []).map(p => [p.recipientId, { value: p.recipientId, label: `${p.recipientName} (${p.recipientRole})` }])).values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
  usePageMeta('Planeación', 'Planeaciones para productores y asignaciones a técnicos');
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex items-center gap-4"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand"><ClipboardList size={20} /></span>
          <div className="flex-1"><div className="text-[14px] font-semibold">Nueva planeación</div><p className="text-[11px] text-ink-2">Crea una planeación para el productor con fecha e instrucciones.</p></div><Button onClick={() => nav('/agronomo/planeacion/nueva')}>Nueva planeación</Button></Card>
        <Card className="flex items-center gap-4"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand"><CalendarCheck size={20} /></span>
          <div className="flex-1"><div className="text-[14px] font-semibold">Asignar planeación</div><p className="text-[11px] text-ink-2">Asigna lotes a un técnico durante un período.</p></div><Button onClick={() => nav('/agronomo/planeacion/asignar')}>Asignar planeación</Button></Card>
      </div>
      <div>
        <h2 className="mb-2 text-[14px] font-semibold">Mis planeaciones</h2>
        <Card>
          <div className="mb-4 grid items-end gap-3 md:grid-cols-3">
            <FilterSelect label="Tipo" value={tipo} onChange={setTipo} options={[{ value: 'todos', label: 'Todos los tipos' }, { value: 'productor', label: 'Planeación para productor' }, { value: 'tecnico', label: 'Asignación a técnico' }]} />
            <Field label="Desde"><Input aria-label="Planeaciones desde" type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
            <Field label="Hasta"><Input aria-label="Planeaciones hasta" type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
            <FilterSelect label="Estado" value={estado} onChange={setEstado} options={[{ value: 'todos', label: 'Todos' }, ...['Pendiente', 'Aceptada', 'Rechazada', 'Completada'].map(x => ({ value: x, label: x }))]} />
            <FilterSelect label="Usuario destinatario" value={recipient} onChange={setRecipient} options={[{ value: 'todos', label: 'Todos' }, ...recipients]} />
            <Field label="Buscar usuario"><div className="relative"><Search size={14} className="absolute left-3 top-3 text-ink-3" /><Input className="pl-9" placeholder="Escribe el nombre del usuario" value={search} onChange={e => setSearch(e.target.value)} /></div></Field>
          </div>
          {from && to && from > to && <p role="alert" className="mb-3 text-warn-strong">La fecha inicial debe ser anterior o igual a la final.</p>}
          <p className="mb-3 text-[12px] text-ink-2">Se incluyen las planeaciones que coinciden con cualquier día del rango seleccionado.</p>
          <Button variant="secondary" className="mb-4" onClick={() => { setTipo('todos'); setEstado('todos'); setRecipient('todos'); setFrom(''); setTo(''); setSearch(''); }}>Limpiar filtros</Button>
          <Q q={q}>{ps => (
            <DataTable noun="registros" rowKey={p => p.id} onRowClick={p => nav(`/agronomo/planeacion/${p.id}`)}
              rows={filterPlannings(ps, { kind: tipo, status: estado, recipient, from, to, search })}
              columns={[
                { header: 'Tipo', cell: p => <b>{p.kind === 'productor' ? 'Planeación para productor' : 'Asignación a técnico'}</b> },
                { header: 'Fecha', cell: p => <span className="inline-flex items-center gap-2"><CalendarCheck size={13} className="text-brand" /><b>{fNumeric(p.date).replace(/\//g, '/')}</b></span> },
                { header: 'Usuario', cell: p => `${p.recipientName} (${p.recipientRole})` }, { header: 'Estado', cell: p => <StateBadge s={p.status} /> },
                { header: '', cell: () => <span className="text-[12px] font-semibold text-brand">Ver detalle ›</span> },
              ]} />
          )}</Q>
        </Card>
      </div>
    </div>
  );
}

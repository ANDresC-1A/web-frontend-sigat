import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { setActiveLotId } from '@/app/activeLot';
import { Badge, Button, ErrorBox, Field, Input, Select, Tabs } from '@/core/ui';
import { addDaysIso, fDateTime } from '@/core/utils/format';
import { loadCoverage } from '@/data/coverageRepository';
import type { Farm } from '@/data/models/types';
import { GeographicMap } from './GeographicMap';
import { colombiaDay, COVERAGE_COLORS, coverageCollection, summarizeCoverage } from './coverage';
import type { Collection } from './types';

const coverageLabel = { completo: 'Completo', parcial: 'Parcial', sin_visitar: 'Sin lecturas' };
export default function CoverageMap({ farm, collection }: { farm: Farm; collection: Collection }) {
  const { user } = useAuth(); const nav = useNavigate();
  const [from, setFrom] = useState(() => addDaysIso(colombiaDay(new Date().toISOString()), -29));
  const [to, setTo] = useState(() => colombiaDay(new Date().toISOString()));
  const [technician, setTechnician] = useState('todos'); const [lotId, setLotId] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [background, setBackground] = useState<'local' | 'online'>('local');
  const [layer, setLayer] = useState<'cobertura' | 'capturas'>('cobertura'); const [notice, setNotice] = useState('');
  const query = useQuery({ queryKey: ['coverage', user?.id, farm.id], queryFn: () => loadCoverage(farm.id), retry: false });
  const summaries = useMemo(() => summarizeCoverage(query.data?.lots ?? [], query.data?.traps ?? [], query.data?.readings ?? [], { from, to, technician }), [query.data, from, to, technician]);
  const map = useMemo(() => coverageCollection(collection, summaries, layer), [collection, summaries, layer]);
  const technicians = [...new Set(query.data?.readings.map(r => r.userName).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b, 'es'));
  const summary = summaries.find(s => s.lot.id === lotId);
  const selectedFeature = collection.features.find(f => f.id === selected);
  const selectedTrap = selectedFeature?.properties.kind === 'trampa' ? summary?.traps.find(t => t.serverId === selectedFeature.properties.serverId) : undefined;
  const selectedReading = selectedTrap && summary?.byTrap.get(selectedTrap.code);
  const invalid = !from || !to || from > to;
  const chooseLot = (id: string) => { setLotId(id); setActiveLotId(id); setSelected(collection.features.find(f => f.properties.kind === 'lote' && String(f.properties.serverId) === id)?.id ?? null); };
  return <section className="space-y-4" aria-label="Cobertura de visitas">
    <div className="grid items-end gap-3 md:grid-cols-4">
      <Field label="Lecturas desde"><Input aria-label="Lecturas desde" type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
      <Field label="Lecturas hasta"><Input aria-label="Lecturas hasta" type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
      <Field label="Técnico que registró"><Select aria-label="Técnico que registró" value={technician} onChange={e => setTechnician(e.target.value)}><option value="todos">Todos</option>{technicians.map(t => <option key={t} value={t}>{t}</option>)}</Select></Field>
      <Button variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Actualizar lecturas</Button>
    </div>
    <p className="text-[12px] text-ink-2">Lecturas recibidas por SIGAT, según la fecha del trabajo en Colombia. El rango incluye ambos días. La cobertura compara trampas activas actuales; no representa un índice MTD ni reconstruye asignaciones históricas.</p>
    {invalid && <p role="alert">Indica un rango de fechas válido: la fecha inicial debe ser anterior o igual a la final.</p>}
    {query.isPending && <p role="status">Cargando lecturas y estados de revisión…</p>}
    {query.error && <ErrorBox error={query.error} />}
    {query.data && !query.error && !invalid && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{farm.name} · {summaries.length} lotes · {summaries.reduce((n, s) => n + s.total, 0)} trampas activas</h3><Tabs variant="pill" value={layer} onChange={setLayer} items={[{ value: 'cobertura', label: 'Cobertura' }, { value: 'capturas', label: 'Capturas registradas' }]} /></div>
      {layer === 'capturas' && <p className="text-[12px] text-ink-2">El tamaño de cada punto indica las capturas de su última lectura del rango. No asigna escenarios fitosanitarios.</p>}
      <div className="geo-editor-grid"><section className="geo-map-section">
        <GeographicMap thematic collection={map} selectedId={selected} drawing={null} editVertices={false} hidden={[]} background={background} gpsPoints={[]}
          onSelect={id => { setSelected(id); const f = collection.features.find(v => v.id === id); const lot = f?.properties.kind === 'lote' ? String(f.properties.serverId) : f?.properties.lotId?.replace(/^lote:/, ''); if (lot) { setLotId(lot); setActiveLotId(lot); } else setLotId(''); }}
          onCreate={() => {}} onGeometry={() => {}} onError={setNotice} onCoordinate={() => {}} />
        <div className="geo-map-top"><Badge>Cobertura de lecturas</Badge><select aria-label="Fondo de cobertura" value={background} onChange={e => setBackground(e.target.value as typeof background)}><option value="local">Fondo local</option><option value="online">Mapa convencional</option></select></div>
      </section><aside className="geo-access-details">
        <Field label="Lote a consultar"><Select aria-label="Lote a consultar" value={lotId} onChange={e => chooseLot(e.target.value)}><option value="">Seleccionar lote</option>{summaries.map(s => <option key={s.lot.id} value={s.lot.id}>{s.lot.name}</option>)}</Select></Field>
        {summary && <Field label="Trampa a consultar"><Select aria-label="Trampa a consultar" value={selectedTrap?.code ?? ''} onChange={e => { const trap = summary.traps.find(t => t.code === e.target.value); setSelected(collection.features.find(f => f.properties.kind === 'trampa' && f.properties.serverId === trap?.serverId)?.id ?? null); }}><option value="">Seleccionar trampa</option>{summary.traps.map(t => <option key={t.code} value={t.code}>{t.code}</option>)}</Select></Field>}
        {summary && <div><h3>{summary.lot.name}</h3><Badge tone={summary.read ? 'ok' : 'neutral'}>{coverageLabel[summary.coverage]}</Badge>
          <dl className="mt-3 space-y-2 text-[12px]">{[
            ['Trampas con lectura', `${summary.read} de ${summary.total}`], ['Última lectura', fDateTime(summary.latest?.observedAt)],
            ['Registrada por', summary.latest?.userName ?? '—'], ['Lecturas sin verificar', String(summary.unverified)], ['Trampas que requieren revisión', String(summary.needsReview)],
          ].map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
          {!summary.total && <p>Este lote no tiene trampas activas. No se considera completo.</p>}
          {selectedTrap && <div className="mt-3 rounded-lg border border-line p-3"><h4 className="font-semibold">{selectedTrap.code}</h4><p>{selectedReading ? `Última lectura: ${fDateTime(selectedReading.observedAt)}` : 'Sin lectura en el rango seleccionado.'}</p>{selectedReading && <><p>Capturas: {selectedReading.captures ?? 'Sin dato'}</p><p>Revisión: {selectedReading.state}</p></>}{selectedReading?.warning && <p>{selectedReading.warning}</p>}{selectedTrap.config === 'Revisar' && <p>Revisar la ubicación de esta trampa.</p>}</div>}
          <Button block className="mt-4" onClick={() => { setActiveLotId(summary.lot.id); nav('/agronomo/trampas'); }}>Ver trampas del lote</Button>
          <Button block variant="secondary" className="mt-2" onClick={() => { setActiveLotId(summary.lot.id); nav('/agronomo/lote'); }}>Ver lote</Button>
        </div>}
        <h3>Leyenda del rango seleccionado</h3>
        {Object.entries(coverageLabel).map(([key, label]) => <p key={key} className="flex items-center gap-2"><span style={{ background: COVERAGE_COLORS[key as keyof typeof COVERAGE_COLORS], border: '1px solid #708578', width: 16, height: 12 }} />{label} · {summaries.filter(s => s.coverage === key).length}</p>)}
        <p>● Verde: trampa con lectura · Blanco: sin lectura</p><p>● Ámbar: ubicación o lectura con advertencia</p>
        <p>Los filtros por técnico cuentan únicamente las lecturas registradas por ese nombre, sin ocultar los lotes sin lecturas.</p>
      </aside></div>
      {notice && <p className="geo-notice">{notice}</p>}
      {!summaries.some(s => s.read) && <p role="status">No hay lecturas vigentes para las trampas activas en este rango y con este filtro.</p>}
      <p className="text-[11px] text-ink-2">Consultado el {fDateTime(query.data.receivedAt)}. Se excluyen las lecturas rechazadas. Una trampa se cuenta una sola vez aunque tenga varias lecturas; las pendientes de verificación se indican por separado.</p>
    </>}
  </section>;
}

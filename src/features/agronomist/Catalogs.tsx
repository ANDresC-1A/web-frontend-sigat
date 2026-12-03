import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Modal, Notice, StateBadge } from '@/core/ui';
import { useState } from 'react';
import { usePageMeta } from '@/app/pageMeta';
import { services } from '@/data/services';
import { Q } from '@/features/shared/Query';
import type { CatalogCard } from '@/data/models/types';

export default function Catalogs() {
  usePageMeta('Catálogos', 'Valores de referencia del sistema');
  const q = useQuery({ queryKey: ['catalogs'], queryFn: () => services.program.catalogs() }); const nav = useNavigate(); const [open, setOpen] = useState<CatalogCard | null>(null);
  return (
    <Q q={q}>{cs => (
      <>
        <div className="grid gap-4 md:grid-cols-2">
          {cs.map(c => (
            <Card key={c.id}>
              <div className="flex items-start justify-between"><h3 className="text-[14px] font-semibold">{c.title}</h3><StateBadge s={c.mode} /></div>
              <div className="mt-1 text-[11px] text-ink-2">{c.summary}</div><div className="text-[11px] text-ink-2">{c.detail}</div>
              <button className="mt-5 text-[12px] font-semibold text-brand" onClick={() => c.id === 'escenarios' ? nav('/agronomo/programa') : setOpen(c)}>{c.action}</button>
            </Card>
          ))}
        </div>
        {open && <CatalogModal card={open} onClose={() => setOpen(null)} />}
      </>
    )}</Q>
  );
}

function CatalogModal({ card, onClose }: { card: CatalogCard; onClose: () => void }) {
  const editable = card.mode === 'Editable';
  const items = useQuery({ queryKey: ['catalogItems', card.id], queryFn: () => services.program.catalogItems(card.id) });
  return (
    <Modal open onClose={onClose} title={card.title} subtitle={card.summary}>
      <div className="mb-3"><Badge tone={editable ? 'warn' : 'neutral'}>{editable ? 'Edición pendiente' : card.mode}</Badge></div>
      {editable && <Notice tone="info" title="Edición aún no disponible">Puedes consultar este catálogo. El servidor todavía no guarda sus cambios; la edición se habilitará cuando ese servicio esté listo.</Notice>}
      {items.isPending && <p role="status">Cargando valores…</p>}
      {items.error && <p role="alert">No se pudieron cargar los valores. Intenta abrir el catálogo de nuevo.</p>}
      <ul className="space-y-2">{items.data?.map((v, i) => (
        <li key={v.id ?? `nuevo-${i}`} className="flex items-center gap-2">
          <span className="flex-1 rounded-lg bg-surface px-3 py-2 text-[13px]">{v.descripcion}{!v.activo ? ' · Inactivo' : ''}</span>
        </li>))}</ul>
      <div className="mt-4 space-y-2">
        <Button block variant="secondary" onClick={onClose}>Cerrar</Button>
      </div>
    </Modal>
  );
}

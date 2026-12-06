import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/app/auth';
import { useOnline } from '@/features/geography/connectivity';
import { listOperations, syncQueue } from '@/data/syncQueue';
import { syncFarmPublication } from '@/data/farmPublicationSync';

/** Sincroniza las operaciones pendientes al recuperar la conexión y muestra cuántas faltan. */
export function SyncQueue() {
  const { user } = useAuth();
  const online = useOnline();
  const qc = useQueryClient();
  const ownerId = user?.id;
  const [pending, setPending] = useState(0);
  const [message, setMessage] = useState<string>();
  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    const refresh = () => {
      void listOperations(ownerId)
        .then((rows) => { if (!cancelled) setPending(rows.filter((r) => r.state === 'pendiente' || r.state === 'conflicto').length); })
        .catch(() => undefined);
    };
    const sync = async () => {
      if (!navigator.onLine) { refresh(); return; }
      try {
        const summary = await syncQueue(ownerId, { 'publicacion-finca': syncFarmPublication });
        if (cancelled) return;
        setMessage(summary.mensaje);
        refresh();
        if (summary.enviadas) await qc.invalidateQueries({ queryKey: ['farms'] });
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : String(error));
      }
    };
    refresh();
    void sync();
    const onOnline = () => void sync();
    window.addEventListener('online', onOnline);
    return () => { cancelled = true; window.removeEventListener('online', onOnline); };
  }, [ownerId, online, qc]);
  if (!user || !pending) return null;
  return (
    <span role="status" title={message} className="shrink-0 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[10px] font-medium text-amber-800">
      {pending} pendiente(s) de sincronizar
    </span>
  );
}

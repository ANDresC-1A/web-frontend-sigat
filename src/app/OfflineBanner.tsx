import { CONNECTION_RETRY_EVENT } from '@/data/http/client';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from './auth';
import { useOnline } from '@/features/geography/connectivity';
export function OfflineBanner() {
  const { user, offline } = useAuth(); const online = useOnline(); const [prepared, setPrepared] = useState(false);
  useEffect(() => {
    const ready = () => setPrepared(true); window.addEventListener('sigat:offline-shell-ready', ready);
    if ('serviceWorker' in navigator) void navigator.serviceWorker.getRegistration().then(r => setPrepared(!!r?.active));
    return () => window.removeEventListener('sigat:offline-shell-ready', ready);
  }, []);
  if (!user) return null;
  const path = user.role === 'ADMIN' ? '/admin/mapas' : user.role === 'PRODUCTOR' ? '/productor/mapa' : '/agronomo/mapa';
  return <div className={`geo-offline-banner ${!online || offline ? 'is-offline' : ''}`} role="status">
    {!online || offline ? 'Sin conexión con SIGAT · consulta las fincas descargadas; los cambios de permisos y estado requieren conexión.' : prepared ? 'Aplicación preparada para abrir sin internet. Descarga las fincas que vas a consultar.' : 'La apertura sin internet se prepara con la versión instalada de la web; descarga también los datos de cada finca.'}
    <Link to={path}>Mis mapas y descargas</Link>{(!online || offline) && <button type="button" onClick={()=>window.dispatchEvent(new Event(CONNECTION_RETRY_EVENT))}>Reintentar conexión</button>}
  </div>;
}

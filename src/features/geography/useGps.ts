import { useCallback, useEffect, useRef, useState } from 'react';
import distance from '@turf/distance';
import { LIMITS } from './geometry';
import type { GpsPoint } from './types';

export function assessPosition(point: GpsPoint, last: GpsPoint | undefined, maxAccuracy: number, minDistance: number): string | undefined {
  if (![point.longitude, point.latitude, point.accuracy, point.timestamp].every(Number.isFinite) || Math.abs(point.longitude) > 180 || Math.abs(point.latitude) > 90 || point.accuracy < 0) return 'Posición inválida';
  if (point.accuracy > maxAccuracy) return 'Precisión insuficiente';
  if (!last || last.segment !== point.segment) return;
  const seconds = (point.timestamp - last.timestamp) / 1000;
  if (seconds <= 0) return 'Marca temporal repetida o anterior';
  const metres = distance([last.longitude, last.latitude], [point.longitude, point.latitude], { units: 'meters' });
  if (metres / seconds > 5) return 'Salto de posición o velocidad anómala';
  if (metres < minDistance) return 'Distancia insuficiente';
}
export function useGps(points: GpsPoint[], onPoints: (points: GpsPoint[]) => void, onError: (message: string) => void) {
  const [state, setState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [maxAccuracy, setMaxAccuracy] = useState(20);
  const [minDistance, setMinDistance] = useState(3);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const watch = useRef<number | null>(null);
  const segment = useRef(Math.max(0, ...points.map(p => p.segment)));
  const current = useRef({ points, onPoints, onError, maxAccuracy, minDistance }); current.current = { points, onPoints, onError, maxAccuracy, minDistance };
  const stopWatch = useCallback(() => {
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
  }, []);
  const pause = useCallback(() => { stopWatch(); setState('paused'); segment.current++; }, [stopWatch]);
  const start = useCallback(() => {
    if (!globalThis.isSecureContext || !navigator.geolocation) { current.current.onError('La ubicación requiere HTTPS o localhost y un navegador compatible.'); return; }
    stopWatch(); segment.current++; setState('recording');
    watch.current = navigator.geolocation.watchPosition(position => {
      const c = current.current;
      if (c.points.length >= LIMITS.vertices) { pause(); c.onError('Se alcanzó el límite de posiciones del recorrido. Finaliza o exporta el trabajo.'); return; }
      const last = c.points.findLast(p => p.accepted);
      if (last && position.timestamp - last.timestamp > 30_000) segment.current++;
      const p: GpsPoint = { longitude: position.coords.longitude, latitude: position.coords.latitude, accuracy: position.coords.accuracy, timestamp: position.timestamp, segment: segment.current, accepted: true };
      const reason = assessPosition(p, last, c.maxAccuracy, c.minDistance);
      if (reason) { p.accepted = false; p.reason = reason; }
      setAccuracy(p.accuracy);
      const next = [...c.points, p]; current.current.points = next; c.onPoints(next);
      if (reason && reason !== 'Distancia insuficiente') c.onError(reason + '. Revisa la calidad del GPS.');
    }, error => {
      pause(); current.current.onError(error.code === 1 ? 'No se concedió permiso de ubicación.' : 'Se perdió o no se pudo obtener la señal GPS. El recorrido está pausado.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 });
  }, [stopWatch, pause]);
  const finish = useCallback(() => { stopWatch(); setState('idle'); segment.current++; }, [stopWatch]);
  useEffect(() => {
    const hide = () => { if (document.hidden && watch.current != null) { pause(); current.current.onError('El recorrido se pausó al ocultar la página. Vuelve a reanudarlo en primer plano.'); } };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); stopWatch(); };
  }, [pause, stopWatch]);
  return { state, start, pause, finish, maxAccuracy, minDistance, setMaxAccuracy, setMinDistance, accuracy };
}

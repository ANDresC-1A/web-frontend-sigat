import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as LibreMap, type Marker, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url';
import { TerraDraw, TerraDrawPointMode, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import 'maplibre-gl/dist/maplibre-gl.css';
import { env } from '@/config/env';
import { bounds, changeVertex, featureFromGeometry, geometryError, vertexAt, vertexPaths } from './geometry';
import { COLORS, LABELS, type Collection, type Element, type GpsPoint, type Kind, type Shape } from './types';

maplibregl.setWorkerUrl(workerUrl);
const localStyle: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'fondo-local', type: 'background', paint: { 'background-color': '#e8efe9' } }] };
const colorExpression = ['match', ['get', 'kind'], ...Object.entries(COLORS).flat(), '#667b72'];
export interface MapActions { fit(): void; focus(element: Element): void; zoom(delta: number): void }
interface Props {
  thematic?: boolean;
  collection: Collection; selectedId: string | null; drawing: Kind | null; editVertices: boolean;
  hidden: Kind[]; background: 'online' | 'local' | 'offline'; offlineStyle?: StyleSpecification; gpsPoints: GpsPoint[];
  onSelect(id: string | null): void; onCreate(element: Element): void; onGeometry(id: string, geometry: Shape): void;
  onError(message: string): void; onCoordinate(value: string): void;
}

export const GeographicMap = forwardRef<MapActions, Props>(function GeographicMap(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const draw = useRef<TerraDraw | null>(null);
  const latest = useRef(props); latest.current = props;
  const [ready, setReady] = useState(0);
  const [failure, setFailure] = useState('');
  const markers = useRef<Marker[]>([]);
  const labelMarkers = useRef<Marker[]>([]);
  const fit = (collection: Collection) => {
    const b = bounds(collection);
    if (b && map.current) map.current.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 65, maxZoom: 18, duration: 500 });
  };
  useImperativeHandle(ref, () => ({ fit: () => fit(latest.current.collection), focus: element => fit({ type: 'FeatureCollection', features: [element] }), zoom: delta => map.current?.zoomTo((map.current?.getZoom() ?? 12) + delta) }), []);

  useEffect(() => {
    if (!container.current) return;
    let alive = true;
    let ignoreClicksUntil = 0;
    setFailure('');
    let instance: LibreMap;
    try {
      const style = props.background === 'online' ? env.mapStyleUrl : props.background === 'offline' ? props.offlineStyle ?? localStyle : localStyle;
      instance = new maplibregl.Map({ container: container.current, style, center: [-73.1, 7.1], zoom: 6, attributionControl: { compact: true }, maxZoom: 22 });
    } catch {
      setFailure('No se pudo iniciar WebGL. Prueba otro navegador o activa la aceleración gráfica. Tu borrador sigue disponible.');
      return;
    }
    map.current = instance;
    const timeout = window.setTimeout(() => {
      if (alive && !instance.isStyleLoaded()) latest.current.onError('El mapa base no está disponible. Selecciona Fondo local para seguir trabajando con tus geometrías.');
    }, 12_000);
    instance.on('error', event => {
      if (alive) latest.current.onError(`No se pudo cargar un recurso cartográfico. Puedes cambiar a Fondo local. ${event.error?.message?.slice(0, 120) ?? ''}`);
    });
    instance.on('load', () => {
      if (!alive) return;
      clearTimeout(timeout);
      instance.addSource('sigat', { type: 'geojson', data: latest.current.collection });
      const colors = props.thematic ? ['coalesce', ['get', 'coverageColor'], colorExpression] : colorExpression;
      instance.addLayer({ id: 'sigat-fill', type: 'fill', source: 'sigat', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': colors as never, 'fill-opacity': ['case', ['==', ['get', 'kind'], 'celda'], 0.025, ['==', ['get', 'kind'], 'predio'], 0.045, props.thematic ? 0.55 : 0.14] } });
      instance.addLayer({ id: 'sigat-line', type: 'line', source: 'sigat', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': colors as never, 'line-width': ['case', ['==', ['get', 'kind'], 'celda'], 1, 2.5] } });
      instance.addLayer({ id: 'sigat-point', type: 'circle', source: 'sigat', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': colors as never, 'circle-radius': props.thematic ? ['coalesce', ['get', 'coverageRadius'], 7] : ['case', ['==', ['get', 'kind'], 'entrada'], 9, 7], 'circle-stroke-color': props.thematic ? ['coalesce', ['get', 'coverageStroke'], '#ffffff'] : '#ffffff', 'circle-stroke-width': 2.5 } });
      instance.addSource('sigat-selection', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      instance.addLayer({ id: 'sigat-selected', type: 'line', source: 'sigat-selection', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#10382a', 'line-width': 4, 'line-dasharray': [2, 1] } });
      instance.addSource('sigat-gps', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      instance.addLayer({ id: 'sigat-gps-line', type: 'line', source: 'sigat-gps', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#2563eb', 'line-width': 3, 'line-dasharray': [2, 1] } });
      instance.addLayer({ id: 'sigat-gps-point', type: 'circle', source: 'sigat-gps', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#2563eb', 'circle-radius': 6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      const drawing = new TerraDraw({ adapter: new TerraDrawMapLibreGLAdapter({ map: instance }), modes: [new TerraDrawSelectMode(), new TerraDrawPointMode(), new TerraDrawPolygonMode()] });
      drawing.start(); drawing.setMode('select'); draw.current = drawing;
      drawing.on('finish', id => {
        const f = drawing.getSnapshotFeature(id);
        if (!f || !latest.current.drawing) return;
        ignoreClicksUntil = performance.now() + 250;
        try { latest.current.onCreate(featureFromGeometry(f.geometry, latest.current.drawing)); }
        catch (e) { latest.current.onError((e as Error).message); }
        window.setTimeout(() => { if (alive) { drawing.clear(); drawing.setMode('select'); } }, 0);
      });
      fit(latest.current.collection);
      setReady(n => n + 1);
    });
    instance.on('click', e => {
      if (performance.now() < ignoreClicksUntil || latest.current.drawing || latest.current.editVertices || !instance.getLayer('sigat-point')) return;
      const items = instance.queryRenderedFeatures([[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]], { layers: ['sigat-point', 'sigat-line', 'sigat-fill'] });
      const priority: Kind[] = ['entrada', 'trampa', 'lote', 'celda', 'predio'];
      items.sort((a, b) => priority.indexOf(a.properties.kind) - priority.indexOf(b.properties.kind));
      const id = items[0]?.id;
      latest.current.onSelect(id == null ? null : String(id));
    });
    instance.on('mousemove', e => latest.current.onCoordinate(`${e.lngLat.lng.toFixed(6)}, ${e.lngLat.lat.toFixed(6)}`));
    const observer = new ResizeObserver(() => instance.resize()); observer.observe(container.current);
    return () => {
      alive = false; clearTimeout(timeout); observer.disconnect();
      markers.current.forEach(m => m.remove()); labelMarkers.current.forEach(m => m.remove());
      markers.current = []; labelMarkers.current = [];
      draw.current?.stop(); draw.current = null; instance.remove(); map.current = null;
    };
  }, [props.background, props.offlineStyle, props.thematic]);

  useEffect(() => {
    const instance = map.current;
    if (!instance?.getSource('sigat')) return;
    const visible = props.collection.features.filter(f => !props.hidden.includes(f.properties.kind));
    (instance.getSource('sigat') as GeoJSONSource).setData({ type: 'FeatureCollection', features: visible });
    const selection = visible.filter(f => f.id === props.selectedId);
    (instance.getSource('sigat-selection') as GeoJSONSource).setData({ type: 'FeatureCollection', features: selection });
    labelMarkers.current.forEach(m => m.remove()); labelMarkers.current = [];
    for (const f of visible.filter(f => ['lote', 'celda'].includes(f.properties.kind))) {
      const b = bounds({ type: 'FeatureCollection', features: [f] }); if (!b) continue;
      const el = document.createElement('button'); el.className = `geo-map-label ${f.properties.kind === 'celda' ? 'geo-cell-label' : ''}`;
      el.type = 'button'; el.textContent = f.properties.code || f.properties.name; el.title = `${LABELS[f.properties.kind]}: ${f.properties.name}`;
      el.onclick = e => { e.stopPropagation(); if (!latest.current.drawing) latest.current.onSelect(f.id); };
      labelMarkers.current.push(new maplibregl.Marker({ element: el }).setLngLat([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]).addTo(instance));
    }
  }, [props.collection, props.selectedId, props.hidden, ready]);
  useEffect(() => {
    const d = draw.current;
    if (!d) return;
    d.clear();
    const kind = props.drawing;
    d.setMode(kind == null ? 'select' : kind === 'entrada' || kind === 'trampa' ? 'point' : 'polygon');
  }, [props.drawing, ready]);
  useEffect(() => {
    markers.current.forEach(m => m.remove()); markers.current = [];
    const f = props.collection.features.find(f => f.id === props.selectedId);
    if (!props.editVertices || props.drawing || !f || !map.current || !map.current.getSource('sigat')) return;
    for (const [index, path] of vertexPaths(f.geometry).slice(0, 300).entries()) {
      const position = vertexAt(f.geometry, path);
      const el = document.createElement('button'); el.type = 'button'; el.className = 'geo-vertex'; el.title = `Arrastra el vértice ${index + 1}`;
      el.setAttribute('aria-label', el.title);
      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([position[0], position[1]]).addTo(map.current);
      marker.on('dragend', () => {
        const active = latest.current.collection.features.find(v => v.id === f.id); if (!active) return;
        const point = marker.getLngLat();
        const next = changeVertex(active.geometry, path, [point.lng, point.lat]);
        const error = geometryError(next);
        if (error) { marker.setLngLat([position[0], position[1]]); latest.current.onError(error); return; }
        latest.current.onGeometry(f.id, next);
      });
      markers.current.push(marker);
    }
  }, [props.editVertices, props.drawing, props.selectedId, props.collection, ready]);
  useEffect(() => {
    const source = map.current?.getSource('sigat-gps') as GeoJSONSource | undefined;
    if (!source) return;
    const accepted = props.gpsPoints.filter(p => p.accepted);
    const segments = new Set(accepted.map(p => p.segment));
    const features: GeoJSON.Feature[] = [];
    for (const segment of segments) {
      const points = accepted.filter(p => p.segment === segment);
      if (points.length > 1) features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(p => [p.longitude, p.latitude]) } });
    }
    const last = accepted.at(-1);
    if (last) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [last.longitude, last.latitude] } });
    source.setData({ type: 'FeatureCollection', features });
  }, [props.gpsPoints, ready]);
  return <div className="geo-map-wrap"><div ref={container} className="geo-map" aria-label="Mapa geográfico interactivo" />{failure && <div className="geo-map-failure" role="alert">{failure}</div>}</div>;
});

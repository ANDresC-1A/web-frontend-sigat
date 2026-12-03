import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from 'geojson';

export type Kind = 'predio' | 'lote' | 'entrada' | 'trampa' | 'celda';
export type Shape = Point | Polygon | MultiPolygon;
export interface Attributes {
  [key: string]: string | number | boolean | null | undefined;
  kind: Kind;
  name: string;
  code?: string;
  lotId?: string;
  crop?: string;
  trapType?: string;
  status?: string;
  installedAt?: string;
  notes?: string;
  serverId?: number;
}
export interface Element extends Omit<Feature<Shape, Attributes>, 'id'> { id: string }
export interface Collection extends Omit<FeatureCollection<Shape, Attributes>, 'features'> { features: Element[]; revision?: string }
export interface Draft {
  schema: 1;
  id: string;
  ownerId: string;
  farmId: string | null;
  title: string;
  source: 'server' | 'new' | 'demo';
  updatedAt: string;
  baseline: Collection;
  collection: Collection;
  gpsPoints: GpsPoint[];
  revision: number;
}
export interface GpsPoint {
  longitude: number; latitude: number; accuracy: number; timestamp: number;
  accepted: boolean; reason?: string; segment: number;
}
export interface MapPayload {
  revision?: string;
  predio: Feature<Shape | null>;
  lotes: FeatureCollection<Shape | null>;
  celdas: FeatureCollection<Shape | null>;
  trampas: FeatureCollection<Shape | null>;
  /** Optional extension. Older field packages keep their four original layers. */
  elementos?: FeatureCollection<Shape | null>;
}
export const KINDS: Kind[] = ['predio', 'lote', 'entrada', 'trampa', 'celda'];
export const LABELS: Record<Kind, string> = {
  predio: 'Finca', lote: 'Lote / parcela', entrada: 'Entrada', trampa: 'Trampa', celda: 'Celda',
};
export const COLORS: Record<Kind, string> = {
  predio: '#1e5e3b', lote: '#11a366', entrada: '#2563eb', trampa: '#db8507', celda: '#667b72',
};
export const emptyCollection = (): Collection => ({ type: 'FeatureCollection', features: [] });
export const clone = <T,>(value: T): T => structuredClone(value);
export const uid = () => crypto.randomUUID();
export function newDraft(ownerId: string, title = 'Nueva finca'): Draft {
  return { schema: 1, id: uid(), ownerId, farmId: null, title, source: 'new', updatedAt: new Date().toISOString(), baseline: emptyCollection(), collection: emptyCollection(), gpsPoints: [], revision: 0 };
}

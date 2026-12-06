import booleanWithin from '@turf/boolean-within';
import distance from '@turf/distance';
import type { Position } from 'geojson';
import type { Shape } from './types';

/** Ayudas espaciales para validar el levantamiento en el editor (sin dependencias nuevas). */

type Poly = { type: 'Polygon'; coordinates: Position[][] };
const EPS = 1e-12;

function polygonParts(shape: Shape): Poly[] {
  if (shape.type === 'Polygon') return [shape];
  if (shape.type === 'MultiPolygon') return shape.coordinates.map(coordinates => ({ type: 'Polygon' as const, coordinates }));
  return [];
}

function bbox(poly: Poly): [number, number, number, number] {
  const b: [number, number, number, number] = [180, 90, -180, -90];
  for (const ring of poly.coordinates) for (const [x, y] of ring) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}
function bboxOverlap(a: Poly, b: Poly): boolean {
  const [ax1, ay1, ax2, ay2] = bbox(a); const [bx1, by1, bx2, by2] = bbox(b);
  return ax1 <= bx2 && bx1 <= ax2 && ay1 <= by2 && by1 <= ay2;
}

function orient(a: Position, b: Position, c: Position): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(v) < EPS ? 0 : Math.sign(v);
}
function onSegment(p: Position, a: Position, b: Position): boolean {
  if (orient(a, b, p) !== 0) return false;
  return p[0] >= Math.min(a[0], b[0]) - EPS && p[0] <= Math.max(a[0], b[0]) + EPS
    && p[1] >= Math.min(a[1], b[1]) - EPS && p[1] <= Math.max(a[1], b[1]) + EPS;
}
function pointInRing(p: Position, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if (((yi > p[1]) !== (yj > p[1])) && (p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function onRing(p: Position, ring: Position[]): boolean {
  for (let i = 0; i < ring.length - 1; i++) if (onSegment(p, ring[i], ring[i + 1])) return true;
  return false;
}
/** Interior estricto: fuera de bordes y de huecos. Un borde compartido no cuenta como solape. */
function strictlyInside(p: Position, poly: Poly): boolean {
  const [outer, ...holes] = poly.coordinates;
  if (!outer || onRing(p, outer) || !pointInRing(p, outer)) return false;
  for (const hole of holes) if (onRing(p, hole) || pointInRing(p, hole)) return false;
  return true;
}
function segments(poly: Poly): [Position, Position][] {
  const result: [Position, Position][] = [];
  for (const ring of poly.coordinates) for (let i = 0; i < ring.length - 1; i++) result.push([ring[i], ring[i + 1]]);
  return result;
}
/** Cruce propio: se excluyen toques, vértices y tramos colineales (linderos compartidos). */
function properCross(a1: Position, a2: Position, b1: Position, b2: Position): boolean {
  const o1 = orient(a1, a2, b1), o2 = orient(a1, a2, b2);
  const o3 = orient(b1, b2, a1), o4 = orient(b1, b2, a2);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
}

function partsOverlap(a: Poly, b: Poly): boolean {
  if (!bboxOverlap(a, b)) return false;
  try { if (booleanWithin(a, b) || booleanWithin(b, a)) return true; } catch { /* se decide con los vértices */ }
  const verticesA = a.coordinates.flat(); const verticesB = b.coordinates.flat();
  if (verticesA.some(p => strictlyInside(p, b))) return true;
  if (verticesB.some(p => strictlyInside(p, a))) return true;
  const segmentsA = segments(a); const segmentsB = segments(b);
  return segmentsA.some(([a1, a2]) => segmentsB.some(([b1, b2]) => properCross(a1, a2, b1, b2)));
}

/** Dos polígonos se sobreponen solo si su intersección tiene área; compartir borde no es solape. */
export function polygonsOverlap(a: Shape, b: Shape): boolean {
  const pa = polygonParts(a); const pb = polygonParts(b);
  return pa.some(x => pb.some(y => partsOverlap(x, y)));
}

/** Distancia en metros entre dos coordenadas [longitud, latitud]. */
export function pointDistanceMeters(a: Position, b: Position): number {
  return distance({ type: 'Point', coordinates: a }, { type: 'Point', coordinates: b }, { units: 'kilometers' }) * 1000;
}

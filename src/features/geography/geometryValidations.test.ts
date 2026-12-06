import { describe, expect, it } from 'vitest';
import { validateCollection } from './geometry';
import type { Collection, Element, Shape } from './types';

const farm: Shape = { type: 'Polygon', coordinates: [[[-1, -1], [5, -1], [5, 5], [-1, 5], [-1, -1]]] };
const square = (x1: number, y1: number, x2: number, y2: number): Shape => ({ type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]] });
const element = (id: string, kind: Element['properties']['kind'], geometry: Shape): Element => ({ type: 'Feature', id, geometry, properties: { kind, name: id } });
const collection = (...features: Element[]): Collection => ({ type: 'FeatureCollection', features });
const overlaps = (c: Collection) => validateCollection(c).filter(i => i.message.includes('sobreponen'));
const samePoint = (c: Collection) => validateCollection(c).filter(i => i.message.includes('mismo punto'));

describe('validaciones espaciales del levantamiento', () => {
  it('detecta lotes que se sobreponen parcialmente', () => {
    expect(overlaps(collection(element('farm', 'predio', farm), element('A', 'lote', square(0, 0, 2, 2)), element('B', 'lote', square(1, 1, 3, 3))))).toHaveLength(1);
  });
  it('detecta un lote contenido en otro y lotes idénticos', () => {
    expect(overlaps(collection(element('farm', 'predio', farm), element('A', 'lote', square(0, 0, 3, 3)), element('B', 'lote', square(1, 1, 2, 2))))).toHaveLength(1);
    expect(overlaps(collection(element('farm', 'predio', farm), element('A', 'lote', square(0, 0, 2, 2)), element('B', 'lote', square(0, 0, 2, 2))))).toHaveLength(1);
  });
  it('permite lotes vecinos que comparten lindero', () => {
    expect(overlaps(collection(element('farm', 'predio', farm), element('A', 'lote', square(0, 0, 2, 2)), element('B', 'lote', square(2, 0, 4, 2))))).toHaveLength(0);
  });
  it('detecta dos trampas en el mismo punto y no las que están separadas', () => {
    const trap = (id: string, x: number, y: number) => element(id, 'trampa', { type: 'Point', coordinates: [x, y] });
    expect(samePoint(collection(element('farm', 'predio', farm), trap('T1', 1, 1), trap('T2', 1, 1)))).toHaveLength(1);
    expect(samePoint(collection(element('farm', 'predio', farm), trap('T1', 1, 1), trap('T2', 1.0001, 1)))).toHaveLength(0);
  });
  it('no marca una entrada y una trampa distintas en el mismo punto', () => {
    const issues = validateCollection(collection(element('farm', 'predio', farm), element('T', 'trampa', { type: 'Point', coordinates: [1, 1] }), element('E', 'entrada', { type: 'Point', coordinates: [1, 1] })));
    expect(issues.filter(i => i.message.includes('mismo punto'))).toHaveLength(0);
  });
});

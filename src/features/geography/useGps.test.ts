import { describe, expect, it } from 'vitest';
import { assessPosition } from './useGps';
import type { GpsPoint } from './types';

const p: GpsPoint = { longitude: -73, latitude: 7, accuracy: 4, timestamp: 100_000, segment: 1, accepted: true };
describe('calidad del recorrido GPS', () => {
  it('acepta la primera posición precisa', () => expect(assessPosition(p, undefined, 20, 3)).toBeUndefined());
  it('rechaza precisión insuficiente', () => expect(assessPosition({ ...p, accuracy: 40 }, undefined, 20, 3)).toBe('Precisión insuficiente'));
  it('filtra puntos repetidos y reloj anterior', () => expect(assessPosition(p, p, 20, 3)).toContain('temporal'));
  it('filtra deriva pequeña sin crear nuevos vértices', () => expect(assessPosition({ ...p, longitude: -72.999999, timestamp: 105_000 }, p, 20, 3)).toBe('Distancia insuficiente'));
  it('detecta saltos de posición', () => expect(assessPosition({ ...p, longitude: -72.9, timestamp: 105_000 }, p, 20, 3)).toContain('anómala'));
  it('acepta otro segmento sin unirlo artificialmente con el anterior', () => expect(assessPosition({ ...p, longitude: -72.9, timestamp: 105_000, segment: 2 }, p, 20, 3)).toBeUndefined());
});

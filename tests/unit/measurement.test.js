import { describe, expect, it } from 'vitest';
import { formatLength, isValidCubeSize, snapToEdge } from '../../js/geometry/measurement.js';

describe('formatLength', () => {
  it.each([
    [Math.sqrt(80), '8.94cm'],
    [Math.sqrt(101), '10.05cm'],
    [8 / 3, '2.67cm'],
    [5.99, '5.99cm'],
    [2.5, '2.5cm'],
  ])('shows non-integer length %s as %s', (length, expected) => {
    expect(formatLength(length)).toBe(expected);
  });

  it('adds digits when two decimals would look like an integer', () => {
    expect(formatLength(10.002)).toBe('10.002cm');
    expect(formatLength(5.9999)).toBe('5.9999cm');
  });

  it('shows integers, including floating point noise, without decimals', () => {
    expect(formatLength(10)).toBe('10cm');
    expect(formatLength(7.999999999999999)).toBe('8cm');
  });
});

describe('snapToEdge', () => {
  const ratioAt = (length, position) => {
    const { numerator, denominator } = snapToEdge(length, position);
    expect(Number.isInteger(numerator)).toBe(true);
    expect(Number.isInteger(denominator)).toBe(true);
    return numerator / denominator;
  };

  it('selects the 1:2 and 2:1 points of an 8 cm edge', () => {
    expect(snapToEdge(8, 2.7)).toEqual({ numerator: 1, denominator: 3 });
    expect(snapToEdge(8, 5.3)).toEqual({ numerator: 2, denominator: 3 });
  });

  it('keeps every 1 cm point selectable', () => {
    for (let cm = 0; cm <= 8; cm += 1) {
      expect(ratioAt(8, cm)).toBe(cm / 8);
    }
  });

  it('selects the midpoint of an odd edge', () => {
    expect(ratioAt(9, 4.5)).toBe(1 / 2);
  });

  it('keeps 1 cm points exact on a non-integer edge', () => {
    expect(ratioAt(7.5, 3.1)).toBeCloseTo(3 / 7.5, 12);
    expect(ratioAt(7.5, 2.5)).toBe(1 / 3);
  });

  it('clamps positions outside the edge to its endpoints', () => {
    expect(ratioAt(8, -1)).toBe(0);
    expect(ratioAt(8, 9)).toBe(1);
  });
});

describe('isValidCubeSize', () => {
  it('accepts finite positive dimensions', () => {
    expect(isValidCubeSize({ lx: 10, ly: 6, lz: 4.5 })).toBe(true);
  });

  it.each([0, -1, NaN, Infinity, '6', undefined])('rejects %s', (ly) => {
    expect(isValidCubeSize({ lx: 10, ly, lz: 4 })).toBe(false);
  });

  it('rejects a missing size', () => {
    expect(isValidCubeSize(null)).toBe(false);
  });
});

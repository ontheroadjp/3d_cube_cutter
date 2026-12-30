import type { CubeSize, Ratio } from '../types.js';

const INTEGER_TOLERANCE = 1e-6;
const DEFAULT_LENGTH_DIGITS = 2;
const MAX_LENGTH_DIGITS = 6;
const MAX_EDGE_DECIMAL_DIGITS = 3;

const FRACTION_POINTS: readonly Ratio[] = [
  { numerator: 0, denominator: 1 },
  { numerator: 1, denominator: 3 },
  { numerator: 1, denominator: 2 },
  { numerator: 2, denominator: 3 },
  { numerator: 1, denominator: 1 }
];

const isNearInteger = (value: number) => Math.abs(value - Math.round(value)) <= INTEGER_TOLERANCE;

export function formatLength(length: number): string {
  if (isNearInteger(length)) return `${Math.round(length)}cm`;
  // A rounded integer would tell learners that a non-integer length is exact (#216).
  for (let digits = DEFAULT_LENGTH_DIGITS; digits < MAX_LENGTH_DIGITS; digits += 1) {
    const rounded = Number(length.toFixed(digits));
    if (!Number.isInteger(rounded)) return `${rounded}cm`;
  }
  return `${Number(length.toFixed(MAX_LENGTH_DIGITS))}cm`;
}

function getCentimeterPoints(length: number, position: number): Ratio[] {
  for (let digits = 0; digits <= MAX_EDGE_DECIMAL_DIGITS; digits += 1) {
    const scale = 10 ** digits;
    if (!isNearInteger(length * scale)) continue;
    const denominator = Math.round(length * scale);
    return [Math.floor(position), Math.ceil(position)]
      .map((cm) => ({ numerator: cm * scale, denominator }))
      .filter(({ numerator }) => denominator > 0 && numerator <= denominator);
  }
  // Without a short decimal length, a 1 cm point has no small exact ratio.
  return [];
}

export function snapToEdge(length: number, position: number): Ratio {
  const clamped = Math.max(0, Math.min(length, position));
  const distance = ({ numerator, denominator }: Ratio) =>
    Math.abs((numerator / denominator) * length - clamped);
  return [...getCentimeterPoints(length, clamped), ...FRACTION_POINTS]
    .reduce((nearest, point) => (distance(point) < distance(nearest) ? point : nearest));
}

export function isValidCubeSize(size: unknown): size is CubeSize {
  if (typeof size !== 'object' || size === null) return false;
  const { lx, ly, lz } = size as Record<string, unknown>;
  return [lx, ly, lz].every(
    (value) => typeof value === 'number' && Number.isFinite(value) && value > 0
  );
}

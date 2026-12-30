import type { CubeSize, Ratio } from '../types.js';
import { divR, exactSqrtR, toNumberR, type Rational } from './rational.js';

// Longer terms are exact but unreadable for learners.
const MAX_TERM_DIGITS = 4;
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

const approximate = (value: number) => {
  const rounded = Number(value.toFixed(DEFAULT_LENGTH_DIGITS));
  // A tiny part must not look as if it were nothing.
  return `約${rounded === 0 ? Number(value.toPrecision(DEFAULT_LENGTH_DIGITS)) : rounded}`;
};

const hasLongTerm = ({ n, d }: Rational) => [n, d].some((term) => String(term).length > MAX_TERM_DIGITS);

function formatQuantity(value: Rational): string {
  const isExact = 10n ** BigInt(DEFAULT_LENGTH_DIGITS) % value.d === 0n;
  return isExact ? `${toNumberR(value)}` : approximate(toNumberR(value));
}

export const formatVolume = (volume: Rational) => `${formatQuantity(volume)}cm³`;

/** Takes the squared area, because the area itself may be irrational. */
export function formatArea(areaSquared: Rational): string {
  const area = exactSqrtR(areaSquared);
  return `${area ? formatQuantity(area) : approximate(Math.sqrt(toNumberR(areaSquared)))}cm²`;
}

export function formatFraction(fraction: Rational): string {
  if (hasLongTerm(fraction)) return `${approximate(toNumberR(fraction) * 100)}%`;
  return `${fraction.n}/${fraction.d}`;
}

export function formatRatio(a: Rational, b: Rational): string {
  const ratio = divR(a, b);
  if (!hasLongTerm(ratio)) return `${ratio.n} : ${ratio.d}`;
  return ratio.n > ratio.d
    ? `${approximate(toNumberR(ratio))} : 1`
    : `1 : ${approximate(toNumberR(divR(b, a)))}`;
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

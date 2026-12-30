// Exact BigInt rational arithmetic for epsilon-free solid cut geometry (#215).

export type Sign = -1 | 0 | 1;

/** Reduced rational number n / d with invariant d > 0n and gcd(|n|, d) === 1n. */
export type Rational = {
  readonly n: bigint;
  readonly d: bigint;
};

export type Vec3R = {
  readonly x: Rational;
  readonly y: Rational;
  readonly z: Rational;
};

/**
 * Exact integer plane equation: nx * x + ny * y + nz * z - d = 0.
 * Keeping cleared primitive BigInt coefficients avoids intermediate fraction
 * allocations during vertex-side classification while remaining exact.
 */
export type PlaneR = {
  readonly nx: bigint;
  readonly ny: bigint;
  readonly nz: bigint;
  readonly d: bigint;
};

export const ZERO_R: Rational = Object.freeze({ n: 0n, d: 1n });
export const ONE_R: Rational = Object.freeze({ n: 1n, d: 1n });

export function bigAbs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function bigGcd(a: bigint, b: bigint): bigint {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function bigLcm(a: bigint, b: bigint): bigint {
  const absA = bigAbs(a);
  const absB = bigAbs(b);
  if (absA === 0n || absB === 0n) return 0n;
  return (absA / bigGcd(absA, absB)) * absB;
}

export function signBig(value: bigint): Sign {
  if (value > 0n) return 1;
  if (value < 0n) return -1;
  return 0;
}

export function rat(numerator: bigint | number, denominator: bigint | number = 1n): Rational {
  const rawN = typeof numerator === 'bigint' ? numerator : BigInt(numerator);
  const rawD = typeof denominator === 'bigint' ? denominator : BigInt(denominator);
  if (rawD === 0n) {
    throw new RangeError('Rational denominator must not be zero.');
  }
  if (rawN === 0n) return ZERO_R;
  const n = rawD < 0n ? -rawN : rawN;
  const d = rawD < 0n ? -rawD : rawD;
  const g = bigGcd(n, d);
  return { n: n / g, d: d / g };
}

export function addR(a: Rational, b: Rational): Rational {
  if (a.n === 0n) return b;
  if (b.n === 0n) return a;
  return rat(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function subR(a: Rational, b: Rational): Rational {
  if (b.n === 0n) return a;
  if (a.n === 0n) return negR(b);
  return rat(a.n * b.d - b.n * a.d, a.d * b.d);
}

export function mulR(a: Rational, b: Rational): Rational {
  if (a.n === 0n || b.n === 0n) return ZERO_R;
  return rat(a.n * b.n, a.d * b.d);
}

export function divR(a: Rational, b: Rational): Rational {
  if (b.n === 0n) {
    throw new RangeError('Division by zero rational.');
  }
  if (a.n === 0n) return ZERO_R;
  return rat(a.n * b.d, a.d * b.n);
}

export function negR(a: Rational): Rational {
  if (a.n === 0n) return ZERO_R;
  return { n: -a.n, d: a.d };
}

export function signR(a: Rational): Sign {
  return signBig(a.n);
}

export function cmpR(a: Rational, b: Rational): Sign {
  return signBig(a.n * b.d - b.n * a.d);
}

export function eqR(a: Rational, b: Rational): boolean {
  return a.n === b.n && a.d === b.d;
}

/** Reads the shortest decimal form of a number, so 6.1 becomes 61/10 and not its binary approximation. */
export function ratFromNumber(value: number): Rational {
  const match = String(value).match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/);
  if (!match) throw new RangeError(`Not a finite number: ${value}`);
  const [, sign, integer, fraction = '', exponent = '0'] = match;
  const digits = BigInt(`${sign}${integer}${fraction}`);
  const scale = Number(exponent) - fraction.length;
  return scale >= 0 ? rat(digits * 10n ** BigInt(scale)) : rat(digits, 10n ** BigInt(-scale));
}

const MAX_FLOAT_BITS = 1000;

export function toNumberR(a: Rational): number {
  // Terms beyond the range of a double would become Infinity / Infinity.
  const bits = Math.max(bigAbs(a.n).toString(2).length, a.d.toString(2).length);
  const shift = BigInt(Math.max(0, bits - MAX_FLOAT_BITS));
  return Number(a.n >> shift) / Number(a.d >> shift);
}

function integerSqrt(value: bigint): bigint {
  if (value < 2n) return value;
  let root = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  for (;;) {
    const next = (root + value / root) >> 1n;
    if (next >= root) return root;
    root = next;
  }
}

/** Returns the square root of a non-negative value, or null when it is irrational. */
export function exactSqrtR(a: Rational): Rational | null {
  const n = integerSqrt(a.n);
  const d = integerSqrt(a.d);
  return n * n === a.n && d * d === a.d ? { n, d } : null;
}

export function vec3R(x: Rational, y: Rational, z: Rational): Vec3R {
  return { x, y, z };
}

export function lerpVec3R(a: Vec3R, b: Vec3R, t: Rational): Vec3R {
  const oneMinusT = subR(ONE_R, t);
  return {
    x: addR(mulR(a.x, oneMinusT), mulR(b.x, t)),
    y: addR(mulR(a.y, oneMinusT), mulR(b.y, t)),
    z: addR(mulR(a.z, oneMinusT), mulR(b.z, t)),
  };
}

function toCommonDenominator(p: Vec3R): { x: bigint; y: bigint; z: bigint; w: bigint } {
  const w = bigLcm(p.x.d, bigLcm(p.y.d, p.z.d));
  return {
    x: p.x.n * (w / p.x.d),
    y: p.y.n * (w / p.y.d),
    z: p.z.n * (w / p.z.d),
    w,
  };
}

/**
 * Constructs the exact plane passing through p0, p1, p2 with normal in the
 * direction of (p1 - p0) x (p2 - p0). Returns null if the three points are collinear.
 */
export function planeFromPointsR(p0: Vec3R, p1: Vec3R, p2: Vec3R): PlaneR | null {
  const c0 = toCommonDenominator(p0);
  const c1 = toCommonDenominator(p1);
  const c2 = toCommonDenominator(p2);

  // Positive scalar multiples of (p1 - p0) and (p2 - p0) preserve exact cross-product orientation.
  const ux = c0.w * c1.x - c1.w * c0.x;
  const uy = c0.w * c1.y - c1.w * c0.y;
  const uz = c0.w * c1.z - c1.w * c0.z;

  const vx = c0.w * c2.x - c2.w * c0.x;
  const vy = c0.w * c2.y - c2.w * c0.y;
  const vz = c0.w * c2.z - c2.w * c0.z;

  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;

  if (nx === 0n && ny === 0n && nz === 0n) {
    return null;
  }

  const gNormal = bigGcd(nx, bigGcd(ny, nz));
  nx /= gNormal;
  ny /= gNormal;
  nz /= gNormal;

  const dNum = nx * c0.x + ny * c0.y + nz * c0.z;
  const nxFull = nx * c0.w;
  const nyFull = ny * c0.w;
  const nzFull = nz * c0.w;

  const gAll = bigGcd(nxFull, bigGcd(nyFull, bigGcd(nzFull, dNum)));
  return {
    nx: nxFull / gAll,
    ny: nyFull / gAll,
    nz: nzFull / gAll,
    d: dNum / gAll,
  };
}

export function planeEvalR(plane: PlaneR, p: Vec3R): Rational {
  const c = toCommonDenominator(p);
  const num = plane.nx * c.x + plane.ny * c.y + plane.nz * c.z - plane.d * c.w;
  return rat(num, c.w);
}

export function planeSignR(plane: PlaneR, p: Vec3R): Sign {
  const c = toCommonDenominator(p);
  // c.w > 0n, so the sign of (n . p - d) equals the sign of the integer numerator.
  return signBig(plane.nx * c.x + plane.ny * c.y + plane.nz * c.z - plane.d * c.w);
}

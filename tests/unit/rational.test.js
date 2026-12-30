import { describe, expect, it } from 'vitest';
import {
  ONE_R,
  ZERO_R,
  addR,
  bigGcd,
  cmpR,
  divR,
  eqR,
  exactSqrtR,
  lerpVec3R,
  mulR,
  negR,
  planeEvalR,
  planeFromPointsR,
  planeSignR,
  rat,
  ratFromNumber,
  signR,
  subR,
  toNumberR,
  vec3R,
} from '../../js/geometry/rational.js';

describe('exact rational arithmetic', () => {
  it('normalizes signs and reduces fractions with BigInt GCD', () => {
    expect(rat(6, 8)).toEqual({ n: 3n, d: 4n });
    expect(rat(6, -8)).toEqual({ n: -3n, d: 4n });
    expect(rat(-6, -8)).toEqual({ n: 3n, d: 4n });
    expect(rat(0, -5)).toEqual(ZERO_R);
    expect(() => rat(1, 0)).toThrow(RangeError);
    expect(bigGcd(56n, 9n)).toBe(1n);
    expect(bigGcd(120n, 45n)).toBe(15n);
  });

  it('performs exact arithmetic without precision loss beyond MAX_SAFE_INTEGER', () => {
    const bigA = rat(9007199254740993n, 9007199254740997n);
    const bigB = rat(1n, 9007199254740997n);
    expect(addR(bigA, bigB)).toEqual({ n: 9007199254740994n, d: 9007199254740997n });
    expect(subR(addR(bigA, bigB), bigB)).toEqual(bigA);
    expect(mulR(rat(2, 3), rat(9, 4))).toEqual(rat(3, 2));
    expect(divR(rat(3, 7), rat(9, 14))).toEqual(rat(2, 3));
    expect(() => divR(ONE_R, ZERO_R)).toThrow(RangeError);
    expect(negR(rat(3, 5))).toEqual(rat(-3, 5));
    expect(signR(rat(-1, 9))).toBe(-1);
    expect(signR(ZERO_R)).toBe(0);
    expect(signR(rat(1, 9))).toBe(1);
    expect(cmpR(rat(1, 3), rat(2, 5))).toBe(-1);
    expect(eqR(rat(2, 6), rat(1, 3))).toBe(true);
  });

  it('reads decimal numbers without their binary error', () => {
    expect(ratFromNumber(6.1)).toEqual(rat(61, 10));
    expect(ratFromNumber(10)).toEqual(rat(10));
    expect(ratFromNumber(-0.25)).toEqual(rat(-1, 4));
    expect(ratFromNumber(1.5e-7)).toEqual(rat(15n, 100000000n));
    expect(ratFromNumber(2e21)).toEqual(rat(2n * 10n ** 21n));
    expect(() => ratFromNumber(NaN)).toThrow(RangeError);
  });

  it('converts terms longer than a double can hold', () => {
    expect(toNumberR(rat(-3, 4))).toBe(-0.75);
    expect(toNumberR(rat(10n ** 400n + 1n, 4n * 10n ** 400n))).toBeCloseTo(0.25, 12);
  });

  it('takes only exact square roots', () => {
    expect(exactSqrtR(rat(49, 4))).toEqual(rat(7, 2));
    expect(exactSqrtR(ZERO_R)).toEqual(ZERO_R);
    expect(exactSqrtR(rat(10n ** 40n))).toEqual(rat(10n ** 20n));
    expect(exactSqrtR(rat(10n ** 40n + 1n))).toBeNull();
    expect(exactSqrtR(rat(1, 3))).toBeNull();
  });

  it('computes exact planes, rejects collinear triples, and evaluates signed distances', () => {
    const a = vec3R(rat(-3, 4), rat(1), rat(1));   // E:4-5@1/8
    const b = vec3R(rat(1), rat(-1), rat(-1, 4));  // E:1-2@5/8
    const c = vec3R(rat(-1), rat(-1), rat(-1, 4)); // E:0-3@5/8

    const plane = planeFromPointsR(a, b, c);
    expect(plane).not.toBeNull();
    expect(planeSignR(plane, a)).toBe(0);
    expect(planeSignR(plane, b)).toBe(0);
    expect(planeSignR(plane, c)).toBe(0);

    // Entire edge E:4-5 lies on this plane.
    const v4 = vec3R(rat(-1), rat(1), rat(1));
    const v5 = vec3R(rat(1), rat(1), rat(1));
    expect(planeEvalR(plane, v4)).toEqual(ZERO_R);
    expect(planeEvalR(plane, v5)).toEqual(ZERO_R);

    // Midpoint lerp stays exact.
    const mid = lerpVec3R(v4, v5, rat(1, 2));
    expect(mid).toEqual(vec3R(ZERO_R, ONE_R, ONE_R));
    expect(planeSignR(plane, mid)).toBe(0);

    // Collinear triple returns null.
    expect(planeFromPointsR(v4, mid, v5)).toBeNull();
  });
});

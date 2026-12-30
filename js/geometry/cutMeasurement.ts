import { resolveSnapPointR } from '../cutter/CutComputation.js';
import type { CubeSize, CutFacePolygon, SnapPointID } from '../types.js';
import { getDefaultIndexMap } from './indexMap.js';
import {
  ONE_R,
  ZERO_R,
  addR,
  divR,
  eqR,
  mulR,
  rat,
  ratFromNumber,
  signR,
  subR,
  vec3R,
  type Rational,
  type Vec3R,
} from './rational.js';

export type CutMeasurement = {
  shape: string;
  /** Share of the original solid, exact and independent of its size. */
  keptFraction: Rational;
  removedFraction: Rational;
  keptVolume: Rational;
  removedVolume: Rational;
  /** The area itself is often irrational, so only its square is exact. */
  sectionAreaSquared: Rational;
};

// The canonical solid spans -1..1 on every axis, so its volume is 8. A tetrahedron from the
// origin is a sixth of its determinant, which makes the determinant sum 48 for the whole solid.
const CANONICAL_DETERMINANT_SUM = rat(48);
const HALF = rat(1, 2);
const QUARTER = rat(1, 4);

const subtract = (a: Vec3R, b: Vec3R) => vec3R(subR(a.x, b.x), subR(a.y, b.y), subR(a.z, b.z));
const add = (a: Vec3R, b: Vec3R) => vec3R(addR(a.x, b.x), addR(a.y, b.y), addR(a.z, b.z));
const dot = (a: Vec3R, b: Vec3R) => addR(addR(mulR(a.x, b.x), mulR(a.y, b.y)), mulR(a.z, b.z));
const cross = (a: Vec3R, b: Vec3R) => vec3R(
  subR(mulR(a.y, b.z), mulR(a.z, b.y)),
  subR(mulR(a.z, b.x), mulR(a.x, b.z)),
  subR(mulR(a.x, b.y), mulR(a.y, b.x))
);
const lengthSquared = (a: Vec3R) => dot(a, a);
const isZero = (a: Rational) => signR(a) === 0;
const allEqual = (values: Rational[]) => values.every((value) => eqR(value, values[0]));
const areParallel = (a: Vec3R, b: Vec3R) => isZero(lengthSquared(cross(a, b)));

function nameTriangle(lengths: Rational[]): string {
  if (allEqual(lengths)) return '正三角形';
  const [a, b, c] = lengths;
  return eqR(a, b) || eqR(b, c) || eqR(c, a) ? '二等辺三角形' : '三角形';
}

function nameQuadrilateral(sides: Vec3R[], lengths: Rational[]): string {
  const parallelPairs = [[0, 2], [1, 3]].filter(([i, j]) => areParallel(sides[i], sides[j])).length;
  if (parallelPairs === 0) return '四角形';
  if (parallelPairs === 1) return '台形';
  const isRightAngled = isZero(dot(sides[0], sides[1]));
  const isEquilateral = allEqual(lengths);
  if (isRightAngled) return isEquilateral ? '正方形' : '長方形';
  return isEquilateral ? 'ひし形' : '平行四辺形';
}

function nameShape(points: Vec3R[]): string {
  const sides = points.map((point, i) => subtract(points[(i + 1) % points.length], point));
  const lengths = sides.map(lengthSquared);
  switch (points.length) {
    case 3: return nameTriangle(lengths);
    case 4: return nameQuadrilateral(sides, lengths);
    case 5: return '五角形';
    case 6: {
      const corners = sides.map((side, i) => dot(side, sides[(i + 1) % sides.length]));
      return allEqual(lengths) && allEqual(corners) ? '正六角形' : '六角形';
    }
    default: return '多角形';
  }
}

/**
 * Measures a cut from the faces of the kept solid, whose vertices are snap points of the original.
 * Every comparison is exact, so a shape name never depends on a tolerance.
 */
export function measureCut(facePolygons: CutFacePolygon[], { lx, ly, lz }: CubeSize): CutMeasurement | null {
  const indexMap = getDefaultIndexMap();
  const resolved = new Map<SnapPointID, Vec3R>();
  let determinantSum = ZERO_R;
  let section: Vec3R[] | null = null;
  for (const { type, vertexIds = [] } of facePolygons) {
    const points: Vec3R[] = [];
    for (const id of vertexIds) {
      // Three faces share each vertex, and resolving one parses its ID.
      const point = resolved.get(id) ?? resolveSnapPointR(id, indexMap, {});
      if (!point) return null;
      resolved.set(id, point);
      points.push(point);
    }
    if (points.length < 3) return null;
    if (type === 'cut') section = points;
    // Faces wind counterclockwise seen from outside, so the signed parts add up to the volume.
    for (let i = 1; i < points.length - 1; i += 1) {
      determinantSum = addR(determinantSum, dot(points[0], cross(points[i], points[i + 1])));
    }
  }
  if (!section) return null;

  const size = vec3R(ratFromNumber(lx), ratFromNumber(ly), ratFromNumber(lz));
  const scaled = section.map(({ x, y, z }) => vec3R(
    mulR(mulR(x, size.x), HALF),
    mulR(mulR(y, size.y), HALF),
    mulR(mulR(z, size.z), HALF)
  ));
  const doubledArea = scaled
    .map((point, i) => cross(point, scaled[(i + 1) % scaled.length]))
    .reduce(add);
  const volume = mulR(mulR(size.x, size.y), size.z);
  const keptFraction = divR(determinantSum, CANONICAL_DETERMINANT_SUM);
  const removedFraction = subR(ONE_R, keptFraction);
  return {
    shape: nameShape(scaled),
    keptFraction,
    removedFraction,
    keptVolume: mulR(volume, keptFraction),
    removedVolume: mulR(volume, removedFraction),
    sectionAreaSquared: mulR(lengthSquared(doubledArea), QUARTER),
  };
}

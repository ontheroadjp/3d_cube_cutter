import { describe, expect, it } from 'vitest';
import { computeCutState } from '../../js/cutter/CutComputation.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { measureCut } from '../../js/geometry/cutMeasurement.js';
import { getDefaultIndexMap } from '../../js/geometry/indexMap.js';
import { rat, toNumberR } from '../../js/geometry/rational.js';
import { buildObjectModelData } from '../../js/model/objectModelBuilder.js';
import { buildCubeStructure } from '../../js/structure/structureModel.js';

const CUBE = { lx: 8, ly: 8, lz: 8 };

const measure = (snapIds, size = CUBE, options = {}) => {
  const indexMap = getDefaultIndexMap();
  const { ssot } = buildObjectModelData({
    structure: buildCubeStructure({ indexMap }), size, display: /** @type {any} */ ({})
  });
  const state = computeCutState(ssot, snapIds, new GeometryResolver({ size, indexMap }), options);
  return measureCut(state.facePolygons, size);
};
const areaOf = ({ sectionAreaSquared }) => Math.sqrt(toNumberR(sectionAreaSquared));

const MIDPOINT_CORNER = ['E:0-1@1/2', 'E:1-2@1/2', 'E:1-5@1/2'];
const HORIZONTAL = ['E:0-4@7/10', 'E:1-5@7/10', 'E:2-6@7/10'];

describe('measureCut', () => {
  it.each([
    ['a corner through three midpoints', MIDPOINT_CORNER, rat(1, 48), 8 * Math.sqrt(3), '正三角形'],
    ['A, C and F', ['V:0', 'V:2', 'V:5'], rat(1, 6), 32 * Math.sqrt(3), '正三角形'],
    ['a regular hexagon', ['E:0-1@1/2', 'E:6-7@1/2', 'E:3-7@1/2'], rat(1, 2), 48 * Math.sqrt(3), '正六角形'],
    ['a rhombus', ['E:0-4@1/2', 'E:2-6@1/2', 'V:1'], rat(1, 2), 32 * Math.sqrt(6), 'ひし形'],
    ['a square', ['E:0-3@1/4', 'E:1-2@1/4', 'E:5-6@1/4'], rat(1, 4), 64, '正方形'],
  ])('measures %s', (_, snapIds, smallerPart, area, shape) => {
    const result = measure(snapIds);
    const parts = [result.keptFraction, result.removedFraction];
    expect(parts).toContainEqual(smallerPart);
    expect(toNumberR(parts[0]) + toNumberR(parts[1])).toBeCloseTo(1, 12);
    expect(toNumberR(result.keptVolume) + toNumberR(result.removedVolume)).toBeCloseTo(512, 9);
    expect(areaOf(result)).toBeCloseTo(area, 9);
    expect(result.shape).toBe(shape);
  });

  it('exchanges the two parts when the cut is inverted', () => {
    const result = measure(MIDPOINT_CORNER);
    const inverted = measure(MIDPOINT_CORNER, CUBE, { inverted: true });
    expect(result.keptFraction).toEqual(rat(47, 48));
    expect(result.removedVolume).toEqual(rat(32, 3));
    expect(inverted.keptFraction).toEqual(rat(1, 48));
    expect(inverted.keptVolume).toEqual(rat(32, 3));
    expect(inverted.sectionAreaSquared).toEqual(result.sectionAreaSquared);
  });

  it('measures cuboids by their own dimensions', () => {
    const corner = measure(MIDPOINT_CORNER, { lx: 10, ly: 6, lz: 4 });
    // The corner is a pyramid whose three perpendicular edges are 5, 2 and 3.
    expect(corner.removedFraction).toEqual(rat(1, 48));
    expect(corner.removedVolume).toEqual(rat(5));
    expect(corner.shape).toBe('三角形');

    const horizontal = measure(HORIZONTAL, { lx: 10, ly: 6, lz: 4.5 });
    expect(horizontal.shape).toBe('長方形');
    expect(horizontal.sectionAreaSquared).toEqual(rat(45 ** 2));
    // The plane at 7/10 of the height divides 270 into 189 below and 81 above.
    expect([horizontal.keptVolume, horizontal.removedVolume]).toEqual([rat(189), rat(81)]);
  });

  it.each([
    ['二等辺三角形', ['E:0-1@3/10', 'E:1-2@3/10', 'E:1-5@3/10'], CUBE],
    ['台形', ['V:1', 'V:3', 'E:4-7@3/10'], CUBE],
    ['平行四辺形', ['V:0', 'E:1-5@1/4', 'E:3-7@1/2'], CUBE],
    ['五角形', ['E:0-4@3/10', 'E:0-1@1/2', 'E:1-2@1/2'], CUBE],
    ['六角形', ['E:0-1@1/2', 'E:6-7@1/2', 'E:3-7@1/2'], { lx: 10, ly: 6, lz: 4 }],
  ])('names a %s', (shape, snapIds, size) => {
    expect(measure(snapIds, size).shape).toBe(shape);
  });

  it('does not call a nearly equal section a square', () => {
    expect(measure(HORIZONTAL, { lx: 8, ly: 8, lz: 8.000000001 }).shape).toBe('長方形');
  });

  it('measures points whose fractions are very long', () => {
    const third = '1000000000000/3000000000001';
    const result = measure([`E:0-1@${third}`, `E:1-2@${third}`, `E:1-5@${third}`]);
    expect(areaOf(result)).toBeGreaterThan(0);
    expect(toNumberR(result.removedFraction)).toBeCloseTo((2 / 3) * (1 / 3) * (1 / 3) / 6, 9);
  });

  it('returns null without a section', () => {
    expect(measureCut([], CUBE)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';

import { PresetManager } from '../../js/presets/PresetManager.js';
import { PRESETS } from '../../js/presets/presetData.js';
import { computeCutState } from '../../js/cutter/CutComputation.js';
import { generateExplanation } from '../../js/education/explanationGenerator.js';
import { GeometryResolver } from '../../js/geometry/GeometryResolver.js';
import { measureCut } from '../../js/geometry/cutMeasurement.js';
import { getDefaultIndexMap } from '../../js/geometry/indexMap.js';
import { buildCubeStructure } from '../../js/structure/structureModel.js';
import { buildObjectModelData } from '../../js/model/objectModelBuilder.js';
import { GeometryValidator } from '../../scripts/GeometryValidator.js';

const CUBE_SIZE = { lx: 8, ly: 8, lz: 8 };
const DISPLAY = {
  showVertexLabels: true,
  showFaceLabels: true,
  edgeLabelMode: 'visible',
  showCutSurface: true,
  showPyramid: false,
  cubeTransparent: true,
  showCutPoints: true,
  colorizeCutLines: false,
  showNormalHelper: false,
};

const SQRT2 = Math.sqrt(2);
const TRAPEZOID_LEG = Math.hypot(8, 5.6);
const PENTAGON_LONG = Math.hypot(8, 4.8);
const PENTAGON_SHORT = Math.hypot(4, 2.4);

const toDegrees = (radians) => (radians * 180) / Math.PI;
const TRAPEZOID_BASE_ANGLE = toDegrees(Math.acos((2.8 * SQRT2) / TRAPEZOID_LEG));
const PENTAGON_APEX_ANGLE = toDegrees(Math.acos(4.8 ** 2 / PENTAGON_LONG ** 2));
const RHOMBUS_ACUTE_ANGLE = toDegrees(Math.acos(1 / 5));

// Expected values come from the shapes on a cube of edge 8, not from the code under test.
// Each description sits next to the plane facts it claims, so changing one means checking the other.
const EXPECTED_SECTIONS = [
  {
    name: '正三角形 (角切り)',
    description: '頂点Bに集まる3つの辺の同じ比率の点を結ぶ',
    vertices: ['E:0-1@7/10', 'E:1-2@3/10', 'E:1-5@3/10'],
    sides: Array(3).fill(2.4 * SQRT2),
    angles: Array(3).fill(60),
    parallelPairs: 0,
    equidistantFrom: { vertexId: 'V:1', distance: 2.4 },
  },
  {
    name: '台形',
    description: '底面の対角線BDと、辺EH上の点を結ぶ',
    vertices: ['V:1', 'V:3', 'E:4-7@3/10', 'E:4-5@3/10'],
    sides: [8 * SQRT2, TRAPEZOID_LEG, 2.4 * SQRT2, TRAPEZOID_LEG],
    angles: [
      TRAPEZOID_BASE_ANGLE,
      TRAPEZOID_BASE_ANGLE,
      180 - TRAPEZOID_BASE_ANGLE,
      180 - TRAPEZOID_BASE_ANGLE,
    ],
    parallelPairs: 1,
  },
  {
    name: '長方形（垂直）',
    description: 'y軸に垂直な平面で水平に切る',
    vertices: ['E:0-4@7/10', 'E:1-5@7/10', 'E:2-6@7/10', 'E:3-7@7/10'],
    sides: Array(4).fill(8),
    angles: Array(4).fill(90),
    parallelPairs: 2,
    perpendicularAxis: 'y',
  },
  {
    name: '長方形',
    description: '対角線AGを含む平面で切る',
    vertices: ['V:0', 'V:2', 'V:4', 'V:6'],
    sides: [8, 8 * SQRT2, 8, 8 * SQRT2],
    angles: Array(4).fill(90),
    parallelPairs: 2,
  },
  {
    name: '正方形',
    description: 'x-y平面に平行な平面で切る',
    vertices: ['E:0-3@1/4', 'E:1-2@1/4', 'E:4-7@1/4', 'E:5-6@1/4'],
    sides: Array(4).fill(8),
    angles: Array(4).fill(90),
    parallelPairs: 2,
    perpendicularAxis: 'z',
  },
  {
    name: '五角形',
    description: '5つの辺を通る切断',
    vertices: ['E:0-1@1/2', 'E:0-4@3/10', 'E:1-2@1/2', 'E:2-6@3/10', 'E:3-7@9/10'],
    sides: [PENTAGON_LONG, PENTAGON_LONG, PENTAGON_SHORT, PENTAGON_SHORT, 4 * SQRT2],
    angles: [
      PENTAGON_APEX_ANGLE,
      180 - PENTAGON_APEX_ANGLE,
      180 - PENTAGON_APEX_ANGLE,
      90 + PENTAGON_APEX_ANGLE / 2,
      90 + PENTAGON_APEX_ANGLE / 2,
    ],
    parallelPairs: 2,
  },
  {
    name: 'ひし形',
    description: '辺AE,CGの中点と頂点Bを通る',
    vertices: ['V:1', 'V:7', 'E:0-4@1/2', 'E:2-6@1/2'],
    sides: Array(4).fill(Math.sqrt(80)),
    angles: [
      RHOMBUS_ACUTE_ANGLE,
      RHOMBUS_ACUTE_ANGLE,
      180 - RHOMBUS_ACUTE_ANGLE,
      180 - RHOMBUS_ACUTE_ANGLE,
    ],
    parallelPairs: 2,
  },
  {
    name: '正三角形',
    description: '頂点A, C, F を結ぶ正三角形',
    vertices: ['V:0', 'V:2', 'V:5'],
    sides: Array(3).fill(8 * SQRT2),
    angles: Array(3).fill(60),
    parallelPairs: 0,
  },
  {
    name: '正六角形',
    description: '立方体の中心を通り、6つの中点を結ぶ',
    vertices: [
      'E:0-1@1/2',
      'E:0-3@1/2',
      'E:1-5@1/2',
      'E:3-7@1/2',
      'E:5-6@1/2',
      'E:6-7@1/2',
    ],
    sides: Array(6).fill(4 * SQRT2),
    angles: Array(6).fill(120),
    parallelPairs: 3,
    passesThroughCubeCenter: true,
  },
];

const SHAPE_TEXTS = {
  '正三角形 (角切り)': '正三角形',
  '台形': '台形',
  '長方形（垂直）': '正方形（長方形の特別な形）',
  '長方形': '長方形',
  '正方形': '正方形（長方形の特別な形）',
  '五角形': '五角形',
  'ひし形': 'ひし形',
  '正三角形': '正三角形',
  '正六角形': '正六角形',
};

const createCube = () => {
  const indexMap = getDefaultIndexMap();
  const built = buildObjectModelData({
    structure: buildCubeStructure({ indexMap }),
    size: CUBE_SIZE,
    display: DISPLAY,
  });
  if (!built) throw new Error('Failed to build object model data');
  return { solid: built.ssot, resolver: new GeometryResolver({ size: CUBE_SIZE, indexMap }) };
};

const cutWithPreset = (name) => {
  const { solid, resolver } = createCube();
  const selected = [];
  const selectionManager = { addPoint: ({ snapId }) => selected.push(snapId) };
  const cube = { getVertexObjectById: () => undefined, getEdgeObjectById: () => undefined };
  new PresetManager(selectionManager, cube, {}, resolver).applyPreset(name);

  const state = computeCutState(solid, selected, resolver);
  if (!state) throw new Error(`Preset does not cut the cube: ${name}`);
  const vertexIds = state.outlineRefs.map((ref) => ref.id);
  const points = vertexIds.map((id) => resolver.resolveSnapPoint(id));
  const sides = points.map((point, i) => points[(i + 1) % points.length].clone().sub(point));
  return { state, resolver, vertexIds, points, sides };
};

const measureAngles = (sides) =>
  sides.map((side, i) => {
    const previous = sides[(i + sides.length - 1) % sides.length];
    return 180 - toDegrees(previous.angleTo(side));
  });

const countParallelPairs = (sides) => {
  let count = 0;
  for (let i = 0; i < sides.length; i++) {
    for (let j = i + 1; j < sides.length; j++) {
      const sine = sides[i].clone().cross(sides[j]).length() / (sides[i].length() * sides[j].length());
      if (sine < 1e-9) count++;
    }
  }
  return count;
};

// The start vertex and direction of the outline are not part of the shape.
const expectSameValues = (actual, expected) => {
  const sortedActual = [...actual].sort((a, b) => a - b);
  const sortedExpected = [...expected].sort((a, b) => a - b);
  expect(sortedActual).toHaveLength(sortedExpected.length);
  sortedActual.forEach((value, i) => expect(value).toBeCloseTo(sortedExpected[i], 5));
};

describe('built-in preset geometry', () => {
  it('has an expected cross-section for every built-in preset', () => {
    expect(PRESETS.map((preset) => preset.name).sort()).toEqual(
      EXPECTED_SECTIONS.map((section) => section.name).sort()
    );
  });

  it.each(EXPECTED_SECTIONS)('cuts a cube into the shape named $name', (expected) => {
    const { vertexIds, sides } = cutWithPreset(expected.name);

    expect([...vertexIds].sort()).toEqual([...expected.vertices].sort());
    expectSameValues(sides.map((side) => side.length()), expected.sides);
    expectSameValues(measureAngles(sides), expected.angles);
    expect(countParallelPairs(sides)).toBe(expected.parallelPairs);
  });

  it.each(EXPECTED_SECTIONS)('explains $name with its specific shape name', ({ name }) => {
    const { state, vertexIds } = cutWithPreset(name);
    const { shape } = measureCut(state.facePolygons, CUBE_SIZE);
    expect(generateExplanation({ snapIds: vertexIds, shape })).toContain(
      `切断面の形は ${SHAPE_TEXTS[name]} です。`
    );
  });

  it('names the horizontal section of a cuboid after its actual sides', () => {
    const { state } = cutWithPreset('長方形（垂直）');
    expect(measureCut(state.facePolygons, { lx: 10, ly: 6, lz: 4 }).shape).toBe('長方形');
    expect(measureCut(state.facePolygons, { lx: 5, ly: 6, lz: 5 }).shape).toBe('正方形');
  });

  it.each(EXPECTED_SECTIONS)('describes the actual cutting plane of $name', (expected) => {
    const { state, resolver, points } = cutWithPreset(expected.name);

    expect(PRESETS.find((preset) => preset.name === expected.name)?.description).toBe(
      expected.description
    );
    if (expected.perpendicularAxis) {
      points.forEach((point) =>
        expect(point[expected.perpendicularAxis]).toBeCloseTo(points[0][expected.perpendicularAxis], 9)
      );
    }
    if (expected.equidistantFrom) {
      const origin = resolver.resolveSnapPoint(expected.equidistantFrom.vertexId);
      points.forEach((point) =>
        expect(point.distanceTo(origin)).toBeCloseTo(expected.equidistantFrom.distance, 9)
      );
    }
    if (expected.passesThroughCubeCenter) {
      const center = resolver.resolveSnapPoint('V:0').add(resolver.resolveSnapPoint('V:6')).multiplyScalar(0.5);
      expect(state.cutPlane.distanceToPoint(center)).toBeCloseTo(0, 9);
    }
  });

  it.each(EXPECTED_SECTIONS)('leaves a valid closed solid after cutting with $name', ({ name }) => {
    const { state, resolver } = cutWithPreset(name);

    expect(GeometryValidator.validateStructure(state.facePolygons, resolver)).toMatchObject({
      isManifold: true,
      isOriented: true,
      hasDegenerateFaces: false,
      hasNonPlanarFaces: false,
      eulerCharacteristic: 2,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { computeCutState } from '../js/cutter/CutComputation.js';
import { GeometryResolver } from '../js/geometry/GeometryResolver.js';
import { getDefaultIndexMap } from '../js/geometry/indexMap.js';
import { buildCubeStructure } from '../js/structure/structureModel.js';
import { buildObjectModelData } from '../js/model/objectModelBuilder.js';
import { buildTopologyIndex } from '../js/model/topologyIndex.js';
import { canonicalizeSnapPointId } from '../js/geometry/snapPointId.js';
import { measureCut } from '../js/geometry/cutMeasurement.js';
import { eqR } from '../js/geometry/rational.js';
import { GeometryValidator } from '../scripts/GeometryValidator.js';

// Two sides of a quadrilateral section always lie on parallel faces, so it is at least a trapezoid.
const SHAPE_NAMES_BY_VERTICES = {
  3: ['正三角形', '二等辺三角形', '三角形'],
  4: ['正方形', '長方形', 'ひし形', '平行四辺形', '台形'],
  5: ['五角形'],
  6: ['正六角形', '六角形'],
};

const EDGE_LENGTH = 8;

const DEFAULT_DISPLAY = {
  showVertexLabels: true,
  showFaceLabels: true,
  edgeLabelMode: 'visible',
  showCutSurface: true,
  showPyramid: false,
  cubeTransparent: true,
  showCutPoints: true,
  colorizeCutLines: false,
  showNormalHelper: false
};

const gcdInt = (a, b) => {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
};

/**
 * Independent integer-coordinate oracle on [-4, 4]^3 for an 8 cm cube.
 * All 92 UI-selectable snap points (8 vertices + 12 * 7 interior edge points at k/8)
 * have exact integer coordinates in {-4, -3, -2, -1, 0, 1, 2, 3, 4}^3.
 */
const buildUiSelectableSnapPoints = (indexMap, edges) => {
  const half = EDGE_LENGTH / 2;
  const vertexCoords = new Map();
  for (const [idx, sign] of Object.entries(indexMap)) {
    vertexCoords.set(`V:${idx}`, [sign.x * half, sign.y * half, sign.z * half]);
  }

  const points = [];
  for (let i = 0; i < 8; i++) {
    const id = `V:${i}`;
    points.push({ id, coord: vertexCoords.get(id) });
  }

  for (const edge of edges) {
    const c0 = vertexCoords.get(edge.v0);
    const c1 = vertexCoords.get(edge.v1);
    const dx = (c1[0] - c0[0]) / EDGE_LENGTH;
    const dy = (c1[1] - c0[1]) / EDGE_LENGTH;
    const dz = (c1[2] - c0[2]) / EDGE_LENGTH;
    for (let k = 1; k < EDGE_LENGTH; k++) {
      const id = canonicalizeSnapPointId(`${edge.id}@${k}/${EDGE_LENGTH}`);
      points.push({
        id,
        coord: [c0[0] + dx * k, c0[1] + dy * k, c0[2] + dz * k]
      });
    }
  }

  return { points, vertexCoords };
};

const evaluateOracle = (p0, p1, p2, cubeVertexList, cubeEdgePairs) => {
  const ux = p1[0] - p0[0];
  const uy = p1[1] - p0[1];
  const uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0];
  const vy = p2[1] - p0[1];
  const vz = p2[2] - p0[2];

  const a = uy * vz - uz * vy;
  const b = uz * vx - ux * vz;
  const c = ux * vy - uy * vx;
  if (a === 0 && b === 0 && c === 0) {
    return { valid: false, reason: 'collinear', a: 0, b: 0, c: 0, d: 0, expectedVertexCount: 0 };
  }

  const d = a * p0[0] + b * p0[1] + c * p0[2];
  const vals = new Array(cubeVertexList.length);
  let pos = 0;
  let neg = 0;
  let zeroVertices = 0;

  for (let i = 0; i < cubeVertexList.length; i++) {
    const v = cubeVertexList[i];
    const val = a * v[0] + b * v[1] + c * v[2] - d;
    vals[i] = val;
    if (val > 0) pos++;
    else if (val < 0) neg++;
    else zeroVertices++;
  }

  if (pos === 0 || neg === 0) {
    return { valid: false, reason: 'non-splitting', a, b, c, d, expectedVertexCount: 0 };
  }

  // For a convex polyhedron split by a plane, extreme vertices of (P intersect H)
  // are exactly the vertices with f(v) = 0 plus the interior crossings of edges with f(v0)*f(v1) < 0.
  let crossedEdges = 0;
  for (let i = 0; i < cubeEdgePairs.length; i++) {
    const [i0, i1] = cubeEdgePairs[i];
    if ((vals[i0] > 0 && vals[i1] < 0) || (vals[i0] < 0 && vals[i1] > 0)) {
      crossedEdges++;
    }
  }

  return {
    valid: true,
    reason: 'split',
    a,
    b,
    c,
    d,
    expectedVertexCount: zeroVertices + crossedEdges
  };
};

const checkClosedOrientedManifold = (facePolygons) => {
  const uniqueVertices = new Set();
  const undirectedCounts = new Map();
  const directedCounts = new Map();

  for (let f = 0; f < facePolygons.length; f++) {
    const verts = facePolygons[f].vertexIds;
    if (!verts || verts.length < 3) {
      return { ok: false, reason: `face ${facePolygons[f].faceId} has fewer than 3 vertices` };
    }
    for (let i = 0; i < verts.length; i++) {
      const v1 = verts[i];
      const v2 = verts[(i + 1) % verts.length];
      if (v1 === v2) {
        return { ok: false, reason: `duplicate consecutive vertex ${v1}` };
      }
      uniqueVertices.add(v1);
      const uKey = v1 < v2 ? `${v1}|${v2}` : `${v2}|${v1}`;
      undirectedCounts.set(uKey, (undirectedCounts.get(uKey) || 0) + 1);
      const dKey = `${v1}->${v2}`;
      const nextCount = (directedCounts.get(dKey) || 0) + 1;
      if (nextCount > 1) {
        return { ok: false, reason: `duplicate directed edge ${dKey}` };
      }
      directedCounts.set(dKey, nextCount);
    }
  }

  for (const [uKey, count] of undirectedCounts.entries()) {
    if (count !== 2) {
      return { ok: false, reason: `non-manifold edge ${uKey} count=${count}` };
    }
  }

  for (const dKey of directedCounts.keys()) {
    const sep = dKey.indexOf('->');
    const rev = `${dKey.slice(sep + 2)}->${dKey.slice(0, sep)}`;
    if (!directedCounts.has(rev)) {
      return { ok: false, reason: `missing opposite half-edge for ${dKey}` };
    }
  }

  const euler = uniqueVertices.size - undirectedCounts.size + facePolygons.length;
  if (euler !== 2) {
    return { ok: false, reason: `euler=${euler} (V=${uniqueVertices.size}, E=${undirectedCounts.size}, F=${facePolygons.length})` };
  }

  return { ok: true, reason: '' };
};

describe('exhaustive UI-selectable three-point cuts (8cm cube, all 125,580 combinations)', () => {
  const distinctCuts = [];

  it('validates all 125,580 triples with zero open edges, Euler=2, exact vertex counts, and reduced fractions', () => {
    const indexMap = getDefaultIndexMap();
    const structure = buildCubeStructure({ indexMap });
    const built = buildObjectModelData({
      structure,
      size: { lx: EDGE_LENGTH, ly: EDGE_LENGTH, lz: EDGE_LENGTH },
      display: DEFAULT_DISPLAY
    });
    if (!built) throw new Error('Failed to build cube SSOT');
    const ssot = built.ssot;
    const topologyIndex = buildTopologyIndex(ssot);
    const resolver = new GeometryResolver({ size: ssot.meta.size, indexMap });

    const edgeList = Object.values(ssot.edges);
    const { points, vertexCoords } = buildUiSelectableSnapPoints(indexMap, edgeList);
    expect(points).toHaveLength(92);

    const cubeVertexList = Array.from({ length: 8 }, (_, i) => vertexCoords.get(`V:${i}`));
    const cubeEdgePairs = edgeList.map((e) => [
      Number(e.v0.slice(2)),
      Number(e.v1.slice(2))
    ]);

    let totalCombinations = 0;
    let validSplits = 0;
    let rejectedNonSplits = 0;
    const seenPlanes = new Set();

    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        for (let k = j + 1; k < points.length; k++) {
          totalCombinations++;
          const p0 = points[i];
          const p1 = points[j];
          const p2 = points[k];
          const snapIds = [p0.id, p1.id, p2.id];

          const oracle = evaluateOracle(p0.coord, p1.coord, p2.coord, cubeVertexList, cubeEdgePairs);
          const result = computeCutState(ssot, snapIds, resolver, { topologyIndex });

          if (!oracle.valid) {
            if (result !== null) {
              throw new Error(
                `Expected null for ${oracle.reason} cut [${snapIds.join(', ')}], got ${result.outlineRefs.length} outline vertices`
              );
            }
            rejectedNonSplits++;
            continue;
          }

          validSplits++;
          if (!result) {
            throw new Error(`Expected valid cut for [${snapIds.join(', ')}], got null`);
          }

          if (result.outlineRefs.length !== oracle.expectedVertexCount) {
            throw new Error(
              `Wrong vertex count for [${snapIds.join(', ')}]: expected ${oracle.expectedVertexCount}, got ${result.outlineRefs.length} (${result.outlineRefs.map((r) => r.id).join(', ')})`
            );
          }

          const cutFace = result.facePolygons.find((poly) => poly.type === 'cut');
          if (!cutFace || !cutFace.vertexIds || cutFace.vertexIds.length !== oracle.expectedVertexCount) {
            throw new Error(`Cut face vertex count mismatch for [${snapIds.join(', ')}]`);
          }

          const topoCheck = checkClosedOrientedManifold(result.facePolygons);
          if (!topoCheck.ok) {
            throw new Error(`Topology failure for [${snapIds.join(', ')}]: ${topoCheck.reason}`);
          }

          // Verify every intersection ratio is an exact reduced fraction satisfying the exact plane equation.
          for (let r = 0; r < result.outlineRefs.length; r++) {
            const ref = result.outlineRefs[r];
            if (ref.edgeId && ref.ratio) {
              const { numerator, denominator } = ref.ratio;
              if (numerator <= 0 || numerator >= denominator || gcdInt(numerator, denominator) !== 1) {
                throw new Error(
                  `Non-reduced or invalid ratio ${numerator}/${denominator} on ${ref.id} for [${snapIds.join(', ')}]`
                );
              }
              const edge = ssot.edges[ref.edgeId];
              const c0 = vertexCoords.get(edge.v0);
              const c1 = vertexCoords.get(edge.v1);
              const px = c0[0] * (denominator - numerator) + c1[0] * numerator;
              const py = c0[1] * (denominator - numerator) + c1[1] * numerator;
              const pz = c0[2] * (denominator - numerator) + c1[2] * numerator;
              const residual = oracle.a * px + oracle.b * py + oracle.c * pz - oracle.d * denominator;
              if (residual !== 0) {
                throw new Error(
                  `Intersection ${ref.id} does not lie exactly on plane for [${snapIds.join(', ')}] (residual=${residual})`
                );
              }
            }
          }

          // For every distinct plane, also run GeometryValidator and validate the flipped side.
          const g = gcdInt(gcdInt(oracle.a, oracle.b), gcdInt(oracle.c, oracle.d));
          let pa = oracle.a / g;
          let pb = oracle.b / g;
          let pc = oracle.c / g;
          let pd = oracle.d / g;
          if (pa < 0 || (pa === 0 && pb < 0) || (pa === 0 && pb === 0 && pc < 0)) {
            pa = -pa;
            pb = -pb;
            pc = -pc;
            pd = -pd;
          }
          const planeKey = `${pa},${pb},${pc},${pd}`;
          if (!seenPlanes.has(planeKey)) {
            seenPlanes.add(planeKey);
            const fullCheck = GeometryValidator.validateStructure(result.facePolygons, resolver);
            if (
              !fullCheck.isManifold ||
              !fullCheck.isOriented ||
              fullCheck.hasDegenerateFaces ||
              fullCheck.hasNonPlanarFaces ||
              fullCheck.eulerCharacteristic !== 2
            ) {
              throw new Error(
                `GeometryValidator failed for [${snapIds.join(', ')}]: ${fullCheck.details.join('; ')}`
              );
            }

            const flipped = computeCutState(ssot, snapIds, resolver, {
              topologyIndex,
              inverted: true
            });
            if (!flipped || flipped.outlineRefs.length !== oracle.expectedVertexCount) {
              throw new Error(`Flipped cut invalid for [${snapIds.join(', ')}]`);
            }
            distinctCuts.push({
              snapIds,
              size: ssot.meta.size,
              vertexCount: oracle.expectedVertexCount,
              kept: result.facePolygons,
              removed: flipped.facePolygons
            });
            const flippedCheck = GeometryValidator.validateStructure(flipped.facePolygons, resolver);
            if (
              !flippedCheck.isManifold ||
              !flippedCheck.isOriented ||
              flippedCheck.hasDegenerateFaces ||
              flippedCheck.hasNonPlanarFaces ||
              flippedCheck.eulerCharacteristic !== 2
            ) {
              throw new Error(
                `GeometryValidator failed on flipped side for [${snapIds.join(', ')}]: ${flippedCheck.details.join('; ')}`
              );
            }
          }
        }
      }
    }

    expect(totalCombinations).toBe(125580);
    expect(validSplits + rejectedNonSplits).toBe(125580);
    expect(validSplits).toBe(96828);
    expect(rejectedNonSplits).toBe(28752);
    expect(seenPlanes.size).toBeGreaterThan(1000);
  }, 60_000);

  // Reuses the cuts computed above, and is separate so that each test keeps its own time limit.
  it('names the shape and divides the volume exactly for every distinct plane', () => {
    expect(distinctCuts.length).toBeGreaterThan(1000);
    distinctCuts.forEach(({ snapIds, size, vertexCount, kept, removed }) => {
      const measurement = measureCut(kept, size);
      const expectedShapes = SHAPE_NAMES_BY_VERTICES[vertexCount];
      if (!measurement || !expectedShapes?.includes(measurement.shape)) {
        throw new Error(
          `Shape mismatch for [${snapIds.join(', ')}]: expected one of ${expectedShapes}, got ${measurement?.shape}`
        );
      }
      // The two sides are measured from different faces, so together they prove both volumes.
      const opposite = measureCut(removed, size);
      if (!opposite || !eqR(opposite.keptVolume, measurement.removedVolume)) {
        throw new Error(`Volumes of both sides do not add up for [${snapIds.join(', ')}]`);
      }
    });
  }, 60_000);
});

import * as THREE from 'three';
import { buildFaceAdjacency } from './cutFaceGraph.js';
import {
  canonicalizeSnapPointId,
  normalizeSnapPointId,
  parseSnapPointId,
  stringifySnapPointId,
} from '../geometry/snapPointId.js';
import { getDefaultIndexMap } from '../geometry/indexMap.js';
import {
  ZERO_R,
  addR,
  divR,
  lerpVec3R,
  negR,
  planeEvalR,
  planeFromPointsR,
  planeSignR,
  rat,
  signR,
  subR,
  vec3R,
  type PlaneR,
  type Rational,
  type Sign,
  type Vec3R,
} from '../geometry/rational.js';
import type {
  CutFacePolygon,
  CutSegmentMeta,
  IntersectionPoint,
  Ratio,
  SnapPointID,
} from '../types.js';
import type { ObjectCutAdjacency, SolidSSOT, TopologyIndex } from '../model/objectModel.js';
import { buildTopologyIndex } from '../model/topologyIndex.js';

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const RAW_EDGE_SNAP_RE = /^E:\d+-\d+@(\d+)\/(\d+)$/;

/**
 * Validates raw edge snap fraction digits with BigInt before parseSnapPointId converts them
 * with Number(...), preventing IEEE 754 precision loss from silently reducing unsafe ratios.
 */
export const hasSafeSnapPointFraction = (rawId: SnapPointID): boolean => {
  if (typeof rawId !== 'string') return false;
  const match = rawId.trim().match(RAW_EDGE_SNAP_RE);
  if (!match) return true;
  const numerator = BigInt(match[1]);
  const denominator = BigInt(match[2]);
  return (
    denominator > 0n &&
    numerator <= denominator &&
    numerator <= MAX_SAFE_BIGINT &&
    denominator <= MAX_SAFE_BIGINT
  );
};

export type CutComputationOptions = {
  topologyIndex?: TopologyIndex | null;
  keepPositiveOverride?: boolean | null;
  inverted?: boolean;
};

export type CutComputationResult = {
  intersections: IntersectionPoint[];
  outlineRefs: IntersectionPoint[];
  cutSegments: CutSegmentMeta[];
  facePolygons: CutFacePolygon[];
  faceAdjacency: ObjectCutAdjacency[];
  cutPlane: THREE.Plane;
  planePoint: THREE.Vector3;
  keepPositive: boolean;
  removedVertexIds: string[];
};

type CutResolverLike = {
  indexMap?: Record<string, { x: number; y: number; z: number }>;
  vertexSnapMap?: Record<string, SnapPointID>;
  resolveVertex: (vertexId: string) => THREE.Vector3 | null;
  resolveSnapPoint: (snapId: SnapPointID) => THREE.Vector3 | null;
};

type EdgeCrossing = {
  id: SnapPointID;
  edgeId: string;
  ratio: Ratio;
};

const isSolidSSOT = (solid: unknown): solid is SolidSSOT => {
  if (typeof solid !== 'object' || solid === null) return false;
  const candidate = solid as Record<string, unknown>;
  return (
    typeof candidate.meta === 'object' &&
    candidate.meta !== null &&
    typeof candidate.vertices === 'object' &&
    candidate.vertices !== null &&
    typeof candidate.edges === 'object' &&
    candidate.edges !== null &&
    typeof candidate.faces === 'object' &&
    candidate.faces !== null &&
    typeof candidate.getStructure !== 'function'
  );
};

const resolveVertexR = (
  vertexId: string,
  indexMap: Record<string, { x: number; y: number; z: number }>,
  vertexSnapMap: Record<string, SnapPointID>,
  visited: Set<string>
): Vec3R | null => {
  if (!vertexId.startsWith('V:') || visited.has(vertexId)) return null;
  const index = vertexId.slice(2);
  const sign = indexMap[index];
  if (sign) {
    if (!Number.isInteger(sign.x) || !Number.isInteger(sign.y) || !Number.isInteger(sign.z)) {
      return null;
    }
    return vec3R(rat(sign.x), rat(sign.y), rat(sign.z));
  }
  const mapped = vertexSnapMap[vertexId];
  if (!mapped) return null;
  visited.add(vertexId);
  const resolved = resolveSnapPointR(mapped, indexMap, vertexSnapMap, visited);
  visited.delete(vertexId);
  return resolved;
};

export const resolveSnapPointR = (
  snapId: SnapPointID,
  indexMap: Record<string, { x: number; y: number; z: number }>,
  vertexSnapMap: Record<string, SnapPointID>,
  visited: Set<string> = new Set()
): Vec3R | null => {
  if (!hasSafeSnapPointFraction(snapId)) return null;
  const parsed = normalizeSnapPointId(parseSnapPointId(snapId));
  if (!parsed) return null;

  if (parsed.type === 'vertex') {
    return resolveVertexR(`V:${parsed.vertexIndex}`, indexMap, vertexSnapMap, visited);
  }

  if (parsed.type === 'edge') {
    const parts = parsed.edgeIndex.split('-');
    if (parts.length !== 2) return null;
    const { numerator, denominator } = parsed.ratio;
    if (
      !Number.isSafeInteger(numerator) ||
      !Number.isSafeInteger(denominator) ||
      denominator <= 0 ||
      numerator < 0 ||
      numerator > denominator
    ) {
      return null;
    }
    const v0 = resolveVertexR(`V:${parts[0]}`, indexMap, vertexSnapMap, visited);
    const v1 = resolveVertexR(`V:${parts[1]}`, indexMap, vertexSnapMap, visited);
    if (!v0 || !v1) return null;
    return lerpVec3R(v0, v1, rat(numerator, denominator));
  }

  if (parsed.type === 'face') {
    const parts = parsed.faceIndex.split('-').filter((part) => part.length > 0);
    if (parts.length < 3) return null;
    let sumX: Rational = ZERO_R;
    let sumY: Rational = ZERO_R;
    let sumZ: Rational = ZERO_R;
    for (let i = 0; i < parts.length; i++) {
      const vId = parts[i].startsWith('V:') ? parts[i] : `V:${parts[i]}`;
      const v = resolveVertexR(vId, indexMap, vertexSnapMap, visited);
      if (!v) return null;
      sumX = addR(sumX, v.x);
      sumY = addR(sumY, v.y);
      sumZ = addR(sumZ, v.z);
    }
    const count = rat(parts.length);
    return vec3R(divR(sumX, count), divR(sumY, count), divR(sumZ, count));
  }

  return null;
};

const findEdgeBetweenVertices = (
  solid: SolidSSOT,
  v0: string,
  v1: string,
  topologyIndex: TopologyIndex
): string | null => {
  const edgeIds = topologyIndex.vertexToEdges[v0] || [];
  for (let i = 0; i < edgeIds.length; i++) {
    const edge = solid.edges[edgeIds[i]];
    if (!edge) continue;
    if ((edge.v0 === v0 && edge.v1 === v1) || (edge.v0 === v1 && edge.v1 === v0)) {
      return edge.id;
    }
  }
  return null;
};

const buildWorldCutPlane = (
  cutVertexIds: SnapPointID[],
  positiveVertexId: string,
  resolver: CutResolverLike
): { cutPlane: THREE.Plane; planePoint: THREE.Vector3 } | null => {
  if (cutVertexIds.length < 3) return null;
  const p0 = resolver.resolveSnapPoint(cutVertexIds[0]);
  const p1 = resolver.resolveSnapPoint(cutVertexIds[1]);
  const p2 = resolver.resolveSnapPoint(cutVertexIds[2]);
  if (!p0 || !p1 || !p2) return null;

  const cutPlane = new THREE.Plane().setFromCoplanarPoints(p0, p1, p2);
  if (cutPlane.normal.lengthSq() === 0) return null;

  // Match the world THREE.Plane normal sign to the exact rational plane's positive half-space.
  const positivePos = resolver.resolveVertex(positiveVertexId);
  if (positivePos && cutPlane.distanceToPoint(positivePos) < 0) {
    cutPlane.negate();
  }

  return { cutPlane, planePoint: p0.clone() };
};

/**
 * Single exact rational cut computation shared by the model, outline, markers, CSG, and explanation.
 *
 * All plane-side tests and edge intersections are evaluated in canonical normalized coordinates
 * using BigInt rationals (no epsilon, no 1/1000 rounding). Because any axis-aligned cuboid is an
 * affine image of the canonical cube, exact side tests, edge ratios, and topology are invariant
 * across arbitrary positive cuboid dimensions.
 */
export const computeCutState = (
  solid: SolidSSOT,
  snapIds: SnapPointID[],
  resolver: CutResolverLike | null,
  options: CutComputationOptions = {}
): CutComputationResult | null => {
  if (!isSolidSSOT(solid) || !Array.isArray(snapIds) || snapIds.length < 3 || !resolver) {
    return null;
  }

  const indexMap = resolver.indexMap || getDefaultIndexMap();
  const vertexSnapMap = resolver.vertexSnapMap || {};
  const topologyIndex = options.topologyIndex || buildTopologyIndex(solid);

  // 1. Resolve input snap points to exact rational canonical coordinates.
  const resolvedInputs: Vec3R[] = [];
  const selectedCanonicalIds = new Set<SnapPointID>();
  for (let i = 0; i < snapIds.length; i++) {
    const rawId = snapIds[i];
    if (typeof rawId !== 'string' || !hasSafeSnapPointFraction(rawId)) return null;
    const canonical = canonicalizeSnapPointId(rawId);
    if (!canonical) return null;
    const point = resolveSnapPointR(canonical, indexMap, vertexSnapMap);
    if (!point) return null;
    resolvedInputs.push(point);
    selectedCanonicalIds.add(canonical);
  }
  if (resolvedInputs.length < 3) return null;

  // 2. Construct exact integer plane from the first non-collinear triple.
  let plane: PlaneR | null = null;
  for (let i = 0; i < resolvedInputs.length && !plane; i++) {
    for (let j = i + 1; j < resolvedInputs.length && !plane; j++) {
      for (let k = j + 1; k < resolvedInputs.length && !plane; k++) {
        plane = planeFromPointsR(resolvedInputs[i], resolvedInputs[j], resolvedInputs[k]);
      }
    }
  }
  if (!plane) return null;

  // Verify any additional input points beyond 3 lie on the same plane.
  for (let i = 0; i < resolvedInputs.length; i++) {
    if (planeSignR(plane, resolvedInputs[i]) !== 0) return null;
  }

  // 3. Classify all vertices of the solid strictly against the exact plane.
  const vertexList = Object.values(solid.vertices);
  if (vertexList.length === 0) return null;

  const rawDistByVertex = new Map<string, Rational>();
  const rawSignByVertex = new Map<string, Sign>();
  let positiveCount = 0;
  let negativeCount = 0;
  let firstPositiveVertexId: string | null = null;

  for (let i = 0; i < vertexList.length; i++) {
    const v = vertexList[i];
    const pos = resolveVertexR(v.id, indexMap, vertexSnapMap, new Set());
    if (!pos) return null;
    const dist = planeEvalR(plane, pos);
    const s = signR(dist);
    rawDistByVertex.set(v.id, dist);
    rawSignByVertex.set(v.id, s);
    if (s > 0) {
      positiveCount++;
      if (!firstPositiveVertexId) firstPositiveVertexId = v.id;
    } else if (s < 0) {
      negativeCount++;
    }
  }

  // A plane intersects the interior of a convex polyhedron iff vertices exist strictly on both sides.
  // Planes coinciding with a face, touching an edge, or touching a single vertex do not split the solid.
  if (positiveCount === 0 || negativeCount === 0 || !firstPositiveVertexId) {
    return null;
  }

  // 4. Determine which side to keep (larger vertex count by default; flipped when inverted).
  const keepPositive =
    typeof options.keepPositiveOverride === 'boolean'
      ? options.keepPositiveOverride
      : (positiveCount > negativeCount) !== Boolean(options.inverted);

  const orientedDistByVertex = new Map<string, Rational>();
  const orientedSignByVertex = new Map<string, Sign>();
  const removedVertexIds: string[] = [];

  for (let i = 0; i < vertexList.length; i++) {
    const vid = vertexList[i].id;
    const rawDist = rawDistByVertex.get(vid);
    const rawSign = rawSignByVertex.get(vid);
    if (rawDist === undefined || rawSign === undefined) return null;
    const dist = keepPositive ? rawDist : negR(rawDist);
    const s: Sign = keepPositive ? rawSign : (rawSign === 0 ? 0 : (rawSign === 1 ? -1 : 1));
    orientedDistByVertex.set(vid, dist);
    orientedSignByVertex.set(vid, s);
    if (s < 0) removedVertexIds.push(vid);
  }

  // 5. Compute exact edge crossings once per strictly-crossed edge.
  const edgeCrossings = new Map<string, EdgeCrossing>();
  const crossingById = new Map<SnapPointID, EdgeCrossing>();
  const onPlaneVertexIds = new Set<SnapPointID>();

  for (const [vid, s] of orientedSignByVertex.entries()) {
    if (s === 0) onPlaneVertexIds.add(vid);
  }

  const edges = Object.values(solid.edges);
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const d0 = orientedDistByVertex.get(edge.v0);
    const d1 = orientedDistByVertex.get(edge.v1);
    const s0 = orientedSignByVertex.get(edge.v0);
    const s1 = orientedSignByVertex.get(edge.v1);
    if (d0 === undefined || d1 === undefined || s0 === undefined || s1 === undefined) return null;

    if ((s0 > 0 && s1 < 0) || (s0 < 0 && s1 > 0)) {
      const t = divR(d0, subR(d0, d1));
      if (t.n <= 0n || t.n >= t.d || t.n > MAX_SAFE_BIGINT || t.d > MAX_SAFE_BIGINT) {
        return null;
      }
      const v0Raw = edge.v0.startsWith('V:') ? edge.v0.slice(2) : edge.v0;
      const v1Raw = edge.v1.startsWith('V:') ? edge.v1.slice(2) : edge.v1;
      const normalized = normalizeSnapPointId({
        type: 'edge',
        edgeIndex: `${v0Raw}-${v1Raw}`,
        ratio: { numerator: Number(t.n), denominator: Number(t.d) },
      });
      if (!normalized || normalized.type !== 'edge') return null;
      const rawSnapId = stringifySnapPointId(normalized);
      const id = rawSnapId ? canonicalizeSnapPointId(rawSnapId) : null;
      if (!id) return null;

      const crossing: EdgeCrossing = {
        id,
        edgeId: `E:${normalized.edgeIndex}`,
        ratio: { ...normalized.ratio },
      };
      edgeCrossings.set(edge.id, crossing);
      crossingById.set(id, crossing);
      onPlaneVertexIds.add(id);
    }
  }

  // 6. Clip each original CCW face against orientedDist >= 0 and collect unpaired cut-plane half-edges.
  const facePolygons: CutFacePolygon[] = [];
  // Maps cut-face directed edge start -> { end, sourceFaceId } by reversing each kept face's cut-plane half-edge.
  const cutHalfEdgeNext = new Map<SnapPointID, { next: SnapPointID; sourceFaceId: string }>();

  const faces = Object.values(solid.faces);
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    const vIds = face.vertices;
    if (!Array.isArray(vIds) || vIds.length < 3) continue;

    // Discard faces with no strictly kept vertex (lying entirely in <= 0, contributing zero area).
    let hasStrictlyInside = false;
    for (let i = 0; i < vIds.length; i++) {
      if ((orientedSignByVertex.get(vIds[i]) ?? 0) > 0) {
        hasStrictlyInside = true;
        break;
      }
    }
    if (!hasStrictlyInside) continue;

    const clipped: SnapPointID[] = [];
    for (let i = 0; i < vIds.length; i++) {
      const u = vIds[i];
      const v = vIds[(i + 1) % vIds.length];
      const su = orientedSignByVertex.get(u);
      const sv = orientedSignByVertex.get(v);
      if (su === undefined || sv === undefined) return null;

      if (su >= 0 && sv >= 0) {
        clipped.push(v);
      } else if (su > 0 && sv < 0) {
        const edgeId = findEdgeBetweenVertices(solid, u, v, topologyIndex);
        const crossing = edgeId ? edgeCrossings.get(edgeId) : undefined;
        if (!crossing) return null;
        clipped.push(crossing.id);
      } else if (su < 0 && sv > 0) {
        const edgeId = findEdgeBetweenVertices(solid, u, v, topologyIndex);
        const crossing = edgeId ? edgeCrossings.get(edgeId) : undefined;
        if (!crossing) return null;
        clipped.push(crossing.id);
        clipped.push(v);
      } else if (su < 0 && sv === 0) {
        clipped.push(v);
      }
    }

    const compact: SnapPointID[] = [];
    for (let i = 0; i < clipped.length; i++) {
      const id = clipped[i];
      if (compact.length === 0 || compact[compact.length - 1] !== id) {
        compact.push(id);
      }
    }
    if (compact.length >= 2 && compact[0] === compact[compact.length - 1]) {
      compact.pop();
    }
    if (compact.length < 3) continue;

    facePolygons.push({
      faceId: face.id,
      type: 'original',
      sourceFaceId: face.id,
      vertexIds: compact,
    });

    // Any directed edge (a -> b) of a kept face whose endpoints both lie on the cut plane
    // must be paired with the reversed edge (b -> a) on the cut face polygon.
    for (let i = 0; i < compact.length; i++) {
      const a = compact[i];
      const b = compact[(i + 1) % compact.length];
      if (onPlaneVertexIds.has(a) && onPlaneVertexIds.has(b)) {
        if (cutHalfEdgeNext.has(b)) {
          // Non-manifold cut boundary should be impossible for a convex polyhedron.
          return null;
        }
        cutHalfEdgeNext.set(b, { next: a, sourceFaceId: face.id });
      }
    }
  }

  // 7. Trace the single closed CCW cut-face polygon cycle from the reversed cut-plane half-edges.
  if (cutHalfEdgeNext.size < 3) return null;
  const startId = Array.from(cutHalfEdgeNext.keys()).sort()[0];
  const cutVertexIds: SnapPointID[] = [];
  const cutSegments: CutSegmentMeta[] = [];
  const visitedCycle = new Set<SnapPointID>();
  let current = startId;

  for (let step = 0; step < cutHalfEdgeNext.size; step++) {
    if (visitedCycle.has(current)) return null;
    visitedCycle.add(current);
    cutVertexIds.push(current);
    const edgeInfo = cutHalfEdgeNext.get(current);
    if (!edgeInfo) return null;
    cutSegments.push({
      startId: current,
      endId: edgeInfo.next,
      faceIds: [edgeInfo.sourceFaceId],
    });
    current = edgeInfo.next;
  }

  if (current !== startId || cutVertexIds.length !== cutHalfEdgeNext.size || cutVertexIds.length < 3) {
    return null;
  }

  facePolygons.push({
    faceId: 'F:cut',
    type: 'cut',
    vertexIds: cutVertexIds,
  });

  // 8. Build unified outlineRefs & intersections strictly from the cut-polygon vertices.
  const outlineRefs: IntersectionPoint[] = cutVertexIds.map((id) => {
    const type: 'snap' | 'intersection' = selectedCanonicalIds.has(id) ? 'snap' : 'intersection';
    const crossing = crossingById.get(id);
    if (crossing) {
      const edgeFaces = topologyIndex.edgeToFaces[crossing.edgeId];
      return {
        id,
        type,
        edgeId: crossing.edgeId,
        ratio: { ...crossing.ratio },
        faceIds: edgeFaces ? edgeFaces.slice() : undefined,
      };
    }
    const vertexFaces = topologyIndex.vertexToFaces[id];
    return {
      id,
      type,
      faceIds: vertexFaces ? vertexFaces.slice() : undefined,
    };
  });

  const intersections: IntersectionPoint[] = outlineRefs.map((ref) => ({
    ...ref,
    ratio: ref.ratio ? { ...ref.ratio } : undefined,
    faceIds: ref.faceIds ? ref.faceIds.slice() : undefined,
  }));

  // Every adjacent pair of faces in a cut convex cuboid meets at a non-flat dihedral angle.
  const faceAdjacency: ObjectCutAdjacency[] = buildFaceAdjacency(facePolygons).map((entry) => ({
    ...entry,
    hingeType: 'edge' as const,
  }));

  // 9. Derive world-space THREE.Plane for CSG visualization only.
  const worldPlane = buildWorldCutPlane(cutVertexIds, firstPositiveVertexId, resolver);
  if (!worldPlane) return null;

  return {
    intersections,
    outlineRefs,
    cutSegments,
    facePolygons,
    faceAdjacency,
    cutPlane: worldPlane.cutPlane,
    planePoint: worldPlane.planePoint,
    keepPositive,
    removedVertexIds,
  };
};

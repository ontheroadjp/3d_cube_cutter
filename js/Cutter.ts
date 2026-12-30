import * as THREE from 'three';
import { normalizeSnapPointId, parseSnapPointId } from './geometry/snapPointId.js';
import type {
  CutFacePolygon,
  CutResult,
  CutSegmentMeta,
  IntersectionPoint,
  Ratio,
  SnapPointID,
} from './types.js';
import type { ObjectCutAdjacency, SolidSSOT, TopologyIndex } from './model/objectModel.js';
import { CutCSG } from './cutter/CutCSG.js';
import { CutVisualization } from './cutter/CutVisualization.js';
import { computeCutState, type CutComputationResult } from './cutter/CutComputation.js';

type CutResolverLike = {
  indexMap?: Record<string, { x: number; y: number; z: number }>;
  vertexSnapMap?: Record<string, SnapPointID>;
  resolveVertex: (vertexId: string) => THREE.Vector3 | null;
  resolveEdge?: (edgeId: string) => { start: THREE.Vector3; end: THREE.Vector3; length: number } | null;
  resolveSnapPoint: (snapId: SnapPointID) => THREE.Vector3 | null;
};

const isExactMidpoint = (ratio: Ratio | undefined): boolean => {
  if (!ratio || !ratio.denominator) return false;
  return ratio.numerator * 2 === ratio.denominator;
};

export class Cutter {
  scene: THREE.Scene;
  resultMesh: THREE.Mesh | null;
  removedMesh: THREE.Mesh | null;
  cornerMarker: THREE.Mesh | null;
  csg: CutCSG;
  visualization: CutVisualization;
  isTransparent: boolean;
  cutInverted: boolean;
  lastSnapIds: SnapPointID[] | null;
  lastResolver: CutResolverLike | null;
  lastTopologyIndex: TopologyIndex | null;
  lastCube: SolidSSOT | null;
  lastCutResult: CutComputationResult | null;
  intersectionRefs: IntersectionPoint[];
  outlineRefs: IntersectionPoint[];
  cutSegments: CutSegmentMeta[];
  cutPlane: THREE.Plane | null;
  keepPositiveSide: boolean | null;
  debug: boolean;
  visible: boolean;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.resultMesh = null;
    this.removedMesh = null;
    this.cornerMarker = null;
    this.csg = new CutCSG();
    this.visualization = new CutVisualization(scene);
    this.isTransparent = true;
    this.cutInverted = false;
    this.lastSnapIds = null;
    this.lastResolver = null;
    this.lastTopologyIndex = null;
    this.lastCube = null;
    this.lastCutResult = null;
    this.intersectionRefs = [];
    this.outlineRefs = [];
    this.cutSegments = [];
    this.cutPlane = null;
    this.keepPositiveSide = null;
    this.debug = false;
    this.visible = true;
  }

  get evaluator() {
    return this.csg.evaluator;
  }

  get outline() {
    return this.visualization.outline;
  }

  set outline(value: THREE.Line | null) {
    this.visualization.outline = value;
  }

  get vertexMarkers() {
    return this.visualization.vertexMarkers;
  }

  set vertexMarkers(value: THREE.Object3D[]) {
    this.visualization.vertexMarkers = value;
  }

  setDebug(debug: boolean) {
    this.debug = !!debug;
  }

  setTopologyIndex(topologyIndex: TopologyIndex | null) {
    this.lastTopologyIndex = topologyIndex;
  }

  setShowNormalHelper(visible: boolean) {
    this.visualization.setShowNormalHelper(visible, this.resultMesh);
  }

  resolveIntersectionPosition(
    ref: IntersectionPoint,
    resolverOverride: CutResolverLike | null = null
  ): THREE.Vector3 | null {
    if (!ref) return null;
    const resolver = resolverOverride || this.lastResolver;
    if (!resolver || !ref.id) return null;
    return resolver.resolveSnapPoint(ref.id) || null;
  }

  ensureCutOverlayGroup() {
    this.visualization.ensureCutOverlayGroup();
  }

  /** Returns a copy of the cut face normal that points out of the kept solid. */
  getCutFaceNormal(): THREE.Vector3 | null {
    if (!this.cutPlane) return null;
    const normal = this.cutPlane.normal.clone();
    // The plane normal follows the input points, not the kept side: when the positive side
    // is kept, it points into the solid (#226).
    return this.keepPositiveSide ? normal.negate() : normal;
  }

  setTransparency(transparent: boolean) {
    this.isTransparent = transparent;
    const updateMat = (mesh: THREE.Mesh | null) => {
      if (!mesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((mat: THREE.Material) => {
        if (mat.name !== 'cutFace') {
          mat.transparent = transparent;
          mat.opacity = transparent ? 0.4 : 1.0;
          mat.depthWrite = !transparent;
          mat.needsUpdate = true;
        }
      });
    };
    updateMat(this.resultMesh);
    updateMat(this.removedMesh);
  }

  isCutInverted() {
    return this.cutInverted;
  }

  getLastSnapIds() {
    return this.lastSnapIds ? this.lastSnapIds.slice() : null;
  }

  setCutInverted(inverted: boolean, rerun = true) {
    const next = !!inverted;
    if (this.cutInverted === next) return;
    this.cutInverted = next;
    if (!rerun) return;
    if (this.lastCube && this.lastSnapIds && this.lastResolver) {
      this.cut(this.lastCube, this.lastSnapIds, this.lastResolver);
    }
  }

  flipCut() {
    this.cutInverted = !this.cutInverted;
    if (this.lastCube && this.lastSnapIds && this.lastResolver) {
      this.cut(this.lastCube, this.lastSnapIds, this.lastResolver);
    }
  }

  cut(
    solid: SolidSSOT,
    snapIds: SnapPointID[],
    resolver: CutResolverLike | null = null,
    options: {
      previewOnly?: boolean;
      suppressOutline?: boolean;
      suppressMarkers?: boolean;
    } = {}
  ): boolean {
    const topologyIndex = this.lastTopologyIndex;
    this.reset();
    this.lastTopologyIndex = topologyIndex;

    const previewOnly = !!options.previewOnly;
    const suppressOutline = !!options.suppressOutline;
    const suppressMarkers = !!options.suppressMarkers;

    if (!solid || !snapIds || snapIds.length < 3 || !resolver) return false;

    const cutState = computeCutState(solid, snapIds, resolver, {
      topologyIndex,
      inverted: this.cutInverted,
    });
    if (!cutState) {
      console.warn('有効な切断面を定義できませんでした。選択した点が一直線上または同一面上にある可能性があります。');
      return false;
    }

    this.lastCube = solid;
    this.lastSnapIds = snapIds.slice();
    this.lastResolver = resolver;
    this.lastCutResult = cutState;
    this.cutPlane = cutState.cutPlane;
    this.keepPositiveSide = cutState.keepPositive;
    this.intersectionRefs = cutState.intersections;
    this.outlineRefs = cutState.outlineRefs;
    this.cutSegments = cutState.cutSegments;

    if (!previewOnly) {
      if (!suppressMarkers && this.debug) {
        cutState.removedVertexIds.forEach((vertexId) => {
          const pos = resolver.resolveVertex(vertexId);
          if (pos) {
            this.visualization.addMarker(pos, 0xff0000, false);
          }
        });
      }

      const csgResult = this.csg.applyCut({
        solid,
        plane: cutState.cutPlane,
        planePoint: cutState.planePoint,
        cutNegative: cutState.keepPositive,
        isTransparent: this.isTransparent,
        scene: this.scene,
      });
      if (csgResult) {
        this.resultMesh = csgResult.resultMesh;
        this.removedMesh = csgResult.removedMesh;
        // Cube renders the kept solid from ObjectModel; CSG resultMesh is kept hidden.
        this.resultMesh.visible = false;
        this.visualization.refreshNormalHelper(this.resultMesh);
      }
    }

    this.updateEdgeHighlightsFromRefs(solid, cutState.intersections, resolver, topologyIndex);

    if (!suppressOutline) {
      const outlinePoints = cutState.outlineRefs
        .map((ref) => this.resolveIntersectionPosition(ref, resolver))
        .filter((pos): pos is THREE.Vector3 => pos instanceof THREE.Vector3);
      if (outlinePoints.length >= 3) {
        this.visualization.updateOutline(outlinePoints);
      }
    }

    if (!suppressMarkers) {
      this.updateCutPointMarkers(cutState.intersections);
    }

    return true;
  }

  private updateEdgeHighlightsFromRefs(
    solid: SolidSSOT,
    intersections: IntersectionPoint[],
    resolver: CutResolverLike,
    topologyIndex: TopologyIndex | null
  ) {
    if (!resolver.resolveEdge) return;
    const edgeIds = new Map<string, { hasMidpoint: boolean }>();

    intersections.forEach((ref) => {
      if (!ref || !ref.id) return;
      const parsed = normalizeSnapPointId(parseSnapPointId(ref.id));
      if (!parsed) return;

      if (parsed.type === 'edge') {
        const edgeId = `E:${parsed.edgeIndex}`;
        if (!edgeIds.has(edgeId)) edgeIds.set(edgeId, { hasMidpoint: false });
        if (isExactMidpoint(parsed.ratio)) {
          const entry = edgeIds.get(edgeId);
          if (entry) entry.hasMidpoint = true;
        }
        return;
      }

      if (parsed.type === 'vertex') {
        const vId = `V:${parsed.vertexIndex}`;
        const connectedEdges = topologyIndex ? topologyIndex.vertexToEdges[vId] : null;
        if (connectedEdges && connectedEdges.length) {
          connectedEdges.forEach((edgeId) => {
            if (!edgeIds.has(edgeId)) edgeIds.set(edgeId, { hasMidpoint: false });
          });
        } else {
          Object.values(solid.edges).forEach((edge) => {
            if (edge.v0 === vId || edge.v1 === vId) {
              if (!edgeIds.has(edge.id)) edgeIds.set(edge.id, { hasMidpoint: false });
            }
          });
        }
      }
    });

    const edgeMetaList = Array.from(edgeIds.entries()).map(([edgeId, meta]) => ({
      edgeId,
      hasMidpoint: meta.hasMidpoint,
    }));
    this.visualization.updateEdgeHighlights(edgeMetaList, resolver);
  }

  toggleSurface(visible: boolean) {
    if (this.resultMesh && Array.isArray(this.resultMesh.material)) {
      const mat = this.resultMesh.material[1] as THREE.Material;
      if (mat) mat.visible = visible;
    }
  }

  getIntersectionRefs(): IntersectionPoint[] {
    return this.intersectionRefs;
  }

  getOutlineRefs(): IntersectionPoint[] {
    return this.outlineRefs;
  }

  getCutSegments(): CutSegmentMeta[] {
    return this.cutSegments.slice();
  }

  resolveCutSegments(resolverOverride: CutResolverLike | null = null) {
    const activeResolver = resolverOverride || this.lastResolver;
    if (!activeResolver) return [];
    return this.cutSegments
      .map((seg) => {
        const start = activeResolver.resolveSnapPoint(seg.startId);
        const end = activeResolver.resolveSnapPoint(seg.endId);
        if (!start || !end) return null;
        return {
          startId: seg.startId,
          endId: seg.endId,
          start,
          end,
          faceIds: seg.faceIds,
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);
  }

  getCutState(): CutComputationResult | null {
    return this.lastCutResult;
  }

  getResultFacePolygons(): CutFacePolygon[] {
    return this.lastCutResult ? this.lastCutResult.facePolygons.slice() : [];
  }

  getResultFaceAdjacency(): ObjectCutAdjacency[] {
    return this.lastCutResult ? this.lastCutResult.faceAdjacency.slice() : [];
  }

  getCutResult(): CutResult {
    return {
      outline: { points: this.outlineRefs.slice() },
      intersections: this.intersectionRefs.slice(),
      cutSegments: this.getCutSegments(),
    };
  }

  togglePyramid(visible: boolean) {
    if (this.removedMesh) {
      // Unfolding hides the cut via this.visible; display updates must not reveal removedMesh over the net (#235).
      this.removedMesh.visible = this.visible && visible;
    }
  }

  setCutPointsVisible(visible: boolean) {
    this.visualization.setCutPointsVisible(visible);
  }

  clearCutPointMarkers() {
    this.visualization.clearCutPointMarkers();
  }

  updateCutPointMarkers(intersections: IntersectionPoint[]) {
    this.clearCutPointMarkers();
    if (!intersections || !intersections.length) return;
    const selectionIds = new Set(
      intersections
        .filter((ref) => ref.type === 'snap' && ref.id)
        .map((ref) => ref.id)
    );
    const created = new Set<string>();
    intersections
      .filter((ref) => ref.type === 'intersection' && ref.id)
      .forEach((ref) => {
        if (selectionIds.has(ref.id) || created.has(ref.id)) return;
        const position = this.resolveIntersectionPosition(ref);
        if (!(position instanceof THREE.Vector3)) return;
        const parsed = normalizeSnapPointId(parseSnapPointId(ref.id));
        const ratio = parsed && parsed.type === 'edge' ? parsed.ratio : undefined;
        const isMidpoint = isExactMidpoint(ratio);
        const markerColor = isMidpoint ? 0x00ff00 : 0xffff00;
        const marker = this.visualization.addMarker(position.clone(), markerColor, isMidpoint);
        const edgeId = ref.edgeId
          ? (ref.edgeId.startsWith('E:') ? ref.edgeId : `E:${ref.edgeId}`)
          : (parsed && parsed.type === 'edge' ? `E:${parsed.edgeIndex}` : null);
        // PointerInput.previewCutPoint uses this metadata to show split edge lengths on hover (#235).
        marker.userData = {
          type: 'cutPoint',
          edgeId,
          snapId: ref.id,
          ratio: ratio ?? ref.ratio ?? null,
        };
        created.add(ref.id);
      });
    this.visualization.setCutPointsVisible(this.visualization.getCutPointsVisible());
  }

  setCutLineColorize(enabled: boolean) {
    this.visualization.setCutLineColorize(enabled);
  }

  setEdgeHighlightColorResolver(resolver: ((edgeId: string) => number) | null) {
    this.visualization.setEdgeHighlightColorResolver(resolver);
  }

  refreshEdgeHighlightColors() {
    this.visualization.refreshEdgeHighlightColors();
  }

  updateOverlayVisibility() {
    this.visualization.setVisible(this.visible);
  }

  setVisible(visible: boolean) {
    this.visible = !!visible;
    if (this.resultMesh) this.resultMesh.visible = false;
    if (this.removedMesh) this.removedMesh.visible = visible;
    this.visualization.setVisible(this.visible);
  }

  reset() {
    if (this.resultMesh) {
      this.scene.remove(this.resultMesh);
      this.resultMesh.geometry.dispose();
      this.resultMesh = null;
    }
    if (this.removedMesh) {
      this.scene.remove(this.removedMesh);
      this.removedMesh.geometry.dispose();
      this.removedMesh = null;
    }
    this.visualization.reset();

    this.lastCube = null;
    this.lastResolver = null;
    this.lastSnapIds = null;
    this.lastTopologyIndex = null;
    this.lastCutResult = null;
    this.intersectionRefs = [];
    this.outlineRefs = [];
    this.cutSegments = [];
    this.cutPlane = null;
    this.keepPositiveSide = null;
  }

  resetInversion() {
    this.cutInverted = false;
  }

  computeCutState(
    solid: SolidSSOT,
    snapIds: SnapPointID[],
    resolver: CutResolverLike | null
  ): CutComputationResult | null {
    return computeCutState(solid, snapIds, resolver, {
      topologyIndex: this.lastTopologyIndex,
      keepPositiveOverride: this.keepPositiveSide,
      inverted: this.cutInverted,
    });
  }
}

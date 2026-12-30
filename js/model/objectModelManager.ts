import type { CutFacePolygon, DisplayState, IntersectionPoint, SnapPointID } from '../types.js';
import * as THREE from 'three';
import type { Cube } from '../Cube.js';
import type { GeometryResolver } from '../geometry/GeometryResolver.js';
import type { UIManager } from '../UIManager.js';

type SelectionLike = {
  toggleVertexLabels: (visible: boolean) => void;
  setEdgeLabelMode: (mode: DisplayState['edgeLabelMode']) => void;
  setCutPointsVisible?: (visible: boolean) => void;
};
import {
  type CutInput,
  type CutPresentation,
  type ObjectCutAdjacency,
  type ObjectCutSegment,
  type CutDerived,
  type ObjectModel,
  type ObjectNetFace,
  type ObjectNetState,
  type SolidSSOT,
  type TopologyIndex,
  type VertexID,
  type EdgeID,
  type FaceID,
  type VertexSSOT,
  type EdgeSSOT,
  type FaceSSOT,
  type VertexPresentation,
  type EdgePresentation,
  type FacePresentation,
  createDefaultFacePresentation,
  createDefaultVertexPresentation,
  createDefaultEdgePresentation,
  createDefaultNetDerived
} from './objectModel.js';
import { buildObjectModelData } from './objectModelBuilder.js';
import { buildTopologyIndex } from './topologyIndex.js';
import { canonicalizeSnapPointId, normalizeSnapPointId, parseSnapPointId } from '../geometry/snapPointId.js';
import { buildCubeStructure } from '../structure/structureModel.js';

const DEFAULT_DISPLAY: DisplayState = {
  showVertexLabels: true,
  showFaceLabels: true,
  edgeLabelMode: 'visible',
  showCutSurface: true,
  showPyramid: false,
  cubeTransparent: false,
  showCutPoints: true,
  colorizeCutLines: false,
  showNormalHelper: false,
  faceColorTheme: 'blue'
};

// Helper to create default empty cut derived
const createDefaultCutDerived = (): CutDerived => ({
  showCutSurface: true,
  intersections: [],
  outlineRefs: [],
  cutSegments: [],
  facePolygons: [],
  faceAdjacency: [],
  vertexSnapMap: {},
  solid: null,
  presentation: null,
  topologyIndex: null
});


export type EngineEvent =
  | { type: "SSOT_UPDATED"; payload?: ObjectModel }
  | { type: "DERIVED_UPDATED"; payload?: any }
  | { type: "CUT_RESULT_UPDATED"; payload?: any }
  | { type: "NET_DERIVED_UPDATED"; payload?: any }
  | { type: "ERROR"; message: string };

type Listener = (event: EngineEvent) => void;

export class ObjectModelManager {
  cube: Cube;
  resolver: GeometryResolver;
  ui: UIManager | null;
  selection: SelectionLike | null;
  model: ObjectModel | null;
  
  // Local caches are removed in favor of model.derived
  
  private listeners: Listener[] = [];

  constructor({
    cube,
    resolver,
    ui,
    selection
  }: {
    cube: Cube;
    resolver: GeometryResolver;
    ui?: UIManager | null;
    selection?: SelectionLike | null;
  }) {
    this.cube = cube;
    this.resolver = resolver;
    this.ui = ui || null;
    this.selection = selection || null;
    this.model = null;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify(event: EngineEvent) {
    this.listeners.forEach(l => l(event));
  }

  private rebuildTopologyIndex() {
    if (!this.model) return;
    this.model.derived.topologyIndex = buildTopologyIndex(this.model.ssot);
  }

  private buildStructure() {
    const defaultLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const indexMap = this.cube.getIndexMap();
    const indices = indexMap
      ? Object.keys(indexMap).map(Number).sort((a, b) => a - b)
      : Array.from({ length: defaultLabels.length }, (_, i) => i);
    const fallbackLabelMap: Record<number, string> = {};
    indices.forEach((index, i) => {
      fallbackLabelMap[index] = defaultLabels[i] || `V${index}`;
    });
    const labelMap = typeof this.cube.getVertexLabelMap === 'function'
      ? this.cube.getVertexLabelMap()
      : null;
    return this.cube.getStructure()
      || buildCubeStructure({ indexMap, labelMap, fallbackLabelMap });
  }

  /**
   * Applies the cube's current label map without rebuilding, so the cut and net are kept.
   */
  refreshVertexLabels() {
    const model = this.model;
    if (!model) return;
    const cutVertices = model.derived.cut?.presentation?.vertices;
    this.buildStructure().vertices.forEach(({ id, label }) => {
      model.presentation.vertices[id].label = label;
      // A cut removes some original vertices from the derived solid.
      const cutVertex = cutVertices?.[id];
      if (cutVertex) cutVertex.label = label;
    });
    this.notify({ type: "SSOT_UPDATED", payload: model });
  }

  getVertexLabel(vertexId: VertexID): string {
    return this.model?.presentation.vertices[vertexId]?.label ?? vertexId;
  }

  build(displayOverride?: DisplayState) {
    const structure = this.buildStructure();
    const display = displayOverride || (this.ui ? this.ui.getDisplayState() : DEFAULT_DISPLAY);
    
    const built = buildObjectModelData({
      structure,
      size: this.cube.getSize(),
      display
    });

    if (!built) {
      this.model = null;
      this.notify({ type: "ERROR", message: "Failed to build solid model" });
      return null;
    }

    this.model = {
      ssot: built.ssot,
      cutInput: null,
      presentation: built.presentation,
      derived: {
        cut: createDefaultCutDerived(),
        net: createDefaultNetDerived(),
        topologyIndex: buildTopologyIndex(built.ssot)
      }
    };
    this.resolver.setVertexSnapMap(null);
    
    // Sync cut surface visibility
    if (this.model.derived.cut) {
        this.model.derived.cut.showCutSurface = display.showCutSurface;
    }

    this.notify({ type: "SSOT_UPDATED", payload: this.model });
    return this.model;
  }

  syncFromCube() {
    const display = this.ui ? this.ui.getDisplayState() : DEFAULT_DISPLAY;
    return this.build(display);
  }

  setDisplay(display: DisplayState) {
    if (!this.model) {
      this.build(display);
      return;
    }
    // Update Presentation
    this.model.presentation.display = { ...display };
    
    // Update Derived (if relevant)
    if (this.model.derived.cut) {
      this.model.derived.cut.showCutSurface = display.showCutSurface;
    }
    
    this.notify({ type: "SSOT_UPDATED", payload: this.model });
  }

  applyDisplayToView(displayOverride?: DisplayState) {
    const display = displayOverride
      || (this.model ? this.model.presentation.display : null)
      || (this.ui ? this.ui.getDisplayState() : DEFAULT_DISPLAY);
    
    this.cube.toggleVertexLabels(display.showVertexLabels);
    this.cube.toggleFaceLabels(display.showFaceLabels);
    this.cube.setFaceColorTheme(display.faceColorTheme || 'colorful');
    if (this.selection) {
      this.selection.toggleVertexLabels(display.showVertexLabels);
      this.selection.setEdgeLabelMode(display.edgeLabelMode);
    }
    this.cube.setEdgeLabelMode(display.edgeLabelMode);
    this.cube.toggleTransparency(display.cubeTransparent);
  }

  getDisplayState() {
    return (this.model ? this.model.presentation.display : null)
      || (this.ui ? this.ui.getDisplayState() : DEFAULT_DISPLAY);
  }

  applyTransparencyToView(displayOverride?: DisplayState) {
    const display = displayOverride
      || (this.model ? this.model.presentation.display : null)
      || (this.ui ? this.ui.getDisplayState() : DEFAULT_DISPLAY);
    this.cube.toggleTransparency(display.cubeTransparent);
  }

  applyCutDisplayToView({ cutter }: { cutter: { toggleSurface: (visible: boolean) => void; togglePyramid: (visible: boolean) => void; setCutPointsVisible: (visible: boolean) => void; setCutLineColorize: (enabled: boolean) => void; setShowNormalHelper: (visible: boolean) => void } }) {
    const display = this.model ? this.model.presentation.display : null;
    if (!display) return;
    
    const showCutSurface = this.model && this.model.derived.cut ? this.model.derived.cut.showCutSurface : display.showCutSurface;
    this.cube.setCutFaceVisible(showCutSurface);
    cutter.toggleSurface(showCutSurface);
    cutter.togglePyramid(display.showPyramid);
    cutter.setCutPointsVisible(display.showCutPoints);
    // Keep markers selected before a cut visible even when cut points are turned off (#235).
    this.selection?.setCutPointsVisible?.(this.model?.cutInput ? display.showCutPoints : true);
    cutter.setCutLineColorize(display.colorizeCutLines);
    cutter.setShowNormalHelper(display.showNormalHelper);
  }

  resetCutFlags() {
    if (!this.model) return;
    const { vertices, edges } = this.model.presentation;
    
    Object.values(vertices).forEach(v => {
      v.isCutPoint = false;
    });
    Object.values(edges).forEach(e => {
      e.hasCutPoint = false;
      e.isMidpointCut = false;
      e.isCutEdge = false;
    });
  }

  applyCutIntersections(intersections: IntersectionPoint[]) {
    if (!this.model) return;
    this.resetCutFlags();
    
    const normalized = Array.isArray(intersections)
      ? intersections
          .map(ref => {
            if (!ref || !ref.id) return null;
            return { ...ref }; // Simple clone
          })
          .filter(Boolean)
      : [];
      
    // Update Derived
    if (!this.model.derived.cut) this.model.derived.cut = createDefaultCutDerived();
    this.model.derived.cut.intersections = normalized as IntersectionPoint[];
    
    // Update Presentation based on Intersections
    const { vertices: presVertices, edges: presEdges } = this.model.presentation;
    const { vertices: ssotVertices, edges: ssotEdges } = this.model.ssot;
    
    normalized.forEach(ref => {
      if (!ref) return;
      const parsed = normalizeSnapPointId(parseSnapPointId(ref.id));
      if (!parsed) return;

      if (parsed.type === 'vertex') {
        const vertexId = `V:${parsed.vertexIndex}`;
        const presV = presVertices[vertexId];
        if (presV) presV.isCutPoint = true;
        
        // Find edges connected to this vertex
        Object.values(ssotEdges).forEach(edge => {
          if (edge.v0 === vertexId || edge.v1 === vertexId) {
             const presE = presEdges[edge.id];
             if (presE) {
                 presE.hasCutPoint = true;
                 presE.isCutEdge = true;
             }
          }
        });
        return;
      }

      if (parsed.type === 'edge') {
        const edgeId = `E:${parsed.edgeIndex}`;
        const presE = presEdges[edgeId];
        const ssotE = ssotEdges[edgeId];
        
        if (presE) {
          presE.hasCutPoint = true;
          presE.isCutEdge = true;
          const ratio = parsed.ratio;
          if (ratio && ratio.denominator) {
            const isMidpoint = ratio.numerator * 2 === ratio.denominator;
            presE.isMidpointCut = isMidpoint;
            
            // If cut is at vertex (0/n or n/n)
            if (ratio.numerator === 0 || ratio.numerator === ratio.denominator) {
              const vertexId = ratio.numerator === 0 ? ssotE.v0 : ssotE.v1;
              const presV = presVertices[vertexId];
              if (presV) presV.isCutPoint = true;
            }
          }
        }
      }
    });
  }

  getEdgeHighlightColor(edgeId: string, fallback = 0x444444) {
    if (!this.model) return fallback;
    const edge = this.model.presentation.edges[edgeId];
    if (!edge || !edge.hasCutPoint) return fallback;
    return edge.isMidpointCut ? 0x00cc66 : 0xff8800;
  }

  clearCutIntersections() {
    this.resetCutFlags();
    if (this.model) {
      this.model.cutInput = null;
      // Re-initialize derived.cut while keeping ssot untouched
      this.model.derived.cut = createDefaultCutDerived();
      // Restore showCutSurface setting
      if (this.model.presentation.display) {
        this.model.derived.cut.showCutSurface = this.model.presentation.display.showCutSurface;
      }
    }
    this.resolver.setVertexSnapMap(null);
    this.notify({ type: "CUT_RESULT_UPDATED", payload: { intersections: [], cutSegments: [], facePolygons: [] } });
  }

  getCutIntersections() {
    return this.model?.derived.cut?.intersections.slice() || [];
  }

  resolveCutIntersectionPositions() {
    const intersections = this.getCutIntersections();
    return intersections
      .map(ref => {
        if (!ref || !ref.id) return null;
        const position = this.resolver.resolveSnapPoint(ref.id);
        if (!position) return null;
        return { ...ref, position };
      })
      .filter((ref): ref is IntersectionPoint & { position: THREE.Vector3 } => !!ref);
  }

  getModel() {
    return this.model;
  }

  getOriginalSolid(): SolidSSOT | null {
    return this.model?.ssot ?? null;
  }

  getActiveSolid(): SolidSSOT | null {
    return this.model?.derived.cut?.solid ?? this.model?.ssot ?? null;
  }

  getActiveTopologyIndex(): TopologyIndex | null {
    return this.model?.derived.cut?.topologyIndex ?? this.model?.derived.topologyIndex ?? null;
  }

  getActiveFacePresentation(): Record<FaceID, FacePresentation> {
    return this.model?.derived.cut?.presentation?.faces ?? this.model?.presentation.faces ?? {};
  }

  /**
   * Returns a SolidSSOT view keyed by original face IDs containing only faces that remain
   * in the active displayed solid (surviving intact or partially cut), for 2D net rendering.
   */
  getNetDisplaySolid(): SolidSSOT | null {
    const model = this.model;
    if (!model) return null;
    const cut = model.derived.cut;
    if (!cut || !cut.solid || !cut.facePolygons || cut.facePolygons.length === 0) {
      return model.ssot;
    }
    const faces: Record<FaceID, FaceSSOT> = {};
    cut.facePolygons.forEach((poly) => {
      if (poly.type !== 'original') return;
      const sourceFaceId = poly.sourceFaceId;
      if (sourceFaceId && model.ssot.faces[sourceFaceId]) {
        faces[sourceFaceId] = model.ssot.faces[sourceFaceId];
      }
    });
    return {
      ...model.ssot,
      faces,
    };
  }

  getCutInput(): CutInput | null {
    if (!this.model?.cutInput) return null;
    return {
      snapIds: this.model.cutInput.snapIds.slice(),
      inverted: this.model.cutInput.inverted,
    };
  }
  
  // Helpers to ensure derived objects exist
  private ensureCutDerived() {
      if (this.model && !this.model.derived.cut) {
          this.model.derived.cut = createDefaultCutDerived();
      }
  }
  
  private ensureNetDerived() {
      if (this.model && !this.model.derived.net) {
          this.model.derived.net = createDefaultNetDerived();
      }
  }

  setCutSegments(segments: ObjectCutSegment[]) {
    this.ensureCutDerived();
    const normalized = Array.isArray(segments)
      ? segments
          .map(seg => {
            if (!seg || !seg.startId || !seg.endId) return null;
            return {
              startId: seg.startId,
              endId: seg.endId,
              faceIds: Array.isArray(seg.faceIds) ? [...seg.faceIds] : undefined
            };
          })
          .filter(Boolean)
      : [];
      
    if (this.model && this.model.derived.cut) {
      this.model.derived.cut.cutSegments = normalized as ObjectCutSegment[];
    }
  }

  setCutFacePolygons(polygons: CutFacePolygon[], adjacency: ObjectCutAdjacency[] = []) {
    this.ensureCutDerived();
    if (this.model && this.model.derived.cut) {
        this.model.derived.cut.facePolygons = Array.isArray(polygons) ? polygons.slice() : [];
        this.model.derived.cut.faceAdjacency = Array.isArray(adjacency)
            ? adjacency.map(e => ({...e})).filter(Boolean) as ObjectCutAdjacency[]
            : [];
    }
  }

  private buildDerivedCutSolid(): boolean {
    const model = this.model;
    const cut = model?.derived.cut;
    if (!model || !cut) return false;
    const { facePolygons } = cut;
    if (!facePolygons || facePolygons.length === 0) {
      cut.solid = null;
      cut.presentation = null;
      cut.topologyIndex = null;
      cut.vertexSnapMap = {};
      this.resolver.setVertexSnapMap(null);
      return false;
    }

    const newVertices: Record<VertexID, VertexSSOT> = {};
    const newEdges: Record<EdgeID, EdgeSSOT> = {};
    const newFaces: Record<FaceID, FaceSSOT> = {};
    const newPresVertices: Record<VertexID, VertexPresentation> = {};
    const newPresEdges: Record<EdgeID, EdgePresentation> = {};
    const newPresFaces: Record<FaceID, FacePresentation> = {};
    const vertexSnapMap: Record<VertexID, SnapPointID> = {};
    const snapToVertexId = new Map<SnapPointID, VertexID>();
    const faceIdMap = new Map<FaceID, FaceID>();
    const preservedSnapMap = new Map<FaceID, SnapPointID[]>();
    let nextVertexIndex = 1000;

    const toVertexId = (snapId: SnapPointID) => {
      const canonical = canonicalizeSnapPointId(snapId) || snapId;
      if (canonical.startsWith('V:')) return canonical;
      const cached = snapToVertexId.get(canonical);
      if (cached) return cached;
      const vertexId = `V:${nextVertexIndex++}`;
      snapToVertexId.set(canonical, vertexId);
      vertexSnapMap[vertexId] = canonical;
      return vertexId;
    };

    const toFaceId = (vertexIds: VertexID[]) => {
      const raw = vertexIds.map(vId => (vId.startsWith('V:') ? vId.slice(2) : vId));
      return `F:${raw.join('-')}`;
    };

    // Preserve exact CCW polygon winding produced by CutComputation rather than re-orienting
    // against the original solid center (which points inward for small corner pieces).
    facePolygons.forEach(poly => {
      const originalFaceId = poly.faceId;
      const orderedSnapIds = (poly.vertexIds || []).slice();
      const vertexIds = orderedSnapIds.map(toVertexId);
      const faceId = toFaceId(vertexIds);
      if (originalFaceId) {
        faceIdMap.set(originalFaceId, faceId);
        preservedSnapMap.set(originalFaceId, orderedSnapIds);
      }
      newFaces[faceId] = { id: faceId, vertices: vertexIds };

      const presFace = createDefaultFacePresentation();
      presFace.isCutFace = poly.type === 'cut';
      presFace.isOriginalFace = poly.type === 'original';
      presFace.sourceFaceId = (poly.type === 'original' ? (poly.sourceFaceId || originalFaceId) : null) || null;
      newPresFaces[faceId] = presFace;

      vertexIds.forEach((vId, i) => {
        if (!newVertices[vId]) {
          newVertices[vId] = { id: vId };
          const origPresV = model.presentation.vertices[vId];
          newPresVertices[vId] = origPresV ? { ...origPresV } : createDefaultVertexPresentation();
        }
        const snapId = orderedSnapIds[i];
        const parsed = snapId ? normalizeSnapPointId(parseSnapPointId(snapId)) : null;
        if (parsed && parsed.type === 'edge' && parsed.ratio && parsed.ratio.denominator) {
          const isEndpoint = parsed.ratio.numerator === 0 || parsed.ratio.numerator === parsed.ratio.denominator;
          if (!isEndpoint) {
            newPresVertices[vId].isCutPoint = true;
          }
        }

        const nextVId = vertexIds[(i + 1) % vertexIds.length];
        const v0Raw = vId.startsWith('V:') ? vId.slice(2) : vId;
        const v1Raw = nextVId.startsWith('V:') ? nextVId.slice(2) : nextVId;
        const sortedIndices = [v0Raw, v1Raw].sort((a, b) => {
          const na = parseInt(a, 10);
          const nb = parseInt(b, 10);
          if (!isNaN(na) && !isNaN(nb)) return na - nb;
          return a.localeCompare(b);
        });
        const edgeId = `E:${sortedIndices[0]}-${sortedIndices[1]}`;

        if (!newEdges[edgeId]) {
          newEdges[edgeId] = { id: edgeId, v0: `V:${sortedIndices[0]}`, v1: `V:${sortedIndices[1]}` };
          const origPresE = model.presentation.edges[edgeId];
          newPresEdges[edgeId] = origPresE ? { ...origPresE } : createDefaultEdgePresentation();
        }
      });
    });

    const derivedSolid: SolidSSOT = {
      id: `${model.ssot.id}:cut`,
      vertices: newVertices,
      edges: newEdges,
      faces: newFaces,
      meta: { size: { ...model.ssot.meta.size } }
    };

    const derivedPresentation: CutPresentation = {
      vertices: newPresVertices,
      edges: newPresEdges,
      faces: newPresFaces
    };

    cut.solid = derivedSolid;
    cut.presentation = derivedPresentation;
    cut.topologyIndex = buildTopologyIndex(derivedSolid);
    cut.vertexSnapMap = vertexSnapMap;
    cut.facePolygons = facePolygons.map(poly => {
      const mappedFaceId = faceIdMap.get(poly.faceId as FaceID) || poly.faceId;
      const orderedSnapIds = poly.faceId ? preservedSnapMap.get(poly.faceId as FaceID) : undefined;
      return {
        ...poly,
        faceId: mappedFaceId,
        sourceFaceId: poly.type === 'original' ? (poly.sourceFaceId || poly.faceId) : undefined,
        vertexIds: orderedSnapIds ? orderedSnapIds.slice() : poly.vertexIds
      };
    });
    cut.faceAdjacency = (cut.faceAdjacency || []).map(adj => ({
      ...adj,
      a: faceIdMap.get(adj.a as FaceID) || adj.a,
      b: faceIdMap.get(adj.b as FaceID) || adj.b,
    }));

    this.resolver.setVertexSnapMap(vertexSnapMap);
    return true;
  }

  syncCutState({
    cutInput,
    intersections,
    outlineRefs,
    cutSegments,
    facePolygons,
    faceAdjacency
  }: {
    cutInput?: CutInput | null;
    intersections?: IntersectionPoint[];
    outlineRefs?: IntersectionPoint[];
    cutSegments?: ObjectCutSegment[];
    facePolygons?: CutFacePolygon[];
    faceAdjacency?: ObjectCutAdjacency[];
  }) {
    if (!this.model) this.build();

    if (this.model && cutInput !== undefined) {
      this.model.cutInput = cutInput
        ? { snapIds: cutInput.snapIds.slice(), inverted: !!cutInput.inverted }
        : null;
    }

    if (intersections) {
      this.applyCutIntersections(intersections);
    } else {
      this.applyCutIntersections([]);
    }

    if (this.model?.derived.cut) {
      this.model.derived.cut.outlineRefs = Array.isArray(outlineRefs)
        ? outlineRefs.map((ref) => ({ ...ref }))
        : [];
    }

    if (cutSegments) {
      this.setCutSegments(cutSegments);
    } else {
      this.setCutSegments([]);
    }

    if (facePolygons || faceAdjacency) {
      this.setCutFacePolygons(facePolygons || [], faceAdjacency || []);
    } else {
      this.setCutFacePolygons([], []);
    }

    this.buildDerivedCutSolid();
    this.notify({ type: "CUT_RESULT_UPDATED", payload: { intersections, cutSegments, facePolygons } });
  }

  getCutSegments() {
    return this.model?.derived.cut?.cutSegments.slice() || [];
  }

  getCutFacePolygons() {
    return this.model?.derived.cut?.facePolygons.slice() || [];
  }

  getCutFaceAdjacency() {
    return this.model?.derived.cut?.faceAdjacency.slice() || [];
  }

  syncNetState({
    faces,
    animation,
    visible
  }: {
    faces?: ObjectNetFace[];
    animation?: Partial<ObjectNetState>;
    visible?: boolean;
  }) {
    if (!this.model) this.build();
    this.ensureNetDerived();
    const net = this.model!.derived.net!; // ensureNetDerived ensures this is not null/undefined if model exists
    
    if (faces) {
      net.faces = faces.slice();
    }
    if (animation) {
      net.animation = { ...net.animation, ...animation };
    }
    if (typeof visible === 'boolean') {
      net.visible = visible;
    }
    this.notify({ type: "NET_DERIVED_UPDATED", payload: { faces, animation, visible } });
  }

  getNetState() {
    return this.model?.derived.net?.animation || createDefaultNetDerived().animation; // Fallback if no model
  }

  getNetFaces() {
    return this.model?.derived.net?.faces.slice() || [];
  }

  getNetVisible() {
    return this.model?.derived.net?.visible || false;
  }

  setNetVisible(visible: boolean) {
    this.ensureNetDerived();
    if (this.model && this.model.derived.net) {
      this.model.derived.net.visible = !!visible;
    }
  }
}

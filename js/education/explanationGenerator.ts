import { canonicalizeSnapPointId, parseSnapPointId, normalizeSnapPointId } from '../geometry/snapPointId.js';

import type { SnapPointID } from '../types.js';

type StructureSummary = {
  vertexMap?: Map<string, { label?: string }>;
  edgeMap?: Map<string, { vertices?: string[] }>;
  faceMap?: Map<string, { vertices?: string[] }>;
  vertices?: Record<string, any>;
  edges?: Record<string, any>;
  faces?: Record<string, any>;
};

function getVertexLabel(structure: StructureSummary | null, vertexId: string) {
  if (!structure) return vertexId;
  if (structure.vertexMap) {
    const vertex = structure.vertexMap.get(vertexId);
    if (vertex && vertex.label) return vertex.label;
  }
  if (structure.vertices) {
    const vertex = structure.vertices[vertexId];
    if (vertex && vertex.label) return vertex.label;
  }
  return vertexId;
}

function getEdgeLabels(structure: StructureSummary | null, edgeId: string) {
  const fallback = [edgeId, edgeId];
  if (!structure) return fallback;
  
  if (structure.edgeMap) {
    const edge = structure.edgeMap.get(edgeId);
    if (edge && edge.vertices) {
       return edge.vertices.map(vId => getVertexLabel(structure, vId));
    }
  }
  
  if (structure.edges) {
    const edge = structure.edges[edgeId];
    if (edge) {
       return [getVertexLabel(structure, edge.v0), getVertexLabel(structure, edge.v1)];
    }
  }
  
  return fallback;
}

function getFaceLabels(structure: StructureSummary | null, faceId: string) {
  const fallback = [faceId];
  if (!structure) return fallback;

  if (structure.faceMap) {
    const face = structure.faceMap.get(faceId);
    if (face && face.vertices) {
      return face.vertices.map((vId: string) => getVertexLabel(structure, vId));
    }
  }
  
  if (structure.faces) {
    const face = structure.faces[faceId];
    if (face && face.vertices) {
      return face.vertices.map((vId: string) => getVertexLabel(structure, vId));
    }
  }

  return fallback;
}

function describeSnapPoint(snapId: SnapPointID, structure: StructureSummary | null) {
  const parsed = normalizeSnapPointId(parseSnapPointId(snapId));
  if (!parsed) return null;
  if (parsed.type === 'vertex') {
    const label = getVertexLabel(structure, `V:${parsed.vertexIndex}`);
    return `頂点 ${label} を通る切断面です。`;
  }
  if (parsed.type === 'edge') {
    const edgeId = `E:${parsed.edgeIndex}`;
    const [startLabel, endLabel] = getEdgeLabels(structure, edgeId);
    const ratio = parsed.ratio;
    if (ratio && ratio.numerator * 2 === ratio.denominator) {
      return `辺 ${startLabel}-${endLabel} の中点を通ります。`;
    }
    if (ratio) {
      const complement = ratio.denominator - ratio.numerator;
      const ratioText = complement > 0 ? `${ratio.numerator}:${complement}` : `${ratio.numerator}:${ratio.denominator}`;
      return `辺 ${startLabel}-${endLabel} 上の比率 ${ratioText} にある点を通ります。`;
    }
    return `辺 ${startLabel}-${endLabel} 上の点を通ります。`;
  }
  if (parsed.type === 'face') {
    const faceId = `F:${parsed.faceIndex}`;
    const labels = getFaceLabels(structure, faceId);
    return `面 ${labels.join('-')} の中心を通ります。`;
  }
  return null;
}

export function generateExplanation({
  snapIds,
  outlineRefs,
  shape,
  structure
}: {
  snapIds: SnapPointID[];
  outlineRefs?: Array<{ id?: SnapPointID }>;
  shape?: string;
  structure?: StructureSummary | null;
}) {
  if (!snapIds || snapIds.length === 0) return '';
  const orderedIds: SnapPointID[] = [];
  const seen = new Set<SnapPointID>();
  snapIds.forEach(id => {
    if (!id) return;
    const canonical = canonicalizeSnapPointId(id) || id;
    if (seen.has(canonical)) return;
    seen.add(canonical);
    orderedIds.push(canonical);
  });
  if (Array.isArray(outlineRefs)) {
    outlineRefs.forEach(ref => {
      if (!ref || !ref.id) return;
      const canonical = canonicalizeSnapPointId(ref.id) || ref.id;
      if (seen.has(canonical)) return;
      seen.add(canonical);
      orderedIds.push(canonical);
    });
  }
  const lines = orderedIds.map(id => describeSnapPoint(id, structure || null)).filter(Boolean);
  // The cuboid presets named after rectangles make squares on a cube, so the text links both names.
  const shapeText = shape === '正方形' ? '正方形（長方形の特別な形）' : shape;
  if (shapeText) lines.push(`切断面の形は ${shapeText} です。`);
  if (lines.length === 0) return '';
  lines.push('この切断面の形や辺の長さの関係を考えてみましょう。');
  return lines.join('\n');
}

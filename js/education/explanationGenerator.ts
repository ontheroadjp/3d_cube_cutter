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
  structure
}: {
  snapIds: SnapPointID[];
  outlineRefs?: Array<{ id?: SnapPointID }>;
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
  const shape = classifyShape(outlineRefs, snapIds, structure || null);
  if (shape) lines.push(`切断面の形は ${shape} です。`);
  if (lines.length === 0) return '';
  lines.push('この切断面の形や辺の長さの関係を考えてみましょう。');
  return lines.join('\n');
}

function classifyShape(
  outlineRefs: Array<{ id?: SnapPointID }> | undefined,
  snapIds: SnapPointID[],
  structure: StructureSummary | null
) {
  const outlineCount = Array.isArray(outlineRefs) ? outlineRefs.length : 0;
  if (outlineCount >= 3) {
    if (outlineCount === 3) return '三角形';
    if (outlineCount === 4) return '四角形';
    if (outlineCount === 5) return '五角形';
    if (outlineCount === 6) return '六角形';
    if (outlineCount >= 7) return '多角形';
  }
  if (!snapIds || snapIds.length === 0) return null;
  const parsed = snapIds
    .map(id => normalizeSnapPointId(parseSnapPointId(id)))
    .filter((p): p is NonNullable<typeof p> => p !== null);
  if (parsed.length < 3) return null;
  if (parsed.length === 3) return '三角形';
  if (parsed.length === 4) {
    // Check square logic with new structure support
    if (structure) {
      const vertexIds = new Set(parsed.filter(p => p.type === 'vertex').map(p => `V:${(p as any).vertexIndex}`));
      if (vertexIds.size === 4) {
        const faceKey = Array.from(vertexIds).map(v => v.split(':')[1]).join('-');
        const faceId = `F:${faceKey}`;
        let hasFace = false;
        if(structure.faceMap && structure.faceMap.has(faceId)) hasFace = true;
        if(structure.faces && structure.faces[faceId]) hasFace = true;
        
        if (hasFace) return '正方形';
      }
    }
    return '四角形';
  }
  if (parsed.length >= 5) return '多角形';
  return null;
}

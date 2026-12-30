import { describe, expect, it } from 'vitest';
import { generateExplanation } from '../../js/education/explanationGenerator.js';

  const createStructure = () => ({
    vertexMap: new Map([
      ['V:0', { id: 'V:0', label: 'A', vertices: [], edges: [], faces: [] }],
      ['V:1', { id: 'V:1', label: 'B', vertices: [], edges: [], faces: [] }],
    ]),
    edgeMap: new Map([
      ['E:0-1', { id: 'E:0-1', vertices: ['V:0', 'V:1'] }],
    ]),
    faceMap: new Map(),
  });

describe('explanationGenerator', () => {
  it('should name the measured shape and relate a square to rectangles', () => {
    const explain = shape => generateExplanation({ snapIds: ['V:0'], shape, structure: createStructure() });
    expect(explain('ひし形')).toContain('切断面の形は ひし形 です。');
    expect(explain('正方形')).toContain('切断面の形は 正方形（長方形の特別な形） です。');
    expect(explain(undefined)).not.toContain('切断面の形は');
  });

  it('should include ratio text for edge snap points', () => {
    const text = generateExplanation({
      snapIds: ['E:0-1@1/3'],
      outlineRefs: [],
      structure: createStructure()
    });
    expect(text).toContain('比率 1:2');
  });

  it('should not describe the same snap point twice when reversed edge IDs appear', () => {
    const text = generateExplanation({
      snapIds: ['E:1-0@1/2', 'V:0', 'V:1'],
      outlineRefs: [{ id: 'E:0-1@1/2' }, { id: 'V:0' }, { id: 'V:1' }],
      structure: createStructure()
    });
    const midpointMatches = text.match(/中点を通ります/g) || [];
    expect(midpointMatches).toHaveLength(1);
  });
});
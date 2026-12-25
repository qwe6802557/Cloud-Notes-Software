import { GraphLink, GraphNode } from '../KnowledgeGalaxyView';

export type RawLinkEndpoint = string | { id?: string };

export interface RawGraphLink {
  source: RawLinkEndpoint;
  target: RawLinkEndpoint;
  similarity?: number;
}

export interface BuildGalaxySubgraphInput {
  rawNodes: GraphNode[];
  explicitRawLinks: RawGraphLink[];
  semanticRawLinks: RawGraphLink[];
  overrideFocusId?: string;
  currentNoteId?: string;
}

export interface GalaxySubgraphResult {
  focusId: string;
  focusTitle: string;
  nodes: GraphNode[];
  links: GraphLink[];
}

function resolveId(endpoint: RawLinkEndpoint): string {
  if (typeof endpoint === 'object' && endpoint !== null) {
    return String(endpoint.id || '');
  }
  return String(endpoint || '');
}

/**
 * 结合显式双链与 AI 语义相似度边，选取核心枢纽节点并组装紧凑局部星系子图
 */
export function buildGalaxySubgraph({
  rawNodes,
  explicitRawLinks,
  semanticRawLinks,
  overrideFocusId,
  currentNoteId,
}: BuildGalaxySubgraphInput): GalaxySubgraphResult {
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    return { focusId: '', focusTitle: '', nodes: [], links: [] };
  }

  const nodeMap = new Map(rawNodes.map(n => [String(n.id), n]));
  const degreeMap = new Map<string, number>();

  explicitRawLinks.forEach(l => {
    const s = resolveId(l.source);
    const t = resolveId(l.target);
    if (!s || !t) return;
    degreeMap.set(s, (degreeMap.get(s) || 0) + 2);
    degreeMap.set(t, (degreeMap.get(t) || 0) + 2);
  });

  semanticRawLinks.forEach(l => {
    const s = resolveId(l.source);
    const t = resolveId(l.target);
    if (s && t && nodeMap.has(s) && nodeMap.has(t)) {
      degreeMap.set(s, (degreeMap.get(s) || 0) + 1);
      degreeMap.set(t, (degreeMap.get(t) || 0) + 1);
    }
  });

  let focusNode =
    (overrideFocusId && nodeMap.get(String(overrideFocusId))) ||
    (currentNoteId && nodeMap.get(String(currentNoteId))) ||
    null;

  if (!focusNode) {
    let best = rawNodes[0];
    let bestScore = -1;
    rawNodes.forEach(n => {
      const score = (degreeMap.get(String(n.id)) || 0) + (n.totalDegree || 0);
      if (score > bestScore) {
        bestScore = score;
        best = n;
      }
    });
    focusNode = best;
  }

  const focusId = String(focusNode.id);
  const pickedLinks: GraphLink[] = [];
  const neighborIds = new Set<string>();

  explicitRawLinks.forEach(l => {
    const s = resolveId(l.source);
    const t = resolveId(l.target);
    if (s === focusId && nodeMap.has(t) && !neighborIds.has(t) && neighborIds.size < 4) {
      neighborIds.add(t);
      pickedLinks.push({ source: s, target: t, kind: 'explicit' });
    } else if (t === focusId && nodeMap.has(s) && !neighborIds.has(s) && neighborIds.size < 4) {
      neighborIds.add(s);
      pickedLinks.push({ source: s, target: t, kind: 'explicit' });
    }
  });

  [...semanticRawLinks]
    .filter(l => resolveId(l.source) === focusId || resolveId(l.target) === focusId)
    .sort((a, b) => (b.similarity || 0) - (a.similarity || 0))
    .forEach(l => {
      const s = resolveId(l.source);
      const t = resolveId(l.target);
      const other = s === focusId ? t : s;
      if (other !== focusId && nodeMap.has(other) && !neighborIds.has(other) && neighborIds.size < 6) {
        neighborIds.add(other);
        pickedLinks.push({
          source: s,
          target: t,
          kind: 'semantic',
          similarity: l.similarity,
        });
      }
    });

  // 当前枢纽暂无任何显式或语义边时，选取相邻高价值节点避免空白画布
  if (neighborIds.size === 0) {
    rawNodes
      .filter(n => String(n.id) !== focusId)
      .slice(0, 5)
      .forEach(n => {
        const nid = String(n.id);
        neighborIds.add(nid);
        pickedLinks.push({ source: focusId, target: nid, kind: 'semantic' });
      });
  }

  const subNodes: GraphNode[] = [
    focusNode,
    ...Array.from(neighborIds)
      .map(id => nodeMap.get(id))
      .filter((n): n is GraphNode => Boolean(n)),
  ];

  return {
    focusId,
    focusTitle: focusNode.title,
    nodes: subNodes,
    links: pickedLinks,
  };
}

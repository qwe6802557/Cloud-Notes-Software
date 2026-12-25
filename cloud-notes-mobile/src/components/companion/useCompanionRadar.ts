import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Daylight } from '../../constants/theme';
import { getKnowledgeGraph } from '../../api/notesApi';
import { getRelatedNotes } from '../../api/ragApi';
import { GraphLink, GraphNode } from '../KnowledgeGalaxyView';

export type NodeRelationKind = 'in' | 'out' | 'bidirectional' | 'indirect';

type RawGraphEndpoint = string | { id?: string };

function resolveEndpointId(endpoint: RawGraphEndpoint): string {
  return typeof endpoint === 'object' && endpoint !== null ? endpoint.id || '' : endpoint;
}

/**
 * 局部星系图谱数据拉取与聚焦切换（内置序号防竞态，融合显式双链与 AI 语义关联）
 */
export function useCompanionRadar({
  visible,
  isRadarActive,
  noteId,
  noteTitle,
}: {
  visible: boolean;
  isRadarActive: boolean;
  noteId: string;
  noteTitle: string;
}) {
  const [radarFocusId, setRadarFocusId] = useState<string>(noteId);
  const [radarFocusTitle, setRadarFocusTitle] = useState<string>(noteTitle);
  const [isDepth2, setIsDepth2] = useState<boolean>(false);
  const [radarLoading, setRadarLoading] = useState<boolean>(false);
  const [radarNodes, setRadarNodes] = useState<GraphNode[]>([]);
  const [radarLinks, setRadarLinks] = useState<GraphLink[]>([]);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [isFullScreenGalaxy, setIsFullScreenGalaxy] = useState<boolean>(false);

  const radarSeqRef = useRef(0);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      setRadarFocusId(noteId);
      setRadarFocusTitle(noteTitle);
      setSelectedNode(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, noteId, noteTitle]);

  const loadRadarData = useCallback(
    async (targetFocusId: string, targetFocusTitle: string, depth: number) => {
      if (!targetFocusId) return;
      const seq = ++radarSeqRef.current;
      setRadarLoading(true);
      try {
        const [graphRes, relatedRes] = await Promise.all([
          getKnowledgeGraph({ focusNoteId: targetFocusId, depth }).catch(() => null),
          getRelatedNotes(targetFocusId, 6).catch(() => null),
        ]);
        if (seq !== radarSeqRef.current) return;

        const nodeMap = new Map<string, GraphNode>();
        const mergedLinks: GraphLink[] = [];
        const edgeKeys = new Set<string>();

        if (graphRes?.code === 200 && graphRes.data) {
          (graphRes.data.nodes || []).forEach(n => {
            nodeMap.set(n.id, n);
          });
          (graphRes.data.links || []).forEach(l => {
            const src = resolveEndpointId(l.source as RawGraphEndpoint);
            const tgt = resolveEndpointId(l.target as RawGraphEndpoint);
            const key = `${src}->${tgt}`;
            if (src && tgt && !edgeKeys.has(key)) {
              edgeKeys.add(key);
              mergedLinks.push({ source: src, target: tgt, kind: 'explicit' });
            }
          });
        }

        if (!nodeMap.has(targetFocusId)) {
          nodeMap.set(targetFocusId, {
            id: targetFocusId,
            title: targetFocusTitle || '当前笔记',
          });
        }

        const relatedList =
          relatedRes?.code === 200 && Array.isArray(relatedRes.data) ? relatedRes.data : [];
        relatedList.forEach(item => {
          if (!item.noteId || item.noteId === targetFocusId) return;
          if (!nodeMap.has(item.noteId)) {
            nodeMap.set(item.noteId, {
              id: item.noteId,
              title: item.title || '关联笔记',
              notebookName: item.notebookName,
              notebookColor: Daylight.teal,
            });
          }
          const forwardKey = `${targetFocusId}->${item.noteId}`;
          const reverseKey = `${item.noteId}->${targetFocusId}`;
          if (!edgeKeys.has(forwardKey) && !edgeKeys.has(reverseKey)) {
            edgeKeys.add(forwardKey);
            mergedLinks.push({
              source: targetFocusId,
              target: item.noteId,
              kind: 'semantic',
              similarity: item.similarity,
            });
          }
        });

        setRadarNodes(Array.from(nodeMap.values()));
        setRadarLinks(mergedLinks);
      } catch {
        if (seq === radarSeqRef.current) {
          setRadarNodes([]);
          setRadarLinks([]);
        }
      } finally {
        if (seq === radarSeqRef.current) {
          setRadarLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!visible || !isRadarActive || !radarFocusId) return;
    const timer = setTimeout(() => {
      void loadRadarData(radarFocusId, radarFocusTitle, isDepth2 ? 2 : 1);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, isRadarActive, radarFocusId, radarFocusTitle, isDepth2, loadRadarData]);

  const selectedNodeRelation = useMemo<NodeRelationKind>(() => {
    if (!selectedNode) return 'out';
    const sId = radarFocusId;
    const tId = selectedNode.id;
    let hasOut = false;
    let hasIn = false;
    radarLinks.forEach(l => {
      const src = resolveEndpointId(l.source as RawGraphEndpoint);
      const tgt = resolveEndpointId(l.target as RawGraphEndpoint);
      if (src === sId && tgt === tId) hasOut = true;
      if (src === tId && tgt === sId) hasIn = true;
    });
    if (hasOut && hasIn) return 'bidirectional';
    if (hasOut) return 'out';
    if (hasIn) return 'in';
    return 'indirect';
  }, [selectedNode, radarFocusId, radarLinks]);

  const neighborNodes = useMemo(
    () => radarNodes.filter(n => n.id !== radarFocusId),
    [radarNodes, radarFocusId]
  );

  const handleFocusAsCenter = useCallback((targetId: string, title: string) => {
    setRadarFocusId(targetId);
    setRadarFocusTitle(title);
    setSelectedNode(null);
  }, []);

  const handleResetFocus = useCallback(() => {
    setRadarFocusId(noteId);
    setRadarFocusTitle(noteTitle);
    setSelectedNode(null);
  }, [noteId, noteTitle]);

  return {
    radarFocusId,
    radarFocusTitle,
    isDepth2,
    setIsDepth2,
    radarLoading,
    radarNodes,
    radarLinks,
    neighborNodes,
    selectedNode,
    setSelectedNode,
    selectedNodeRelation,
    isFullScreenGalaxy,
    setIsFullScreenGalaxy,
    handleFocusAsCenter,
    handleResetFocus,
  };
}

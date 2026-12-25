import { useState, useRef, useEffect, useCallback } from 'react';
import { getKnowledgeGraph, suggestNoteLinks } from '@/api/notes';
import { getSemanticGraph } from '@/api/rag';
import { buildSimulationGraph } from '../engine/forceLayout';

const mapEdgesToNodes = (rawEdges, nodes, minThreshold) => {
    const nodeById = new Map();
    nodes.forEach(n => nodeById.set(n.id, n));

    return rawEdges
        .filter(edge => (edge.similarity ?? 1) >= minThreshold)
        .map(edge => {
            const sourceNode = nodeById.get(edge.source);
            const targetNode = nodeById.get(edge.target);
            if (!sourceNode || !targetNode) return null;
            return { source: sourceNode, target: targetNode, similarity: edge.similarity };
        })
        .filter(Boolean);
};

/**
 * 管理知识图谱数据拉取、AI 语义边增量筛选（与图谱视图解耦）以及节点正文摘要缓存
 */
export default function useGraphData({
    containerRef,
    focusNoteId,
    isLocalMode,
    simulationNodesRef,
    simulationLinksRef,
    simulationSemanticLinksRef,
    onGraphLoaded,
    onSemanticUpdated
}) {
    const [loading, setLoading] = useState(false);
    const [graphData, setGraphData] = useState({ nodes: [], links: [], notebooks: [] });
    const [selectedNotebook, setSelectedNotebook] = useState('all');
    const [semanticGravityEnabled, setSemanticGravityEnabled] = useState(false);
    const [semanticThreshold, setSemanticThreshold] = useState(0.72);
    const [debouncedThreshold, setDebouncedThreshold] = useState(0.72);
    const [semanticLinksCount, setSemanticLinksCount] = useState(0);
    const [nodeSnippets, setNodeSnippets] = useState({});

    const snippetCacheRef = useRef(new Map());
    const rawSemanticEdgesRef = useRef([]);
    const fetchedThresholdRef = useRef(null);
    const semanticSeqRef = useRef(0);
    const graphSeqRef = useRef(0);

    const semanticEnabledRef = useRef(semanticGravityEnabled);
    const debouncedThresholdRef = useRef(debouncedThreshold);
    const onGraphLoadedRef = useRef(onGraphLoaded);
    const onSemanticUpdatedRef = useRef(onSemanticUpdated);
    semanticEnabledRef.current = semanticGravityEnabled;
    debouncedThresholdRef.current = debouncedThreshold;
    onGraphLoadedRef.current = onGraphLoaded;
    onSemanticUpdatedRef.current = onSemanticUpdated;

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedThreshold(semanticThreshold);
        }, 200);
        return () => clearTimeout(timer);
    }, [semanticThreshold]);

    const ensureNodeSnippet = useCallback(node => {
        if (!node?.id || snippetCacheRef.current.has(node.id)) return;
        snippetCacheRef.current.set(node.id, 'fetching');
        suggestNoteLinks(node.title).then(res => {
            const suggestions = res?.data?.suggestions || res?.suggestions || [];
            const match = suggestions.find(s => s._id === node.id) || suggestions[0];
            const snippet = match?.snippet || '暂无详细正文摘要';
            snippetCacheRef.current.set(node.id, snippet);
            setNodeSnippets(prev => ({ ...prev, [node.id]: snippet }));
        }).catch(() => {
            snippetCacheRef.current.set(node.id, '暂无摘要');
            setNodeSnippets(prev => ({ ...prev, [node.id]: '暂无摘要' }));
        });
    }, []);

    // 仅在启用或阈值低于已缓存下限时请求后端，避免滑动阈值触发整图重载与视图复位
    const syncSemanticEdges = useCallback(async (nodes = simulationNodesRef.current, { forceRefetch = false } = {}) => {
        if (!semanticEnabledRef.current) {
            simulationSemanticLinksRef.current = [];
            setSemanticLinksCount(0);
            onSemanticUpdatedRef.current?.(0.35);
            return;
        }

        const threshold = debouncedThresholdRef.current;
        if (!forceRefetch && fetchedThresholdRef.current !== null && threshold >= fetchedThresholdRef.current) {
            const filtered = mapEdgesToNodes(rawSemanticEdgesRef.current, nodes, threshold);
            simulationSemanticLinksRef.current = filtered;
            setSemanticLinksCount(filtered.length);
            onSemanticUpdatedRef.current?.(0.35);
            return;
        }

        const seq = ++semanticSeqRef.current;
        try {
            const res = await getSemanticGraph({ threshold });
            if (seq !== semanticSeqRef.current) return;
            const rawEdges = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
            rawSemanticEdgesRef.current = rawEdges;
            fetchedThresholdRef.current = threshold;

            const validLinks = mapEdgesToNodes(rawEdges, simulationNodesRef.current, threshold);
            simulationSemanticLinksRef.current = validLinks;
            setSemanticLinksCount(validLinks.length);
            onSemanticUpdatedRef.current?.(0.45);
        } catch {
            if (seq !== semanticSeqRef.current) return;
            simulationSemanticLinksRef.current = [];
            setSemanticLinksCount(0);
            onSemanticUpdatedRef.current?.(0.2);
        }
    }, [simulationNodesRef, simulationSemanticLinksRef]);

    useEffect(() => {
        if (simulationNodesRef.current.length > 0) {
            syncSemanticEdges(simulationNodesRef.current);
        }
    }, [semanticGravityEnabled, debouncedThreshold, syncSemanticEdges, simulationNodesRef]);

    const fetchGraph = useCallback(async () => {
        const seq = ++graphSeqRef.current;
        setLoading(true);
        try {
            const params = {};
            if (selectedNotebook && selectedNotebook !== 'all') {
                params.notebookId = selectedNotebook;
            }
            if (focusNoteId) {
                params.focusNoteId = focusNoteId;
                params.depth = isLocalMode ? 1 : 2;
            }

            const res = await getKnowledgeGraph(params);
            if (seq !== graphSeqRef.current) return;

            const rawData = res?.data || res || { nodes: [], links: [], notebooks: [] };
            const width = containerRef.current?.clientWidth || 800;
            const height = containerRef.current?.clientHeight || 600;

            const { nodes, links, notebooks } = buildSimulationGraph(rawData, {
                width,
                height,
                existingNodes: simulationNodesRef.current
            });

            simulationNodesRef.current = nodes;
            simulationLinksRef.current = links;
            setGraphData({
                ...rawData,
                nodes,
                links: rawData.links || [],
                notebooks
            });

            if (semanticEnabledRef.current) {
                syncSemanticEdges(nodes, { forceRefetch: true });
            } else {
                simulationSemanticLinksRef.current = [];
                setSemanticLinksCount(0);
            }

            onGraphLoadedRef.current?.({ width, height });
        } catch {
            if (seq !== graphSeqRef.current) return;
            setGraphData({ nodes: [], links: [], notebooks: [] });
        } finally {
            if (seq === graphSeqRef.current) {
                setLoading(false);
            }
        }
    }, [
        selectedNotebook,
        focusNoteId,
        isLocalMode,
        containerRef,
        simulationNodesRef,
        simulationLinksRef,
        simulationSemanticLinksRef,
        syncSemanticEdges
    ]);

    useEffect(() => {
        fetchGraph();
    }, [fetchGraph]);

    return {
        loading,
        graphData,
        selectedNotebook,
        setSelectedNotebook,
        semanticGravityEnabled,
        setSemanticGravityEnabled,
        semanticThreshold,
        setSemanticThreshold,
        semanticLinksCount,
        nodeSnippets,
        ensureNodeSnippet,
        fetchGraph
    };
}

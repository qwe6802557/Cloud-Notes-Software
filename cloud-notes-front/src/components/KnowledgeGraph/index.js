import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { getKnowledgeGraph, suggestNoteLinks } from '@/api/notes';
import { getSemanticGraph } from '@/api/rag';
import { Empty, Spin } from 'antd';
import {
    buildNotebookColorPalette,
    normalizeNodeDegrees,
    countNodeSemanticLinks
} from './graphPalette';
import GraphControlIsland from './GraphControlIsland';
import GraphZoomCapsule from './GraphZoomCapsule';
import GraphLegendPill from './GraphLegendPill';
import GraphNodeSummaryCard from './GraphNodeSummaryCard';
import './index.less';

const DEFAULT_SETTINGS = {
    repulsion: 180,
    linkDistance: 120,
    showLabels: true,
    hideOrphans: false
};

/**
 * 全景 / 局部知识网络图谱工作室
 * 集成力导向物理拓扑、AI 语义引力虚线、悬浮磨砂控制岛、等宽缩放胶囊与聚焦摘要卡
 */
const KnowledgeGraph = ({
    focusNoteId = null,
    onSelectNote = null,
    isLocalMode = false
}) => {
    const containerRef = useRef(null);
    const canvasRef = useRef(null);
    const animFrameRef = useRef(null);
    const hoverLeaveTimerRef = useRef(null);
    const isCardHoveredRef = useRef(false);

    const [loading, setLoading] = useState(false);
    const [graphData, setGraphData] = useState({ nodes: [], links: [], notebooks: [] });
    const [selectedNotebook, setSelectedNotebook] = useState('all');
    const [searchKeyword, setSearchKeyword] = useState('');
    const [physicsParams, setPhysicsParams] = useState(DEFAULT_SETTINGS);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [semanticGravityEnabled, setSemanticGravityEnabled] = useState(false);
    const [semanticThreshold, setSemanticThreshold] = useState(0.72);
    const [debouncedThreshold, setDebouncedThreshold] = useState(0.72);
    const [semanticLinksCount, setSemanticLinksCount] = useState(0);
    const [zoomPercent, setZoomPercent] = useState(isLocalMode ? 120 : 100);
    const simulationSemanticLinksRef = useRef([]);

    // 交互状态 Refs（避免每帧重触发 React 渲染）
    const transformRef = useRef({ x: 0, y: 0, scale: isLocalMode ? 1.2 : 1.0 });
    const hoverNodeRef = useRef(null);
    const dragNodeRef = useRef(null);
    const dragMovedRef = useRef(false);
    const isDraggingCanvasRef = useRef(false);
    const lastMousePosRef = useRef({ x: 0, y: 0 });
    const simulationNodesRef = useRef([]);
    const simulationLinksRef = useRef([]);
    const alphaRef = useRef(1.0);
    const zoomPercentRef = useRef(isLocalMode ? 120 : 100);

    // 节点摘要浮卡状态（悬停预览与点击钉住）及正文摘要缓存
    const [activeCard, setActiveCard] = useState(null);
    const [nodeSnippets, setNodeSnippets] = useState({});
    const snippetCacheRef = useRef(new Map());

    // 同步缩放百分比显示（仅在整数百分比变化时触发状态更新）
    const syncZoomPercent = useCallback(scale => {
        const nextPercent = Math.round(scale * 100);
        if (nextPercent !== zoomPercentRef.current) {
            zoomPercentRef.current = nextPercent;
            setZoomPercent(nextPercent);
        }
    }, []);

    // 语义阈值滑块防抖，避免拖动时高频请求后端
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedThreshold(semanticThreshold);
        }, 220);
        return () => clearTimeout(timer);
    }, [semanticThreshold]);

    // 监听全屏退出事件保持图标同步
    useEffect(() => {
        const handleFsChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener('fullscreenchange', handleFsChange);
        return () => document.removeEventListener('fullscreenchange', handleFsChange);
    }, []);

    // 清理延时器
    useEffect(() => () => {
        if (hoverLeaveTimerRef.current) {
            clearTimeout(hoverLeaveTimerRef.current);
        }
    }, []);

    // 拉取指定节点的正文摘要（带内存缓存）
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

    // 计算节点浮卡的视口安全坐标，避免溢出画布边界
    const computeCardPosition = useCallback((clientX, clientY) => {
        const CARD_W = 286;
        const CARD_H = 188;
        let posX = clientX + 16;
        if (posX + CARD_W > window.innerWidth - 16) {
            posX = Math.max(16, clientX - CARD_W - 16);
        }
        let posY = clientY + 12;
        if (posY + CARD_H > window.innerHeight - 16) {
            posY = Math.max(16, clientY - CARD_H - 12);
        }
        return { x: posX, y: posY };
    }, []);

    // 拉取全库语义连线并映射到模拟节点
    const fetchSemanticEdges = useCallback(async (currentNodes = simulationNodesRef.current) => {
        if (!semanticGravityEnabled) {
            simulationSemanticLinksRef.current = [];
            setSemanticLinksCount(0);
            return;
        }
        try {
            const res = await getSemanticGraph({ threshold: debouncedThreshold });
            const rawEdges = res?.data || res || [];
            const nodeById = new Map();
            currentNodes.forEach(n => nodeById.set(n.id, n));

            const validLinks = rawEdges
                .map(edge => {
                    const sourceNode = nodeById.get(edge.source);
                    const targetNode = nodeById.get(edge.target);
                    if (!sourceNode || !targetNode) return null;
                    return {
                        source: sourceNode,
                        target: targetNode,
                        similarity: edge.similarity
                    };
                })
                .filter(Boolean);

            simulationSemanticLinksRef.current = validLinks;
            setSemanticLinksCount(validLinks.length);
            alphaRef.current = Math.max(alphaRef.current, 0.45);
        } catch {
            simulationSemanticLinksRef.current = [];
            setSemanticLinksCount(0);
        }
    }, [semanticGravityEnabled, debouncedThreshold]);

    useEffect(() => {
        if (simulationNodesRef.current.length > 0) {
            fetchSemanticEdges(simulationNodesRef.current);
        }
    }, [fetchSemanticEdges]);

    // 拉取图谱拓扑数据并完成笔记本高区分度调色板及节点度数归一化
    const fetchGraph = useCallback(async () => {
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
            const rawData = res?.data || res || { nodes: [], links: [], notebooks: [] };
            const { notebooks: normalizedNotebooks, colorMap } = buildNotebookColorPalette(rawData.notebooks);

            const width = containerRef.current?.clientWidth || 800;
            const height = containerRef.current?.clientHeight || 600;

            const existingMap = new Map();
            simulationNodesRef.current.forEach(n => existingMap.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy }));

            const rawNodes = rawData.nodes || [];
            const nodes = rawNodes.map((node, i) => {
                const existing = existingMap.get(node.id);
                const { inDegree, outDegree, totalDegree } = normalizeNodeDegrees(node);
                const angle = (i / Math.max(1, rawNodes.length)) * Math.PI * 2;
                // 有连接节点收拢于内环，孤立节点分布于外环，提升视觉层次
                const baseSpread = Math.min(width, height) * (totalDegree > 0 ? 0.24 : 0.4);
                const radius = (totalDegree > 0 ? 36 : 90) + Math.random() * baseSpread;

                // 按总连接度数分层节点半径（枢纽节点显著大于卫星与孤岛）
                const nodeRadius = totalDegree >= 2
                    ? Math.min(20, 10 + Math.sqrt(totalDegree) * 3.2)
                    : (totalDegree === 1 ? 8 : 5.5);

                const resolvedColor = colorMap.get(node.notebookId) || node.notebookColor || '#0958d9';

                return {
                    ...node,
                    inDegree,
                    outDegree,
                    totalDegree,
                    notebookColor: resolvedColor,
                    radius: nodeRadius,
                    x: existing ? existing.x : Math.cos(angle) * radius,
                    y: existing ? existing.y : Math.sin(angle) * radius,
                    vx: existing ? existing.vx * 0.5 : (Math.random() - 0.5) * 2,
                    vy: existing ? existing.vy * 0.5 : (Math.random() - 0.5) * 2
                };
            });

            const nodeById = new Map();
            nodes.forEach(n => nodeById.set(n.id, n));

            const links = (rawData.links || [])
                .map(link => {
                    const sourceNode = nodeById.get(link.source);
                    const targetNode = nodeById.get(link.target);
                    if (!sourceNode || !targetNode) return null;
                    return {
                        source: sourceNode,
                        target: targetNode
                    };
                })
                .filter(Boolean);

            simulationNodesRef.current = nodes;
            simulationLinksRef.current = links;
            setGraphData({
                ...rawData,
                nodes,
                links: rawData.links || [],
                notebooks: normalizedNotebooks
            });
            alphaRef.current = 1.0;

            if (semanticGravityEnabled) {
                fetchSemanticEdges(nodes);
            } else {
                simulationSemanticLinksRef.current = [];
                setSemanticLinksCount(0);
            }

            const initScale = isLocalMode ? 1.2 : 1.0;
            transformRef.current = {
                x: width / 2,
                y: height / 2,
                scale: initScale
            };
            syncZoomPercent(initScale);
        } catch {
            setGraphData({ nodes: [], links: [], notebooks: [] });
        } finally {
            setLoading(false);
        }
    }, [selectedNotebook, focusNoteId, isLocalMode, semanticGravityEnabled, fetchSemanticEdges, syncZoomPercent]);

    useEffect(() => {
        fetchGraph();
    }, [fetchGraph]);

    // 屏幕物理坐标 -> 画布世界坐标转换
    const screenToWorld = useCallback((screenX, screenY) => {
        const t = transformRef.current;
        return {
            x: (screenX - t.x) / t.scale,
            y: (screenY - t.y) / t.scale
        };
    }, []);

    // 判断节点在当前筛选条件下是否可见
    const isNodeHidden = useCallback((node, semanticConnectedSet) => {
        if (!physicsParams.hideOrphans) return false;
        if (node.id === focusNoteId) return false;
        if (node.totalDegree > 0) return false;
        if (semanticGravityEnabled && semanticConnectedSet.has(node.id)) return false;
        return true;
    }, [physicsParams.hideOrphans, focusNoteId, semanticGravityEnabled]);

    // 物理力学步进与 Canvas 渲染循环
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        const ctx = canvas.getContext('2d');

        let isRunning = true;
        alphaRef.current = 1.0;

        const renderFrame = () => {
            if (!isRunning) return;

            const dpr = window.devicePixelRatio || 1;
            const width = canvas.clientWidth;
            const height = canvas.clientHeight;

            if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
                canvas.width = width * dpr;
                canvas.height = height * dpr;
            }

            const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.clearRect(0, 0, width, height);

            const allNodes = simulationNodesRef.current;
            const links = simulationLinksRef.current;
            const sLinks = simulationSemanticLinksRef.current;
            const { repulsion, linkDistance, showLabels, hideOrphans } = physicsParams;

            // 构建语义连通集合，用于正确处理“隐藏孤岛”与节点视觉分级
            const semanticConnectedSet = new Set();
            if (semanticGravityEnabled && sLinks.length > 0) {
                for (let i = 0; i < sLinks.length; i++) {
                    semanticConnectedSet.add(sLinks[i].source.id);
                    semanticConnectedSet.add(sLinks[i].target.id);
                }
            }

            const visibleNodes = hideOrphans
                ? allNodes.filter(n => !isNodeHidden(n, semanticConnectedSet))
                : allNodes;

            // 1. 物理力学模拟步进（仅作用于可见节点，大幅提升大规模图谱帧率）
            if (alphaRef.current > 0.005) {
                const kRepulsion = repulsion * 20;
                const kSpring = 0.04;
                const damping = 0.88;
                const alpha = alphaRef.current;

                // 节点间库仑斥力
                for (let i = 0; i < visibleNodes.length; i++) {
                    const n1 = visibleNodes[i];
                    for (let j = i + 1; j < visibleNodes.length; j++) {
                        const n2 = visibleNodes[j];
                        const dx = n2.x - n1.x;
                        const dy = n2.y - n1.y;
                        const distSq = dx * dx + dy * dy + 100;
                        const dist = Math.sqrt(distSq);

                        const force = (kRepulsion / distSq) * alpha;
                        const fx = (dx / dist) * force;
                        const fy = (dy / dist) * force;

                        if (n1 !== dragNodeRef.current) {
                            n1.vx -= fx;
                            n1.vy -= fy;
                        }
                        if (n2 !== dragNodeRef.current) {
                            n2.vx += fx;
                            n2.vy += fy;
                        }
                    }
                }

                // 显式边弹簧引力
                for (let i = 0; i < links.length; i++) {
                    const { source, target } = links[i];
                    const dx = target.x - source.x;
                    const dy = target.y - source.y;
                    const dist = Math.sqrt(dx * dx + dy * dy) || 1;

                    const force = (dist - linkDistance) * kSpring * alpha;
                    const fx = (dx / dist) * force;
                    const fy = (dy / dist) * force;

                    if (source !== dragNodeRef.current) {
                        source.vx += fx;
                        source.vy += fy;
                    }
                    if (target !== dragNodeRef.current) {
                        target.vx -= fx;
                        target.vy -= fy;
                    }
                }

                // AI 语义引力弹簧
                if (semanticGravityEnabled && sLinks.length > 0) {
                    const kSemanticSpring = 0.022;
                    for (let i = 0; i < sLinks.length; i++) {
                        const { source, target, similarity = 0.72 } = sLinks[i];
                        const dx = target.x - source.x;
                        const dy = target.y - source.y;
                        const dist = Math.sqrt(dx * dx + dy * dy) || 1;

                        const idealDist = linkDistance * (1.15 - Math.min(similarity, 0.95) * 0.45);
                        const force = (dist - idealDist) * kSemanticSpring * alpha;
                        const fx = (dx / dist) * force;
                        const fy = (dy / dist) * force;

                        if (source !== dragNodeRef.current) {
                            source.vx += fx;
                            source.vy += fy;
                        }
                        if (target !== dragNodeRef.current) {
                            target.vx -= fx;
                            target.vy -= fy;
                        }
                    }
                }

                // 中心向心力与位置积分
                for (let i = 0; i < visibleNodes.length; i++) {
                    const n = visibleNodes[i];
                    if (n === dragNodeRef.current) continue;

                    n.vx += (0 - n.x) * 0.0022 * alpha;
                    n.vy += (0 - n.y) * 0.0022 * alpha;

                    n.vx *= damping;
                    n.vy *= damping;

                    n.x += n.vx;
                    n.y += n.vy;
                }

                alphaRef.current *= 0.992;
            }

            // 2. 应用画布变换矩阵
            const t = transformRef.current;
            ctx.save();
            ctx.translate(t.x, t.y);
            ctx.scale(t.scale, t.scale);

            const hoverNode = hoverNodeRef.current;
            const connectedNodeIds = new Set();
            if (hoverNode) {
                connectedNodeIds.add(hoverNode.id);
                links.forEach(l => {
                    if (l.source.id === hoverNode.id) connectedNodeIds.add(l.target.id);
                    if (l.target.id === hoverNode.id) connectedNodeIds.add(l.source.id);
                });
                if (semanticGravityEnabled && sLinks.length > 0) {
                    sLinks.forEach(sl => {
                        if (sl.source.id === hoverNode.id) connectedNodeIds.add(sl.target.id);
                        if (sl.target.id === hoverNode.id) connectedNodeIds.add(sl.source.id);
                    });
                }
            }

            // 3.1 绘制 AI 语义引力虚线（深青 / 暗黑碧青）
            if (semanticGravityEnabled && sLinks.length > 0) {
                const semanticStroke = isDark ? '#2dd4bf' : '#0f766e';
                ctx.save();
                ctx.setLineDash([4.5 / t.scale, 4 / t.scale]);
                for (let i = 0; i < sLinks.length; i++) {
                    const { source, target, similarity = 0.72 } = sLinks[i];
                    const isHighlighted = hoverNode && (source.id === hoverNode.id || target.id === hoverNode.id);

                    ctx.beginPath();
                    ctx.moveTo(source.x, source.y);
                    ctx.lineTo(target.x, target.y);

                    if (isHighlighted) {
                        ctx.strokeStyle = semanticStroke;
                        ctx.lineWidth = 2.0 / t.scale;
                        ctx.globalAlpha = 0.95;
                    } else if (hoverNode) {
                        ctx.strokeStyle = semanticStroke;
                        ctx.lineWidth = 1.0 / t.scale;
                        ctx.globalAlpha = 0.12;
                    } else {
                        ctx.strokeStyle = semanticStroke;
                        ctx.lineWidth = 1.25 / t.scale;
                        ctx.globalAlpha = Math.min(0.68, Math.max(0.24, (similarity - 0.5) * 1.25));
                    }
                    ctx.stroke();
                }
                ctx.restore();
            }

            // 3.2 绘制显式双向链接实线
            for (let i = 0; i < links.length; i++) {
                const { source, target } = links[i];
                const isHighlighted = hoverNode && (source.id === hoverNode.id || target.id === hoverNode.id);

                ctx.beginPath();
                ctx.moveTo(source.x, source.y);
                ctx.lineTo(target.x, target.y);

                if (isHighlighted) {
                    ctx.strokeStyle = isDark ? '#38bdf8' : '#0958d9';
                    ctx.lineWidth = 2.2 / t.scale;
                    ctx.globalAlpha = 0.95;
                } else if (hoverNode) {
                    ctx.strokeStyle = isDark ? '#475569' : '#cbd5e1';
                    ctx.lineWidth = 1 / t.scale;
                    ctx.globalAlpha = 0.16;
                } else {
                    ctx.strokeStyle = isDark ? '#64748b' : '#94a3b8';
                    ctx.lineWidth = 1.25 / t.scale;
                    ctx.globalAlpha = 0.5;
                }
                ctx.stroke();
            }
            ctx.globalAlpha = 1.0;

            // 4. 分层绘制节点：枢纽实心主题色、卫星纯白 1.5px 细边空心圆、孤岛轻退景
            for (let i = 0; i < visibleNodes.length; i++) {
                const node = visibleNodes[i];
                const isHovered = hoverNode && hoverNode.id === node.id;
                const isConnected = hoverNode && connectedNodeIds.has(node.id);
                const isFocus = node.id === focusNoteId;
                const isHub = node.totalDegree >= 2 || isFocus;
                const isLinkedSatellite = !isHub && (node.totalDegree === 1 || semanticConnectedSet.has(node.id));
                const baseColor = node.notebookColor || '#0958d9';

                ctx.save();
                ctx.translate(node.x, node.y);

                let radius = node.radius;
                if (isHovered) radius += 3.5;
                if (isFocus) radius += 2;

                // 聚焦或悬停柔和外光环
                if (isHovered || isFocus) {
                    ctx.beginPath();
                    ctx.arc(0, 0, radius + 6, 0, Math.PI * 2);
                    ctx.fillStyle = isFocus
                        ? 'rgba(217, 119, 6, 0.24)'
                        : (isDark ? 'rgba(56, 189, 248, 0.22)' : 'rgba(9, 88, 217, 0.16)');
                    ctx.fill();
                }

                if (hoverNode && !isConnected) {
                    ctx.globalAlpha = 0.18;
                } else if (!isHub && !isLinkedSatellite) {
                    // 孤岛节点降低视觉权重，让互联骨架突出
                    ctx.globalAlpha = isDark ? 0.55 : 0.65;
                }

                ctx.beginPath();
                ctx.arc(0, 0, radius, 0, Math.PI * 2);

                if (isHub || isHovered) {
                    // 核心枢纽 / 当前悬停节点：实心主题色 + 精致描边
                    ctx.fillStyle = baseColor;
                    ctx.fill();
                    ctx.lineWidth = 2 / t.scale;
                    ctx.strokeStyle = isFocus ? '#d97706' : (isDark ? '#0f172a' : '#ffffff');
                    ctx.stroke();
                } else if (isLinkedSatellite) {
                    // 互联卫星节点：纯白底（暗黑深石板）+ 1.8px 主题色建筑细边
                    ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
                    ctx.fill();
                    ctx.lineWidth = 1.8 / t.scale;
                    ctx.strokeStyle = baseColor;
                    ctx.stroke();
                } else {
                    // 孤立节点：柔和纯白/浅石板圆点 + 细描边
                    ctx.fillStyle = isDark ? '#1e293b' : '#ffffff';
                    ctx.fill();
                    ctx.lineWidth = 1.25 / t.scale;
                    ctx.strokeStyle = baseColor;
                    ctx.stroke();
                }

                // 5. 节点文本标签（LOD 分级与高可读性对比）
                let shouldDrawLabel = false;
                let isFullText = false;

                if (showLabels) {
                    if (hoverNode) {
                        if (isHovered || isConnected || isFocus) {
                            shouldDrawLabel = true;
                            isFullText = isHovered;
                        }
                    } else if (isFocus) {
                        shouldDrawLabel = true;
                        isFullText = true;
                    } else if (isHub && t.scale >= 0.65) {
                        shouldDrawLabel = true;
                    } else if (isLinkedSatellite && t.scale >= 0.95) {
                        shouldDrawLabel = true;
                    } else if (t.scale >= 1.8 || (t.scale >= 1.1 && visibleNodes.length <= 45)) {
                        shouldDrawLabel = true;
                    }
                }

                if (shouldDrawLabel) {
                    const rawTitle = node.title || '未命名';
                    const label = isFullText || rawTitle.length <= 12
                        ? rawTitle
                        : `${rawTitle.slice(0, 10)}...`;

                    const fontSize = Math.max(10.5, 12 / Math.min(1.4, Math.max(0.85, t.scale)));
                    ctx.font = `${isHovered || isHub ? 600 : 500} ${fontSize}px "Plus Jakarta Sans", "Noto Sans SC", sans-serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'top';

                    const textY = radius + 5;
                    const textW = ctx.measureText(label).width;
                    const padX = 6;
                    const padY = 2.5;
                    const textH = fontSize + 2;

                    if (isHovered) {
                        ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
                        ctx.beginPath();
                        ctx.roundRect(-textW / 2 - padX, textY - padY, textW + padX * 2, textH + padY * 2, 4);
                        ctx.fill();
                        ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
                        ctx.fillText(label, 0, textY);
                    } else if (isConnected || isFocus) {
                        ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(235, 241, 255, 0.96)';
                        ctx.strokeStyle = isDark ? '#38bdf8' : '#93c5fd';
                        ctx.lineWidth = 1 / t.scale;
                        ctx.beginPath();
                        ctx.roundRect(-textW / 2 - padX, textY - padY, textW + padX * 2, textH + padY * 2, 4);
                        ctx.fill();
                        ctx.stroke();
                        ctx.fillStyle = isDark ? '#7dd3fc' : '#0958d9';
                        ctx.fillText(label, 0, textY);
                    } else {
                        ctx.strokeStyle = isDark ? 'rgba(11, 17, 32, 0.92)' : 'rgba(248, 250, 252, 0.96)';
                        ctx.lineWidth = 3 / t.scale;
                        ctx.strokeText(label, 0, textY);
                        ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
                        ctx.fillText(label, 0, textY);
                    }
                }

                ctx.restore();
            }

            ctx.restore();
            ctx.restore();

            animFrameRef.current = requestAnimationFrame(renderFrame);
        };

        animFrameRef.current = requestAnimationFrame(renderFrame);

        return () => {
            isRunning = false;
            if (animFrameRef.current) {
                cancelAnimationFrame(animFrameRef.current);
            }
        };
    }, [physicsParams, focusNoteId, semanticGravityEnabled, isNodeHidden]);

    // 命中测试：寻找鼠标指针下的可见节点
    const findNodeUnderMouse = useCallback(
        (screenX, screenY) => {
            const worldPos = screenToWorld(screenX, screenY);
            const nodes = simulationNodesRef.current;
            const semanticConnectedSet = new Set();
            if (semanticGravityEnabled) {
                simulationSemanticLinksRef.current.forEach(sl => {
                    semanticConnectedSet.add(sl.source.id);
                    semanticConnectedSet.add(sl.target.id);
                });
            }
            for (let i = nodes.length - 1; i >= 0; i--) {
                const node = nodes[i];
                if (isNodeHidden(node, semanticConnectedSet)) continue;
                const dx = node.x - worldPos.x;
                const dy = node.y - worldPos.y;
                if (dx * dx + dy * dy <= (node.radius + 6) * (node.radius + 6)) {
                    return node;
                }
            }
            return null;
        },
        [screenToWorld, semanticGravityEnabled, isNodeHidden]
    );

    // 鼠标移动监听（画布平移、节点拖拽与悬停摘要卡）
    const handleMouseMove = useCallback(
        e => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            if (isDraggingCanvasRef.current) {
                const dx = mouseX - lastMousePosRef.current.x;
                const dy = mouseY - lastMousePosRef.current.y;
                if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
                    dragMovedRef.current = true;
                }
                transformRef.current.x += dx;
                transformRef.current.y += dy;
                lastMousePosRef.current = { x: mouseX, y: mouseY };
                return;
            }

            if (dragNodeRef.current) {
                dragMovedRef.current = true;
                const worldPos = screenToWorld(mouseX, mouseY);
                dragNodeRef.current.x = worldPos.x;
                dragNodeRef.current.y = worldPos.y;
                dragNodeRef.current.vx = 0;
                dragNodeRef.current.vy = 0;
                alphaRef.current = Math.max(alphaRef.current, 0.2);
                return;
            }

            const targetNode = findNodeUnderMouse(mouseX, mouseY);
            hoverNodeRef.current = targetNode;

            if (targetNode) {
                if (hoverLeaveTimerRef.current) {
                    clearTimeout(hoverLeaveTimerRef.current);
                    hoverLeaveTimerRef.current = null;
                }
                canvas.style.cursor = 'pointer';
                ensureNodeSnippet(targetNode);
                const position = computeCardPosition(e.clientX, e.clientY);
                setActiveCard(prev => (prev?.isPinned ? prev : {
                    node: targetNode,
                    position,
                    isPinned: false
                }));
            } else {
                canvas.style.cursor = 'grab';
                if (!hoverLeaveTimerRef.current) {
                    hoverLeaveTimerRef.current = setTimeout(() => {
                        hoverLeaveTimerRef.current = null;
                        if (!isCardHoveredRef.current) {
                            setActiveCard(prev => (prev?.isPinned ? prev : null));
                        }
                    }, 180);
                }
            }
        },
        [findNodeUnderMouse, screenToWorld, ensureNodeSnippet, computeCardPosition]
    );

    const handleMouseDown = useCallback(
        e => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;
            dragMovedRef.current = false;

            const targetNode = findNodeUnderMouse(mouseX, mouseY);
            if (targetNode) {
                dragNodeRef.current = targetNode;
                alphaRef.current = Math.max(alphaRef.current, 0.25);
            } else {
                isDraggingCanvasRef.current = true;
                canvas.style.cursor = 'grabbing';
                lastMousePosRef.current = { x: mouseX, y: mouseY };
            }
        },
        [findNodeUnderMouse]
    );

    const handleMouseUp = useCallback(() => {
        if (dragNodeRef.current) {
            dragNodeRef.current = null;
            alphaRef.current = Math.max(alphaRef.current, 0.35);
        }
        if (isDraggingCanvasRef.current) {
            isDraggingCanvasRef.current = false;
            if (canvasRef.current) {
                canvasRef.current.style.cursor = 'grab';
            }
        }
    }, []);

    // 单击节点钉住摘要卡（局部模式直接打开）；单击空白收起钉住卡
    const handleClick = useCallback(
        e => {
            if (dragMovedRef.current) return;
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            const targetNode = findNodeUnderMouse(mouseX, mouseY);
            if (!targetNode) {
                setActiveCard(null);
                return;
            }

            if (isLocalMode && typeof onSelectNote === 'function') {
                onSelectNote(targetNode.id);
                return;
            }

            ensureNodeSnippet(targetNode);
            setActiveCard({
                node: targetNode,
                position: computeCardPosition(e.clientX, e.clientY),
                isPinned: true
            });
        },
        [findNodeUnderMouse, isLocalMode, onSelectNote, ensureNodeSnippet, computeCardPosition]
    );

    // 双击节点直接在编辑器中打开
    const handleDoubleClick = useCallback(
        e => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const targetNode = findNodeUnderMouse(e.clientX - rect.left, e.clientY - rect.top);
            if (targetNode && typeof onSelectNote === 'function') {
                onSelectNote(targetNode.id);
            }
        },
        [findNodeUnderMouse, onSelectNote]
    );

    // 滚轮缩放
    const handleWheel = useCallback(
        e => {
            e.preventDefault();
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;

            const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
            const t = transformRef.current;
            const newScale = Math.min(3.5, Math.max(0.2, t.scale * zoomFactor));

            t.x = mouseX - (mouseX - t.x) * (newScale / t.scale);
            t.y = mouseY - (mouseY - t.y) * (newScale / t.scale);
            t.scale = newScale;
            syncZoomPercent(newScale);
        },
        [syncZoomPercent]
    );

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;

        canvas.addEventListener('wheel', handleWheel, { passive: false });
        return () => {
            canvas.removeEventListener('wheel', handleWheel);
        };
    }, [handleWheel]);

    // 放大 / 缩小 / 重置居中视图
    const handleZoomIn = useCallback(() => {
        const t = transformRef.current;
        const width = containerRef.current?.clientWidth || 800;
        const height = containerRef.current?.clientHeight || 600;
        const newScale = Math.min(3.5, t.scale * 1.25);
        t.x = width / 2 - (width / 2 - t.x) * (newScale / t.scale);
        t.y = height / 2 - (height / 2 - t.y) * (newScale / t.scale);
        t.scale = newScale;
        syncZoomPercent(newScale);
    }, [syncZoomPercent]);

    const handleZoomOut = useCallback(() => {
        const t = transformRef.current;
        const width = containerRef.current?.clientWidth || 800;
        const height = containerRef.current?.clientHeight || 600;
        const newScale = Math.max(0.2, t.scale * 0.8);
        t.x = width / 2 - (width / 2 - t.x) * (newScale / t.scale);
        t.y = height / 2 - (height / 2 - t.y) * (newScale / t.scale);
        t.scale = newScale;
        syncZoomPercent(newScale);
    }, [syncZoomPercent]);

    const handleResetView = useCallback(() => {
        const width = containerRef.current?.clientWidth || 800;
        const height = containerRef.current?.clientHeight || 600;
        const nextScale = isLocalMode ? 1.2 : 1.0;
        transformRef.current = {
            x: width / 2,
            y: height / 2,
            scale: nextScale
        };
        alphaRef.current = 0.7;
        syncZoomPercent(nextScale);
    }, [isLocalMode, syncZoomPercent]);

    // 搜索并平滑聚焦目标节点同时弹出摘要卡
    const handleSearch = useCallback(value => {
        setSearchKeyword(value);
        if (!value || !value.trim()) {
            hoverNodeRef.current = null;
            return;
        }

        const matched = simulationNodesRef.current.find(n =>
            n.title?.toLowerCase().includes(value.trim().toLowerCase())
        );

        if (matched) {
            const width = containerRef.current?.clientWidth || 800;
            const height = containerRef.current?.clientHeight || 600;
            const targetScale = 1.4;
            transformRef.current = {
                x: width / 2 - matched.x * targetScale,
                y: height / 2 - matched.y * targetScale,
                scale: targetScale
            };
            syncZoomPercent(targetScale);
            hoverNodeRef.current = matched;
            ensureNodeSnippet(matched);
            const rect = containerRef.current?.getBoundingClientRect();
            if (rect) {
                setActiveCard({
                    node: matched,
                    position: computeCardPosition(rect.left + width / 2, rect.top + height / 2),
                    isPinned: true
                });
            }
        }
    }, [syncZoomPercent, ensureNodeSnippet, computeCardPosition]);

    // 全屏切换
    const toggleFullscreen = useCallback(() => {
        if (!containerRef.current) return;
        if (!document.fullscreenElement) {
            containerRef.current.requestFullscreen?.();
        } else {
            document.exitFullscreen?.();
        }
    }, []);

    // 切换语义引力开关
    const handleToggleSemanticGravity = useCallback(checked => {
        setSemanticGravityEnabled(checked);
        alphaRef.current = 0.6;
    }, []);

    // 切换物理参数（改变隐藏孤岛时轻度唤醒模拟排布）
    const handlePhysicsParamsChange = useCallback(nextParams => {
        setPhysicsParams(prev => {
            if (prev.hideOrphans !== nextParams.hideOrphans) {
                alphaRef.current = Math.max(alphaRef.current, 0.55);
            }
            return nextParams;
        });
    }, []);

    const activeNodeSemanticCount = useMemo(() => {
        if (!activeCard?.node?.id || !semanticGravityEnabled || semanticLinksCount <= 0) return 0;
        return countNodeSemanticLinks(activeCard.node.id, simulationSemanticLinksRef.current);
    }, [activeCard, semanticGravityEnabled, semanticLinksCount]);

    const totalNodesCount = graphData.nodes?.length || 0;
    const totalLinksCount = graphData.links?.length || 0;

    return (
        <div
            className={`knowledge-graph-container ${isFullscreen ? 'is-fullscreen' : ''} ${
                isLocalMode ? 'is-local-mode' : ''
            }`}
            ref={containerRef}
        >
            {/* 全幅点阵 Canvas 画布（全景模式直通顶部 y=0） */}
            <div className="canvas-wrapper">
                <Spin spinning={loading} tip="正在计算知识网络力学拓扑...">
                    <canvas
                        ref={canvasRef}
                        className="graph-canvas"
                        onMouseMove={handleMouseMove}
                        onMouseDown={handleMouseDown}
                        onMouseUp={handleMouseUp}
                        onMouseLeave={handleMouseUp}
                        onClick={handleClick}
                        onDoubleClick={handleDoubleClick}
                    />
                </Spin>

                {!loading && totalNodesCount === 0 && (
                    <div className="empty-graph-overlay">
                        <Empty description="暂无笔记知识网络数据，在笔记中输入 [[ 建立双向链接以生成图谱" />
                    </div>
                )}
            </div>

            {/* 顶部悬浮磨砂控制岛（局部模式下自动切换为紧凑顶条） */}
            <GraphControlIsland
                isLocalMode={isLocalMode}
                loading={loading}
                searchKeyword={searchKeyword}
                onSearchChange={handleSearch}
                selectedNotebook={selectedNotebook}
                onNotebookChange={setSelectedNotebook}
                notebooks={graphData.notebooks || []}
                semanticGravityEnabled={semanticGravityEnabled}
                onToggleSemanticGravity={handleToggleSemanticGravity}
                semanticThreshold={semanticThreshold}
                onSemanticThresholdChange={setSemanticThreshold}
                semanticLinksCount={semanticLinksCount}
                physicsParams={physicsParams}
                onPhysicsParamsChange={handlePhysicsParamsChange}
                onRefresh={fetchGraph}
                totalNodesCount={totalNodesCount}
                totalLinksCount={totalLinksCount}
            />

            {/* 聚焦 / 悬停节点结构化摘要浮卡 */}
            <GraphNodeSummaryCard
                node={activeCard?.node}
                position={activeCard?.position}
                snippet={activeCard?.node ? nodeSnippets[activeCard.node.id] : ''}
                semanticCount={activeNodeSemanticCount}
                isPinned={Boolean(activeCard?.isPinned)}
                onOpenNote={noteId => {
                    setActiveCard(null);
                    onSelectNote?.(noteId);
                }}
                onClose={() => setActiveCard(null)}
                onMouseEnter={() => {
                    isCardHoveredRef.current = true;
                    if (hoverLeaveTimerRef.current) {
                        clearTimeout(hoverLeaveTimerRef.current);
                        hoverLeaveTimerRef.current = null;
                    }
                }}
                onMouseLeave={() => {
                    isCardHoveredRef.current = false;
                    setActiveCard(prev => (prev?.isPinned ? prev : null));
                }}
            />

            {/* 左下角显式双链与 AI 语义引力图例胶囊 */}
            {!isLocalMode && (
                <GraphLegendPill
                    notebooks={graphData.notebooks || []}
                    semanticGravityEnabled={semanticGravityEnabled}
                    semanticLinksCount={semanticLinksCount}
                    totalNodesCount={totalNodesCount}
                    totalLinksCount={totalLinksCount}
                    selectedNotebook={selectedNotebook}
                    onSelectNotebook={setSelectedNotebook}
                />
            )}

            {/* 右下角悬浮缩放控制胶囊 */}
            <GraphZoomCapsule
                zoomPercent={zoomPercent}
                onZoomOut={handleZoomOut}
                onZoomIn={handleZoomIn}
                onResetView={handleResetView}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                showFullscreen={!isLocalMode}
            />
        </div>
    );
};

export default KnowledgeGraph;

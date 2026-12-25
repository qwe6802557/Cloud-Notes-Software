import { useState, useRef, useEffect, useCallback } from 'react';
import {
    buildSemanticConnectedSet,
    isNodeHiddenByFilter,
    shouldSimulationSleep,
    stepForceSimulation
} from '../engine/forceLayout';
import { renderGraphCanvas } from '../engine/graphRenderer';

const computeCardPosition = (clientX, clientY) => {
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
};

/**
 * 封装图谱 Canvas 交互、缩放控制与按需唤醒的物理渲染调度（收敛后自动休眠）
 */
export default function useGraphInteraction({
    containerRef,
    canvasRef,
    simulationNodesRef,
    simulationLinksRef,
    simulationSemanticLinksRef,
    physicsParams,
    focusNoteId,
    isLocalMode,
    semanticGravityEnabled,
    onSelectNote,
    ensureNodeSnippet
}) {
    const animFrameRef = useRef(null);
    const hoverLeaveTimerRef = useRef(null);
    const isCardHoveredRef = useRef(false);
    const transformRef = useRef({ x: 0, y: 0, scale: isLocalMode ? 1.2 : 1.0 });
    const hoverNodeRef = useRef(null);
    const dragNodeRef = useRef(null);
    const dragMovedRef = useRef(false);
    const isDraggingCanvasRef = useRef(false);
    const lastMousePosRef = useRef({ x: 0, y: 0 });
    const alphaRef = useRef(1.0);
    const zoomPercentRef = useRef(isLocalMode ? 120 : 100);
    const renderFrameRef = useRef(null);

    const [zoomPercent, setZoomPercent] = useState(isLocalMode ? 120 : 100);
    const [activeCard, setActiveCard] = useState(null);
    const [searchKeyword, setSearchKeyword] = useState('');
    const [isFullscreen, setIsFullscreen] = useState(false);

    const paramsRef = useRef({ physicsParams, focusNoteId, semanticGravityEnabled });
    paramsRef.current = { physicsParams, focusNoteId, semanticGravityEnabled };

    const syncZoomPercent = useCallback(scale => {
        const nextPercent = Math.round(scale * 100);
        if (nextPercent !== zoomPercentRef.current) {
            zoomPercentRef.current = nextPercent;
            setZoomPercent(nextPercent);
        }
    }, []);

    const requestRender = useCallback((reheatAlpha = 0) => {
        if (reheatAlpha > 0) {
            alphaRef.current = Math.max(alphaRef.current, reheatAlpha);
        }
        if (!animFrameRef.current && renderFrameRef.current) {
            animFrameRef.current = requestAnimationFrame(renderFrameRef.current);
        }
    }, []);

    useEffect(() => {
        const handleFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener('fullscreenchange', handleFsChange);
        return () => document.removeEventListener('fullscreenchange', handleFsChange);
    }, []);

    useEffect(() => () => {
        if (hoverLeaveTimerRef.current) {
            clearTimeout(hoverLeaveTimerRef.current);
        }
    }, []);

    // 建立可休眠的 Canvas 物理与绘制循环，同时监听主题与容器尺寸变化以按需重绘
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        const ctx = canvas.getContext('2d');
        let isMounted = true;

        const renderFrame = () => {
            animFrameRef.current = null;
            if (!isMounted) return;

            const {
                physicsParams: curPhysics,
                focusNoteId: curFocusId,
                semanticGravityEnabled: curSemanticEnabled
            } = paramsRef.current;

            const allNodes = simulationNodesRef.current;
            const links = simulationLinksRef.current;
            const semanticLinks = simulationSemanticLinksRef.current;
            const semanticConnectedSet = buildSemanticConnectedSet(semanticLinks, curSemanticEnabled);

            const visibleNodes = curPhysics.hideOrphans
                ? allNodes.filter(n => !isNodeHiddenByFilter(n, {
                    hideOrphans: curPhysics.hideOrphans,
                    focusNoteId: curFocusId,
                    semanticGravityEnabled: curSemanticEnabled,
                    semanticConnectedSet
                }))
                : allNodes;

            alphaRef.current = stepForceSimulation({
                visibleNodes,
                links,
                semanticLinks,
                semanticGravityEnabled: curSemanticEnabled,
                repulsion: curPhysics.repulsion,
                linkDistance: curPhysics.linkDistance,
                alpha: alphaRef.current,
                dragNode: dragNodeRef.current
            });

            renderGraphCanvas({
                canvas,
                ctx,
                visibleNodes,
                links,
                semanticLinks,
                semanticConnectedSet,
                semanticGravityEnabled: curSemanticEnabled,
                transform: transformRef.current,
                hoverNode: hoverNodeRef.current,
                focusNoteId: curFocusId,
                showLabels: curPhysics.showLabels,
                isDark: document.documentElement.getAttribute('data-theme') === 'dark'
            });

            const shouldSleep = shouldSimulationSleep({
                alpha: alphaRef.current,
                isDraggingNode: Boolean(dragNodeRef.current),
                isDraggingCanvas: isDraggingCanvasRef.current
            });
            if (!shouldSleep) {
                animFrameRef.current = requestAnimationFrame(renderFrame);
            }
        };

        renderFrameRef.current = renderFrame;
        requestRender(0.4);

        const themeObserver = new MutationObserver(() => requestRender());
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

        let resizeObserver = null;
        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
            resizeObserver = new ResizeObserver(() => requestRender());
            resizeObserver.observe(containerRef.current);
        }

        return () => {
            isMounted = false;
            renderFrameRef.current = null;
            themeObserver.disconnect();
            resizeObserver?.disconnect();
            if (animFrameRef.current) {
                cancelAnimationFrame(animFrameRef.current);
                animFrameRef.current = null;
            }
        };
    }, [canvasRef, containerRef, simulationNodesRef, simulationLinksRef, simulationSemanticLinksRef, requestRender]);

    useEffect(() => {
        requestRender();
    }, [physicsParams, focusNoteId, semanticGravityEnabled, requestRender]);

    const screenToWorld = useCallback((screenX, screenY) => {
        const t = transformRef.current;
        return { x: (screenX - t.x) / t.scale, y: (screenY - t.y) / t.scale };
    }, []);

    const findNodeUnderMouse = useCallback((screenX, screenY) => {
        const worldPos = screenToWorld(screenX, screenY);
        const nodes = simulationNodesRef.current;
        const semanticConnectedSet = buildSemanticConnectedSet(
            simulationSemanticLinksRef.current,
            semanticGravityEnabled
        );
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
            const node = nodes[i];
            if (isNodeHiddenByFilter(node, {
                hideOrphans: physicsParams.hideOrphans,
                focusNoteId,
                semanticGravityEnabled,
                semanticConnectedSet
            })) {
                continue;
            }
            const dx = node.x - worldPos.x;
            const dy = node.y - worldPos.y;
            if (dx * dx + dy * dy <= (node.radius + 6) * (node.radius + 6)) {
                return node;
            }
        }
        return null;
    }, [
        screenToWorld,
        simulationNodesRef,
        simulationSemanticLinksRef,
        physicsParams.hideOrphans,
        focusNoteId,
        semanticGravityEnabled
    ]);

    const handleMouseMove = useCallback(e => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        if (isDraggingCanvasRef.current) {
            const dx = mouseX - lastMousePosRef.current.x;
            const dy = mouseY - lastMousePosRef.current.y;
            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMovedRef.current = true;
            transformRef.current.x += dx;
            transformRef.current.y += dy;
            lastMousePosRef.current = { x: mouseX, y: mouseY };
            requestRender();
            return;
        }

        if (dragNodeRef.current) {
            dragMovedRef.current = true;
            const worldPos = screenToWorld(mouseX, mouseY);
            dragNodeRef.current.x = worldPos.x;
            dragNodeRef.current.y = worldPos.y;
            dragNodeRef.current.vx = 0;
            dragNodeRef.current.vy = 0;
            requestRender(0.2);
            return;
        }

        const targetNode = findNodeUnderMouse(mouseX, mouseY);
        const prevHover = hoverNodeRef.current;
        hoverNodeRef.current = targetNode;

        if (targetNode !== prevHover) {
            requestRender();
        }

        if (targetNode) {
            if (hoverLeaveTimerRef.current) {
                clearTimeout(hoverLeaveTimerRef.current);
                hoverLeaveTimerRef.current = null;
            }
            canvas.style.cursor = 'pointer';
            if (targetNode !== prevHover) {
                ensureNodeSnippet(targetNode);
                const position = computeCardPosition(e.clientX, e.clientY);
                setActiveCard(prev => (prev?.isPinned ? prev : {
                    node: targetNode,
                    position,
                    isPinned: false
                }));
            }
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
    }, [canvasRef, findNodeUnderMouse, screenToWorld, ensureNodeSnippet, requestRender]);

    const handleMouseDown = useCallback(e => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        dragMovedRef.current = false;

        const targetNode = findNodeUnderMouse(mouseX, mouseY);
        if (targetNode) {
            dragNodeRef.current = targetNode;
            requestRender(0.25);
        } else {
            isDraggingCanvasRef.current = true;
            canvas.style.cursor = 'grabbing';
            lastMousePosRef.current = { x: mouseX, y: mouseY };
            requestRender();
        }
    }, [canvasRef, findNodeUnderMouse, requestRender]);

    const handleMouseUp = useCallback(() => {
        if (dragNodeRef.current) {
            dragNodeRef.current = null;
            requestRender(0.35);
        }
        if (isDraggingCanvasRef.current) {
            isDraggingCanvasRef.current = false;
            if (canvasRef.current) canvasRef.current.style.cursor = 'grab';
        }
    }, [canvasRef, requestRender]);

    const handleClick = useCallback(e => {
        if (dragMovedRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const targetNode = findNodeUnderMouse(e.clientX - rect.left, e.clientY - rect.top);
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
    }, [canvasRef, findNodeUnderMouse, isLocalMode, onSelectNote, ensureNodeSnippet]);

    const handleDoubleClick = useCallback(e => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const targetNode = findNodeUnderMouse(e.clientX - rect.left, e.clientY - rect.top);
        if (targetNode && typeof onSelectNote === 'function') {
            onSelectNote(targetNode.id);
        }
    }, [canvasRef, findNodeUnderMouse, onSelectNote]);

    const handleWheel = useCallback(e => {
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
        requestRender();
    }, [canvasRef, syncZoomPercent, requestRender]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        canvas.addEventListener('wheel', handleWheel, { passive: false });
        return () => canvas.removeEventListener('wheel', handleWheel);
    }, [canvasRef, handleWheel]);

    const applyCenterZoom = useCallback(factor => {
        const t = transformRef.current;
        const width = containerRef.current?.clientWidth || 800;
        const height = containerRef.current?.clientHeight || 600;
        const newScale = Math.min(3.5, Math.max(0.2, t.scale * factor));
        t.x = width / 2 - (width / 2 - t.x) * (newScale / t.scale);
        t.y = height / 2 - (height / 2 - t.y) * (newScale / t.scale);
        t.scale = newScale;
        syncZoomPercent(newScale);
        requestRender();
    }, [containerRef, syncZoomPercent, requestRender]);

    const handleZoomIn = useCallback(() => applyCenterZoom(1.25), [applyCenterZoom]);
    const handleZoomOut = useCallback(() => applyCenterZoom(0.8), [applyCenterZoom]);

    const resetViewport = useCallback(({ width, height, reheat = 0.7 } = {}) => {
        const w = width || containerRef.current?.clientWidth || 800;
        const h = height || containerRef.current?.clientHeight || 600;
        const nextScale = isLocalMode ? 1.2 : 1.0;
        transformRef.current = { x: w / 2, y: h / 2, scale: nextScale };
        syncZoomPercent(nextScale);
        requestRender(reheat);
    }, [containerRef, isLocalMode, syncZoomPercent, requestRender]);

    const handleResetView = useCallback(() => resetViewport({ reheat: 0.7 }), [resetViewport]);

    const handleSearch = useCallback(value => {
        setSearchKeyword(value);
        if (!value || !value.trim()) {
            hoverNodeRef.current = null;
            requestRender();
            return;
        }
        const matched = simulationNodesRef.current.find(n =>
            n.title?.toLowerCase().includes(value.trim().toLowerCase())
        );
        if (!matched) return;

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
        requestRender();
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
            setActiveCard({
                node: matched,
                position: computeCardPosition(rect.left + width / 2, rect.top + height / 2),
                isPinned: true
            });
        }
    }, [containerRef, simulationNodesRef, syncZoomPercent, ensureNodeSnippet, requestRender]);

    const toggleFullscreen = useCallback(() => {
        if (!containerRef.current) return;
        if (!document.fullscreenElement) containerRef.current.requestFullscreen?.();
        else document.exitFullscreen?.();
    }, [containerRef]);

    const handleCardMouseEnter = useCallback(() => {
        isCardHoveredRef.current = true;
        if (hoverLeaveTimerRef.current) {
            clearTimeout(hoverLeaveTimerRef.current);
            hoverLeaveTimerRef.current = null;
        }
    }, []);

    const handleCardMouseLeave = useCallback(() => {
        isCardHoveredRef.current = false;
        setActiveCard(prev => (prev?.isPinned ? prev : null));
    }, []);

    return {
        zoomPercent,
        activeCard,
        setActiveCard,
        searchKeyword,
        isFullscreen,
        requestRender,
        resetViewport,
        handleMouseMove,
        handleMouseDown,
        handleMouseUp,
        handleClick,
        handleDoubleClick,
        handleZoomIn,
        handleZoomOut,
        handleResetView,
        handleSearch,
        toggleFullscreen,
        handleCardMouseEnter,
        handleCardMouseLeave
    };
}

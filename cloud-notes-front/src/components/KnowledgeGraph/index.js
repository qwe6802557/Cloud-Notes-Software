import React, { useRef, useState, useCallback, useMemo } from 'react';
import { Empty, Spin } from 'antd';
import { countNodeSemanticLinks } from './graphPalette';
import useGraphData from './hooks/useGraphData';
import useGraphInteraction from './hooks/useGraphInteraction';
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
    const simulationNodesRef = useRef([]);
    const simulationLinksRef = useRef([]);
    const simulationSemanticLinksRef = useRef([]);
    const viewportCallbacksRef = useRef({ resetViewport: null, requestRender: null });

    const [physicsParams, setPhysicsParams] = useState(DEFAULT_SETTINGS);

    const handleGraphLoaded = useCallback(({ width, height }) => {
        viewportCallbacksRef.current.resetViewport?.({ width, height, reheat: 1.0 });
    }, []);

    const handleSemanticUpdated = useCallback(reheatAlpha => {
        viewportCallbacksRef.current.requestRender?.(reheatAlpha);
    }, []);

    const {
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
    } = useGraphData({
        containerRef,
        focusNoteId,
        isLocalMode,
        simulationNodesRef,
        simulationLinksRef,
        simulationSemanticLinksRef,
        onGraphLoaded: handleGraphLoaded,
        onSemanticUpdated: handleSemanticUpdated
    });

    const {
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
    } = useGraphInteraction({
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
    });

    viewportCallbacksRef.current.resetViewport = resetViewport;
    viewportCallbacksRef.current.requestRender = requestRender;

    const handleToggleSemanticGravity = useCallback(checked => {
        setSemanticGravityEnabled(checked);
        requestRender(0.6);
    }, [setSemanticGravityEnabled, requestRender]);

    const handlePhysicsParamsChange = useCallback(nextParams => {
        setPhysicsParams(prev => {
            if (prev.hideOrphans !== nextParams.hideOrphans || prev.repulsion !== nextParams.repulsion || prev.linkDistance !== nextParams.linkDistance) {
                requestRender(0.55);
            } else {
                requestRender();
            }
            return nextParams;
        });
    }, [requestRender]);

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
                onMouseEnter={handleCardMouseEnter}
                onMouseLeave={handleCardMouseLeave}
            />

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

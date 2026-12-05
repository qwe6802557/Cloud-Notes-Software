import React from 'react';
import { Button } from 'antd';
import { CloseOutlined, ArrowRightOutlined } from '@ant-design/icons';

/**
 * 知识网络图谱聚焦/悬停节点摘要浮卡
 * 对齐 Stitch 设计：纯白建筑细边卡片、笔记本色标胶囊、等宽入链/出链/语义关联统计、2 行正文摘要与「在编辑器中打开」主按钮
 */
const GraphNodeSummaryCard = ({
    node,
    position,
    snippet,
    semanticCount = 0,
    isPinned = false,
    onOpenNote,
    onClose,
    onMouseEnter,
    onMouseLeave
}) => {
    if (!node || !position) return null;

    const accentColor = node.notebookColor || '#0958d9';
    const inDeg = node.inDegree || 0;
    const outDeg = node.outDegree || 0;

    return (
        <div
            className={`graph-node-summary-card ${isPinned ? 'is-pinned' : ''}`}
            style={{ top: position.y, left: position.x }}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
        >
            <div className="summary-header">
                <div className="summary-title-group">
                    <h4 className="summary-title" title={node.title}>
                        {node.title || '未命名笔记'}
                    </h4>
                    {node.notebookName && (
                        <span
                            className="summary-notebook-pill"
                            style={{
                                backgroundColor: `${accentColor}14`,
                                color: accentColor,
                                borderColor: `${accentColor}38`
                            }}
                        >
                            <span className="pill-dot" style={{ backgroundColor: accentColor }} />
                            <span>{node.notebookName}</span>
                        </span>
                    )}
                </div>
                {isPinned && onClose && (
                    <button
                        type="button"
                        className="summary-close-btn"
                        aria-label="关闭摘要卡"
                        onClick={onClose}
                    >
                        <CloseOutlined />
                    </button>
                )}
            </div>

            <div className="summary-metrics-row">
                <span>入链 {inDeg}</span>
                <span className="metric-sep">·</span>
                <span>出链 {outDeg}</span>
                <span className="metric-sep">·</span>
                <span>语义关联 {semanticCount}</span>
            </div>

            <div className="summary-snippet">
                {snippet && snippet !== 'fetching' ? (
                    <p className="snippet-body">{snippet}</p>
                ) : (
                    <p className="snippet-loading">正在提取正文摘要...</p>
                )}
            </div>

            <div className="summary-footer">
                <Button
                    type="primary"
                    size="small"
                    block
                    className="summary-open-btn"
                    onClick={() => onOpenNote?.(node.id)}
                >
                    <span>在编辑器中打开</span>
                    <ArrowRightOutlined />
                </Button>
            </div>
        </div>
    );
};

export default GraphNodeSummaryCard;

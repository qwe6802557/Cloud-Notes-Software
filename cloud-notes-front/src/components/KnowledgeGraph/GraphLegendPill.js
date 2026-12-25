import React, { useState, useEffect } from 'react';
import { Popover } from 'antd';

/**
 * 知识网络图谱左下角悬浮图例胶囊
 * 主视图展示显式双链实线与 AI 语义引力虚线，支持展开查看高区分度笔记本色标
 */
const GraphLegendPill = ({
    notebooks = [],
    semanticGravityEnabled = false,
    semanticLinksCount = 0,
    totalNodesCount = 0,
    totalLinksCount = 0,
    selectedNotebook = 'all',
    onSelectNotebook
}) => {
    const [popoverOpen, setPopoverOpen] = useState(false);

    useEffect(() => {
        const handleDismiss = () => setPopoverOpen(false);
        window.addEventListener('dismiss-floating-cards', handleDismiss);
        return () => window.removeEventListener('dismiss-floating-cards', handleDismiss);
    }, []);

    const handlePickNotebook = notebookId => {
        setPopoverOpen(false);
        onSelectNotebook?.(notebookId);
    };

    const notebookPopoverContent = (
        <div className="graph-notebook-palette-list">
            <div className="palette-header">
                <span>笔记本节点色标</span>
                <span className="palette-stats">{totalNodesCount} 节点 · {totalLinksCount} 链</span>
            </div>
            <div className="palette-items">
                <button
                    type="button"
                    className={`palette-item ${selectedNotebook === 'all' ? 'is-active' : ''}`}
                    onClick={() => handlePickNotebook('all')}
                >
                    <span className="palette-dot is-all" />
                    <span className="palette-name">全部笔记本</span>
                </button>
                {notebooks.map(nb => (
                    <button
                        type="button"
                        key={nb.id}
                        className={`palette-item ${selectedNotebook === nb.id ? 'is-active' : ''}`}
                        onClick={() => handlePickNotebook(nb.id)}
                    >
                        <span className="palette-dot" style={{ backgroundColor: nb.color }} />
                        <span className="palette-name" title={nb.name}>{nb.name}</span>
                    </button>
                ))}
            </div>
        </div>
    );

    return (
        <div className="graph-legend-pill" role="region" aria-label="图谱连线图例">
            <div className="legend-edge-item">
                <span className="edge-line is-solid" />
                <span className="edge-label">实线：显式双链</span>
            </div>

            <span className="legend-sep" />

            <div className={`legend-edge-item ${semanticGravityEnabled ? 'is-semantic-on' : ''}`}>
                <span className="edge-line is-dashed" />
                <span className="edge-label">
                    虚线：AI 语义引力{semanticGravityEnabled && semanticLinksCount > 0 ? ` (${semanticLinksCount})` : ''}
                </span>
            </div>

            {notebooks.length > 0 && (
                <>
                    <span className="legend-sep" />
                    <Popover
                        placement="topLeft"
                        trigger="click"
                        open={popoverOpen}
                        onOpenChange={setPopoverOpen}
                        content={notebookPopoverContent}
                    >
                        <button type="button" className="legend-notebooks-trigger">
                            <span className="swatch-stack">
                                {notebooks.slice(0, 4).map(nb => (
                                    <span
                                        key={nb.id}
                                        className="swatch-dot"
                                        style={{ backgroundColor: nb.color }}
                                    />
                                ))}
                            </span>
                            <span>笔记本 ({notebooks.length})</span>
                        </button>
                    </Popover>
                </>
            )}
        </div>
    );
};

export default GraphLegendPill;

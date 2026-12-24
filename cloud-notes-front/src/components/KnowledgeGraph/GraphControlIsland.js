import React, { useEffect, useState } from 'react';
import { Input, Select, Button, Slider, Popover, Tooltip, Switch } from 'antd';
import {
    SearchOutlined,
    SettingOutlined,
    ReloadOutlined,
    ApartmentOutlined
} from '@ant-design/icons';

/**
 * 知识网络图谱顶部居中悬浮磨砂控制岛
 * - 全景模式：画布直通顶部，悬浮展示搜索、笔记本筛选、AI 语义引力开关+内联阈值、隐藏孤岛开关、物理引擎参数
 * - 局部模式（伴侣栏内）：自动收敛为紧凑单行头
 */
const GraphControlIsland = ({
    isLocalMode = false,
    loading = false,
    searchKeyword = '',
    onSearchChange,
    selectedNotebook = 'all',
    onNotebookChange,
    notebooks = [],
    semanticGravityEnabled = false,
    onToggleSemanticGravity,
    semanticThreshold = 0.72,
    onSemanticThresholdChange,
    semanticLinksCount = 0,
    physicsParams,
    onPhysicsParamsChange,
    onRefresh,
    totalNodesCount = 0,
    totalLinksCount = 0
}) => {
    const [physicsOpen, setPhysicsOpen] = useState(false);

    useEffect(() => {
        const dismissPopover = () => setPhysicsOpen(false);
        window.addEventListener('dismiss-floating-cards', dismissPopover);
        return () => {
            window.removeEventListener('dismiss-floating-cards', dismissPopover);
            setPhysicsOpen(false);
        };
    }, []);

    const physicsPopoverContent = (
        <div className="physics-popover">
            <div className="param-item">
                <div className="label">
                    <span>节点排斥力</span>
                    <span className="param-mono">{physicsParams.repulsion}</span>
                </div>
                <Slider
                    min={80}
                    max={400}
                    value={physicsParams.repulsion}
                    onChange={v => onPhysicsParamsChange({ ...physicsParams, repulsion: v })}
                />
            </div>
            <div className="param-item">
                <div className="label">
                    <span>边弹性长度</span>
                    <span className="param-mono">{physicsParams.linkDistance}</span>
                </div>
                <Slider
                    min={60}
                    max={300}
                    value={physicsParams.linkDistance}
                    onChange={v => onPhysicsParamsChange({ ...physicsParams, linkDistance: v })}
                />
            </div>
            <div className="param-switch-row">
                <span>显示节点标题</span>
                <Switch
                    size="small"
                    checked={physicsParams.showLabels}
                    onChange={v => onPhysicsParamsChange({ ...physicsParams, showLabels: v })}
                />
            </div>
            {isLocalMode && (
                <div className="param-switch-row">
                    <span>隐藏孤立节点</span>
                    <Switch
                        size="small"
                        checked={physicsParams.hideOrphans}
                        onChange={v => onPhysicsParamsChange({ ...physicsParams, hideOrphans: v })}
                    />
                </div>
            )}
            <div className="param-stats-footer">
                <span>当前图谱：{totalNodesCount} 节点 · {totalLinksCount} 双链</span>
                {semanticGravityEnabled && (
                    <span className="semantic-stat"> · {semanticLinksCount} 语义边</span>
                )}
            </div>
        </div>
    );

    // 侧栏局部雷达保持轻量紧凑头部
    if (isLocalMode) {
        return (
            <div className="graph-local-header">
                <div className="local-header-left">
                    <ApartmentOutlined className="local-icon" />
                    <span className="local-title">局部图谱</span>
                    <span className="local-stats">{totalNodesCount} 节点 · {totalLinksCount} 链</span>
                </div>
                <div className="local-header-right">
                    <Tooltip title="开启或关闭 AI 语义引力">
                        <Switch
                            size="small"
                            checked={semanticGravityEnabled}
                            onChange={onToggleSemanticGravity}
                        />
                    </Tooltip>
                    <Tooltip title="重新排布">
                        <Button
                            className="island-icon-btn"
                            size="small"
                            type="text"
                            icon={<ReloadOutlined spin={loading} />}
                            onClick={onRefresh}
                        />
                    </Tooltip>
                    <Popover
                        open={physicsOpen}
                        onOpenChange={setPhysicsOpen}
                        placement="bottomRight"
                        title={<span style={{ fontWeight: 600 }}>物理引擎参数</span>}
                        trigger="click"
                        content={physicsPopoverContent}
                    >
                        <Button
                            className="island-icon-btn"
                            size="small"
                            type="text"
                            icon={<SettingOutlined />}
                        />
                    </Popover>
                </div>
            </div>
        );
    }

    return (
        <div className="graph-control-island" role="toolbar" aria-label="知识网络图谱控制栏">
            {/* 节点搜索框 */}
            <Input
                className="island-search-input"
                placeholder="搜索图谱节点..."
                prefix={<SearchOutlined />}
                size="small"
                allowClear
                value={searchKeyword}
                onChange={e => onSearchChange(e.target.value)}
            />

            <span className="island-divider" />

            {/* 笔记本筛选下拉 */}
            <Select
                className="island-notebook-select"
                value={selectedNotebook}
                onChange={onNotebookChange}
                size="small"
                variant="borderless"
                popupMatchSelectWidth={false}
                options={[
                    { label: '全部笔记本', value: 'all' },
                    ...notebooks.map(nb => ({
                        label: nb.name,
                        value: nb.id
                    }))
                ]}
            />

            <span className="island-divider" />

            {/* AI 语义引力开关 + 内联相似度阈值滑块 */}
            <div className={`island-toggle-group ${semanticGravityEnabled ? 'is-active' : ''}`}>
                <span className="toggle-label">AI 语义引力</span>
                <Switch
                    size="small"
                    aria-label="开启 AI 语义引力"
                    checked={semanticGravityEnabled}
                    onChange={onToggleSemanticGravity}
                />
                <div className={`threshold-slider-wrap ${semanticGravityEnabled ? 'is-enabled' : ''}`}>
                    <Slider
                        min={50}
                        max={90}
                        step={1}
                        tooltip={{ formatter: v => `相似度 ≥ ${(v / 100).toFixed(2)}` }}
                        disabled={!semanticGravityEnabled}
                        value={Math.round(semanticThreshold * 100)}
                        onChange={v => onSemanticThresholdChange(v / 100)}
                    />
                    <span className="threshold-mono">{semanticThreshold.toFixed(2)}</span>
                </div>
            </div>

            <span className="island-divider" />

            {/* 外露隐藏孤岛开关 */}
            <div className="island-toggle-group">
                <span className="toggle-label">隐藏孤岛</span>
                <Switch
                    size="small"
                    aria-label="隐藏孤岛节点"
                    checked={physicsParams.hideOrphans}
                    onChange={v => onPhysicsParamsChange({ ...physicsParams, hideOrphans: v })}
                />
            </div>

            <span className="island-divider" />

            {/* 物理引擎参数与刷新 */}
            <div className="island-icon-actions">
                <Tooltip title="物理引擎参数">
                    <Popover
                        open={physicsOpen}
                        onOpenChange={setPhysicsOpen}
                        placement="bottomRight"
                        title={<span style={{ fontWeight: 600 }}>物理引擎参数</span>}
                        trigger="click"
                        content={physicsPopoverContent}
                    >
                        <Button
                            className="island-icon-btn"
                            size="small"
                            type="text"
                            aria-label="物理引擎参数"
                            icon={<SettingOutlined />}
                        />
                    </Popover>
                </Tooltip>
                <Tooltip title="重新排布拓扑">
                    <Button
                        className="island-icon-btn"
                        size="small"
                        type="text"
                        aria-label="重新排布拓扑"
                        icon={<ReloadOutlined spin={loading} />}
                        onClick={onRefresh}
                    />
                </Tooltip>
            </div>
        </div>
    );
};

export default GraphControlIsland;

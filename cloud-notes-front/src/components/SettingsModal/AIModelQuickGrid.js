import React from 'react';
import { Select, Empty, Spin } from 'antd';
import { CheckCircleFilled } from '@ant-design/icons';
import AIModelCapabilityBadges from '@/components/AIModelCapabilityBadges';

/**
 * 个人设置中心 — 系统内置模型 2x2 快选网格与全量下拉选择器
 * 对齐 Stitch Screen 6A：宽幅零截断卡片、无左侧冗余图标、钴蓝默认标、等宽模型 ID 与精准能力徽章
 */
const AIModelQuickGrid = ({
    activeModels = [],
    loading = false,
    selectedModelId = '',
    onSelectModel
}) => {
    if (loading) {
        return (
            <div style={{ padding: '24px 0', textAlign: 'center' }}>
                <Spin size="small" />
            </div>
        );
    }

    if (activeModels.length === 0) {
        return (
            <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="当前暂无已启用的系统模型，请联系管理员同步并启用模型"
            />
        );
    }

    return (
        <>
            <div className="ai-models-grid">
                {activeModels.slice(0, 4).map(item => {
                    const isSelected = selectedModelId === item.modelId;
                    return (
                        <div
                            key={item.modelId}
                            className={`model-card-item ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => onSelectModel(item.modelId)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={e => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelectModel(item.modelId);
                                }
                            }}
                        >
                            <div className="model-card-header">
                                <div className="model-title-wrap">
                                    <span className="model-name" title={item.modelName}>
                                        {item.modelName}
                                    </span>
                                    {item.isDefault && (
                                        <span className="model-tag tag-cobalt">默认</span>
                                    )}
                                </div>
                                {isSelected && (
                                    <CheckCircleFilled className="model-checked-badge" />
                                )}
                            </div>

                            <div className="model-card-id" title={item.modelId}>
                                {item.modelId}
                            </div>

                            <div className="model-card-footer">
                                <div className="model-desc" title={item.description || item.providerName}>
                                    {item.description || item.providerName || '通用推理引擎'}
                                </div>
                                <AIModelCapabilityBadges
                                    variant="plain"
                                    supportsVision={item.supportsVision}
                                    supportsReasoning={item.supportsReasoning}
                                />
                            </div>
                        </div>
                    );
                })}
            </div>

            {activeModels.length > 4 && (
                <div className="more-models-row">
                    <span className="more-models-label">完整模型列表 ({activeModels.length})</span>
                    <Select
                        value={selectedModelId || undefined}
                        onChange={onSelectModel}
                        style={{ flex: 1, minWidth: 0 }}
                        optionLabelProp="label"
                        popupMatchSelectWidth={false}
                        dropdownStyle={{ minWidth: 420 }}
                        options={activeModels.map(m => ({
                            value: m.modelId,
                            label: (
                                <span className="selected-model-label">
                                    <span className="selected-model-name">{m.modelName}</span>
                                    {m.isDefault && <span className="selected-default-suffix">(系统默认)</span>}
                                </span>
                            ),
                            renderItem: (
                                <div className="select-model-dropdown-item">
                                    <span className="item-left">
                                        <span className="item-name">{m.modelName}</span>
                                        <AIModelCapabilityBadges
                                            variant="plain"
                                            supportsVision={m.supportsVision}
                                            supportsReasoning={m.supportsReasoning}
                                        />
                                    </span>
                                    <span className="item-id" title={m.modelId}>
                                        {m.modelId}
                                    </span>
                                </div>
                            )
                        }))}
                        optionRender={option => option.data.renderItem}
                    />
                </div>
            )}
        </>
    );
};

export default AIModelQuickGrid;

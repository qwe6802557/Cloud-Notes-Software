import React from 'react';
import { EyeOutlined, BulbOutlined } from '@ant-design/icons';
import './index.less';

/**
 * 模型客观能力微徽章（深度思考与视觉识图），供控制台与设置页统一复用
 * 语义色规范：深度思考 = 钴蓝淡底；视觉识图 = 深青淡底（零琥珀/零紫色）
 */
const AIModelCapabilityBadges = ({
    supportsVision = false,
    supportsReasoning = false,
    compact = false,
    showPlaceholder = false
}) => {
    const hasVision = Boolean(supportsVision);
    const hasReasoning = Boolean(supportsReasoning);

    if (!hasVision && !hasReasoning) {
        return showPlaceholder ? <span className="ai-capability-placeholder">通用对话</span> : null;
    }

    return (
        <span className={`ai-capability-badges ${compact ? 'is-compact' : ''}`}>
            {hasReasoning && (
                <span className="capability-pill is-reasoning" title="支持深度思考">
                    <BulbOutlined />
                    <span>深度思考</span>
                </span>
            )}
            {hasVision && (
                <span className="capability-pill is-vision" title="支持多模态视觉识图">
                    <EyeOutlined />
                    <span>视觉识图</span>
                </span>
            )}
        </span>
    );
};

export default AIModelCapabilityBadges;

import React from 'react';
import { EyeOutlined, BulbOutlined } from '@ant-design/icons';
import './index.less';

/**
 * 模型客观能力微徽章（视觉与深度思考），供控制台与设置页统一复用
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
        return showPlaceholder ? <span className="ai-capability-placeholder">-</span> : null;
    }

    return (
        <span className={`ai-capability-badges ${compact ? 'is-compact' : ''}`}>
            {hasReasoning && (
                <span className="capability-pill is-reasoning" title="支持深度思考">
                    <BulbOutlined />
                    <span>思考</span>
                </span>
            )}
            {hasVision && (
                <span className="capability-pill is-vision" title="支持多模态视觉输入">
                    <EyeOutlined />
                    <span>视觉</span>
                </span>
            )}
        </span>
    );
};

export default AIModelCapabilityBadges;

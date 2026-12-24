import React from 'react';
import './index.less';

/**
 * 模型客观能力标识（深度思考与视觉识图），供控制台与设置页统一复用
 * variant="plain" 输出纯中性灰文本；默认 pill 输出无冗余图标的简洁微签
 */
const AIModelCapabilityBadges = ({
    supportsVision = false,
    supportsReasoning = false,
    compact = false,
    showPlaceholder = false,
    variant = 'pill'
}) => {
    const labels = [];
    if (supportsReasoning) labels.push('深度思考');
    if (supportsVision) labels.push('视觉识图');

    if (variant === 'plain') {
        if (labels.length === 0) {
            return showPlaceholder ? <span className="ai-capability-plain is-muted">通用对话</span> : null;
        }
        return <span className="ai-capability-plain">{labels.join(' · ')}</span>;
    }

    if (labels.length === 0) {
        return showPlaceholder ? <span className="ai-capability-placeholder">通用对话</span> : null;
    }

    return (
        <span className={`ai-capability-badges ${compact ? 'is-compact' : ''}`}>
            {supportsReasoning && (
                <span className="capability-pill is-reasoning" title="支持深度思考">
                    深度思考
                </span>
            )}
            {supportsVision && (
                <span className="capability-pill is-vision" title="支持多模态视觉识图">
                    视觉识图
                </span>
            )}
        </span>
    );
};

export default AIModelCapabilityBadges;

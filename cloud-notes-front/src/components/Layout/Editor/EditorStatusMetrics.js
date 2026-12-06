import React from 'react';

/**
 * 预计阅读时长内联状态片段（支持原生 ByteMD 底栏 Portal 挂载与阅读模式复用）
 *
 * @param {object} props
 * @param {number} props.minutes 预计阅读分钟数
 */
export const ReadingTimeStat = ({ minutes = 0 }) => {
    if (!minutes || minutes <= 0) {
        return <span className="status-reading-time">预计阅读 <strong>&lt;1</strong> 分钟</span>;
    }
    return (
        <span className="status-reading-time">
            预计阅读 <strong>{minutes}</strong> 分钟
        </span>
    );
};

/**
 * 编辑器 28px 极简底部状态栏左侧统计组（字数 · 预计阅读时长 · 行数）
 *
 * @param {object} props
 * @param {number} props.effectiveWords 有效字数
 * @param {number} props.readingTimeMinutes 预计阅读分钟数
 * @param {number} props.lines 文档行数
 */
const EditorStatusMetrics = ({
    effectiveWords = 0,
    readingTimeMinutes = 0,
    lines = 0
}) => (
    <div className="bytemd-status-left">
        <span>字数 <strong>{effectiveWords.toLocaleString()}</strong></span>
        <span className="status-metric-dot" aria-hidden="true">·</span>
        <ReadingTimeStat minutes={readingTimeMinutes} />
        <span className="status-metric-dot" aria-hidden="true">·</span>
        <span>行数 <strong>{lines.toLocaleString()}</strong></span>
    </div>
);

export default EditorStatusMetrics;

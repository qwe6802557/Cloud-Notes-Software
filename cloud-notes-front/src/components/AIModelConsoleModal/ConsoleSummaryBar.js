import React from 'react';

/**
 * 管理员 AI 模型运行控制台 — 4 项内联建筑风统计汇总条
 * 对齐 Stitch Screen 6B：模型总数 | 已启用 | 异常 | 当前默认（1px 细线分隔，全量 JetBrains Mono）
 */
const ConsoleSummaryBar = ({ stats = {}, abnormalCount = 0 }) => (
    <div className="console-summary-bar" role="region" aria-label="模型运行状态统计">
        <div className="summary-cell">
            <span className="summary-label">模型总数</span>
            <span className="summary-value is-mono">{stats.total || 0}</span>
        </div>

        <span className="summary-divider" />

        <div className="summary-cell">
            <span className="summary-label">已启用</span>
            <span className="summary-value is-mono is-emerald">{stats.active || 0}</span>
        </div>

        <span className="summary-divider" />

        <div className="summary-cell">
            <span className="summary-label">异常</span>
            <span className={`summary-value is-mono ${abnormalCount > 0 ? 'is-crimson' : ''}`}>
                {abnormalCount}
            </span>
        </div>

        <span className="summary-divider" />

        <div className="summary-cell is-default-cell">
            <span className="summary-label">当前默认</span>
            <code className="summary-default-code" title={stats.defaultModelId || '未设置'}>
                {stats.defaultModelId || '未设置'}
            </code>
        </div>
    </div>
);

export default ConsoleSummaryBar;

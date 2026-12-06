import React from 'react';
import { LockOutlined, CheckCircleOutlined } from '@ant-design/icons';

/**
 * 商业双栏认证页左侧架构标本展示卡组（安全箱加密标本卡 + 知识图谱/RAG 摘录卡）
 * 独立拆分为子组件，保持 AuthSplitShell 外壳布局职责单一清晰。
 */
const AuthSpecimenCards = () => (
    <div className="brand-specimen-grid">
        <div className="brand-specimen-card">
            <div className="specimen-pills">
                <span className="sp-pill is-amber">
                    <LockOutlined /> 安全箱已解锁
                </span>
                <span className="sp-pill is-emerald">
                    <CheckCircleOutlined /> 已同步
                </span>
            </div>
            <div className="specimen-title">私密研发笔记本</div>
            <div className="specimen-desc">本地密钥派生 · 端到端加密存储</div>
            <div className="specimen-foot">
                <span>Local-First</span>
                <span className="specimen-cipher">AES-256</span>
            </div>
        </div>

        <div className="brand-specimen-card">
            <div className="specimen-head-row">
                <span className="specimen-filename">工作台摘录.md</span>
                <span className="specimen-tag">RAG</span>
            </div>
            <p className="specimen-excerpt">
                每一次写作都会自动更新{' '}
                <span className="specimen-link">[[知识图谱]]</span> 的语义权重，并在问答中提供
                <span className="specimen-nowrap">可溯源引用</span>{' '}
                <span className="specimen-cite">[1]</span>。
            </p>
        </div>
    </div>
);

export default AuthSpecimenCards;

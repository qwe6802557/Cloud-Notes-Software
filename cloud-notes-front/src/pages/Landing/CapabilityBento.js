import React from 'react';
import {
    LockOutlined,
    SafetyCertificateOutlined,
    FolderOutlined,
    ClockCircleOutlined
} from '@ant-design/icons';
import bentoEditorVisual from '@/assets/portal/bento-editor.webp';
import bentoVaultVisual from '@/assets/portal/bento-vault.webp';
import bentoStashVisual from '@/assets/portal/bento-stash.webp';
import bentoRagVisual from '@/assets/portal/bento-rag.webp';

/**
 * 商业门户错落不对称 Bento 能力矩阵（严格遵循 60/40、40/60、100% 交错结构，融合统一光学玻璃风格母版配图）
 */
const CapabilityBento = () => {
    return (
        <section id="capabilities" className="landing-bento-section">
            <div className="section-header">
                <h2 className="section-title">为高密度思考而设计的工程化底座</h2>
                <p className="section-subtitle">
                    从排版细节到离线安全与语义检索，每一处交互都经过克制打磨。
                </p>
            </div>

            {/* Row A: 60% / 40% */}
            <div className="bento-row bento-row-60-40">
                <article className="bento-card has-visual">
                    <div className="bento-art-stage">
                        <img
                            src={bentoEditorVisual}
                            alt="分屏写作与双向链接架构示意"
                            className="bento-art-img"
                            width={960}
                            height={540}
                            loading="lazy"
                            decoding="async"
                        />
                    </div>
                    <h3 className="bento-title">沉浸式多标签分屏写作 &amp; 双向链接</h3>
                    <p className="bento-desc">
                        支持霞鹜文楷与思源黑体自由切换，内置 IDE 多标签固定栏、<code>[[双链]]</code> 自动补全、Ghost Link 幽灵链接感知与精细化历史版本对比（Version Diff）。
                    </p>
                    <div className="bento-specimen">
                        <div className="spec-top-bar">
                            <span className="spec-chip is-file">系统设计总览.md</span>
                            <span className="spec-chip">Ghost Link 虚链</span>
                            <span className="spec-right-meta">Version Diff</span>
                        </div>
                        <div className="spec-quote">
                            「在安静的纸面上建立概念关联，点击 <span className="vp-wikilink">[[双链]]</span> 即可穿梭于上下文之间。」
                        </div>
                    </div>
                </article>

                <article className="bento-card has-visual">
                    <div className="bento-art-stage">
                        <img
                            src={bentoVaultVisual}
                            alt="Local-First 离线同步与端到端加密安全箱示意"
                            className="bento-art-img"
                            width={960}
                            height={540}
                            loading="lazy"
                            decoding="async"
                        />
                    </div>
                    <h3 className="bento-title">Local-First 离线防丢 &amp; 端到端安全箱</h3>
                    <p className="bento-desc">
                        断网状态下照常编辑，重连后自动比对版本差异；私密笔记本支持 Master PIN 主密钥隔离加密。
                    </p>
                    <div className="bento-specimen is-vault">
                        <div className="spec-status-row">
                            <span className="status-pill is-neutral">
                                <LockOutlined /> 安全箱已解锁
                            </span>
                            <span className="status-pill is-neutral">
                                <SafetyCertificateOutlined /> 版本冲突已隔离
                            </span>
                        </div>
                        <div className="spec-kv-row">
                            <span>本地 AES-GCM 密钥校验</span>
                            <code>PIN ······</code>
                        </div>
                    </div>
                </article>
            </div>

            {/* Row B: 40% / 60% */}
            <div id="temp-stash" className="bento-row bento-row-40-60">
                <article className="bento-card has-visual">
                    <div className="bento-art-stage">
                        <img
                            src={bentoStashVisual}
                            alt="随心记跨端文件暂存胶囊坞示意"
                            className="bento-art-img"
                            width={960}
                            height={540}
                            loading="lazy"
                            decoding="async"
                        />
                    </div>
                    <h3 className="bento-title">随心记 · 跨端极速传输</h3>
                    <p className="bento-desc">
                        拖入文字、截图或完整文件夹即刻跨端共享，默认 20 分钟自动销毁，亦可一键转为永久正式笔记。
                    </p>
                    <div className="bento-specimen">
                        <div className="spec-stash-row">
                            <span className="stash-file-name">
                                <FolderOutlined /> design-assets.zip
                            </span>
                            <span className="status-pill is-amber is-mono">
                                <ClockCircleOutlined /> 剩余 14:28
                            </span>
                        </div>
                        <div className="spec-stash-foot">
                            <span>支持文件夹整包拖拽上传</span>
                            <span className="spec-action-link">转为正式笔记</span>
                        </div>
                    </div>
                </article>

                <article className="bento-card has-visual">
                    <div className="bento-art-stage">
                        <img
                            src={bentoRagVisual}
                            alt="全库 RAG 语义聚焦检索引擎示意"
                            className="bento-art-img"
                            width={960}
                            height={540}
                            loading="lazy"
                            decoding="async"
                        />
                    </div>
                    <h3 className="bento-title">全库 RAG 知识库问答 &amp; 多模型 AI 伴侣</h3>
                    <p className="bento-desc">
                        基于个人笔记全库进行流式语义检索，每条结论均附带可点击的原文引用角标，按需切换深度思考与视觉识图模型。
                    </p>
                    <div className="bento-specimen">
                        <div className="spec-rag-head">
                            <div className="spec-cap-group">
                                <span className="cap-badge is-reasoning">深度思考</span>
                                <span className="cap-badge is-vision">视觉识图</span>
                            </div>
                            <span className="vp-latency">1602 ms</span>
                        </div>
                        <p className="spec-rag-text">
                            检索到相关记录：安全箱主密码仅参与本地密钥派生，不以明文留存服务器{' '}
                            <span className="vp-cite">[1]</span>，冲突副本保留双向合并视图{' '}
                            <span className="vp-cite">[2]</span>。
                        </p>
                    </div>
                </article>
            </div>

            {/* Row C: 100% 全宽图谱横幅 */}
            <article id="knowledge-graph" className="bento-card bento-card-full">
                <div className="bento-graph-info">
                    <h3 className="bento-title">全景知识网络图谱</h3>
                    <p className="bento-desc">
                        以显式双链为骨架、以 AI 语义引力为虚线连接，自动发现跨文件夹的潜在知识关联，让孤立笔记生长为结构化网络。
                    </p>
                    <div className="graph-legend-inline">
                        <span><i className="legend-solid" /> 显式双链</span>
                        <span><i className="legend-dashed" /> AI 语义引力</span>
                    </div>
                </div>

                <div className="bento-graph-visual" aria-hidden="true">
                    <svg viewBox="0 0 420 140" className="mini-graph-svg">
                        <line x1="74" y1="78" x2="210" y2="42" className="edge-solid" />
                        <line x1="210" y1="42" x2="346" y2="78" className="edge-solid" />
                        <line x1="210" y1="42" x2="210" y2="110" className="edge-solid" />
                        <line x1="74" y1="78" x2="210" y2="110" className="edge-dashed" />
                        <line x1="210" y1="110" x2="346" y2="78" className="edge-dashed" />

                        <circle cx="74" cy="78" r="8" className="node-sub" />
                        <text x="74" y="100" textAnchor="middle" className="node-label">离线同步</text>

                        <circle cx="210" cy="42" r="12" className="node-hub" />
                        <text x="210" y="20" textAnchor="middle" className="node-label is-hub">RAG 检索引擎</text>

                        <circle cx="210" cy="110" r="8" className="node-sub" />
                        <text x="210" y="132" textAnchor="middle" className="node-label">端到端安全箱</text>

                        <circle cx="346" cy="78" r="9" className="node-sub" />
                        <text x="346" y="100" textAnchor="middle" className="node-label">随心记暂存</text>
                    </svg>
                </div>
            </article>
        </section>
    );
};

export default CapabilityBento;

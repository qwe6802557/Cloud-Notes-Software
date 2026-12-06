import React, { useState } from 'react';
import { Button } from 'antd';
import {
    ArrowRightOutlined,
    DownloadOutlined,
    FileTextOutlined,
    ApartmentOutlined,
    LockOutlined,
    AppstoreOutlined,
    DesktopOutlined
} from '@ant-design/icons';
import heroLightVisual from '@/assets/portal/hero-light.webp';
import heroDarkVisual from '@/assets/portal/hero-dark.webp';

/**
 * 商业门户 45:55 非对称首屏 Hero（左核心主张 + 右双模工业级光学玻璃主视觉 / 工作台实景切换）
 *
 * @param {object} props
 * @param {boolean} props.isAuthenticated 当前是否已登录
 * @param {boolean} props.isDark 当前是否为 Slate Dark 暗黑模式
 * @param {Function} props.onEnterWorkspace 进入云端工作台或登录页回调
 * @param {Function} props.onJumpDownloads 滚动至客户端下载区回调
 */
const LandingHero = ({ isAuthenticated, isDark = false, onEnterWorkspace, onJumpDownloads }) => {
    const [stageMode, setStageMode] = useState('visual'); // 'visual' | 'workspace'

    return (
        <section id="top" className="landing-hero">
            <div className="hero-left">
                <div className="hero-eyebrow">
                    <span className="eyebrow-dot" />
                    <span>全端同步 · 现代知识工作台</span>
                </div>

                <h1 className="hero-headline">
                    让思想沉淀为可生长的<span className="hero-headline-keep">个人知识网络</span>
                </h1>

                <p className="hero-subtitle">
                    集双栏 Markdown 沉浸写作、双向链接图谱、全库 RAG 智能问答与跨设备文件暂存箱于一体，让每一条灵感都可检索、可溯源、长久保存。
                </p>

                <div className="hero-actions">
                    <Button
                        type="primary"
                        size="large"
                        className="hero-primary-btn"
                        icon={<ArrowRightOutlined />}
                        iconPosition="end"
                        onClick={onEnterWorkspace}
                    >
                        {isAuthenticated ? '回到我的工作台' : '进入云端工作台'}
                    </Button>
                    <Button
                        size="large"
                        className="hero-secondary-btn"
                        icon={<DownloadOutlined />}
                        onClick={onJumpDownloads}
                    >
                        下载 Windows / Android 客户端
                    </Button>
                </div>
            </div>

            <div className="hero-right">
                <div className="hero-stage-toolbar">
                    <div className="hero-stage-segmented" role="tablist" aria-label="首屏展示模式">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={stageMode === 'visual'}
                            className={`stage-seg-btn ${stageMode === 'visual' ? 'is-active' : ''}`}
                            onClick={() => setStageMode('visual')}
                        >
                            <AppstoreOutlined />
                            <span>架构主视觉</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={stageMode === 'workspace'}
                            className={`stage-seg-btn ${stageMode === 'workspace' ? 'is-active' : ''}`}
                            onClick={() => setStageMode('workspace')}
                        >
                            <DesktopOutlined />
                            <span>工作台实景</span>
                        </button>
                    </div>
                    <span className="hero-stage-status">
                        <span className="v-dot" />
                        Local-First · 双模同步
                    </span>
                </div>

                {stageMode === 'visual' ? (
                    <div className="hero-art-showcase" aria-label="囧人云笔记知识网络主视觉">
                        <div className="hero-art-canvas">
                            <img
                                src={heroLightVisual}
                                alt="囧人云笔记知识网络与端到端安全箱架构主视觉"
                                className={`hero-art-img is-light ${!isDark ? 'is-visible' : ''}`}
                                width={1280}
                                height={720}
                                fetchPriority="high"
                                decoding="async"
                            />
                            <img
                                src={heroDarkVisual}
                                alt="囧人云笔记暗黑模式知识网络架构主视觉"
                                className={`hero-art-img is-dark ${isDark ? 'is-visible' : ''}`}
                                width={1280}
                                height={720}
                                decoding="async"
                            />
                        </div>

                        <div className="hero-art-caption-bar">
                            <span className="art-cap-pill is-cobalt-pill">
                                <span className="cap-dot is-cobalt" />
                                双向链接骨架
                            </span>
                            <span className="art-cap-pill is-teal-pill">
                                <span className="cap-dot is-teal" />
                                AI 语义引力
                            </span>
                            <span className="art-cap-pill is-amber-pill">
                                <span className="cap-dot is-amber" />
                                AES-GCM 安全箱
                            </span>
                        </div>
                    </div>
                ) : (
                    <div className="hero-viewport-card" aria-label="工作台实景预览">
                        <div className="viewport-topbar">
                            <div className="viewport-dots" aria-hidden="true">
                                <span />
                                <span />
                                <span />
                            </div>
                            <div className="viewport-title">Cloud Notes Workspace · 分屏模式</div>
                            <div className="viewport-badges">
                                <span className="v-pill is-synced">
                                    <span className="v-dot" />
                                    已同步
                                </span>
                                <kbd className="v-kbd">Ctrl+K</kbd>
                            </div>
                        </div>

                        <div className="viewport-body">
                            <div className="vp-rail" aria-hidden="true">
                                <span className="vp-rail-item is-active"><FileTextOutlined /></span>
                                <span className="vp-rail-item"><ApartmentOutlined /></span>
                                <span className="vp-rail-item"><LockOutlined /></span>
                            </div>

                            <div className="vp-tree">
                                <div className="vp-tree-head">知识库目录</div>
                                <div className="vp-tree-item is-active">Q4 架构演进.md</div>
                                <div className="vp-tree-item">RAG 检索管线.md</div>
                                <div className="vp-tree-item">端到端加密规范.md</div>
                                <div className="vp-tree-item">随心记暂存箱</div>
                            </div>

                            <div className="vp-editor">
                                <div className="vp-editor-head">
                                    <span className="vp-doc-title">Q4 架构演进</span>
                                    <span className="vp-doc-tag">Markdown</span>
                                </div>
                                <p className="vp-doc-body">
                                    本地索引层采用增量 AST 解析，自动关联{' '}
                                    <span className="vp-wikilink">[[RAG 检索管线]]</span> 与{' '}
                                    <span className="vp-wikilink">[[端到端加密]]</span>，保障离线写入零丢失。
                                </p>
                                <div className="vp-doc-meta">入链 4 · 出链 2</div>
                            </div>

                            <div className="vp-companion">
                                <div className="vp-comp-head">
                                    <span>AI 知识库伴侣</span>
                                    <span className="vp-cap-pill">深度思考</span>
                                </div>
                                <div className="vp-comp-card">
                                    系统通过本地向量切片检索，在离线恢复后自动合并冲突副本{' '}
                                    <span className="vp-cite">[1]</span> 并保留完整历史快照{' '}
                                    <span className="vp-cite">[2]</span>。
                                </div>
                                <div className="vp-comp-foot">
                                    <span className="vp-latency">1602 ms</span>
                                    <span className="vp-source">引用 2 篇本地笔记</span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
};

export default LandingHero;

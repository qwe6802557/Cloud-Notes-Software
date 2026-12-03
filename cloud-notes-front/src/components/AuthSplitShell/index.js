import React from 'react';
import { useNavigate } from 'react-router-dom';
import { LockOutlined, CheckCircleOutlined } from '@ant-design/icons';
import BrandLogo from '@/components/BrandLogo';
import SiteIcpLink from '@/components/SiteIcpLink';
import DesktopTitleBar from '@/components/Layout/DesktopTitleBar';
import { isElectronApp } from '@/utils/env';
import './index.less';

/**
 * 双栏商业认证页共享外壳（55:45 非对称分栏：左品牌视窗 + 右纯净表单容器）
 *
 * @param {object} props
 * @param {'login'|'register'} props.mode 当前认证模式
 * @param {string} props.title 右侧表单主标题
 * @param {string} props.subtitle 右侧表单副标题
 * @param {React.ReactNode} props.children 认证表单主体
 * @param {React.ReactNode} [props.footer] 底部辅助提示
 */
const AuthSplitShell = ({
    mode = 'login',
    title,
    subtitle,
    children,
    footer
}) => {
    const navigate = useNavigate();
    const isDesktop = isElectronApp();

    const handleBrandClick = () => {
        if (!isDesktop) {
            navigate('/welcome');
        }
    };

    return (
        <div className="auth-split-shell">
            <DesktopTitleBar />
            <div className="auth-split-main">
                {/* 左侧 55% 品牌视窗 */}
                <aside className="auth-brand-pane">
                    <div className="brand-pane-top">
                        <button
                            type="button"
                            className="brand-pane-logo-btn"
                            onClick={handleBrandClick}
                            disabled={isDesktop}
                        >
                            <BrandLogo size={30} withText />
                        </button>
                        <span className="brand-pane-badge">Daylight Workspace</span>
                    </div>

                    <div className="brand-pane-center">
                        <h1 className="brand-pane-headline">专注思考，万物互联</h1>
                        <p className="brand-pane-sub">
                            以高信噪比的建筑级排版与端到端加密安全箱，守护你的长期知识资产。
                        </p>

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
                                    <span>AES-256</span>
                                </div>
                            </div>

                            <div className="brand-specimen-card">
                                <div className="specimen-head-row">
                                    <span className="specimen-filename">工作台摘录.md</span>
                                    <span className="specimen-tag">RAG</span>
                                </div>
                                <p className="specimen-excerpt">
                                    每一次写作都会自动更新{' '}
                                    <span className="specimen-link">[[知识图谱]]</span> 的语义权重，并在问答中提供可溯源引用{' '}
                                    <span className="specimen-cite">[1]</span>。
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="brand-pane-footer">
                        <SiteIcpLink />
                        <span>Local-First 架构</span>
                    </div>
                </aside>

                {/* 右侧 45% 纯白认证表单区 */}
                <section className="auth-form-pane">
                    <div className="auth-form-container">
                        <div className="auth-mobile-brand">
                            <BrandLogo size={28} withText />
                        </div>

                        <div className="auth-mode-tabs" role="tablist" aria-label="认证模式切换">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={mode === 'login'}
                                className={`auth-mode-tab ${mode === 'login' ? 'is-active' : ''}`}
                                onClick={() => mode !== 'login' && navigate('/login')}
                            >
                                账号登录
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={mode === 'register'}
                                className={`auth-mode-tab ${mode === 'register' ? 'is-active' : ''}`}
                                onClick={() => mode !== 'register' && navigate('/register')}
                            >
                                注册新账号
                            </button>
                        </div>

                        <div className="auth-form-header">
                            <h2>{title}</h2>
                            <p>{subtitle}</p>
                        </div>

                        <div className="auth-form-body">
                            {children}
                        </div>

                        {footer && (
                            <div className="auth-form-footer">
                                {footer}
                            </div>
                        )}

                        <div className="auth-mobile-icp">
                            <SiteIcpLink />
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
};

export default AuthSplitShell;

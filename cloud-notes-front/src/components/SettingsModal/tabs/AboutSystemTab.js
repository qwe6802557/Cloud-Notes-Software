import React from 'react';
import { Button } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import BrandLogo from '@/components/BrandLogo';

const AboutSystemTab = ({
    active,
    isElectronEnv,
    appInfo,
    displayVersion,
    displayBuild,
    channelLabel,
    checkingUpdate,
    updateStatusText,
    onCopyDiagnostics,
    onCheckUpdate
}) => {
    const electronVersion = window.electronAPI?.versions?.electron || '';
    const chromeVersion = window.electronAPI?.versions?.chrome || '';
    const runtimeDetail = isElectronEnv
        ? `Electron${electronVersion ? ` v${electronVersion}` : ''}${chromeVersion ? ` (Chromium v${chromeVersion})` : ''}`
        : 'Web 浏览器现代端';
    const platformLabel = window.electronAPI?.platform === 'win32'
        ? 'Windows x64'
        : (window.electronAPI?.platform || navigator.platform || 'Unknown');

    return (
        <div className={`tab-panel ${active ? 'is-visible' : 'is-hidden'}`}>
            <div className="about-system-card">
                <div className="about-app-header">
                    <div className="about-brand-logo">
                        <BrandLogo size={46} variant="dark" />
                    </div>
                    <div className="about-brand-details">
                        <h4 className="app-name">云笔记 Cloud Notes</h4>
                        <div className="app-version-line">
                            {displayVersion && <span className="version-tag">v{displayVersion}</span>}
                            {isElectronEnv && displayBuild && (
                                <span className="build-tag">Build #{displayBuild}</span>
                            )}
                            <span className={`build-channel ${appInfo?.distribution === 'portable' ? 'is-portable' : ''}`}>
                                {channelLabel}
                            </span>
                        </div>
                    </div>
                    <Button
                        type="text"
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={onCopyDiagnostics}
                        className="copy-diagnostics-btn"
                    >
                        复制摘要
                    </Button>
                </div>

                <div className="about-info-rows">
                    <div className="about-info-row">
                        <span className="info-label">客户端形态</span>
                        <span className="info-value">{runtimeDetail}</span>
                    </div>
                    <div className="about-info-row">
                        <span className="info-label">运行架构</span>
                        <span className="info-value">{platformLabel}</span>
                    </div>
                    <div className="about-info-row">
                        <span className="info-label">{isElectronEnv ? '本地存储隔离' : '服务连接模式'}</span>
                        <span className="info-value">
                            {isElectronEnv
                                ? (appInfo?.distribution === 'portable'
                                    ? 'Portable 便携模式 (./data)'
                                    : 'NSIS 安装模式 (%APPDATA%)')
                                : window.location.origin}
                        </span>
                    </div>
                    <div className="about-info-row">
                        <span className="info-label">数据同步通道</span>
                        <span className="info-value">端对端 AES-GCM + 离线静默队列</span>
                    </div>
                </div>

                <div className="about-update-action-card">
                    <div className="update-status-section">
                        <div className="update-status-label">自动静默更新</div>
                        <div className="update-status-desc">
                            {isElectronEnv
                                ? (updateStatusText || '启动 5 秒后静默检测新版本，有可用更新时在沉浸式顶栏展示非阻断提示。')
                                : '当前运行于 Web 浏览器，在线刷新即可获取最新网页版；桌面更新仅在客户端内生效。'}
                        </div>
                    </div>
                    {isElectronEnv ? (
                        <Button
                            type="primary"
                            loading={checkingUpdate}
                            onClick={onCheckUpdate}
                            className="check-update-btn"
                        >
                            {checkingUpdate ? '正在检测...' : '检查新版本'}
                        </Button>
                    ) : (
                        <Button disabled className="check-update-btn is-web-disabled">
                            仅桌面端可用
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AboutSystemTab;

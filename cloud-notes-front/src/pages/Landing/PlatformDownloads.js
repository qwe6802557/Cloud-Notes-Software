import React from 'react';
import { Button } from 'antd';
import {
    GlobalOutlined,
    WindowsOutlined,
    AndroidOutlined
} from '@ant-design/icons';
import BrandLogo from '@/components/BrandLogo';
import SiteIcpLink from '@/components/SiteIcpLink';

/**
 * 商业门户全平台客户端分发区与极简商业 Footer
 *
 * @param {object} props
 * @param {object} props.releases 动态拉取的各平台最新版本信息
 * @param {Function} props.onOpenWeb 打开 Web 云端版回调
 * @param {Function} props.onDownloadClient 下载桌面/移动客户端回调
 * @param {Function} props.onScrollToSection 滚动锚点回调
 */
const PlatformDownloads = ({
    releases,
    onOpenWeb,
    onDownloadClient,
    onScrollToSection
}) => {
    const winVersion = releases?.windows?.version ? `v${releases.windows.version}` : '';
    const androidVersion = releases?.android?.version ? `v${releases.android.version}` : '';

    return (
        <>
            <section id="downloads" className="landing-downloads-section">
                <div className="downloads-header">
                    <h2 className="section-title">全平台客户端覆盖</h2>
                    <p className="section-subtitle">
                        桌面端与移动端数据实时同步，随时接入你的知识库。
                    </p>
                </div>

                <div className="downloads-grid">
                    <div className="download-card">
                        <div className="download-card-head">
                            <span className="download-icon"><GlobalOutlined /></span>
                            <h3>Web 云端版</h3>
                        </div>
                        <p className="download-desc">免安装，浏览器打开即用，实时云端同步</p>
                        <Button className="download-btn" onClick={onOpenWeb}>
                            立即打开
                        </Button>
                    </div>

                    <div className="download-card">
                        <div className="download-card-head">
                            <span className="download-icon"><WindowsOutlined /></span>
                            <h3>Windows 桌面端</h3>
                            {winVersion && <span className="version-tag">{winVersion}</span>}
                        </div>
                        <p className="download-desc">Electron 原生构建 · 本地目录单向镜像与托盘热键</p>
                        <Button
                            className="download-btn"
                            onClick={() => onDownloadClient('windows')}
                        >
                            下载安装包
                        </Button>
                    </div>

                    <div className="download-card">
                        <div className="download-card-head">
                            <span className="download-icon"><AndroidOutlined /></span>
                            <h3>Android 移动端</h3>
                            {androidVersion && <span className="version-tag">{androidVersion}</span>}
                        </div>
                        <p className="download-desc">支持 OTA 热更新 · 离线编辑与随心记跨端传输</p>
                        <Button
                            className="download-btn"
                            onClick={() => onDownloadClient('android')}
                        >
                            获取 APK
                        </Button>
                    </div>
                </div>
            </section>

            <footer className="landing-footer">
                <div className="footer-brand">
                    <BrandLogo size={20} withText showEnglish />
                    <span className="footer-sep" aria-hidden="true">·</span>
                    <span className="footer-copyright">© 2026 囧人云笔记 · Cloud Notes</span>
                    <span className="footer-sep" aria-hidden="true">|</span>
                    <SiteIcpLink />
                </div>
                <div className="footer-links">
                    <button type="button" onClick={() => onScrollToSection('capabilities')}>
                        安全与加密架构
                    </button>
                    <button type="button" onClick={() => onScrollToSection('downloads')}>
                        客户端版本分发
                    </button>
                </div>
            </footer>
        </>
    );
};

export default PlatformDownloads;

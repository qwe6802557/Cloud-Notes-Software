import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { message } from 'antd';
import { isAuthenticated } from '@/utils/auth';
import themeManager from '@/utils/themeManager';
import { getLatestClientRelease } from '@/api/app';
import LandingNavbar from './LandingNavbar';
import LandingHero from './LandingHero';
import CapabilityBento from './CapabilityBento';
import PlatformDownloads from './PlatformDownloads';
import './index.less';

/**
 * 囧人云笔记商业门户官网（Web 未登录默认入口及 /welcome 公开展示页）
 */
const Landing = () => {
    const navigate = useNavigate();
    const authed = isAuthenticated();
    const [resolvedTheme, setResolvedTheme] = useState(() => themeManager.getResolvedTheme());
    const [releases, setReleases] = useState({ windows: null, android: null });

    useEffect(() => {
        const unsub = themeManager.subscribe(info => {
            setResolvedTheme(info.resolvedTheme);
        });
        return () => unsub();
    }, []);

    // 静默拉取最新公开客户端发布包元信息，用于驱动真实下载入口
    useEffect(() => {
        let mounted = true;
        Promise.allSettled([
            getLatestClientRelease('windows'),
            getLatestClientRelease('android')
        ]).then(([winRes, androidRes]) => {
            if (!mounted) return;
            const winInfo = winRes.status === 'fulfilled' ? winRes.value : null;
            const androidInfo = androidRes.status === 'fulfilled' ? androidRes.value : null;
            setReleases({
                windows: winInfo?.hasUpdate ? winInfo : null,
                android: androidInfo?.hasUpdate ? androidInfo : null
            });
        });
        return () => {
            mounted = false;
        };
    }, []);

    const isDark = resolvedTheme === 'dark';

    const handleToggleTheme = useCallback(() => {
        themeManager.setThemeMode(isDark ? 'light' : 'dark');
    }, [isDark]);

    const handleScrollToSection = useCallback(sectionId => {
        const el = document.getElementById(sectionId);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }, []);

    const handleNavigateLogin = useCallback(() => {
        navigate('/login');
    }, [navigate]);

    const handleNavigatePrimary = useCallback(() => {
        navigate(authed ? '/' : '/register');
    }, [authed, navigate]);

    const handleEnterWorkspace = useCallback(() => {
        navigate(authed ? '/' : '/login');
    }, [authed, navigate]);

    const handleDownloadClient = useCallback(platform => {
        const target = releases[platform];
        const url = target?.apkUrl || target?.downloadUrl;
        if (url) {
            window.open(url, '_blank', 'noopener,noreferrer');
            return;
        }
        const label = platform === 'windows' ? 'Windows 桌面端安装包' : 'Android 移动端 APK';
        message.info(`当前环境暂未发布 ${label}，请先登录 Web 云端版体验全部能力`);
    }, [releases]);

    return (
        <div className="landing-page-shell">
            <LandingNavbar
                isAuthenticated={authed}
                isDark={isDark}
                onToggleTheme={handleToggleTheme}
                onNavigateLogin={handleNavigateLogin}
                onNavigatePrimary={handleNavigatePrimary}
                onScrollToSection={handleScrollToSection}
            />
            <main className="landing-main">
                <LandingHero
                    isAuthenticated={authed}
                    isDark={isDark}
                    onEnterWorkspace={handleEnterWorkspace}
                    onJumpDownloads={() => handleScrollToSection('downloads')}
                />
                <CapabilityBento />
                <PlatformDownloads
                    releases={releases}
                    onOpenWeb={handleEnterWorkspace}
                    onDownloadClient={handleDownloadClient}
                    onScrollToSection={handleScrollToSection}
                />
            </main>
        </div>
    );
};

export default Landing;

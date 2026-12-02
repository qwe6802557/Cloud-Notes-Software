import React from 'react';
import { Button, Tooltip } from 'antd';
import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import BrandLogo from '@/components/BrandLogo';

/**
 * 商业门户顶部悬浮导航栏
 *
 * @param {object} props
 * @param {boolean} props.isAuthenticated 当前是否已登录
 * @param {boolean} props.isDark 当前是否处于墨炭深色模式
 * @param {Function} props.onToggleTheme 切换亮暗主题回调
 * @param {Function} props.onNavigateLogin 跳转登录页回调
 * @param {Function} props.onNavigatePrimary 进入工作台或注册页回调
 * @param {Function} props.onScrollToSection 锚点平滑滚动回调
 */
const LandingNavbar = ({
    isAuthenticated,
    isDark,
    onToggleTheme,
    onNavigateLogin,
    onNavigatePrimary,
    onScrollToSection
}) => {
    const navItems = [
        { id: 'capabilities', label: '核心能力' },
        { id: 'knowledge-graph', label: '知识网络' },
        { id: 'temp-stash', label: '随心记' },
        { id: 'downloads', label: '客户端下载' }
    ];

    return (
        <header className="landing-navbar-wrap">
            <nav className="landing-navbar" aria-label="主导航">
                <button
                    type="button"
                    className="landing-brand-trigger"
                    onClick={() => onScrollToSection('top')}
                >
                    <BrandLogo size={28} withText />
                </button>

                <div className="landing-nav-links">
                    {navItems.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            className="landing-nav-link"
                            onClick={() => onScrollToSection(item.id)}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>

                <div className="landing-nav-actions">
                    <Tooltip title={isDark ? '切换至纯净浅色' : '切换至墨炭深色'}>
                        <Button
                            type="text"
                            size="small"
                            className="landing-theme-btn"
                            aria-label="切换主题外观"
                            icon={isDark ? <SunOutlined /> : <MoonOutlined />}
                            onClick={onToggleTheme}
                        />
                    </Tooltip>
                    {!isAuthenticated && (
                        <button
                            type="button"
                            className="landing-login-link"
                            onClick={onNavigateLogin}
                        >
                            登录工作台
                        </button>
                    )}
                    <Button
                        type="primary"
                        className="landing-primary-cta"
                        onClick={onNavigatePrimary}
                    >
                        {isAuthenticated ? '进入工作台' : '免费开始使用'}
                    </Button>
                </div>
            </nav>
        </header>
    );
};

export default LandingNavbar;

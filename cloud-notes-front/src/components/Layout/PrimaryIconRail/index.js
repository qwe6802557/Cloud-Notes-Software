import React, { useEffect, useState } from 'react';
import { Avatar, Dropdown, Tooltip } from 'antd';
import {
    FileTextOutlined,
    ApartmentOutlined,
    SendOutlined,
    SearchOutlined,
    ControlOutlined,
    SyncOutlined,
    SettingOutlined,
    SunOutlined,
    MoonOutlined,
    LogoutOutlined,
    UserOutlined,
    GlobalOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import BrandLogo from '@/components/BrandLogo';
import { resolveAssetUrl, isElectronApp } from '@/utils/env';
import themeManager from '@/utils/themeManager';
import AppMatrixSwitcher from './AppMatrixSwitcher';
import './index.less';

/**
 * 56px 极窄左侧主功能轨（Icon Rail）
 * 承载品牌徽标、核心视图切换（笔记 / 知识网络 / 随心记）、全局闪电搜索及底部系统工具与个人菜单
 *
 * @param {object} props
 * @param {'notes'|'graph'|'stash'} props.activeView 当前激活主视图
 * @param {Function} props.onViewChange 切换主视图回调
 * @param {boolean} props.sidebarCollapsed 笔记目录树是否收起
 * @param {Function} props.onToggleSidebar 切换目录树展开/收起回调
 * @param {Function} props.onOpenCommandPalette 打开 Ctrl+K 命令面板回调
 * @param {Function} props.onOpenSettings 打开个人设置弹窗回调
 * @param {Function} props.onOpenModelConsole 打开管理员 AI 模型控制台回调
 * @param {Function} props.onSync 手动触发云端数据同步回调
 * @param {Function} props.onLogout 安全登出回调
 * @param {object} props.currentUser 当前登录用户信息
 */
const PrimaryIconRail = ({
    activeView,
    onViewChange,
    sidebarCollapsed,
    onToggleSidebar,
    onOpenCommandPalette,
    onOpenSettings,
    onOpenModelConsole,
    onSync,
    onLogout,
    currentUser
}) => {
    const navigate = useNavigate();
    const [syncing, setSyncing] = useState(false);
    const [resolvedTheme, setResolvedTheme] = useState(() => themeManager.getResolvedTheme());
    const isDesktop = isElectronApp();

    useEffect(() => {
        const unsub = themeManager.subscribe(info => {
            setResolvedTheme(info.resolvedTheme);
        });
        return () => unsub();
    }, []);

    const isDark = resolvedTheme === 'dark';
    const userAvatar = currentUser?.avatar && currentUser.avatar !== 'default-avatar.png'
        ? resolveAssetUrl(currentUser.avatar)
        : null;

    const handleSyncClick = () => {
        if (syncing) return;
        setSyncing(true);
        onSync?.();
        setTimeout(() => setSyncing(false), 650);
    };

    const handleToggleTheme = () => {
        themeManager.setThemeMode(isDark ? 'light' : 'dark');
    };

    const handleNavClick = key => {
        if (key === 'notes' && activeView === 'notes') {
            onToggleSidebar?.();
            return;
        }
        onViewChange?.(key);
    };

    const userMenu = {
        items: [
            {
                key: 'user-meta',
                disabled: true,
                label: (
                    <div className="rail-user-menu-meta">
                        <div className="rail-user-menu-name">{currentUser?.username || '用户'}</div>
                        <div className="rail-user-menu-role">
                            {currentUser?.role === 'admin' ? '管理员账户' : '个人版账户'}
                        </div>
                    </div>
                )
            },
            { type: 'divider' },
            {
                key: 'settings',
                icon: <SettingOutlined />,
                label: '个人设置中心',
                onClick: onOpenSettings
            },
            ...(!isDesktop ? [{
                key: 'portal',
                icon: <GlobalOutlined />,
                label: '浏览产品门户',
                onClick: () => navigate('/welcome')
            }] : []),
            { type: 'divider' },
            {
                key: 'logout',
                icon: <LogoutOutlined />,
                danger: true,
                label: '安全退出登录',
                onClick: onLogout
            }
        ]
    };

    return (
        <aside className="primary-icon-rail" aria-label="主功能导航轨">
            <div className="rail-top">
                <Tooltip title={isDesktop ? '囧人云笔记' : '囧人云笔记（点击返回笔记）'} placement="right">
                    <button
                        type="button"
                        className="rail-brand-btn"
                        onClick={() => onViewChange?.('notes')}
                        aria-label="囧人云笔记"
                    >
                        <BrandLogo size={30} />
                    </button>
                </Tooltip>

                <AppMatrixSwitcher />

                <div className="rail-divider" />

                <Tooltip title={activeView === 'notes' ? (sidebarCollapsed ? '展开目录树' : '收起目录树') : '笔记工作台'} placement="right">
                    <button
                        type="button"
                        className={`rail-icon-btn ${activeView === 'notes' ? 'is-active' : ''}`}
                        onClick={() => handleNavClick('notes')}
                        aria-label="笔记工作台"
                    >
                        <FileTextOutlined />
                    </button>
                </Tooltip>

                <Tooltip title="全景知识网络图谱" placement="right">
                    <button
                        type="button"
                        className={`rail-icon-btn ${activeView === 'graph' ? 'is-active' : ''}`}
                        onClick={() => handleNavClick('graph')}
                        aria-label="全景知识网络图谱"
                    >
                        <ApartmentOutlined />
                    </button>
                </Tooltip>

                <Tooltip title="随心记 · 跨端传输站" placement="right">
                    <button
                        type="button"
                        className={`rail-icon-btn ${activeView === 'stash' ? 'is-active' : ''}`}
                        onClick={() => handleNavClick('stash')}
                        aria-label="随心记"
                    >
                        <SendOutlined />
                    </button>
                </Tooltip>

                <Tooltip title="全局闪电搜索 (Ctrl+K)" placement="right">
                    <button
                        type="button"
                        className="rail-icon-btn"
                        onClick={onOpenCommandPalette}
                        aria-label="全局闪电搜索"
                    >
                        <SearchOutlined />
                    </button>
                </Tooltip>
            </div>

            <div className="rail-bottom">
                {currentUser?.role === 'admin' && (
                    <Tooltip title="AI 模型运行控制台" placement="right" destroyTooltipOnHide mouseLeaveDelay={0.05}>
                        <button
                            type="button"
                            className="rail-icon-btn admin-model-console-btn"
                            onClick={onOpenModelConsole}
                            aria-label="AI 模型运行控制台"
                        >
                            <ControlOutlined />
                        </button>
                    </Tooltip>
                )}

                <Tooltip title="手动同步数据" placement="right" destroyTooltipOnHide mouseLeaveDelay={0.05}>
                    <button
                        type="button"
                        className="rail-icon-btn"
                        onClick={handleSyncClick}
                        aria-label="数据同步"
                    >
                        <SyncOutlined spin={syncing} />
                    </button>
                </Tooltip>

                <Tooltip title="个人设置" placement="right" destroyTooltipOnHide mouseLeaveDelay={0.05}>
                    <button
                        type="button"
                        className="rail-icon-btn"
                        onClick={onOpenSettings}
                        aria-label="个人设置"
                    >
                        <SettingOutlined />
                    </button>
                </Tooltip>

                <Tooltip title={isDark ? '切换至纯净浅色模式' : '切换至墨炭深色模式'} placement="right" destroyTooltipOnHide mouseLeaveDelay={0.05}>
                    <button
                        type="button"
                        className="rail-icon-btn"
                        onClick={handleToggleTheme}
                        aria-label="切换主题外观"
                    >
                        {isDark ? <SunOutlined /> : <MoonOutlined />}
                    </button>
                </Tooltip>

                <Dropdown menu={userMenu} placement="topRight" trigger={['click']}>
                    <button
                        type="button"
                        className="rail-avatar-btn"
                        title={currentUser?.username || '个人中心'}
                        aria-label="个人账户菜单"
                    >
                        <Avatar
                            size={30}
                            src={userAvatar}
                            icon={!userAvatar && <UserOutlined />}
                            className="rail-avatar"
                        />
                    </button>
                </Dropdown>
            </div>
        </aside>
    );
};

export default PrimaryIconRail;

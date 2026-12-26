import React, { useState } from 'react';
import { Popover, Tooltip } from 'antd';
import {
    BookOutlined,
    CodeOutlined,
    ExportOutlined,
    GlobalOutlined,
    MessageOutlined
} from '@ant-design/icons';
import { isElectronApp } from '@/utils/env';
import './index.less';

const MATRIX_APPS = [
    {
        id: 'cloud-notes',
        name: '囧人云笔记',
        desc: '双链知识库与 Agent 长期大脑',
        url: 'https://notes.yanggenbwebsite.site',
        current: true,
        icon: <BookOutlined />
    },
    {
        id: 'erj-chat',
        name: 'ERJ Chat',
        desc: '全栈多模态 AI 协同工作台',
        url: 'https://aichat.yanggenbwebsite.site/chat',
        current: false,
        icon: <MessageOutlined />
    },
    {
        id: 'personal-blog',
        name: '个人博客',
        desc: 'Astro 极简技术专栏与作品展厅',
        url: 'https://blog.yanggenbwebsite.site',
        current: false,
        icon: <GlobalOutlined />
    },
    {
        id: 'erj-code',
        name: 'ERJ Code',
        desc: '桌面端 AI 编程 Agent 工作台',
        url: 'erjcode://open',
        fallbackUrl: 'https://aichat.yanggenbwebsite.site/chat',
        current: false,
        icon: <CodeOutlined />
    }
];

const NineDotGlyph = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="3" cy="3" r="1.4" />
        <circle cx="8" cy="3" r="1.4" />
        <circle cx="13" cy="3" r="1.4" />
        <circle cx="3" cy="8" r="1.4" />
        <circle cx="8" cy="8" r="1.4" />
        <circle cx="13" cy="8" r="1.4" />
        <circle cx="3" cy="13" r="1.4" />
        <circle cx="8" cy="13" r="1.4" />
        <circle cx="13" cy="13" r="1.4" />
    </svg>
);

/**
 * 瑞士建筑极简 3×3 三站矩阵应用切换器（挂载于左侧 56px 主功能轨）
 */
const AppMatrixSwitcher = () => {
    const [open, setOpen] = useState(false);

    const handleOpenApp = item => {
        setOpen(false);
        if (item.current) return;
        if (isElectronApp() && window.electronAPI?.openDeepLink) {
            window.electronAPI.openDeepLink(item.url).catch(() => {
                if (item.fallbackUrl) {
                    window.electronAPI.openDeepLink(item.fallbackUrl).catch(() => {});
                }
            });
            return;
        }
        if (item.url.startsWith('erjcode://')) {
            window.location.href = item.url;
            return;
        }
        window.open(item.url, '_blank', 'noopener,noreferrer');
    };

    const content = (
        <div className="cn-matrix-popover">
            <div className="cn-matrix-header">
                <span className="cn-matrix-title">个人生态矩阵</span>
                <span className="cn-matrix-sub">三站联动</span>
            </div>
            <div className="cn-matrix-grid">
                {MATRIX_APPS.map(item => (
                    <button
                        key={item.id}
                        type="button"
                        className={`cn-matrix-card ${item.current ? 'is-current' : ''}`}
                        onClick={() => handleOpenApp(item)}
                    >
                        <div className="cn-matrix-card-top">
                            <span className="cn-matrix-card-icon">{item.icon}</span>
                            {item.current ? (
                                <span className="cn-matrix-current-tag">当前</span>
                            ) : (
                                <ExportOutlined className="cn-matrix-ext-icon" />
                            )}
                        </div>
                        <div className="cn-matrix-card-name">{item.name}</div>
                        <div className="cn-matrix-card-desc">{item.desc}</div>
                    </button>
                ))}
            </div>
        </div>
    );

    return (
        <Popover
            open={open}
            onOpenChange={setOpen}
            trigger="click"
            placement="rightTop"
            overlayClassName="cn-matrix-popover-overlay"
            content={content}
        >
            <Tooltip title="切换生态应用（三站矩阵）" placement="right" destroyTooltipOnHide>
                <button
                    type="button"
                    className={`rail-icon-btn rail-matrix-btn ${open ? 'is-active' : ''}`}
                    aria-label="应用矩阵切换器"
                    aria-expanded={open}
                >
                    <NineDotGlyph />
                </button>
            </Tooltip>
        </Popover>
    );
};

export default AppMatrixSwitcher;

import React from 'react';
import { Input, Button, Dropdown, Tooltip, Select, Space } from 'antd';
import {
    BookOutlined,
    LockOutlined,
    LockFilled,
    PlusOutlined,
    SearchOutlined
} from '@ant-design/icons';

const VIEW_TABS = [
    { key: 'all', label: '全部' },
    { key: 'recent', label: '最近' },
    { key: 'starred', label: '收藏' },
    { key: 'trash', label: '回收站' }
];

/**
 * 260px 目录树精简工作区头部
 * 对齐 Stitch Screen 3：
 * 1) 首行合并：笔记本下拉 + 安全箱锁 + 紧凑 "+ 新建" 主按钮
 * 2) 次行：搜索框 + 等宽 Ctrl+K 徽标
 * 3) 三行：32px 单行 4 视图分段胶囊（全部 / 最近 / 收藏 / 回收站）
 */
const NavTreeHeader = ({
    sortedNotebooks = [],
    notebooks = [],
    selectedNotebook,
    onSelectNotebook,
    onToggleNotebookEncrypt,
    globalCreateMenu,
    searchTerm = '',
    onSearchChange,
    viewType = 'all',
    onViewTypeChange
}) => {
    const activeNotebook = notebooks.find(n => (n.id || n._id) === selectedNotebook);
    const isEncrypted = Boolean(activeNotebook?.isEncrypted);

    return (
        <div className="nav-header">
            {/* 首行：笔记本下拉 + 安全箱锁 + 紧凑新建 */}
            <div className="notebook-selector-row">
                <Select
                    value={selectedNotebook}
                    onChange={onSelectNotebook}
                    className="notebook-select"
                    variant="borderless"
                    size="small"
                    popupMatchSelectWidth={false}
                    options={sortedNotebooks.map(nb => ({
                        value: nb.id || nb._id,
                        label: (
                            <Space size={6}>
                                <BookOutlined className="notebook-opt-icon" />
                                <span className="notebook-opt-name">{nb.name}</span>
                                {nb.isEncrypted && (
                                    <LockFilled style={{ fontSize: 11, color: '#D97706' }} title="私密笔记本" />
                                )}
                            </Space>
                        )
                    }))}
                />

                <Tooltip title={isEncrypted ? '当前笔记本已设私密 (点击解除)' : '设为私密笔记本'}>
                    <Button
                        type="text"
                        size="small"
                        className={`vault-toggle-icon-btn ${isEncrypted ? 'is-encrypted' : ''}`}
                        aria-label="安全箱锁定状态"
                        icon={<LockOutlined />}
                        onClick={onToggleNotebookEncrypt}
                    />
                </Tooltip>

                <Dropdown menu={globalCreateMenu} placement="bottomRight">
                    <Button
                        type="primary"
                        size="small"
                        icon={<PlusOutlined />}
                        className="global-create-btn"
                    >
                        新建
                    </Button>
                </Dropdown>
            </div>

            {/* 次行：目录检索框 + 等宽 Ctrl+K 快捷键徽标 */}
            <div className="search-box">
                <Input
                    size="small"
                    placeholder="搜索笔记或目录..."
                    prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                    value={searchTerm}
                    onChange={e => onSearchChange(e.target.value)}
                    allowClear
                    className="search-input"
                    suffix={
                        !searchTerm && (
                            <kbd
                                className="search-shortcut-tag"
                                onClick={() => window.dispatchEvent(new CustomEvent('toggle-command-palette'))}
                                title="全局闪电搜索 (Ctrl+K)"
                            >
                                Ctrl+K
                            </kbd>
                        )
                    }
                />
            </div>

            {/* 三行：32px 单行 4 视图分段胶囊 */}
            <div className="system-nav-tabs" role="tablist" aria-label="笔记视图筛选">
                {VIEW_TABS.map(item => (
                    <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={viewType === item.key}
                        className={`system-tab-item ${viewType === item.key ? 'is-active' : ''}`}
                        onClick={() => onViewTypeChange(item.key)}
                    >
                        <span className="tab-label">{item.label}</span>
                    </button>
                ))}
            </div>
        </div>
    );
};

export default NavTreeHeader;

import React from 'react';
import { Empty, Input, Spin } from 'antd';
import {
    BookOutlined,
    ClockCircleOutlined,
    FileTextOutlined,
    SearchOutlined
} from '@ant-design/icons';
import { formatDateTime } from '@/utils/formatters';

/**
 * 副屏空状态下的参考笔记搜索与最近文档快选面板
 */
const SecondaryNotePicker = ({
    searchQuery,
    onSearchChange,
    searching,
    searchResults,
    recentNotes,
    onSelectNote
}) => (
    <div className="pane-empty-picker">
        <div className="picker-hero">
            <div className="hero-icon">
                <BookOutlined />
            </div>
            <h3>选择一篇笔记作为参考资料</h3>
            <p className="hero-desc">
                开启双栏分屏联动写作。您可在下方直接选择笔记，或在左侧正文中按住 <code>Shift/Alt</code> 点击任意 <code>[[双向链接]]</code> 快速载入。
            </p>
        </div>

        <div className="search-bar-wrap">
            <Input
                prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                placeholder="输入标题快速查找参考笔记..."
                value={searchQuery}
                onChange={onSearchChange}
                allowClear
                className="reference-search-input"
            />
        </div>

        {searchQuery.trim() ? (
            <div className="search-results-list">
                <div className="section-title">搜索结果 ({searchResults.length})</div>
                <Spin spinning={searching} size="small">
                    {searchResults.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配笔记" />
                    ) : (
                        searchResults.map(item => (
                            <div
                                key={item._id}
                                className="note-pick-item"
                                onClick={() => onSelectNote?.(item._id)}
                            >
                                <div className="item-title">
                                    <FileTextOutlined className="icon" />
                                    <span>{item.title}</span>
                                </div>
                                {item.snippet && <div className="item-snippet">{item.snippet}</div>}
                            </div>
                        ))
                    )}
                </Spin>
            </div>
        ) : (
            <div className="recent-notes-list">
                <div className="section-title">最近编辑的笔记</div>
                {recentNotes.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史笔记" />
                ) : (
                    <div className="recent-grid">
                        {recentNotes.map(item => (
                            <div
                                key={item._id}
                                className="note-pick-item"
                                onClick={() => onSelectNote?.(item._id)}
                            >
                                <div className="item-title">
                                    <FileTextOutlined className="icon" />
                                    <span>{item.title}</span>
                                </div>
                                <div className="item-meta">
                                    {item.notebookId && (
                                        <span className="notebook-text">
                                            {item.notebookId.name || '默认笔记本'}
                                        </span>
                                    )}
                                    <span className="time-text">
                                        <ClockCircleOutlined style={{ marginRight: 3 }} />
                                        {formatDateTime(item.updatedAt)}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )}
    </div>
);

export default SecondaryNotePicker;

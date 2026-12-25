import React from 'react';
import { Button, Empty, Space, Tooltip } from 'antd';
import {
    DeleteOutlined,
    FileMarkdownOutlined,
    FolderOutlined,
    RollbackOutlined,
    StarFilled,
    StarOutlined
} from '@ant-design/icons';

/**
 * 系统辅助平铺列表（最近文档 / 收藏星标 / 回收站）
 */
const NavTreeFlatList = ({
    viewType,
    flatListNotes,
    selectedNote,
    loading,
    onSelectNote,
    onToggleStar,
    onRestore,
    onPermanentDelete,
    onEmptyTrash
}) => (
    <div className="flat-system-list">
        {viewType === 'trash' && (
            <div className="trash-toolbar">
                <span className="trash-count-text">保留 30 天 · {flatListNotes.length} 项</span>
                <Button
                    type="text"
                    size="small"
                    danger
                    disabled={flatListNotes.length === 0}
                    onClick={onEmptyTrash}
                >
                    清空
                </Button>
            </div>
        )}
        {flatListNotes.length > 0 ? (
            flatListNotes.map(item => {
                const noteId = item.id || item._id;
                const isSelected = selectedNote === noteId;
                return (
                    <div
                        key={noteId}
                        className={`flat-item-row ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => {
                            if (viewType === 'trash') return;
                            onSelectNote(noteId);
                        }}
                    >
                        <div className="flat-item-main">
                            <span className="flat-item-icon">
                                {item.type === 'folder' ? <FolderOutlined /> : <FileMarkdownOutlined />}
                            </span>
                            <span className="flat-item-title">{item.title}</span>
                        </div>
                        <div className="flat-item-actions" onClick={e => e.stopPropagation()}>
                            {viewType === 'trash' ? (
                                <Space size={2}>
                                    <Tooltip title="还原">
                                        <Button
                                            type="text"
                                            size="small"
                                            icon={<RollbackOutlined />}
                                            onClick={() => onRestore(noteId)}
                                        />
                                    </Tooltip>
                                    <Tooltip title="彻底删除">
                                        <Button
                                            type="text"
                                            size="small"
                                            danger
                                            icon={<DeleteOutlined />}
                                            onClick={() => onPermanentDelete(item)}
                                        />
                                    </Tooltip>
                                </Space>
                            ) : (
                                <Button
                                    type="text"
                                    size="small"
                                    icon={item.isStarred ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined />}
                                    onClick={e => onToggleStar({ key: noteId, isStarred: item.isStarred }, e)}
                                />
                            )}
                        </div>
                    </div>
                );
            })
        ) : (
            <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={loading ? '加载中...' : '暂无数据'}
                className="tree-empty"
            />
        )}
    </div>
);

export default NavTreeFlatList;

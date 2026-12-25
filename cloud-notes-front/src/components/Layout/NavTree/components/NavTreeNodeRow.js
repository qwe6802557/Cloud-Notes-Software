import React from 'react';
import { Button, Dropdown, Tooltip } from 'antd';
import {
    DeleteOutlined,
    EditOutlined,
    FileMarkdownOutlined,
    FolderAddOutlined,
    FolderOpenOutlined,
    FolderOutlined,
    LockFilled,
    LockOutlined,
    MoreOutlined,
    PlusOutlined,
    RollbackOutlined,
    StarFilled,
    StarOutlined
} from '@ant-design/icons';

/**
 * 目录树单行节点渲染组件（含悬停操作区与外部文件拖拽落点）
 */
const NavTreeNodeRow = ({
    nodeData,
    isSelected,
    isExpanded,
    isExternalDropTarget,
    onHoverDropNode,
    onLeaveDropNode,
    onExternalDrop,
    onContextMenu,
    onCreateChild,
    onToggleStar,
    onRename,
    onMove,
    onToggleEncrypt,
    onDelete
}) => {
    const isFolder = nodeData.isFolder;

    const folderActionMenu = {
        items: [
            {
                key: 'new-note',
                icon: <FileMarkdownOutlined />,
                label: '新建笔记',
                onClick: () => onCreateChild('createNote', nodeData)
            },
            {
                key: 'new-folder',
                icon: <FolderAddOutlined />,
                label: '新建子目录',
                onClick: () => onCreateChild('createFolder', nodeData)
            }
        ]
    };

    const moreActionMenu = {
        items: [
            {
                key: 'rename',
                icon: <EditOutlined />,
                label: '重命名',
                onClick: () => onRename(nodeData)
            },
            {
                key: 'move',
                icon: <RollbackOutlined />,
                label: '移动到...',
                onClick: () => onMove(nodeData)
            },
            {
                key: 'toggle-encrypt',
                icon: <LockOutlined style={{ color: nodeData.isEncrypted ? '#D97706' : undefined }} />,
                label: nodeData.isEncrypted ? '解除私密' : '设为私密',
                onClick: () => onToggleEncrypt(nodeData)
            },
            { type: 'divider' },
            {
                key: 'delete',
                icon: <DeleteOutlined />,
                label: <span style={{ color: '#dc2626' }}>删除</span>,
                onClick: () => onDelete(nodeData)
            }
        ]
    };

    return (
        <div
            className={`tree-node-row ${isFolder ? 'is-folder' : 'is-note'} ${isSelected ? 'is-selected' : ''} ${isExternalDropTarget ? 'is-external-drop-target' : ''}`}
            onDragOver={e => {
                if (e.dataTransfer?.types?.includes('Files')) {
                    e.preventDefault();
                    e.stopPropagation();
                    onHoverDropNode(nodeData.key);
                }
            }}
            onDragLeave={e => {
                if (e.dataTransfer?.types?.includes('Files')) {
                    e.preventDefault();
                    onLeaveDropNode(nodeData.key);
                }
            }}
            onDrop={async e => {
                if (!e.dataTransfer?.types?.includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                const targetParentId = isFolder ? nodeData.key : (nodeData.parentId || null);
                await onExternalDrop(e.dataTransfer.files, targetParentId);
            }}
            onContextMenu={e => {
                e.preventDefault();
                e.stopPropagation();
                onContextMenu({
                    visible: true,
                    x: e.clientX,
                    y: e.clientY,
                    node: nodeData
                });
            }}
        >
            <div className="node-content-left">
                <span className="node-type-icon">
                    {isFolder ? (
                        isExpanded ? (
                            <FolderOpenOutlined className="folder-icon" />
                        ) : (
                            <FolderOutlined className="folder-icon" />
                        )
                    ) : (
                        <FileMarkdownOutlined className="note-icon" />
                    )}
                </span>
                <span className="node-title" title={nodeData.title}>
                    {nodeData.title}
                    {nodeData.isEncrypted && (
                        <LockFilled style={{ fontSize: 11, color: '#D97706', marginLeft: 4 }} title="私密保护中" />
                    )}
                </span>
            </div>

            <div className="node-actions" onClick={e => e.stopPropagation()}>
                {isFolder ? (
                    <Dropdown menu={folderActionMenu} trigger={['click']} placement="bottomRight">
                        <Tooltip title="新建子项">
                            <Button type="text" size="small" className="action-btn" icon={<PlusOutlined />} />
                        </Tooltip>
                    </Dropdown>
                ) : (
                    <Tooltip title={nodeData.isStarred ? '取消收藏' : '收藏'}>
                        <Button
                            type="text"
                            size="small"
                            className={`action-btn star-btn ${nodeData.isStarred ? 'is-starred' : ''}`}
                            icon={nodeData.isStarred ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined />}
                            onClick={e => onToggleStar(nodeData, e)}
                        />
                    </Tooltip>
                )}

                <Dropdown menu={moreActionMenu} trigger={['click']} placement="bottomRight">
                    <Button type="text" size="small" className="action-btn" icon={<MoreOutlined />} />
                </Dropdown>
            </div>
        </div>
    );
};

export default NavTreeNodeRow;

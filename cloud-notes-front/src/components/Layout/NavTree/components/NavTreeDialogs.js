import React from 'react';
import { Input, Modal, Space, TreeSelect, message } from 'antd';
import {
    DeleteOutlined,
    EditOutlined,
    FileMarkdownOutlined,
    FolderAddOutlined,
    LinkOutlined,
    LockFilled,
    RollbackOutlined,
    StarFilled,
    StarOutlined
} from '@ant-design/icons';
import ContextMenu from '@/components/ContextMenu';
import { copyTextToClipboard } from '@/utils/formatters';

/**
 * 目录树右键菜单、新建/重命名/移动弹窗与解除笔记本私密鉴权弹窗集合
 */
const NavTreeDialogs = ({
    contextMenu,
    onCloseContextMenu,
    onCreate,
    onToggleStar,
    onRename,
    onMove,
    onDelete,
    dialogState,
    setDialogState,
    dialogSubmitting,
    moveFolderTree,
    onDialogSubmit,
    decryptModalVisible,
    decryptTargetNotebook,
    decryptInputPin,
    setDecryptInputPin,
    decryptLoading,
    decryptError,
    setDecryptError,
    onCloseDecryptModal,
    onConfirmDecryptNotebook
}) => {
    const node = contextMenu.node;
    const contextMenuItems = node ? [
        ...(node.isFolder ? [
            {
                key: 'createNote',
                icon: <FileMarkdownOutlined />,
                label: '新建笔记',
                onClick: () => onCreate('createNote', node)
            },
            {
                key: 'createFolder',
                icon: <FolderAddOutlined />,
                label: '新建子目录',
                onClick: () => onCreate('createFolder', node)
            },
            { type: 'divider' }
        ] : [
            {
                key: 'star',
                icon: node.isStarred ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined />,
                label: node.isStarred ? '取消收藏' : '收藏笔记',
                onClick: () => onToggleStar(node)
            },
            {
                key: 'copy-link',
                icon: <LinkOutlined style={{ color: 'var(--brand-cta)' }} />,
                label: '复制双链引用',
                shortcut: `[[${node.title}]]`,
                onClick: () => {
                    copyTextToClipboard(`[[${node.title}]]`).then(() => {
                        message.success(`已复制双链引用: [[${node.title}]]`);
                    });
                }
            },
            { type: 'divider' }
        ]),
        {
            key: 'rename',
            icon: <EditOutlined />,
            label: '重命名',
            onClick: () => onRename(node)
        },
        {
            key: 'move',
            icon: <RollbackOutlined />,
            label: '移动到...',
            onClick: () => onMove(node)
        },
        { type: 'divider' },
        {
            key: 'delete',
            icon: <DeleteOutlined />,
            danger: true,
            label: '删除',
            onClick: () => onDelete(node)
        }
    ] : [];

    const modalTitleMap = {
        createNotebook: '新建笔记本',
        createFolder: '新建目录',
        createNote: '新建 Markdown 笔记',
        rename: '重命名',
        move: '移动到目标位置'
    };

    const placeholderMap = {
        createFolder: '请输入目录名称',
        createNotebook: '请输入笔记本名称',
        createNote: '请输入笔记标题',
        rename: '请输入新名称'
    };

    return (
        <>
            {contextMenu.visible && node && (
                <ContextMenu
                    open={contextMenu.visible}
                    x={contextMenu.x}
                    y={contextMenu.y}
                    onClose={onCloseContextMenu}
                    items={contextMenuItems}
                />
            )}

            <Modal
                open={dialogState.open}
                title={modalTitleMap[dialogState.type] || '移动到目标位置'}
                okText="确定"
                cancelText="取消"
                onOk={onDialogSubmit}
                onCancel={() => setDialogState(prev => ({ ...prev, open: false }))}
                confirmLoading={dialogSubmitting}
                centered
                destroyOnClose
            >
                {dialogState.type === 'move' ? (
                    <div style={{ padding: '16px 0' }}>
                        <p style={{ color: 'var(--text-secondary)', marginBottom: 8, fontSize: 13 }}>
                            请选择 <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>"{dialogState.title}"</span> 的目标位置：
                        </p>
                        <TreeSelect
                            treeData={moveFolderTree}
                            value={dialogState.targetValue}
                            onChange={(val, _label, extra) => {
                                const selectedOption = extra?.triggerNode?.props;
                                setDialogState(prev => ({
                                    ...prev,
                                    targetValue: val,
                                    targetParentId: selectedOption?.folderId,
                                    targetNotebookId: selectedOption?.notebookId
                                }));
                            }}
                            style={{ width: '100%' }}
                            placeholder="请选择目标笔记本根目录或文件夹"
                            treeDefaultExpandAll
                            showSearch
                            treeNodeFilterProp="title"
                            dropdownStyle={{ maxHeight: 360, overflow: 'auto' }}
                        />
                    </div>
                ) : (
                    <div style={{ padding: '16px 0' }}>
                        <Input
                            autoFocus
                            placeholder={placeholderMap[dialogState.type] || '请输入笔记标题'}
                            value={dialogState.title}
                            onChange={e => setDialogState(prev => ({ ...prev, title: e.target.value }))}
                            onPressEnter={onDialogSubmit}
                        />
                    </div>
                )}
            </Modal>

            <Modal
                title={
                    <Space>
                        <LockFilled style={{ color: '#D97706' }} />
                        <span>解除笔记本私密保护</span>
                    </Space>
                }
                open={decryptModalVisible}
                onOk={onConfirmDecryptNotebook}
                onCancel={onCloseDecryptModal}
                confirmLoading={decryptLoading}
                okText="验证并解除"
                cancelText="取消"
                destroyOnClose
                centered
                width={420}
            >
                <div style={{ padding: '12px 0 6px 0' }}>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
                        您正在解除笔记本 <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>"{decryptTargetNotebook?.name}"</span> 的私密状态。此操作需要验证主安全密码。
                    </div>
                    <Input.Password
                        placeholder="请输入主安全密码 (Master PIN)"
                        value={decryptInputPin}
                        onChange={e => {
                            setDecryptInputPin(e.target.value);
                            if (decryptError) setDecryptError('');
                        }}
                        onPressEnter={onConfirmDecryptNotebook}
                        autoFocus
                        style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.1em' }}
                    />
                    {decryptError && (
                        <div style={{ color: 'var(--semantic-crimson)', fontSize: 12, marginTop: 8 }}>
                            {decryptError}
                        </div>
                    )}
                </div>
            </Modal>
        </>
    );
};

export default NavTreeDialogs;

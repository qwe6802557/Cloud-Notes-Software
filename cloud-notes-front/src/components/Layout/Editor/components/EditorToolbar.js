import React, { useMemo } from 'react';
import { Button, Divider, Dropdown, Popover, Radio, Tooltip, message } from 'antd';
import {
    CheckOutlined,
    CompassOutlined,
    CopyOutlined,
    CustomerServiceOutlined,
    DownloadOutlined,
    EditOutlined,
    ExportOutlined,
    FileImageOutlined,
    FilePdfOutlined,
    FilePptOutlined,
    FileTextOutlined,
    FileZipOutlined,
    FontSizeOutlined,
    FullscreenExitOutlined,
    FullscreenOutlined,
    GlobalOutlined,
    HistoryOutlined,
    LayoutOutlined,
    LinkOutlined,
    MessageOutlined,
    MoreOutlined,
    PictureOutlined,
    RocketOutlined,
    SaveOutlined,
    ShareAltOutlined,
    SplitCellsOutlined,
    ThunderboltOutlined,
    UnlockOutlined
} from '@ant-design/icons';
import SyncStatusPill from '../SyncStatusPill';

const MODE_OPTIONS = [
    { label: '阅读', value: 'preview' },
    { label: '写作', value: 'edit' },
    { label: '分屏', value: 'split' }
];

const ModeSegmented = ({ value, onChange }) => {
    const activeIndex = Math.max(0, MODE_OPTIONS.findIndex(item => item.value === value));

    return (
        <div className="mode-segmented" role="radiogroup" aria-label="视图模式切换">
            <div
                className="mode-segmented-thumb"
                style={{ transform: `translateX(${activeIndex * 100}%)` }}
            />
            {MODE_OPTIONS.map(item => (
                <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={item.value === value}
                    className={`mode-segmented-item ${item.value === value ? 'is-active' : ''}`}
                    onClick={() => onChange(item.value)}
                >
                    <span className="item-label">{item.label}</span>
                </button>
            ))}
        </div>
    );
};

/**
 * 三段式编辑器精简顶栏（左视图控制、中同步与安全箱态、右 AI 创作与核心操作）
 */
const EditorToolbar = ({
    mode,
    onChangeMode,
    splitActive,
    onToggleSplit,
    zenMode,
    onToggleZenMode,
    sessionUnlocked,
    onLockVault,
    onOpenConflict,
    selectedNote,
    content,
    isDirty,
    saving,
    loading,
    uploadingImage,
    onSave,
    typographyOpen,
    onTypographyOpenChange,
    fontFamily,
    fontSize,
    onTypographyChange,
    onOpenHistory,
    companionOpen,
    onToggleCompanion,
    ghostLinkEnabled,
    onToggleGhostLink,
    showFormatToolbar,
    onToggleFormatToolbar,
    onInsertImageClick,
    onCopyAll,
    onExportPdf,
    onExportLongImage,
    onExportZip,
    onExportMarkdown,
    onExportHtml,
    onShareClick,
    onOpenAIAction,
    onTriggerHeavyTool
}) => {
    const aiMenu = useMemo(() => ({
        items: [
            { key: 'full_summary', icon: <FileTextOutlined />, label: '全文核心摘要提炼' },
            { key: 'extract_todos', icon: <CheckOutlined />, label: '提取行动清单与待办' },
            { key: 'mindmap_outline', icon: <CompassOutlined />, label: '生成思维导图大纲 (Mermaid)' },
            { key: 'continue', icon: <EditOutlined />, label: '承接全文智能续写' },
            { key: 'custom', icon: <MessageOutlined />, label: '针对全篇笔记对话提问...' },
            { type: 'divider' },
            { key: 'heavy:ppt', icon: <FilePptOutlined />, label: '一键转 PPT 演示稿 (ERJ Chat)' },
            { key: 'heavy:factcheck', icon: <GlobalOutlined />, label: '联网事实核查与 Diff 增补' },
            { key: 'heavy:podcast', icon: <CustomerServiceOutlined />, label: '生成语音播客 (Edge-TTS)' },
            { key: 'heavy:erjcode', icon: <RocketOutlined />, label: '交由 ERJ Code 实现' }
        ],
        onClick: ({ key }) => {
            if (key.startsWith('heavy:')) {
                onTriggerHeavyTool?.(key.slice(6));
                return;
            }
            if (!content || !content.trim()) {
                message.warning('笔记内容为空，无法进行 AI 分析');
                return;
            }
            onOpenAIAction(key);
        }
    }), [content, onOpenAIAction, onTriggerHeavyTool]);

    const moreMenu = useMemo(() => ({
        items: [
            {
                key: 'insert_image',
                icon: <FileImageOutlined />,
                label: '插入本地图片',
                disabled: !selectedNote || uploadingImage
            },
            {
                key: 'toggle_ghost',
                icon: <LinkOutlined style={{ color: ghostLinkEnabled ? '#0958d9' : '#94a3b8' }} />,
                label: ghostLinkEnabled ? '关闭幽灵双链感知' : '开启幽灵双链感知'
            },
            {
                key: 'toggle_format_toolbar',
                icon: <EditOutlined style={{ color: showFormatToolbar ? '#0958d9' : '#94a3b8' }} />,
                label: showFormatToolbar ? '隐藏 Markdown 格式栏' : '显示 Markdown 格式栏'
            },
            { type: 'divider' },
            {
                key: 'copy_source',
                icon: <CopyOutlined />,
                label: '复制 Markdown 源码',
                disabled: !content
            },
            {
                key: 'copy_preview',
                icon: <FileTextOutlined />,
                label: '复制预览排版内容 (富文本)',
                disabled: !content
            },
            { type: 'divider' },
            { key: 'pdf', icon: <FilePdfOutlined style={{ color: '#dc2626' }} />, label: '导出 PDF 文档 (.pdf)' },
            { key: 'image', icon: <PictureOutlined style={{ color: '#0958d9' }} />, label: '导出高清长图 (.png)' },
            { key: 'zip', icon: <FileZipOutlined style={{ color: '#d97706' }} />, label: '导出离线归档包 (.zip)' },
            { key: 'markdown', icon: <DownloadOutlined />, label: '导出 Markdown (.md)' },
            { key: 'html', icon: <ExportOutlined />, label: '导出 HTML (.html)' },
            { key: 'blog', icon: <GlobalOutlined style={{ color: '#0958d9' }} />, label: '发布 / 导出至个人博客 (MDX)' },
            { type: 'divider' },
            { key: 'share', icon: <ShareAltOutlined />, label: '分享当前笔记' }
        ],
        onClick: ({ key }) => {
            const actionMap = {
                insert_image: onInsertImageClick,
                toggle_ghost: onToggleGhostLink,
                toggle_format_toolbar: onToggleFormatToolbar,
                copy_source: () => onCopyAll('source'),
                copy_preview: () => onCopyAll('preview'),
                pdf: onExportPdf,
                image: onExportLongImage,
                zip: onExportZip,
                markdown: onExportMarkdown,
                html: onExportHtml,
                blog: () => onTriggerHeavyTool?.('blog'),
                share: onShareClick
            };
            actionMap[key]?.();
        }
    }), [
        selectedNote,
        uploadingImage,
        ghostLinkEnabled,
        showFormatToolbar,
        content,
        onInsertImageClick,
        onToggleGhostLink,
        onToggleFormatToolbar,
        onCopyAll,
        onExportPdf,
        onExportLongImage,
        onExportZip,
        onExportMarkdown,
        onExportHtml,
        onShareClick,
        onTriggerHeavyTool
    ]);

    return (
        <div className="editor-toolbar">
            <div className="editor-left-actions">
                <ModeSegmented value={mode} onChange={onChangeMode} />
                <Divider type="vertical" style={{ height: 16, margin: '0 4px' }} />
                <Tooltip title={splitActive ? '关闭双栏分屏' : '开启双栏分屏联动写作 (Shift/Alt+点击双链在副屏参考)'}>
                    <Button
                        className={`toolbar-tool-btn split-toggle-btn ${splitActive ? 'is-active' : ''}`}
                        type={splitActive ? 'primary' : 'text'}
                        icon={<SplitCellsOutlined />}
                        onClick={onToggleSplit}
                    />
                </Tooltip>
                <Tooltip title={zenMode ? '退出沉浸模式 (Esc)' : '专注沉浸模式 (Ctrl+Shift+F)'}>
                    <Button
                        className="toolbar-tool-btn"
                        type={zenMode ? 'primary' : 'text'}
                        icon={zenMode ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                        onClick={() => onToggleZenMode?.(!zenMode)}
                    />
                </Tooltip>
            </div>

            <div className="editor-center-status">
                <SyncStatusPill onOpenConflict={onOpenConflict} />
                {sessionUnlocked && (
                    <Tooltip title="安全箱已解锁 (点击锁定会话)">
                        <Button
                            type="text"
                            size="small"
                            className="vault-lock-btn"
                            icon={<UnlockOutlined style={{ color: '#D97706' }} />}
                            onClick={onLockVault}
                        >
                            安全箱已解锁
                        </Button>
                    </Tooltip>
                )}
            </div>

            <div className="editor-right-actions">
                <Dropdown menu={aiMenu} trigger={['click']} placement="bottomRight">
                    <Button
                        className="ai-toolbar-btn"
                        type="default"
                        icon={<ThunderboltOutlined />}
                        disabled={!selectedNote}
                    >
                        AI 创作助手
                    </Button>
                </Dropdown>
                <Button
                    className="save-btn"
                    type={isDirty ? 'primary' : 'default'}
                    icon={<SaveOutlined />}
                    onClick={onSave}
                    loading={saving}
                    disabled={!selectedNote || !isDirty || loading || uploadingImage}
                >
                    保存
                </Button>
                <Popover
                    open={typographyOpen}
                    onOpenChange={onTypographyOpenChange}
                    placement="bottomRight"
                    title={<span style={{ fontWeight: 600 }}>排版与字体风格</span>}
                    trigger="click"
                    content={(
                        <div className="typography-popover-content">
                            <div className="typography-popover-section">
                                <div className="popover-section-label">阅读字体</div>
                                <Radio.Group
                                    size="small"
                                    value={fontFamily}
                                    onChange={e => onTypographyChange('fontFamily', e.target.value)}
                                >
                                    <Radio.Button value="lxgw">霞鹜文楷</Radio.Button>
                                    <Radio.Button value="sans">思源黑体</Radio.Button>
                                    <Radio.Button value="system">系统默认</Radio.Button>
                                </Radio.Group>
                            </div>
                            <div className="typography-popover-divider" />
                            <div className="typography-popover-section">
                                <div className="popover-section-label">正文字号</div>
                                <Radio.Group
                                    size="small"
                                    value={fontSize}
                                    onChange={e => onTypographyChange('fontSize', e.target.value)}
                                >
                                    <Radio.Button value="small">小 (14px)</Radio.Button>
                                    <Radio.Button value="medium">标准 (16px)</Radio.Button>
                                    <Radio.Button value="large">大 (18px)</Radio.Button>
                                </Radio.Group>
                            </div>
                        </div>
                    )}
                >
                    <Tooltip title="排版与字体风格">
                        <Button
                            className={`toolbar-tool-btn typography-toggle-btn ${typographyOpen ? 'is-active' : ''}`}
                            type="text"
                            icon={<FontSizeOutlined />}
                        />
                    </Tooltip>
                </Popover>
                <Tooltip title="历史版本快照">
                    <Button
                        className="toolbar-tool-btn"
                        type="text"
                        icon={<HistoryOutlined />}
                        disabled={!selectedNote}
                        onClick={onOpenHistory}
                    />
                </Tooltip>
                <Tooltip title={companionOpen ? '收起右侧多维伴侣栏' : '展开多维伴侣栏 (RAG / 反链 / 大纲 / 图谱)'}>
                    <Button
                        className={`toolbar-tool-btn companion-toggle-btn ${companionOpen ? 'is-active' : ''}`}
                        type={companionOpen ? 'primary' : 'text'}
                        icon={<LayoutOutlined />}
                        onClick={onToggleCompanion}
                    />
                </Tooltip>
                <Dropdown menu={moreMenu} trigger={['click']} placement="bottomRight">
                    <Tooltip title="更多操作 (插图 / 复制 / 导出 / 分享)">
                        <Button
                            className="toolbar-tool-btn"
                            type="text"
                            icon={<MoreOutlined />}
                            disabled={!selectedNote}
                        />
                    </Tooltip>
                </Dropdown>
            </div>
        </div>
    );
};

export default EditorToolbar;

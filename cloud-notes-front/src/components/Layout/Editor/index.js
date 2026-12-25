import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Editor, Viewer } from '@bytemd/react';
import gfm from '@bytemd/plugin-gfm';
import gemoji from '@bytemd/plugin-gemoji';
import math from '@bytemd/plugin-math';
import mermaid from '@bytemd/plugin-mermaid';
import breaks from '@bytemd/plugin-breaks';
import selectiveHighlightPlugin from './plugins/selectiveHighlightPlugin';
import { Empty, Spin, Button, Space, message, Tooltip, Dropdown, Image, Popover, Radio, Divider, Modal, Alert } from 'antd';
import {
    EditOutlined,
    EyeOutlined,
    ColumnWidthOutlined,
    SaveOutlined,
    ShareAltOutlined,
    FileImageOutlined,
    DownloadOutlined,
    ExportOutlined,
    FilePdfOutlined,
    PictureOutlined,
    FileZipOutlined,
    CompassOutlined,
    HistoryOutlined,
    FullscreenOutlined,
    FullscreenExitOutlined,
    FileTextOutlined,
    FontSizeOutlined,
    CopyOutlined,
    OneToOneOutlined,
    ThunderboltOutlined,
    LayoutOutlined,
    MessageOutlined,
    CheckOutlined,
    MoreOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    SyncOutlined,
    SplitCellsOutlined,
    LinkOutlined,
    UnlockOutlined,
    ExclamationCircleOutlined
} from '@ant-design/icons';

import zhHans from 'bytemd/locales/zh_Hans.json';
import zhHansMermaid from '@bytemd/plugin-mermaid/locales/zh_Hans.json';
import zhHansGfm from '@bytemd/plugin-gfm/locales/zh_Hans.json';
import zhHansMath from '@bytemd/plugin-math/locales/zh_Hans.json';

import 'bytemd/dist/index.css';
import 'highlight.js/styles/github.css';
import 'katex/dist/katex.css';
import './index.less';
import dayjs from 'dayjs';
import { getNoteDetail, suggestNoteLinks, createNote, exportNoteZip } from '@/api/notes';
import { executePrintPdfExport } from '@/utils/export/printPdfExport';
import { executeLongImageExport } from '@/utils/export/longImageExport';
import { uploadNoteImage } from '@/api/upload';
import { uploadStashFile } from '@/api/stash';
import { getEditorPreferences, setEditorPreferences } from '@/utils/preferences';
import VersionHistoryModal from './VersionHistoryModal';
import SelectionCopyBubble from './SelectionCopyBubble';
import AIFullNoteModal from './AIFullNoteModal';
import EditorContextMenu from './EditorContextMenu';
import DropzoneOverlay from './DropzoneOverlay';
import RightCompanionPanel from './RightCompanionPanel';
import lazyImagePlugin from './plugins/lazyImagePlugin';
import wikiLinkPlugin from './plugins/wikiLinkPlugin';
import LinkSuggestPopup from './LinkSuggestPopup';
import SlashCommandPopup from './SlashCommandPopup';
import GhostLink from './GhostLink';
import BacklinksPanel from './BacklinksPanel';
import WikiLinkHoverCard from './WikiLinkHoverCard';
import SecondaryNotePane from './SecondaryNotePane';
import NoteTabBar from './NoteTabBar';
import { useNoteTabs } from '@/hooks/useNoteTabs';
import SyncStatusPill from './SyncStatusPill';
import EditorStatusMetrics, { ReadingTimeStat } from './EditorStatusMetrics';
import ConflictResolveModal from './ConflictResolveModal';
import VaultUnlockCard from './VaultUnlockCard';
import {
    hasSessionKey,
    decryptNote,
    clearSessionKey,
    subscribeVaultLock
} from '@/utils/cryptoVault';
import { prepareNoteSavePayload, decryptNoteInMemory, computeInMemoryContentDigest } from '@/utils/noteCryptoHelper';
import { getNoteCache, saveNoteCache, deleteNoteCache } from '@/utils/storage/localNotesDB';
import syncManager from '@/utils/storage/syncManager';

const locale = {
    ...zhHans
};

const basePlugins = [
    gfm({
        locale: zhHansGfm
    }),
    selectiveHighlightPlugin(),
    gemoji(),
    math({
        locale: zhHansMath
    }),
    mermaid({
        locale: zhHansMermaid
    }),
    breaks(),
    lazyImagePlugin(),
    wikiLinkPlugin()
];

const calculateContentAnalytics = text => {
    if (!text) {
        return {
            chineseChars: 0,
            englishWords: 0,
            punctuationChars: 0,
            totalChars: 0,
            lines: 0,
            readingTimeMinutes: 0,
            effectiveWords: 0
        };
    }

    const lines = text.split('\n').length;
    const totalChars = text.length;
    const chineseMatch = text.match(/[\u4e00-\u9fa5]/g);
    const chineseChars = chineseMatch ? chineseMatch.length : 0;

    const textWithoutChinese = text.replace(/[\u4e00-\u9fa5]/g, ' ');
    const wordsMatch = textWithoutChinese.trim().split(/\s+/).filter(Boolean);
    const englishWords = wordsMatch.length;

    const punctuationMatch = text.match(/[，。！？、；：“”‘’（）《》【】…—.,!?;:'"()[\]{}]/g);
    const punctuationChars = punctuationMatch ? punctuationMatch.length : 0;

    const effectiveWords = chineseChars + englishWords;
    const readingTimeMinutes = Math.max(1, Math.ceil(effectiveWords / 300));

    return {
        chineseChars,
        englishWords,
        punctuationChars,
        totalChars,
        lines,
        readingTimeMinutes,
        effectiveWords
    };
};

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const createImageMarkdown = ({ url, alt, title }) => {
    const safeAlt = alt || 'image';
    const safeTitle = title ? ` "${title}"` : '';

    return `![${safeAlt}](${url}${safeTitle})`;
};

const createUploadPlaceholder = (fileName, token) => {
    return `[[图片上传中:${fileName}:${token}]]`;
};

const createMarkdownFileName = title => {
    const safeTitle = (title || '未命名笔记')
        .split('')
        .map(char => {
            const code = char.charCodeAt(0);
            const invalidChars = '<>:"/\\|?*';

            if (invalidChars.includes(char) || code <= 31) {
                return '-';
            }

            return char;
        })
        .join('')
        .replace(/\s+/g, ' ')
        .trim();

    return `${safeTitle || '未命名笔记'}.md`;
};

const createHtmlFileName = title => {
    return createMarkdownFileName(title).replace(/\.md$/i, '.html');
};

const escapeHtmlText = text => String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createExportHtmlDocument = ({ title, bodyHtml }) => {
    const documentTitle = escapeHtmlText(title || '未命名笔记');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${documentTitle}</title>
  <style>
    body {
      margin: 0;
      padding: 40px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #1f1f1f;
      background: #ffffff;
      line-height: 1.75;
    }
    .markdown-body {
      max-width: 900px;
      margin: 0 auto;
      font-size: 16px;
    }
    .markdown-body img {
      max-width: 100%;
      height: auto;
    }
    .markdown-body pre {
      overflow: auto;
      padding: 16px;
      background: #f6f8fa;
      border-radius: 8px;
    }
    .markdown-body code {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
    }
    .markdown-body table {
      border-collapse: collapse;
      width: 100%;
    }
    .markdown-body th,
    .markdown-body td {
      border: 1px solid #d0d7de;
      padding: 8px 12px;
    }
    .markdown-body blockquote {
      margin: 0;
      padding-left: 16px;
      color: #57606a;
      border-left: 4px solid #d0d7de;
    }
  </style>
</head>
<body>
  <article class="markdown-body">
    ${bodyHtml}
  </article>
</body>
</html>`;
};

const getFileExtension = fileName => {
    const extension = fileName ? fileName.slice(fileName.lastIndexOf('.')).toLowerCase() : '';

    return extension.startsWith('.') ? extension : '';
};

const sniffImageTypeFromMagicNumber = async file => {
    const headerBuffer = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuffer);

    if (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
    ) {
        return {
            mime: 'image/png',
            extension: '.png'
        };
    }

    if (
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
    ) {
        return {
            mime: 'image/jpeg',
            extension: '.jpg'
        };
    }

    if (
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38
    ) {
        return {
            mime: 'image/gif',
            extension: '.gif'
        };
    }

    if (
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return {
            mime: 'image/webp',
            extension: '.webp'
        };
    }

    return null;
};

const normalizeImageFileByDetectedType = (file, detectedType) => {
    const currentExtension = getFileExtension(file.name || '');
    const normalizedName = currentExtension
        ? file.name
        : `${file.name || `image-${Date.now()}`}${detectedType.extension}`;

    return new File([file], normalizedName, {
        type: detectedType.mime,
        lastModified: file.lastModified
    });
};

const isAllowedImageFile = file => {
    if (!file) {
        return false;
    }

    if (file.type && ALLOWED_IMAGE_TYPES.has(file.type)) {
        return true;
    }

    return ALLOWED_IMAGE_EXTENSIONS.has(getFileExtension(file.name || ''));
};

const createEditorContextPlugin = (editorContextRef, onHandleDroppedFiles) => ({
    editorEffect(ctx) {
        editorContextRef.current = ctx;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('editor-context-changed'));
        }

        const handlePaste = async (_, event) => {
            const items = Array.from(event?.clipboardData?.items || []);
            const files = items
                .filter(item => item.kind === 'file')
                .map(item => item.getAsFile())
                .filter(Boolean);

            if (files.length === 0) {
                return;
            }

            event.preventDefault();
            await onHandleDroppedFiles(files);
        };

        const handleDrop = async (_, event) => {
            const files = Array.from(event?.dataTransfer?.files || []).filter(Boolean);

            if (files.length === 0) {
                return;
            }

            event.preventDefault();
            await onHandleDroppedFiles(files);
        };

        ctx.editor.on('paste', handlePaste);
        ctx.editor.on('drop', handleDrop);

        return () => {
            if (typeof ctx.editor.off === 'function') {
                ctx.editor.off('paste', handlePaste);
                ctx.editor.off('drop', handleDrop);
            }

            if (editorContextRef.current === ctx) {
                editorContextRef.current = null;
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('editor-context-changed'));
                }
            }
        };
    }
});

// 视图模式切换（对齐 Stitch Screen 3：阅读 | 写作 | 分屏 纯净文字分段）
const MODE_OPTIONS = [
    { label: '阅读', value: 'preview' },
    { label: '写作', value: 'edit' },
    { label: '分屏', value: 'split' }
];

// 模式切换分段器：基于持久 DOM 滑块实现无重置平滑过渡
const ModeSegmented = ({ value, onChange }) => {
    const activeIndex = Math.max(0, MODE_OPTIONS.findIndex(item => item.value === value));

    return (
        <div className="mode-segmented" role="radiogroup" aria-label="视图模式切换">
            <div
                className="mode-segmented-thumb"
                style={{
                    transform: `translateX(${activeIndex * 100}%)`
                }}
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

const NoteEditor = ({
    selectedNote,
    selectedNotebook,
    onSelectNote,
    onSave,
    onDirtyChange,
    onSaveStateChange,
    onCreateNote,
    zenMode = false,
    onToggleZenMode,
    activeView = 'notes',
    onNoteTitleChange
}) => {
    const [noteTitle, setNoteTitle] = useState('');

    useEffect(() => {
        onNoteTitleChange?.(noteTitle);
    }, [noteTitle, onNoteTitleChange]);
    const [content, setContent] = useState('');
    const [mode, setMode] = useState(() => getEditorPreferences().defaultMode || 'split');
    const [fontFamily, setFontFamily] = useState(() => getEditorPreferences().fontFamily || 'lxgw');
    const [fontSize, setFontSize] = useState(() => getEditorPreferences().fontSize || 'medium');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [autoSaving, setAutoSaving] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const isDirtyRef = useRef(false);
    isDirtyRef.current = isDirty;
    const [lastSavedAt, setLastSavedAt] = useState(null);
    const [saveError, setSaveError] = useState('');
    const [uploadingImage, setUploadingImage] = useState(false);
    const [historyModalVisible, setHistoryModalVisible] = useState(false);
    const [aiModalVisible, setAiModalVisible] = useState(false);
    const [aiModalAction, setAiModalAction] = useState('full_summary');
    const [typographyOpen, setTypographyOpen] = useState(false);

    useEffect(() => {
        const dismissTypography = () => setTypographyOpen(false);
        window.addEventListener('dismiss-floating-cards', dismissTypography);
        return () => window.removeEventListener('dismiss-floating-cards', dismissTypography);
    }, []);
    // 右侧统一 340px 4-Tab 多维伴侣栏状态（宽屏常规写作默认展开，双栏分屏或 <1280px 自动悬浮）
    const [companionOpen, setCompanionOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1360 : true));
    const [companionTab, setCompanionTab] = useState('rag'); // 'rag' | 'backlinks' | 'toc' | 'graph'
    const [isNarrowViewport, setIsNarrowViewport] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 1280 : false));
    const [ghostLinkEnabled, setGhostLinkEnabled] = useState(true);
    // 默认收起 ByteMD 二级格式图标栏，保持单一 44px 精简顶栏，支持从更多菜单按需展开
    const [showFormatToolbar, setShowFormatToolbar] = useState(false);

    const openCompanionTab = useCallback(tabKey => {
        setCompanionTab(tabKey);
        setCompanionOpen(true);
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const handleResize = () => {
            setIsNarrowViewport(window.innerWidth < 1280);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);
    const [imagePreview, setImagePreview] = useState({
        visible: false,
        current: 0,
        images: []
    });
    const lastSavedContentRef = useRef('');
    const loadingNoteRef = useRef(false);
    const editorContextRef = useRef(null);
    const imageInputRef = useRef(null);
    const contentRef = useRef('');
    const handleSaveRef = useRef(null);
    const previousModeRef = useRef(mode);
    const editorContainerRef = useRef(null);
    const currentLoadedNoteIdRef = useRef(null);
    const noteContentCacheRef = useRef(new Map());
    const closingNoteIdRef = useRef(null);
    const [statusAnchorEl, setStatusAnchorEl] = useState(null);
    const [readingTimeAnchorEl, setReadingTimeAnchorEl] = useState(null);
    const [backlinksAnchorEl, setBacklinksAnchorEl] = useState(null);
    const [isVaultLocked, setIsVaultLocked] = useState(false);
    const [noteIsEncrypted, setNoteIsEncrypted] = useState(false);
    const [sessionUnlocked, setSessionUnlocked] = useState(() => hasSessionKey());
    const [syncSnapshot, setSyncSnapshot] = useState(() => syncManager.getSnapshot());
    const [conflictModalNoteId, setConflictModalNoteId] = useState(null);
    const editDispatchSeqRef = useRef(0);

    const activeNoteConflict = useMemo(
        () => (syncSnapshot.conflicts || []).find(c => c.noteId === selectedNote) || null,
        [syncSnapshot.conflicts, selectedNote]
    );

    useEffect(() => {
        const unsub = subscribeVaultLock(unlocked => {
            setSessionUnlocked(unlocked);
            if (!unlocked) {
                for (const [key, cached] of noteContentCacheRef.current.entries()) {
                    if (cached?.isEncrypted) {
                        noteContentCacheRef.current.delete(key);
                    }
                }
                if (noteIsEncrypted) {
                    setIsVaultLocked(true);
                    contentRef.current = '';
                    setContent('');
                    lastSavedContentRef.current = '';
                }
            }
        });
        return unsub;
    }, [noteIsEncrypted]);

    useEffect(() => {
        return syncManager.subscribe(snapshot => {
            setSyncSnapshot(snapshot);
        });
    }, []);

    // 多标签页与双栏分屏联动状态 (useNoteTabs)
    const {
        primaryTabs,
        primaryActiveId,
        secondaryTabs,
        secondaryActiveId,
        activePane,
        setActivePane,
        isSplitViewOpen: splitActive,
        setIsSplitViewOpen: setSplitActive,
        splitPaneRatio,
        setSplitPaneRatio,
        openTab,
        closeTab,
        closeOtherTabs,
        closeTabsToRight,
        makeTabPermanent,
        togglePinTab,
        setTabDirty,
        openInOppositePane,
        moveTabCrossPane,
        swapPanes,
        reorderTabs,
        updateTabTitle,
        remapTabId,
        removeDeletedTab
    } = useNoteTabs({
        onActiveNoteChange: onSelectNote
    });

    const removeDeletedTabRef = useRef(removeDeletedTab);
    removeDeletedTabRef.current = removeDeletedTab;

    const primaryTabsRef = useRef(primaryTabs);
    useEffect(() => {
        primaryTabsRef.current = primaryTabs;
    }, [primaryTabs]);

    const secondaryNoteId = secondaryActiveId;
    const secondaryPinned = Boolean(secondaryTabs.find(t => t.id === secondaryActiveId)?.isPinned);
    const setSecondaryNoteId = useCallback(id => {
        if (id) openTab(id, { pane: 'secondary', forcePermanent: true });
    }, [openTab]);

    // 当选中的笔记发生变化时，同步在主栏打开或激活标签页（切换为别的笔记时新增标签，绝不关闭和替换原有标签）
    useEffect(() => {
        if (closingNoteIdRef.current === selectedNote) {
            return;
        }
        if (selectedNote && selectedNote !== primaryActiveId) {
            const cached = noteContentCacheRef.current instanceof Map
                ? noteContentCacheRef.current.get(selectedNote)
                : noteContentCacheRef.current?.[selectedNote];
            const cachedTitle = cached?.title;
            openTab(selectedNote, {
                title: cachedTitle || undefined,
                pane: 'primary'
            });
        }
    }, [selectedNote, primaryActiveId, openTab]);

    // 监听 syncManager 单篇笔记事件：双栏同篇同步、冲突裁决回写与 local_ ID 重映射
    useEffect(() => {
        return syncManager.subscribeNoteEvents(async event => {
            if (event.type === 'remapped' && event.tempId && event.realId) {
                remapTabId(event.tempId, event.realId, event.note?.title);
                const oldCached = noteContentCacheRef.current.get(event.tempId);
                if (oldCached) {
                    noteContentCacheRef.current.delete(event.tempId);
                    noteContentCacheRef.current.set(event.realId, {
                        ...oldCached,
                        contentVersion: event.note?.contentVersion ?? oldCached.contentVersion,
                        isDirty: false
                    });
                }
                if (currentLoadedNoteIdRef.current === event.tempId) {
                    currentLoadedNoteIdRef.current = event.realId;
                }
                return;
            }

            if (!selectedNote || event.noteId !== selectedNote) return;

            if (event.type === 'conflict') {
                setSaveError('存在版本冲突待裁决');
                return;
            }

            if (event.type === 'resolved' || (event.type === 'synced' && event.source !== 'primary')) {
                if (event.type === 'synced' && isDirtyRef.current) return;
                const incoming = event.note || event.draft;
                if (!incoming) return;
                const dec = await decryptNoteInMemory(incoming);
                if (currentLoadedNoteIdRef.current !== selectedNote) return;
                const nextContent = dec.locked ? '' : dec.content;
                const nextTitle = incoming.title ?? noteTitle;
                setIsVaultLocked(Boolean(dec.locked));
                contentRef.current = nextContent;
                setContent(nextContent);
                lastSavedContentRef.current = nextContent;
                if (incoming.title !== undefined) {
                    setNoteTitle(nextTitle);
                    updateTabTitle(selectedNote, nextTitle);
                }
                setIsDirty(false);
                setSaveError('');
                if (event.note?.updatedAt || event.updatedAt) {
                    setLastSavedAt(new Date(event.note?.updatedAt || event.updatedAt));
                }
                noteContentCacheRef.current.set(selectedNote, {
                    content: nextContent,
                    lastSavedContent: nextContent,
                    lastSavedSnapshot: incoming.isEncrypted ? (incoming.encryptedData || '') : nextContent,
                    title: nextTitle,
                    isEncrypted: Boolean(incoming.isEncrypted),
                    contentVersion: event.note?.contentVersion ?? event.contentVersion ?? syncManager.getContentVersion(selectedNote),
                    updatedAt: event.note?.updatedAt || event.updatedAt,
                    isDirty: false
                });
            }
        });
    }, [selectedNote, noteTitle, updateTabTitle, remapTabId]);

    useEffect(() => {
        if (selectedNote !== closingNoteIdRef.current) {
            closingNoteIdRef.current = null;
        }
    }, [selectedNote]);

    // 当笔记标题被读取或变更时，仅当其归属于当前加载笔记时才同步到标签页，杜绝切标签时用上一个笔记标题冲掉新标签
    useEffect(() => {
        if (selectedNote && noteTitle && currentLoadedNoteIdRef.current === selectedNote) {
            updateTabTitle(selectedNote, noteTitle);
        }
    }, [selectedNote, noteTitle, updateTabTitle]);

    const secondaryPaneRef = useRef(null);

    // 同步未保存脏数据状态到标签页
    useEffect(() => {
        if (selectedNote) {
            setTabDirty(selectedNote, isDirty, 'primary');
        }
    }, [selectedNote, isDirty, setTabDirty]);

    // 处理关闭标签请求（未保存时二次确认，否则直接关闭）
    const handleTabCloseRequest = useCallback((tabId, pane = 'primary') => {
        const tabs = pane === 'primary' ? primaryTabs : secondaryTabs;
        const targetTab = tabs.find(t => t.id === tabId);
        if (!targetTab) return;

        closingNoteIdRef.current = tabId;

        if (targetTab.isDirty) {
            Modal.confirm({
                title: '关闭未保存标签页？',
                content: `笔记《${targetTab.title || '无标题笔记'}》有未保存的修改，关闭后将丢失这些更改。是否保存后再关闭？`,
                okText: '保存并关闭',
                cancelText: '放弃修改',
                okType: 'primary',
                centered: true,
                onOk: async () => {
                    if (pane === 'primary' && tabId === selectedNote) {
                        await handleSaveRef.current?.();
                    } else if (pane === 'secondary' && tabId === secondaryActiveId) {
                        await secondaryPaneRef.current?.save?.();
                    }
                    closeTab(tabId, pane, true);
                },
                onCancel: async () => {
                    await syncManager.cancelNotePendingSync(tabId);
                    if (pane === 'primary' && tabId === selectedNote) {
                        noteContentCacheRef.current.delete(tabId);
                        setIsDirty(false);
                    }
                    closeTab(tabId, pane, true);
                }
            });
        } else {
            closeTab(tabId, pane, true);
        }
    }, [primaryTabs, secondaryTabs, selectedNote, secondaryActiveId, closeTab]);

    // 标签页快捷键: Alt + W 关闭当前标签, Ctrl + Tab 循环切换标签
    useEffect(() => {
        const handleTabShortcuts = e => {
            // Alt + W: 关闭当前分栏活跃标签
            if (e.altKey && e.key.toLowerCase() === 'w') {
                e.preventDefault();
                const currentActive = activePane === 'primary' ? (primaryActiveId || selectedNote) : secondaryActiveId;
                if (currentActive) {
                    handleTabCloseRequest(currentActive, activePane);
                }
            }
            // Ctrl + Tab: 循环切换标签
            if (e.ctrlKey && e.key === 'Tab') {
                e.preventDefault();
                const tabs = activePane === 'primary' ? primaryTabs : secondaryTabs;
                const activeId = activePane === 'primary' ? (primaryActiveId || selectedNote) : secondaryActiveId;
                if (tabs.length > 1) {
                    const currIdx = tabs.findIndex(t => t.id === activeId);
                    const nextIdx = e.shiftKey
                        ? (currIdx - 1 + tabs.length) % tabs.length
                        : (currIdx + 1) % tabs.length;
                    const nextTab = tabs[nextIdx];
                    if (nextTab) {
                        openTab(nextTab.id, { pane: activePane });
                    }
                }
            }
            // Ctrl + \ / Cmd + \: 快速开启/收起双栏分屏
            if ((e.ctrlKey || e.metaKey) && (e.key === '\\' || e.code === 'Backslash')) {
                e.preventDefault();
                setSplitActive(prev => !prev);
            }
        };
        window.addEventListener('keydown', handleTabShortcuts);
        return () => window.removeEventListener('keydown', handleTabShortcuts);
    }, [activePane, primaryActiveId, secondaryActiveId, selectedNote, primaryTabs, secondaryTabs, handleTabCloseRequest, openTab, setSplitActive]);

    const [isDraggingSplitter, setIsDraggingSplitter] = useState(false);
    const splitWrapperRef = useRef(null);
    const isDraggingSplitterRef = useRef(false);

    const contentAnalytics = useMemo(() => calculateContentAnalytics(content), [content]);

    useEffect(() => {
        const handleOpenAI = e => {
            if (!selectedNote) {
                message.warning('请先选择或新建一篇笔记再使用 AI 创作助手');
                return;
            }
            if (!contentRef.current || !contentRef.current.trim()) {
                message.warning('笔记内容为空，无法进行 AI 分析');
                return;
            }
            const action = e.detail?.action || 'full_summary';
            setAiModalAction(action);
            setAiModalVisible(true);
        };
        window.addEventListener('open-ai-modal', handleOpenAI);
        return () => window.removeEventListener('open-ai-modal', handleOpenAI);
    }, [selectedNote]);

    // 监听正文双向链接跳转与快捷创建
    useEffect(() => {
        const handleOpenWikiLink = async e => {
            const targetTitle = e.detail?.title;
            if (!targetTitle) return;

            try {
                const res = await suggestNoteLinks(targetTitle);
                const list = res?.data?.suggestions || res?.suggestions || [];
                const exactMatch = list.find(
                    n => n.title.trim().toLowerCase() === targetTitle.trim().toLowerCase()
                );

                if (exactMatch) {
                    onSelectNote?.(exactMatch._id);
                } else {
                    Modal.confirm({
                        title: '创建关联双链笔记',
                        content: `笔记《${targetTitle}》尚未创建。是否立即以此标题创建新笔记？`,
                        okText: '立即创建',
                        cancelText: '取消',
                        centered: true,
                        onOk: async () => {
                            try {
                                const newNoteRes = await createNote({
                                    title: targetTitle,
                                    content: '',
                                    notebookId: selectedNotebook || undefined,
                                    type: 'note'
                                });
                                const newId =
                                    newNoteRes?.note?._id ||
                                    newNoteRes?.data?.note?._id ||
                                    newNoteRes?._id;
                                if (newId) {
                                    message.success(`已创建笔记《${targetTitle}》`);
                                    onSelectNote?.(newId);
                                }
                            } catch {
                                message.error('创建关联笔记失败');
                            }
                        }
                    });
                }
            } catch {
                message.error('检索关联笔记失败');
            }
        };

        window.addEventListener('open-wiki-link', handleOpenWikiLink);
        return () => window.removeEventListener('open-wiki-link', handleOpenWikiLink);
    }, [onSelectNote, selectedNotebook]);

    const handleCreateWikiLinkNote = useCallback(
        async targetTitle => {
            try {
                const newNoteRes = await createNote({
                    title: targetTitle,
                    content: '',
                    notebookId: selectedNotebook || undefined,
                    type: 'note'
                });
                const newId =
                    newNoteRes?.note?._id ||
                    newNoteRes?.data?.note?._id ||
                    newNoteRes?._id;
                if (newId) {
                    message.success(`已创建笔记《${targetTitle}》`);
                    onSelectNote?.(newId);
                }
            } catch {
                message.error('创建关联笔记失败');
            }
        },
        [selectedNotebook, onSelectNote]
    );

    // 监听副屏联动打开事件 (Shift/Alt 点击双链或悬停卡片/反链卡片点击)
    useEffect(() => {
        const handleOpenWikiLinkSplit = async e => {
            const { noteId: targetId, title: targetTitle } = e.detail || {};
            if (!targetId && !targetTitle) return;

            // 若副栏已被用户钉住锁定，提示并拦截，防止冲掉当前参考上下文
            if (secondaryPinned) {
                message.info('副屏已锁定当前参考笔记，请先点击副屏右上角固定按钮解锁后再切换');
                return;
            }

            if (targetId) {
                setSecondaryNoteId(targetId);
                setSplitActive(true);
                return;
            }

            if (targetTitle) {
                try {
                    const res = await suggestNoteLinks(targetTitle);
                    const list = res?.data?.suggestions || res?.suggestions || [];
                    const exactMatch = list.find(
                        n => n.title.trim().toLowerCase() === targetTitle.trim().toLowerCase()
                    );

                    if (exactMatch) {
                        setSecondaryNoteId(exactMatch._id);
                        setSplitActive(true);
                    } else {
                        Modal.confirm({
                            title: '创建关联双链并在副屏打开',
                            content: `笔记《${targetTitle}》尚未创建。是否立即以此标题创建新笔记并在副屏参考？`,
                            okText: '立即创建',
                            cancelText: '取消',
                            centered: true,
                            onOk: async () => {
                                try {
                                    const newNoteRes = await createNote({
                                        title: targetTitle,
                                        content: '',
                                        notebookId: selectedNotebook || undefined,
                                        type: 'note'
                                    });
                                    const newId =
                                        newNoteRes?.note?._id ||
                                        newNoteRes?.data?.note?._id ||
                                        newNoteRes?._id;
                                    if (newId) {
                                        message.success(`已创建笔记《${targetTitle}》并在副屏打开`);
                                        setSecondaryNoteId(newId);
                                        setSplitActive(true);
                                    }
                                } catch {
                                    message.error('创建关联笔记失败');
                                }
                            }
                        });
                    }
                } catch {
                    message.error('检索关联笔记失败');
                }
            }
        };

        window.addEventListener('open-wiki-link-split', handleOpenWikiLinkSplit);
        return () => window.removeEventListener('open-wiki-link-split', handleOpenWikiLinkSplit);
    }, [secondaryPinned, selectedNotebook, setSecondaryNoteId, setSplitActive]);

    // 分割线拖拽调整宽度逻辑
    const handleSplitterMouseDown = useCallback(e => {
        e.preventDefault();
        setIsDraggingSplitter(true);
        isDraggingSplitterRef.current = true;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        const handleMouseMove = moveEvent => {
            if (!isDraggingSplitterRef.current || !splitWrapperRef.current) return;
            const rect = splitWrapperRef.current.getBoundingClientRect();
            if (!rect.width) return;
            const offset = moveEvent.clientX - rect.left;
            const newRatio = (offset / rect.width) * 100;
            const clamped = Math.max(25, Math.min(75, newRatio));
            setSplitPaneRatio(clamped);
        };

        const handleMouseUp = upEvent => {
            isDraggingSplitterRef.current = false;
            setIsDraggingSplitter(false);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';

            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);

            if (splitWrapperRef.current) {
                const rect = splitWrapperRef.current.getBoundingClientRect();
                if (rect.width) {
                    const offset = upEvent.clientX - rect.left;
                    const newRatio = (offset / rect.width) * 100;
                    const clamped = Math.max(25, Math.min(75, newRatio));
                    try {
                        localStorage.setItem('cloud_notes_split_ratio', clamped.toFixed(1));
                    } catch {}
                }
            }
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
    }, [setSplitPaneRatio]);

    // 双击分割线复位至 50:50
    const handleSplitterDoubleClick = useCallback(() => {
        setSplitPaneRatio(50);
        try {
            localStorage.setItem('cloud_notes_split_ratio', '50.0');
        } catch {}
        message.info('分屏比例已复位至 50:50');
    }, [setSplitPaneRatio]);

    // 左右栏内容对调 (Swap Panes)
    const handleSwapPanes = useCallback(() => {
        if (!secondaryActiveId && !primaryActiveId) {
            message.warning('尚未打开任何笔记，无法对调');
            return;
        }
        swapPanes();
        message.success('已对调主副分栏工作区');
    }, [swapPanes, secondaryActiveId, primaryActiveId]);

    // 关闭副屏
    const handleCloseSecondaryPane = useCallback(() => {
        setSplitActive(false);
    }, [setSplitActive]);

    // 锚定并挂载保存状态、预计阅读时长至 ByteMD 原生状态栏与预览区反向链接
    useEffect(() => {
        if (mode === 'preview') {
            setStatusAnchorEl(null);
            setReadingTimeAnchorEl(null);
            setBacklinksAnchorEl(null);
            return;
        }

        const container = editorContainerRef.current;
        if (!container) return;

        const attachAnchors = () => {
            const statusLeft = container.querySelector('.bytemd-status-left');
            if (statusLeft) {
                let readingAnchor = statusLeft.querySelector('.bytemd-status-reading-anchor');
                if (!readingAnchor) {
                    readingAnchor = document.createElement('span');
                    readingAnchor.className = 'bytemd-status-reading-anchor';
                    if (statusLeft.children.length > 1) {
                        statusLeft.insertBefore(readingAnchor, statusLeft.children[1]);
                    } else {
                        statusLeft.appendChild(readingAnchor);
                    }
                }
                setReadingTimeAnchorEl(readingAnchor);
            }

            const statusRight = container.querySelector('.bytemd-status-right');
            if (statusRight) {
                let anchor = statusRight.querySelector('.bytemd-status-save-anchor');
                if (!anchor) {
                    anchor = document.createElement('div');
                    anchor.className = 'bytemd-status-save-anchor';
                    statusRight.insertBefore(anchor, statusRight.firstChild);
                }
                setStatusAnchorEl(anchor);
            }

            const previewEl = container.querySelector('.bytemd-preview');
            if (previewEl) {
                let backlinkAnchor = previewEl.querySelector('.bytemd-backlinks-anchor');
                if (!backlinkAnchor) {
                    backlinkAnchor = document.createElement('div');
                    backlinkAnchor.className = 'bytemd-backlinks-anchor';
                    previewEl.appendChild(backlinkAnchor);
                }
                setBacklinksAnchorEl(backlinkAnchor);
            }
        };

        attachAnchors();
        const timer = setTimeout(attachAnchors, 80);

        const observer = new MutationObserver(() => {
            attachAnchors();
        });

        observer.observe(container, { childList: true, subtree: true });

        return () => {
            clearTimeout(timer);
            observer.disconnect();
        };
    }, [mode, selectedNote, loading]);

    useEffect(() => {
        if (zenMode) {
            setMode(currentMode => {
                previousModeRef.current = currentMode;
                return 'preview';
            });

            if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(() => {});
            }
        } else {
            if (previousModeRef.current) {
                setMode(previousModeRef.current);
            }

            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
        }
    }, [zenMode]);

    useEffect(() => {
        const timer = setTimeout(() => {
            const editorInstance = editorContextRef.current?.editor;
            if (editorInstance?.refresh) {
                editorInstance.refresh();
            }
        }, 50);

        return () => clearTimeout(timer);
    }, [mode, zenMode]);

    useEffect(() => {
        const handleFullscreenChange = () => {
            if (!document.fullscreenElement && zenMode && onToggleZenMode) {
                onToggleZenMode(false);
            }
        };

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
        };
    }, [zenMode, onToggleZenMode]);

    useEffect(() => {
        const handleKeyDown = event => {
            if (event.key === 'Escape' || event.code === 'Escape') {
                if (zenMode && onToggleZenMode) {
                    onToggleZenMode(false);
                }
            }

            if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'O' || event.key === 'o')) {
                event.preventDefault();
                setCompanionOpen(prev => {
                    if (prev && companionTab === 'toc') {
                        return false;
                    }
                    setCompanionTab('toc');
                    return true;
                });
            }

            if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'F' || event.key === 'f')) {
                event.preventDefault();
                if (onToggleZenMode) {
                    onToggleZenMode(prev => !prev);
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [zenMode, onToggleZenMode, companionTab]);

    useEffect(() => {
        const handlePreferencesChange = event => {
            if (event?.detail?.defaultMode) {
                setMode(event.detail.defaultMode);
            }
            if (event?.detail?.fontFamily) {
                setFontFamily(event.detail.fontFamily);
            }
            if (event?.detail?.fontSize) {
                setFontSize(event.detail.fontSize);
            }
        };

        window.addEventListener('editor-preferences-changed', handlePreferencesChange);
        return () => {
            window.removeEventListener('editor-preferences-changed', handlePreferencesChange);
        };
    }, []);

    const handleTypographyChange = useCallback((key, value) => {
        if (key === 'fontFamily') {
            setFontFamily(value);
        } else if (key === 'fontSize') {
            setFontSize(value);
        }
        setEditorPreferences({ [key]: value });
        window.dispatchEvent(new CustomEvent('editor-preferences-changed', { detail: { [key]: value } }));
    }, []);

    const syncContentState = useCallback(nextContent => {
        contentRef.current = nextContent;
        setContent(nextContent);
        setSaveError('');

        if (!loadingNoteRef.current) {
            setIsDirty(nextContent !== lastSavedContentRef.current);
        }
    }, []);

    const syncContentFromEditor = useCallback(editorInstance => {
        if (!editorInstance?.getValue) {
            return;
        }

        syncContentState(editorInstance.getValue());
    }, [syncContentState]);

    const replacePlaceholderToken = useCallback((placeholder, replacement = '') => {
        const editorInstance = editorContextRef.current?.editor;

        if (editorInstance?.getValue && editorInstance?.replaceRange && editorInstance?.posFromIndex) {
            const editorValue = editorInstance.getValue();
            const startIndex = editorValue.indexOf(placeholder);

            if (startIndex !== -1) {
                const from = editorInstance.posFromIndex(startIndex);
                const to = editorInstance.posFromIndex(startIndex + placeholder.length);

                editorInstance.replaceRange(replacement, from, to);
                syncContentFromEditor(editorInstance);
                editorInstance.focus();
                return;
            }
        }

        const nextContent = contentRef.current.replace(placeholder, replacement);
        syncContentState(nextContent);
    }, [syncContentFromEditor, syncContentState]);

    const insertTextAtCursor = useCallback(text => {
        const editorInstance = editorContextRef.current?.editor;

        if (editorInstance?.replaceSelection) {
            editorInstance.replaceSelection(text);
            syncContentFromEditor(editorInstance);
            editorInstance.focus();
            return;
        }

        if (editorInstance?.getCursor && editorInstance?.replaceRange) {
            const cursor = editorInstance.getCursor();
            editorInstance.replaceRange(text, cursor);
            syncContentFromEditor(editorInstance);
            editorInstance.focus();
            return;
        }

        const separator = contentRef.current && !contentRef.current.endsWith('\n') ? '\n\n' : '';
        syncContentState(`${contentRef.current}${separator}${text}`);
    }, [syncContentFromEditor, syncContentState]);

    const weaveBacklinksToDocument = useCallback(
        items => {
            if (!Array.isArray(items) || items.length === 0) return;

            const editorInstance = editorContextRef.current?.editor;
            const currentDoc = editorInstance?.getValue ? editorInstance.getValue() : contentRef.current || '';

            const unweavedItems = items.filter(item => {
                if (!item?.title) return false;
                return !currentDoc.includes(`[[${item.title}]]`);
            });

            if (unweavedItems.length === 0) {
                message.info('所选笔记的反向双链已全部存在于当前正文中');
                return;
            }

            const linesToInsert = unweavedItems
                .map(item => {
                    const cleanSnippet = (item.contextSnippet || '')
                        .replace(/==([^=]+)==/g, '$1')
                        .replace(/[\r\n]+/g, ' ')
                        .trim();
                    const snippetText = cleanSnippet ? ` - ${cleanSnippet}` : '';
                    return `- [[${item.title}]]${snippetText}`;
                })
                .join('\n');

            const sectionHeader = '### 反向回织';
            const sectionIndex = currentDoc.indexOf(sectionHeader);

            if (editorInstance?.posFromIndex && editorInstance?.replaceRange) {
                if (sectionIndex !== -1) {
                    const afterSection = currentDoc.slice(sectionIndex + sectionHeader.length);
                    const nextSectionMatch = afterSection.search(/\n(?=#{1,3}\s|---\s*$)/);

                    let insertIndex;
                    let textToInsert;
                    if (nextSectionMatch !== -1) {
                        insertIndex = sectionIndex + sectionHeader.length + nextSectionMatch;
                        textToInsert = `\n${linesToInsert}`;
                    } else {
                        insertIndex = currentDoc.length;
                        const needsLeadingNewline = !currentDoc.endsWith('\n');
                        textToInsert = `${needsLeadingNewline ? '\n' : ''}${linesToInsert}\n`;
                    }
                    const insertPos = editorInstance.posFromIndex(insertIndex);
                    editorInstance.replaceRange(textToInsert, insertPos);
                } else {
                    const insertPos = editorInstance.posFromIndex(currentDoc.length);
                    const padding = currentDoc.endsWith('\n\n') ? '' : currentDoc.endsWith('\n') ? '\n' : '\n\n';
                    const textToInsert = `${padding}---\n${sectionHeader}\n${linesToInsert}\n`;
                    editorInstance.replaceRange(textToInsert, insertPos);
                }
                syncContentFromEditor(editorInstance);
                editorInstance.focus();
            } else {
                let nextContent = '';
                if (sectionIndex !== -1) {
                    const afterSection = currentDoc.slice(sectionIndex + sectionHeader.length);
                    const nextSectionMatch = afterSection.search(/\n(?=#{1,3}\s|---\s*$)/);
                    if (nextSectionMatch !== -1) {
                        const insertIndex = sectionIndex + sectionHeader.length + nextSectionMatch;
                        nextContent = currentDoc.slice(0, insertIndex) + `\n${linesToInsert}` + currentDoc.slice(insertIndex);
                    } else {
                        const needsLeadingNewline = !currentDoc.endsWith('\n');
                        nextContent = `${currentDoc}${needsLeadingNewline ? '\n' : ''}${linesToInsert}\n`;
                    }
                } else {
                    const padding = currentDoc.endsWith('\n\n') ? '' : currentDoc.endsWith('\n') ? '\n' : '\n\n';
                    nextContent = `${currentDoc}${padding}---\n${sectionHeader}\n${linesToInsert}\n`;
                }
                syncContentState(nextContent);
            }

            message.success(
                unweavedItems.length === 1
                    ? `已成功回织《${unweavedItems[0].title}》`
                    : `已批量回织 ${unweavedItems.length} 篇反向链接`
            );
        },
        [syncContentFromEditor, syncContentState]
    );

    const validateImageFiles = useCallback(async files => {
        const validFiles = [];
        const invalidTypeFiles = [];
        const invalidSizeFiles = [];

        for (const file of files || []) {
            if (!file) {
                continue;
            }

            let normalizedFile = file;

            if (!isAllowedImageFile(file)) {
                const detectedType = await sniffImageTypeFromMagicNumber(file);

                if (!detectedType) {
                    invalidTypeFiles.push(file.name || '未命名图片');
                    continue;
                }

                normalizedFile = normalizeImageFileByDetectedType(file, detectedType);
            }

            if (normalizedFile.size > MAX_IMAGE_SIZE) {
                invalidSizeFiles.push(normalizedFile.name || '未命名图片');
                continue;
            }

            validFiles.push(normalizedFile);
        }

        if (invalidTypeFiles.length > 0) {
            throw new Error(`仅支持 JPG、PNG、GIF、WEBP 图片：${invalidTypeFiles.join('、')}`);
        }

        if (invalidSizeFiles.length > 0) {
            throw new Error(`图片大小不能超过 5MB：${invalidSizeFiles.join('、')}`);
        }

        if (validFiles.length === 0) {
            throw new Error('请选择要上传的图片');
        }

        return validFiles;
    }, []);

    const uploadSingleImage = useCallback(async file => {
        const response = await uploadNoteImage(file);

        return {
            url: response.url,
            alt: response.alt || file.name,
            title: response.title || file.name
        };
    }, []);

    const handleImageFiles = useCallback(async (files, options = {}) => {
        const { showSuccess = true } = options;

        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return [];
        }

        const validFiles = await validateImageFiles(files);
        const placeholders = validFiles.map((file, index) => {
            const token = `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`;

            return {
                file,
                placeholder: createUploadPlaceholder(file.name, token)
            };
        });

        insertTextAtCursor(placeholders.map(item => item.placeholder).join('\n\n'));
        setUploadingImage(true);

        const uploadedImages = [];
        const failedFiles = [];

        try {
            for (const item of placeholders) {
                try {
                    const uploadedImage = await uploadSingleImage(item.file);
                    uploadedImages.push(uploadedImage);
                    replacePlaceholderToken(item.placeholder, createImageMarkdown(uploadedImage));
                } catch (error) {
                    failedFiles.push(item.file.name);
                    replacePlaceholderToken(item.placeholder, '');
                }
            }

            if (failedFiles.length > 0) {
                const prefix = uploadedImages.length > 0 ? '部分图片上传失败' : '图片上传失败';
                throw new Error(`${prefix}：${failedFiles.join('、')}`);
            }

            if (showSuccess) {
                message.success(validFiles.length > 1 ? `已插入 ${validFiles.length} 张图片` : '图片上传成功');
            }

            return uploadedImages;
        } finally {
            setUploadingImage(false);
        }
    }, [insertTextAtCursor, replacePlaceholderToken, selectedNote, uploadSingleImage, validateImageFiles]);

    const handleInsertImageClick = () => {
        if (!selectedNote || uploadingImage) {
            return;
        }

        imageInputRef.current?.click();
    };

    const handleInsertImageChange = async event => {
        const fileList = Array.from(event.target.files || []);

        if (fileList.length === 0) {
            return;
        }

        try {
            await handleImageFiles(fileList, { showSuccess: true });
        } catch (error) {
            message.error(error.message || '图片上传失败，请稍后重试');
        } finally {
            event.target.value = '';
        }
    };

    // 多格式外部拖拽与粘贴分流引擎 (P5)
    const handleSmartDroppedFiles = useCallback(async files => {
        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return;
        }

        const fileArray = Array.from(files || []).filter(Boolean);
        if (fileArray.length === 0) return;

        const imageFiles = [];
        const textFiles = [];
        const attachmentFiles = [];

        fileArray.forEach(file => {
            const ext = getFileExtension(file.name || '');
            if (ALLOWED_IMAGE_EXTENSIONS.has(ext) || (file.type && ALLOWED_IMAGE_TYPES.has(file.type))) {
                imageFiles.push(file);
            } else if (['md', 'markdown', 'txt'].includes(ext)) {
                textFiles.push(file);
            } else {
                attachmentFiles.push(file);
            }
        });

        // 1. 图片格式：上传并插入 Markdown 图片语法
        if (imageFiles.length > 0) {
            await handleImageFiles(imageFiles, { showSuccess: true });
        }

        // 2. 文本格式 (Markdown/Txt)：读取文本并插入到光标处
        if (textFiles.length > 0) {
            for (const file of textFiles) {
                try {
                    const text = await file.text();
                    if (text) {
                        insertTextAtCursor(`\n${text}\n`);
                        message.success(`已插入 "${file.name}" 文本内容`);
                    }
                } catch (err) {
                    message.error(`读取 "${file.name}" 失败: ${err.message}`);
                }
            }
        }

        // 3. 通用附件格式 (PDF/Office/Zip等)：上传至永久暂存并插入 Markdown 附件直链
        if (attachmentFiles.length > 0) {
            const hideLoading = message.loading(`正在上传 ${attachmentFiles.length} 个附件...`, 0);
            try {
                for (const file of attachmentFiles) {
                    const formData = new FormData();
                    formData.append('file', file);
                    formData.append('storageType', 'permanent');
                    const res = await uploadStashFile(formData);
                    const fileData = res?.data || res;
                    const fileUrl = fileData?.url;
                    const sizeStr = file.size > 1024 * 1024
                        ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
                        : `${Math.round(file.size / 1024)} KB`;
                    if (fileUrl) {
                        insertTextAtCursor(`\n[${file.name} (${sizeStr})](${fileUrl})\n`);
                        message.success(`已插入附件: ${file.name}`);
                    }
                }
            } catch (err) {
                message.error(`附件上传失败: ${err?.message || '网络异常'}`);
            } finally {
                hideLoading();
            }
        }
    }, [handleImageFiles, insertTextAtCursor, selectedNote]);

    // 编辑区外部文件拖拽状态
    const [isEditorDragOver, setIsEditorDragOver] = useState(false);
    const editorDragCounterRef = useRef(0);

    const handleEditorDragEnter = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            editorDragCounterRef.current += 1;
            setIsEditorDragOver(true);
        }
    }, []);

    const handleEditorDragOver = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        }
    }, []);

    const handleEditorDragLeave = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            editorDragCounterRef.current = Math.max(0, editorDragCounterRef.current - 1);
            if (editorDragCounterRef.current === 0) {
                setIsEditorDragOver(false);
            }
        }
    }, []);

    const handleEditorDrop = useCallback(async e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            editorDragCounterRef.current = 0;
            setIsEditorDragOver(false);
            const files = Array.from(e.dataTransfer?.files || []).filter(Boolean);
            if (files.length > 0) {
                await handleSmartDroppedFiles(files);
            }
        }
    }, [handleSmartDroppedFiles]);

    // 编辑器右键上下文菜单状态
    const [editorContextMenu, setEditorContextMenu] = useState({
        open: false,
        x: 0,
        y: 0,
        selectedText: '',
        targetImg: null
    });

    const handleEditorContextMenu = useCallback(e => {
        e.preventDefault();
        e.stopPropagation();

        const cm = editorContextRef.current?.editor;
        const selected = cm?.getSelection?.() || window.getSelection()?.toString() || '';
        const targetImg = e.target.tagName === 'IMG' ? e.target : null;

        setEditorContextMenu({
            open: true,
            x: e.clientX,
            y: e.clientY,
            selectedText: selected,
            targetImg
        });
    }, []);

    const handleCloseEditorContextMenu = useCallback(() => {
        setEditorContextMenu(prev => ({ ...prev, open: false, targetImg: null }));
    }, []);

    const handleEditorCut = useCallback(() => {
        const cm = editorContextRef.current?.editor;
        if (cm && cm.getSelection()) {
            const text = cm.getSelection();
            navigator.clipboard.writeText(text);
            cm.replaceSelection('');
            syncContentFromEditor(cm);
            message.success('已剪切');
        }
    }, [syncContentFromEditor]);

    const handleEditorCopy = useCallback(() => {
        const cm = editorContextRef.current?.editor;
        const text = cm?.getSelection?.() || window.getSelection()?.toString() || '';
        if (text) {
            navigator.clipboard.writeText(text);
            message.success('已复制');
        }
    }, []);

    const handleEditorPaste = useCallback(async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text) {
                insertTextAtCursor(text);
            }
        } catch {
            message.warning('请使用快捷键 Ctrl+V 进行粘贴');
        }
    }, [insertTextAtCursor]);

    const handleEditorUndo = useCallback(() => {
        editorContextRef.current?.editor?.undo?.();
    }, []);

    const handleEditorRedo = useCallback(() => {
        editorContextRef.current?.editor?.redo?.();
    }, []);

    const handleEditorSelectAll = useCallback(() => {
        editorContextRef.current?.editor?.execCommand?.('selectAll');
    }, []);

    const handleEditorFormat = useCallback(type => {
        const cm = editorContextRef.current?.editor;
        if (!cm) return;
        const selected = cm.getSelection();
        if (!selected) return;

        if (type === 'bold') {
            cm.replaceSelection(`**${selected}**`);
        } else if (type === 'code') {
            cm.replaceSelection(`\`${selected}\``);
        } else if (type === 'wikilink') {
            cm.replaceSelection(`[[${selected}]]`);
        }
        syncContentFromEditor(cm);
    }, [syncContentFromEditor]);

    const handleEditorInsertTimestamp = useCallback(() => {
        insertTextAtCursor(dayjs().format('YYYY-MM-DD HH:mm:ss'));
    }, [insertTextAtCursor]);

    const handleEditorInsertDivider = useCallback(() => {
        insertTextAtCursor('\n\n---\n\n');
    }, [insertTextAtCursor]);

    const handleEditorAIAction = useCallback(action => {
        if (!selectedNote) return;
        if (action === 'polish') {
            setAiModalAction('rewrite');
            setAiModalVisible(true);
        } else if (action === 'summary') {
            setAiModalAction('full_summary');
            setAiModalVisible(true);
        }
    }, [selectedNote]);

    const handleEditorCopyImageUrl = useCallback(() => {
        if (editorContextMenu.targetImg?.src) {
            navigator.clipboard.writeText(editorContextMenu.targetImg.src);
            message.success('已复制图片直链');
        }
    }, [editorContextMenu.targetImg]);

    const handleEditorPreviewImage = useCallback(() => {
        if (editorContextMenu.targetImg?.src) {
            setImagePreview({
                visible: true,
                images: [{ src: editorContextMenu.targetImg.src, alt: editorContextMenu.targetImg.alt || '图片预览' }],
                current: 0
            });
        }
    }, [editorContextMenu.targetImg]);

    // 代理 Markdown 渲染区图片点击，组装画廊并呼出全功能预览器
    const handlePreviewContainerClick = useCallback(event => {
        const target = event.target;
        if (!target || target.tagName !== 'IMG' || !target.closest('.markdown-body')) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const container = target.closest('.markdown-body');
        const imgElements = Array.from(container.querySelectorAll('img'));
        const images = imgElements.map(img => {
            const naturalWidth = img.naturalWidth || img.width || 1;
            const naturalHeight = img.naturalHeight || img.height || 1;
            const realSrc = img.dataset.src || img.getAttribute('src') || img.src;
            // 判定是否启用纵向自然阅读滚动模式：
            // 1. 高宽比大于 1.25（纵向长图、移动端长截图）
            // 2. 或者图片自身物理高度超过当前视口的 85%（如包含丰富代码/长文本的大截图）
            // 这类图片绝不进行纵向强制压扁缩小，而是保持 100% 原始点对点清晰度并支持自然滚动，确保文字边缘锐利清晰
            const isTall = (naturalHeight / naturalWidth > 1.25) || (naturalHeight > vh * 0.85);
            return {
                src: realSrc,
                alt: img.getAttribute('alt') || '笔记图片',
                isTall,
                naturalWidth,
                naturalHeight
            };
        });

        const clickedIndex = imgElements.indexOf(target);
        const targetSrc = target.dataset?.src || target.getAttribute('src') || target.src;
        const targetNatW = target.naturalWidth || target.width || 1;
        const targetNatH = target.naturalHeight || target.height || 1;
        const targetIsTall = (targetNatH / targetNatW > 1.25) || (targetNatH > vh * 0.85);

        setImagePreview({
            visible: true,
            current: clickedIndex >= 0 ? clickedIndex : 0,
            images: images.length > 0 ? images : [{
                src: targetSrc,
                alt: target.getAttribute('alt') || '笔记图片',
                isTall: targetIsTall,
                naturalWidth: targetNatW,
                naturalHeight: targetNatH
            }]
        });
    }, []);

    const { visible: isPreviewVisible, current: previewCurrentIndex } = imagePreview;
    const isCurrentPreviewTall = Boolean(imagePreview.images[previewCurrentIndex]?.isTall);

    // 长图预览：重置视口顶端 + 纵向拖拽上下平滑阅读（严格锁定 X 轴，防止横向偏移与图片消失）
    useEffect(() => {
        if (!isPreviewVisible || !isCurrentPreviewTall) {
            return undefined;
        }

        let isDown = false;
        let startY = 0;
        let startScrollTop = 0;
        let activeWrap = null;

        const handleMouseDown = e => {
            if (e.button !== 0 || !activeWrap) return;
            if (e.target.closest('.ant-image-preview-operations, .cloud-note-preview-custom-toolbar, .ant-image-preview-switch-left, .ant-image-preview-switch-right, .ant-image-preview-close')) {
                return;
            }
            isDown = true;
            startY = e.clientY;
            startScrollTop = activeWrap.scrollTop;
            activeWrap.classList.add('is-dragging');
            activeWrap.style.scrollBehavior = 'auto';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        };

        const handleMouseMove = e => {
            if (!isDown || !activeWrap) return;
            const deltaY = e.clientY - startY;
            activeWrap.scrollTop = startScrollTop - deltaY;
        };

        const handleMouseUp = () => {
            if (!isDown) return;
            isDown = false;
            if (activeWrap) {
                activeWrap.classList.remove('is-dragging');
                activeWrap.style.scrollBehavior = 'smooth';
            }
            document.body.style.userSelect = '';
        };

        const timer = setTimeout(() => {
            activeWrap = document.querySelector('.cloud-note-image-preview.is-tall-image .ant-image-preview-wrap');
            if (activeWrap) {
                activeWrap.scrollTo({ top: 0, behavior: 'instant' });
                activeWrap.addEventListener('mousedown', handleMouseDown);
            }
        }, 30);

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        return () => {
            clearTimeout(timer);
            if (activeWrap) {
                activeWrap.removeEventListener('mousedown', handleMouseDown);
                activeWrap.classList.remove('is-dragging');
            }
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            document.body.style.userSelect = '';
        };
    }, [isPreviewVisible, previewCurrentIndex, isCurrentPreviewTall]);

    const handleExportMarkdown = async () => {
        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return;
        }

        const suggestedName = createMarkdownFileName(noteTitle);

        try {
            if (window.electronAPI?.saveMarkdownFile) {
                const result = await window.electronAPI.saveMarkdownFile({
                    content,
                    suggestedName
                });

                if (!result?.canceled) {
                    message.success('Markdown 导出成功');
                }
                return;
            }

            const blob = new Blob([content], {
                type: 'text/markdown;charset=utf-8'
            });
            const downloadUrl = URL.createObjectURL(blob);
            const anchor = document.createElement('a');

            anchor.href = downloadUrl;
            anchor.download = suggestedName;
            anchor.click();

            URL.revokeObjectURL(downloadUrl);
            message.success('Markdown 导出成功');
        } catch (error) {
            message.error('Markdown 导出失败，请稍后重试');
        }
    };

    const handleExportHtml = async () => {
        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return;
        }

        const previewContainer = document.querySelector('.preview-only .markdown-body, .bytemd-preview .markdown-body');
        const htmlContent = previewContainer?.innerHTML || '';

        if (!htmlContent) {
            message.warning('当前预览内容尚未准备完成，请稍后重试');
            return;
        }

        const suggestedName = createHtmlFileName(noteTitle);
        const htmlDocument = createExportHtmlDocument({
            title: noteTitle,
            bodyHtml: htmlContent
        });

        try {
            if (window.electronAPI?.saveHtmlFile) {
                const result = await window.electronAPI.saveHtmlFile({
                    content: htmlDocument,
                    suggestedName
                });

                if (!result?.canceled) {
                    message.success('HTML 导出成功');
                }
                return;
            }

            const blob = new Blob([htmlDocument], {
                type: 'text/html;charset=utf-8'
            });
            const downloadUrl = URL.createObjectURL(blob);
            const anchor = document.createElement('a');

            anchor.href = downloadUrl;
            anchor.download = suggestedName;
            anchor.click();

            URL.revokeObjectURL(downloadUrl);
            message.success('HTML 导出成功');
        } catch (error) {
            message.error('HTML 导出失败，请稍后重试');
        }
    };

    // 导出高保真分页 PDF 文档
    const handleExportPdf = async () => {
        if (!selectedNote) {
            message.warning('请选择一篇笔记');
            return;
        }

        const previewContainer = document.querySelector('.preview-only .markdown-body, .bytemd-preview .markdown-body');
        const htmlContent = previewContainer?.innerHTML || '';
        if (!htmlContent) {
            message.warning('当前预览尚未准备好，请稍后重试');
            return;
        }

        const hideLoading = message.loading('正在排版并准备导出 PDF...', 0);
        try {
            await executePrintPdfExport({
                title: noteTitle,
                notebookName: selectedNotebook?.name,
                contentHtml: htmlContent
            });
        } catch (error) {
            message.error(error.message || 'PDF 导出失败');
        } finally {
            hideLoading();
        }
    };

    // 导出 2x Retina 高清长图便签
    const handleExportLongImage = async () => {
        if (!selectedNote) {
            message.warning('请选择一篇笔记');
            return;
        }

        const previewContainer = document.querySelector('.preview-only .markdown-body, .bytemd-preview .markdown-body');
        const htmlContent = previewContainer?.innerHTML || '';
        if (!htmlContent) {
            message.warning('当前预览尚未准备好，请稍后重试');
            return;
        }

        const hideLoading = message.loading('正在渲染高清长图，请稍候...', 0);
        try {
            await executeLongImageExport({
                title: noteTitle,
                notebookName: selectedNotebook?.name,
                contentHtml: htmlContent
            });
            message.success('高清长图导出成功');
        } catch (error) {
            message.error(error.message || '长图导出失败');
        } finally {
            hideLoading();
        }
    };

    // 导出独立离线 Zip 归档包
    const handleExportZip = async () => {
        if (!selectedNote) {
            message.warning('请选择一篇笔记');
            return;
        }

        const hideLoading = message.loading('正在打包生成独立离线 Zip 归档包...', 0);
        try {
            const response = await exportNoteZip(selectedNote);
            const blob = response?.data instanceof Blob
                ? response.data
                : (response instanceof Blob ? response : new Blob([response], { type: 'application/zip' }));

            const safeFilename = `${(noteTitle || '无标题文档').replace(/[\\/:*?"<>|]/g, '_').trim() || '笔记'}.zip`;
            const downloadUrl = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = downloadUrl;
            anchor.download = safeFilename;
            document.body.appendChild(anchor);
            anchor.click();
            document.body.removeChild(anchor);
            URL.revokeObjectURL(downloadUrl);
            message.success('离线归档包导出成功');
        } catch (error) {
            message.error(error.message || '归档包导出失败');
        } finally {
            hideLoading();
        }
    };

    useEffect(() => {
        if (onDirtyChange) {
            onDirtyChange(isDirty);
        }
    }, [isDirty, onDirtyChange]);

    useEffect(() => {
        if (onSaveStateChange) {
            onSaveStateChange({ saving, autoSaving });
        }
    }, [autoSaving, onSaveStateChange, saving]);

    useEffect(() => {
        let mounted = true;

        if (selectedNote) {
            // 当前笔记已处于加载就绪状态时直接跳过，防止标签脏状态同步重刷破坏正在编辑的光标与正文
            if (currentLoadedNoteIdRef.current === selectedNote) {
                loadingNoteRef.current = false;
                setLoading(false);
                return;
            }
            currentLoadedNoteIdRef.current = selectedNote;

            loadingNoteRef.current = true;
            setSaveError('');

            // 1. 本地优先 (Local-First): 优先从内存缓存或 IndexedDB 本地持久化快照秒级呈现
            const memCached = noteContentCacheRef.current.get(selectedNote);
            if (memCached) {
                const memEncrypted = Boolean(memCached.isEncrypted);
                setNoteIsEncrypted(memEncrypted);
                if (memEncrypted && !hasSessionKey()) {
                    setIsVaultLocked(true);
                    if (memCached.title) setNoteTitle(memCached.title);
                    setLoading(false);
                } else {
                    setIsVaultLocked(false);
                    contentRef.current = memCached.content || '';
                    setContent(memCached.content || '');
                    lastSavedContentRef.current = memCached.lastSavedContent !== undefined
                        ? memCached.lastSavedContent
                        : (memCached.content || '');
                    setNoteTitle(memCached.title || '');
                    setIsDirty(Boolean(memCached.isDirty));
                    if (memCached.contentVersion !== undefined && memCached.contentVersion !== null) {
                        syncManager.setLastKnownRemoteUpdatedAt(
                            selectedNote,
                            memCached.updatedAt,
                            memCached.lastSavedSnapshot,
                            memCached.contentVersion,
                            memCached.title,
                            memCached.isDirty
                                ? null
                                : computeInMemoryContentDigest(lastSavedContentRef.current)
                        );
                    }
                    setLoading(false);
                }
            } else {
                const existingTab = primaryTabsRef.current?.find(t => t.id === selectedNote);
                if (existingTab?.title) {
                    setNoteTitle(existingTab.title);
                }
                setLoading(true);

                // 异步从 IndexedDB 极速提纯 (<10ms)，若内存无缓存则用本地快照先行上屏（加密笔记需在内存中解密）
                getNoteCache(selectedNote).then(async idbCached => {
                    if (!idbCached || !mounted || currentLoadedNoteIdRef.current !== selectedNote) return;

                    if (idbCached.isEncrypted) {
                        setNoteIsEncrypted(true);
                        if (!hasSessionKey()) {
                            setIsVaultLocked(true);
                            if (idbCached.title) setNoteTitle(idbCached.title);
                            setLoading(false);
                            return;
                        }
                        setIsVaultLocked(false);
                    }

                    const dec = await decryptNoteInMemory(idbCached);
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) return;

                    const restoredContent = dec.content || '';
                    contentRef.current = restoredContent;
                    setContent(restoredContent);
                    lastSavedContentRef.current = idbCached.isDirty
                        ? (idbCached.lastSavedContent || '')
                        : restoredContent;
                    if (idbCached.title) setNoteTitle(idbCached.title);
                    if (idbCached.contentVersion !== undefined && idbCached.contentVersion !== null) {
                        syncManager.setLastKnownRemoteUpdatedAt(
                            selectedNote,
                            idbCached.remoteUpdatedAt || idbCached.updatedAt,
                            idbCached.isEncrypted ? (idbCached.encryptedData || '') : restoredContent,
                            idbCached.contentVersion,
                            idbCached.title,
                            idbCached.isDirty
                                ? null
                                : computeInMemoryContentDigest(restoredContent)
                        );
                    }
                    setLoading(false);
                    if (idbCached.isDirty) {
                        setIsDirty(true);
                    }
                }).catch(() => {});
            }

            getNoteDetail(selectedNote, { skipErrorToast: true })
                .then(async result => {
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) {
                        return;
                    }

                    const isEnc = Boolean(result?.note?.isEncrypted);
                    setNoteIsEncrypted(isEnc);

                    if (isEnc) {
                        if (!hasSessionKey()) {
                            setIsVaultLocked(true);
                            setLoading(false);
                            if (result?.note?.title) setNoteTitle(result.note.title);
                            return;
                        }
                        setIsVaultLocked(false);
                    } else {
                        setIsVaultLocked(false);
                    }

                    // SWR 安全保稿: 若用户已在当前篇产生未保存编辑（isDirty）或存在未裁决冲突，严格保护本地输入现场与基线版本
                    if (isDirtyRef.current || syncManager.getConflict(selectedNote)) {
                        return;
                    }

                    const dec = await decryptNoteInMemory(result?.note);
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) {
                        return;
                    }
                    const noteContent = dec.decryptError ? (result?.note?.content || '') : dec.content;
                    const loadedTitle = result?.note?.title || '';
                    const remoteSnapshot = isEnc ? (result?.note?.encryptedData || '') : noteContent;

                    contentRef.current = noteContent;
                    setContent(noteContent);
                    lastSavedContentRef.current = noteContent;
                    setNoteTitle(loadedTitle);
                    if (loadedTitle) {
                        updateTabTitle(selectedNote, loadedTitle);
                    }
                    setLastSavedAt(result?.note?.updatedAt ? new Date(result.note.updatedAt) : null);
                    if (result?.note?.updatedAt || result?.note?.contentVersion != null) {
                        syncManager.setLastKnownRemoteUpdatedAt(
                            selectedNote,
                            result.note.updatedAt,
                            remoteSnapshot,
                            result.note.contentVersion,
                            loadedTitle,
                            computeInMemoryContentDigest(noteContent)
                        );
                    }
                    setIsDirty(false);

                    noteContentCacheRef.current.set(selectedNote, {
                        content: noteContent,
                        lastSavedContent: noteContent,
                        lastSavedSnapshot: remoteSnapshot,
                        title: loadedTitle,
                        isEncrypted: isEnc,
                        contentVersion: result?.note?.contentVersion,
                        updatedAt: result?.note?.updatedAt,
                        isDirty: false
                    });

                    // 同步刷新本地持久化（加密笔记禁止落盘明文 content）
                    saveNoteCache({
                        id: selectedNote,
                        title: loadedTitle,
                        content: isEnc ? '' : noteContent,
                        isEncrypted: isEnc,
                        encryptedData: isEnc ? (result?.note?.encryptedData || null) : null,
                        contentVersion: result?.note?.contentVersion,
                        remoteUpdatedAt: result?.note?.updatedAt,
                        updatedAt: result?.note?.updatedAt,
                        lastSavedContent: isEnc ? '' : noteContent,
                        lastSyncedAt: new Date().toISOString(),
                        isDirty: false
                    });
                })
                .catch(err => {
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) {
                        return;
                    }
                    if (err?.status === 404) {
                        // 笔记不存在或属于历史账号遗留快照：立即清理本地缓存与失效标签，防止残留正文继续呈现
                        noteContentCacheRef.current.delete(selectedNote);
                        deleteNoteCache(selectedNote).catch(() => {});
                        currentLoadedNoteIdRef.current = null;
                        setNoteTitle('');
                        contentRef.current = '';
                        setContent('');
                        lastSavedContentRef.current = '';
                        setIsDirty(false);
                        setNoteIsEncrypted(false);
                        setIsVaultLocked(false);
                        setSaveError('');
                        setLastSavedAt(null);
                        removeDeletedTabRef.current?.(selectedNote);
                        message.warning('笔记不存在或已失效，已自动关闭标签');
                        return;
                    }
                    message.error(err?.message || '笔记加载失败');
                })
                .finally(() => {
                    loadingNoteRef.current = false;
                    setLoading(false);
                });
        } else {
            currentLoadedNoteIdRef.current = null;
            setNoteTitle('');
            loadingNoteRef.current = false;
            contentRef.current = '';
            setContent('');
            lastSavedContentRef.current = '';
            setIsDirty(false);
            setSaveError('');
            setLastSavedAt(null);
        }

        return () => {
            mounted = false;
            if (currentLoadedNoteIdRef.current === selectedNote && loadingNoteRef.current) {
                currentLoadedNoteIdRef.current = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedNote]);

    // 切回全部笔记卡片时的 SWR 静默拉取与安全保稿策略
    const prevActiveViewRef = useRef(activeView);
    useEffect(() => {
        if (prevActiveViewRef.current !== 'notes' && activeView === 'notes' && selectedNote) {
            if (!isDirty && !syncManager.getConflict(selectedNote)) {
                getNoteDetail(selectedNote, { skipErrorToast: true }).then(async result => {
                    const note = result?.note;
                    if (!note || currentLoadedNoteIdRef.current !== selectedNote || isDirtyRef.current) return;
                    if (note.isEncrypted && !hasSessionKey()) {
                        setIsVaultLocked(true);
                        return;
                    }
                    const dec = await decryptNoteInMemory(note);
                    const newContent = dec.content || '';
                    const newTitle = note.title || '';
                    if (newContent !== contentRef.current || newTitle !== noteTitle) {
                        contentRef.current = newContent;
                        setContent(newContent);
                        lastSavedContentRef.current = newContent;
                        setNoteTitle(newTitle);
                        if (newTitle) {
                            updateTabTitle(selectedNote, newTitle);
                        }
                        setLastSavedAt(note.updatedAt ? new Date(note.updatedAt) : null);
                        const snapshot = note.isEncrypted ? (note.encryptedData || '') : newContent;
                        if (note.updatedAt || note.contentVersion != null) {
                            syncManager.setLastKnownRemoteUpdatedAt(
                                selectedNote,
                                note.updatedAt,
                                snapshot,
                                note.contentVersion,
                                newTitle,
                                computeInMemoryContentDigest(newContent)
                            );
                        }
                    }
                }).catch(() => {});
            }
        }
        prevActiveViewRef.current = activeView;
    }, [activeView, isDirty, selectedNote, noteTitle, updateTabTitle]);

    const handleChange = value => {
        contentRef.current = value;
        setContent(value);
        setSaveError('');

        if (!loadingNoteRef.current) {
            const dirty = value !== lastSavedContentRef.current;
            setIsDirty(dirty);

            if (selectedNote) {
                const cached = noteContentCacheRef.current.get(selectedNote) || {};
                noteContentCacheRef.current.set(selectedNote, {
                    ...cached,
                    content: value,
                    isEncrypted: noteIsEncrypted,
                    contentVersion: cached.contentVersion ?? syncManager.getContentVersion(selectedNote),
                    isDirty: dirty
                });
            }

            if (selectedNote && dirty) {
                if (noteIsEncrypted && !hasSessionKey()) {
                    setIsVaultLocked(true);
                    message.warning('私密保险箱当前处于锁定状态，无法加密保存更改');
                    return;
                }

                const changeSeq = ++editDispatchSeqRef.current;
                const activeNoteId = selectedNote;
                const activeEncrypted = noteIsEncrypted;
                const activeTitle = noteTitle;
                const activeBaseUpdatedAt = lastSavedAt;
                const expectedVer = syncManager.getContentVersion(activeNoteId);

                // 加密笔记经统一密文构造器就地加密后再写本地缓存并调度 1.5s 防抖上云，绝不落盘明文
                prepareNoteSavePayload({
                    title: activeTitle,
                    content: value,
                    isEncrypted: activeEncrypted,
                    baseUpdatedAt: activeBaseUpdatedAt,
                    expectedVersion: expectedVer,
                    source: 'primary'
                }).then(prep => {
                    if (!prep.ok) return;
                    if (changeSeq !== editDispatchSeqRef.current || currentLoadedNoteIdRef.current !== activeNoteId) {
                        return;
                    }

                    syncManager.notifyLocalDirty(activeNoteId, prep.payload);
                    syncManager.scheduleAutoSync(activeNoteId, {
                        ...prep.payload,
                        onSyncStart: () => {
                            if (currentLoadedNoteIdRef.current === activeNoteId) {
                                setAutoSaving(true);
                            }
                        },
                        onSyncFinally: () => {
                            if (currentLoadedNoteIdRef.current === activeNoteId) {
                                setAutoSaving(false);
                            }
                        },
                        onSyncSuccess: syncRes => {
                            if (currentLoadedNoteIdRef.current !== activeNoteId) return;
                            if (syncRes?.updatedAt) {
                                setLastSavedAt(new Date(syncRes.updatedAt));
                            }
                            if (contentRef.current === value) {
                                lastSavedContentRef.current = value;
                                setIsDirty(false);
                                const prevMem = noteContentCacheRef.current.get(activeNoteId) || {};
                                noteContentCacheRef.current.set(activeNoteId, {
                                    ...prevMem,
                                    content: value,
                                    lastSavedContent: value,
                                    lastSavedSnapshot: activeEncrypted ? prep.payload.encryptedData : value,
                                    contentVersion: syncRes?.contentVersion ?? prevMem.contentVersion,
                                    updatedAt: syncRes?.updatedAt || prevMem.updatedAt,
                                    isDirty: false
                                });
                            }
                        }
                    }, 1500);
                }).catch(err => {
                    console.error('[Editor] Encrypt draft failed:', err);
                });
            }
        } else if (selectedNote) {
            const cached = noteContentCacheRef.current.get(selectedNote) || {};
            noteContentCacheRef.current.set(selectedNote, {
                ...cached,
                content: value
            });
        }
    };

    const handleSave = useCallback(async (options = {}) => {
        if (!selectedNote) {
            if (!options.silent) {
                message.warning('请先选择一个笔记');
            }
            return;
        }

        const liveContent = contentRef.current ?? content;
        if (!isDirty && liveContent === lastSavedContentRef.current && !syncManager.getConflict(selectedNote)) {
            return;
        }

        if (noteIsEncrypted && !hasSessionKey()) {
            setIsVaultLocked(true);
            if (!options.silent) {
                message.warning('私密保险箱未解锁，无法保存加密笔记');
            }
            return;
        }

        if (options.auto ? (saving || autoSaving) : saving) {
            return;
        }

        if (!options.auto) {
            // 失效尚未完成的异步防抖前驱加密任务，避免手动保存后又挂起旧版本定时器
            editDispatchSeqRef.current += 1;
        }

        if (options.auto) {
            setAutoSaving(true);
        } else {
            setSaving(true);
        }

        try {
            const prep = await prepareNoteSavePayload({
                title: noteTitle,
                content: liveContent,
                isEncrypted: noteIsEncrypted,
                baseUpdatedAt: lastSavedAt,
                expectedVersion: syncManager.getContentVersion(selectedNote),
                source: 'primary'
            });

            if (!prep.ok) {
                setSaveError('安全箱未解锁');
                return;
            }

            const syncRes = await syncManager.syncNote(selectedNote, {
                ...prep.payload,
                saveType: options.auto ? 'auto' : 'manual'
            }, options);

            if (syncRes?.conflict) {
                setIsDirty(true);
                setSaveError('存在版本冲突待裁决');
                if (!options.auto) {
                    setConflictModalNoteId(selectedNote);
                }
                return;
            }

            if (syncRes?.permanentError) {
                setSaveError('保存被拒绝');
                if (!options.silent) {
                    message.error('保存失败：服务端拒绝本次修改');
                }
                return;
            }

            const targetId = syncRes?.realId || selectedNote;
            if (syncRes?.remapped && syncRes?.realId) {
                remapTabId(selectedNote, syncRes.realId, noteTitle);
            }

            if (syncRes?.localOnly) {
                setSaveError('');
                if (!options.silent) {
                    message.info('当前离线，修改已安全存入本地待同步');
                }
                return;
            }

            if (onSave) {
                await onSave(targetId, liveContent, {
                    title: noteTitle,
                    saveType: options.auto ? 'auto' : 'manual',
                    coalesced: Boolean(syncRes?.coalesced),
                    note: syncRes?.note
                });
            }

            lastSavedContentRef.current = liveContent;
            if (syncRes?.updatedAt) {
                setLastSavedAt(new Date(syncRes.updatedAt));
            } else {
                setLastSavedAt(new Date());
            }
            const hasNewerEdits = contentRef.current !== liveContent;
            setIsDirty(hasNewerEdits);
            setSaveError('');

            noteContentCacheRef.current.set(targetId, {
                content: contentRef.current ?? liveContent,
                lastSavedContent: liveContent,
                lastSavedSnapshot: noteIsEncrypted ? prep.payload.encryptedData : liveContent,
                title: noteTitle,
                isEncrypted: noteIsEncrypted,
                contentVersion: syncRes?.contentVersion ?? syncManager.getContentVersion(targetId),
                updatedAt: syncRes?.updatedAt || new Date().toISOString(),
                isDirty: hasNewerEdits
            });

            if (!options.silent) {
                message.success('保存成功');
            }
        } catch (error) {
            setSaveError('保存失败');
            if (!options.silent) {
                message.error('保存失败，内容已安全落盘至本地');
            }
            throw error;
        } finally {
            if (options.auto) {
                setAutoSaving(false);
            } else {
                setSaving(false);
            }
        }
    }, [autoSaving, content, isDirty, lastSavedAt, noteTitle, onSave, saving, selectedNote, noteIsEncrypted, remapTabId]);
    handleSaveRef.current = handleSave;

    const handleRollbackSuccess = useCallback(rolledBackNote => {
        if (!rolledBackNote) return;
        const newContent = rolledBackNote.content || '';
        const newTitle = rolledBackNote.title || '';
        setNoteTitle(newTitle);
        setContent(newContent);
        contentRef.current = newContent;
        lastSavedContentRef.current = newContent;
        setIsDirty(false);
        setSaveError('');
        setLastSavedAt(new Date());

        const editorInstance = editorContextRef.current?.editor;
        if (editorInstance?.setValue) {
            editorInstance.setValue(newContent);
        }
    }, []);

    const handleRetrySave = () => {
        handleSave().catch(() => {});
    };

    const handleShareClick = () => {
        message.info('分享功能暂未开放');
    };

    const saveStatusText = useMemo(() => {
        if (saveError) {
            return saveError;
        }
        if (saving) {
            return '正在保存...';
        }
        if (autoSaving) {
            return '正在自动保存...';
        }
        if (isDirty) {
            return '有未保存更改';
        }
        if (uploadingImage) {
            return '图片上传中...';
        }
        return '';
    }, [autoSaving, isDirty, saveError, saving, uploadingImage]);

    const savedTimeText = useMemo(() => {
        if (!lastSavedAt) {
            return '';
        }

        return '已保存于 ' + lastSavedAt.toLocaleTimeString();
    }, [lastSavedAt]);

    const editorPlugins = useMemo(() => {
        return [
            ...basePlugins,
            createEditorContextPlugin(editorContextRef, handleSmartDroppedFiles)
        ];
    }, [handleSmartDroppedFiles]);

    const moreMenu = {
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
            {
                type: 'divider'
            },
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
            {
                type: 'divider'
            },
            {
                key: 'pdf',
                icon: <FilePdfOutlined style={{ color: '#dc2626' }} />,
                label: '导出 PDF 文档 (.pdf)'
            },
            {
                key: 'image',
                icon: <PictureOutlined style={{ color: '#0958d9' }} />,
                label: '导出高清长图 (.png)'
            },
            {
                key: 'zip',
                icon: <FileZipOutlined style={{ color: '#d97706' }} />,
                label: '导出离线归档包 (.zip)'
            },
            {
                key: 'markdown',
                icon: <DownloadOutlined />,
                label: '导出 Markdown (.md)'
            },
            {
                key: 'html',
                icon: <ExportOutlined />,
                label: '导出 HTML (.html)'
            },
            {
                type: 'divider'
            },
            {
                key: 'share',
                icon: <ShareAltOutlined />,
                label: '分享当前笔记'
            }
        ],
        onClick: ({ key }) => {
            if (key === 'insert_image') {
                handleInsertImageClick();
            } else if (key === 'toggle_ghost') {
                setGhostLinkEnabled(prev => !prev);
            } else if (key === 'toggle_format_toolbar') {
                setShowFormatToolbar(prev => !prev);
            } else if (key === 'copy_source') {
                handleCopyAll('source');
            } else if (key === 'copy_preview') {
                handleCopyAll('preview');
            } else if (key === 'pdf') {
                handleExportPdf();
            } else if (key === 'image') {
                handleExportLongImage();
            } else if (key === 'zip') {
                handleExportZip();
            } else if (key === 'markdown') {
                handleExportMarkdown();
            } else if (key === 'html') {
                handleExportHtml();
            } else if (key === 'share') {
                handleShareClick();
            }
        }
    };

    // 一键复制文档内容（支持 Markdown 源码与预览富文本）
    const handleCopyAll = useCallback(async (type = 'source') => {
        if (!content) {
            message.warning('笔记内容为空');
            return;
        }

        if (type === 'source') {
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(content);
                } else {
                    const textarea = document.createElement('textarea');
                    textarea.value = content;
                    document.body.appendChild(textarea);
                    textarea.select();
                    document.execCommand('copy');
                    document.body.removeChild(textarea);
                }
                message.success('已复制 Markdown 源码');
            } catch {
                message.error('复制失败，请重试');
            }
            return;
        }

        try {
            const previewEl = document.querySelector('.bytemd-preview .markdown-body, .preview-only .markdown-body');
            if (!previewEl) {
                await navigator.clipboard.writeText(content);
                message.success('已复制 Markdown 源码');
                return;
            }

            const html = previewEl.innerHTML;
            const plainText = previewEl.innerText;

            if (navigator.clipboard && window.ClipboardItem) {
                const blobHtml = new Blob([html], { type: 'text/html' });
                const blobText = new Blob([plainText], { type: 'text/plain' });
                await navigator.clipboard.write([
                    new ClipboardItem({
                        'text/html': blobHtml,
                        'text/plain': blobText
                    })
                ]);
            } else if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(plainText);
            } else {
                const textarea = document.createElement('textarea');
                textarea.value = plainText;
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand('copy');
                document.body.removeChild(textarea);
            }
            message.success('已复制预览排版内容 (富文本)');
        } catch {
            try {
                await navigator.clipboard.writeText(content);
                message.success('已复制 Markdown 源码');
            } catch {
                message.error('复制失败');
            }
        }
    }, [content]);

    const handleInsertAIContent = useCallback(insertedText => {
        const editorInstance = editorContextRef.current?.editor;
        if (editorInstance?.getValue && editorInstance?.replaceRange && editorInstance?.lineCount) {
            const lineCount = editorInstance.lineCount();
            const lastLineLength = editorInstance.getLine(lineCount - 1)?.length || 0;
            const endPos = { line: lineCount - 1, ch: lastLineLength };
            editorInstance.replaceRange(insertedText, endPos);
            syncContentFromEditor(editorInstance);
            editorInstance.focus();
            return;
        }

        const separator = contentRef.current && !contentRef.current.endsWith('\n') ? '\n\n' : '';
        syncContentState(`${contentRef.current}${separator}${insertedText.trimStart()}`);
    }, [syncContentFromEditor, syncContentState]);

    const aiMenu = {
        items: [
            {
                key: 'full_summary',
                icon: <FileTextOutlined />,
                label: '全文核心摘要提炼'
            },
            {
                key: 'extract_todos',
                icon: <CheckOutlined />,
                label: '提取行动清单与待办'
            },
            {
                key: 'mindmap_outline',
                icon: <CompassOutlined />,
                label: '生成思维导图大纲 (Mermaid)'
            },
            {
                key: 'continue',
                icon: <EditOutlined />,
                label: '承接全文智能续写'
            },
            {
                type: 'divider'
            },
            {
                key: 'custom',
                icon: <MessageOutlined />,
                label: '针对全篇笔记对话提问...'
            }
        ],
        onClick: ({ key }) => {
            if (!content || !content.trim()) {
                message.warning('笔记内容为空，无法进行 AI 分析');
                return;
            }
            setAiModalAction(key);
            setAiModalVisible(true);
        }
    };

    // 三段式精简商业顶栏：左视图控制、中同步与安全态、右 AI 创作与核心动作
    const renderToolbar = () => (
        <div className="editor-toolbar">
            <div className="editor-left-actions">
                <ModeSegmented value={mode} onChange={setMode} />
                <Divider type="vertical" style={{ height: 16, margin: '0 4px' }} />
                <Tooltip title={splitActive ? '关闭双栏分屏' : '开启双栏分屏联动写作 (Shift/Alt+点击双链在副屏参考)'}>
                    <Button
                        className={`toolbar-tool-btn split-toggle-btn ${splitActive ? 'is-active' : ''}`}
                        type={splitActive ? 'primary' : 'text'}
                        icon={<SplitCellsOutlined />}
                        onClick={() => setSplitActive(prev => !prev)}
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
                <SyncStatusPill onOpenConflict={noteId => setConflictModalNoteId(noteId)} />
                {sessionUnlocked && (
                    <Tooltip title="安全箱已解锁 (点击锁定会话)">
                        <Button
                            type="text"
                            size="small"
                            className="vault-lock-btn"
                            icon={<UnlockOutlined style={{ color: '#D97706' }} />}
                            onClick={() => {
                                clearSessionKey();
                                setIsVaultLocked(true);
                                message.info('安全箱已锁定，私密笔记已脱敏');
                            }}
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
                    onClick={() => handleSave()}
                    loading={saving}
                    disabled={!selectedNote || !isDirty || loading || uploadingImage}
                >
                    保存
                </Button>
                <Popover
                    open={typographyOpen}
                    onOpenChange={setTypographyOpen}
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
                                    onChange={e => handleTypographyChange('fontFamily', e.target.value)}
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
                                    onChange={e => handleTypographyChange('fontSize', e.target.value)}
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
                        onClick={() => setHistoryModalVisible(true)}
                    />
                </Tooltip>
                <Tooltip title={companionOpen ? '收起右侧多维伴侣栏' : '展开多维伴侣栏 (RAG / 反链 / 大纲 / 图谱)'}>
                    <Button
                        className={`toolbar-tool-btn companion-toggle-btn ${companionOpen ? 'is-active' : ''}`}
                        type={companionOpen ? 'primary' : 'text'}
                        icon={<LayoutOutlined />}
                        onClick={() => setCompanionOpen(prev => !prev)}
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

    // 保存状态指示（嵌入 ByteMD 状态栏或预览底栏）
    const renderSaveStatus = () => (
        <div className="bytemd-save-status-wrap">
            {saveStatusText ? (
                <div className={saveError ? 'sync-info sync-error' : 'sync-info'}>
                    {saveError ? (
                        <CloseCircleOutlined style={{ color: '#ff4d4f', marginRight: 4 }} />
                    ) : (
                        <SyncOutlined spin style={{ color: '#1890ff', marginRight: 4 }} />
                    )}
                    <span>{saveStatusText}</span>
                    {saveError && selectedNote && (
                        <Button
                            type="link"
                            size="small"
                            onClick={handleRetrySave}
                            disabled={saving || autoSaving || uploadingImage}
                            style={{ padding: '0 4px', height: 'auto', fontSize: 12 }}
                        >
                            重试
                        </Button>
                    )}
                </div>
            ) : (
                <div className="sync-info sync-idle">
                    <CheckCircleOutlined style={{ color: '#52c41a', marginRight: 4 }} />
                    <span>{savedTimeText || '已同步到云端'}</span>
                </div>
            )}
        </div>
    );

    useEffect(() => {
        const handleBeforeUnload = event => {
            if (!isDirty) {
                return;
            }

            event.preventDefault();
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', handleBeforeUnload);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [isDirty]);

    const companionIsOverlay = splitActive || isNarrowViewport;

    if ((!selectedNote && !loading) || primaryTabs.length === 0) {
        return (
            <div className={`note-editor ${zenMode ? 'is-zen-mode' : ''}`}>
                {renderToolbar()}
                <div className="editor-empty-body">
                    <div className="empty-state">
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="请选择或创建一个笔记开始写作"
                        >
                            <Button type="primary" onClick={onCreateNote}>新建笔记</Button>
                        </Empty>
                    </div>
                    <RightCompanionPanel
                        open={companionOpen}
                        activeTab={companionTab}
                        onTabChange={setCompanionTab}
                        onClose={() => setCompanionOpen(false)}
                        isOverlay={isNarrowViewport}
                        noteId={selectedNote}
                        noteTitle={noteTitle}
                        notebookId={selectedNotebook?._id || selectedNotebook?.id || (typeof selectedNotebook === 'string' ? selectedNotebook : null)}
                        notebookName={selectedNotebook?.name || ''}
                        content={content}
                        editorContextRef={editorContextRef}
                        onNavigateNote={noteId => {
                            if (openTab) {
                                openTab(noteId);
                            } else if (onSelectNote) {
                                onSelectNote(noteId);
                            }
                        }}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className={`note-editor ${zenMode ? 'is-zen-mode' : ''} ${zenMode ? `is-zen-${mode}` : ''}`}>
            {zenMode && (
                <div className="zen-top-actions">
                    <div className="zen-mode-switch-pill" role="group" aria-label="视图模式切换">
                        <button
                            type="button"
                            className={`zen-switch-btn ${mode === 'preview' ? 'is-active' : ''}`}
                            onClick={() => setMode('preview')}
                            title="阅读模式 (只看排版与图文)"
                        >
                            <EyeOutlined className="btn-icon" />
                            <span>阅读</span>
                        </button>
                        <button
                            type="button"
                            className={`zen-switch-btn ${mode === 'edit' ? 'is-active' : ''}`}
                            onClick={() => setMode('edit')}
                            title="写作模式 (专注纯源码编辑)"
                        >
                            <EditOutlined className="btn-icon" />
                            <span>写作</span>
                        </button>
                        <button
                            type="button"
                            className={`zen-switch-btn ${mode === 'split' ? 'is-active' : ''}`}
                            onClick={() => setMode('split')}
                            title="分屏模式 (左编辑右预览)"
                        >
                            <ColumnWidthOutlined className="btn-icon" />
                            <span>分屏</span>
                        </button>
                    </div>

                    <div
                        className="zen-exit-pill"
                        onClick={() => onToggleZenMode?.(false)}
                        title="退出沉浸专注 (Esc)"
                    >
                        <FullscreenExitOutlined className="btn-icon" />
                        <span>退出专注</span>
                        <kbd className="zen-shortcut-key">Esc</kbd>
                    </div>
                </div>
            )}
            <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                multiple
                hidden
                onChange={handleInsertImageChange}
            />

            <div
                className={`editor-content ${splitActive ? 'is-split-active' : ''} ${isDraggingSplitter ? 'is-resizing' : ''}`}
                ref={editorContainerRef}
            >
                <div className="split-workspace-wrapper" ref={splitWrapperRef}>
                    <div
                        className="split-pane primary-split-pane"
                        style={{ width: splitActive ? `${splitPaneRatio}%` : '100%' }}
                    >
                        {!zenMode && (
                            <NoteTabBar
                                tabs={primaryTabs}
                                activeTabId={primaryActiveId || selectedNote}
                                pane="primary"
                                isSplitViewOpen={splitActive}
                                onToggleSplitView={() => setSplitActive(prev => !prev)}
                                onSelectTab={id => {
                                    setActivePane('primary');
                                    openTab(id, { pane: 'primary' });
                                }}
                                onCloseTab={id => handleTabCloseRequest(id, 'primary')}
                                onCloseOtherTabs={id => closeOtherTabs(id, 'primary')}
                                onCloseTabsToRight={id => closeTabsToRight(id, 'primary')}
                                onTogglePinTab={id => togglePinTab(id, 'primary')}
                                onMakeTabPermanent={id => makeTabPermanent(id, 'primary')}
                                onOpenInOppositePane={id => openInOppositePane(id, 'primary')}
                                onReorderTabs={(src, tgt) => reorderTabs(src, tgt, 'primary')}
                                onCrossPaneDrop={moveTabCrossPane}
                                onCreateTab={onCreateNote}
                            />
                        )}
                        {zenMode ? (
                            <div className="zen-top-reveal-group">
                                <div className="zen-hover-trigger" />
                                <div className="zen-toolbar-container">
                                    {renderToolbar()}
                                </div>
                            </div>
                        ) : (
                            renderToolbar()
                        )}
                        {activeNoteConflict && (
                            <Alert
                                type="warning"
                                showIcon
                                icon={<ExclamationCircleOutlined />}
                                className="editor-conflict-banner"
                                message={
                                    <span>
                                        版本冲突待裁决：云端存在更新版本 (v{activeNoteConflict.serverNote?.contentVersion ?? '-'})，本地草稿已安全保留且暂不覆盖云端。
                                    </span>
                                }
                                action={
                                    <Button
                                        size="small"
                                        type="primary"
                                        onClick={() => setConflictModalNoteId(selectedNote)}
                                    >
                                        对比裁决
                                    </Button>
                                }
                            />
                        )}
                        <div
                            className="primary-editor-scroll-area"
                            onDragEnter={handleEditorDragEnter}
                            onDragOver={handleEditorDragOver}
                            onDragLeave={handleEditorDragLeave}
                            onDrop={handleEditorDrop}
                            onContextMenu={handleEditorContextMenu}
                        >
                            <DropzoneOverlay visible={isEditorDragOver} />
                            {isVaultLocked && selectedNote ? (
                                <VaultUnlockCard
                                    onUnlockSuccess={async (derivedKey) => {
                                        setIsVaultLocked(false);
                                        setSessionUnlocked(true);
                                        try {
                                            const res = await getNoteDetail(selectedNote);
                                            if (res?.note?.encryptedData) {
                                                const dec = await decryptNote(res.note.encryptedData, derivedKey);
                                                contentRef.current = dec;
                                                setContent(dec);
                                                lastSavedContentRef.current = dec;
                                                syncManager.setLastKnownRemoteUpdatedAt(
                                                    selectedNote,
                                                    res.note.updatedAt,
                                                    res.note.encryptedData,
                                                    res.note.contentVersion,
                                                    res.note.title,
                                                    computeInMemoryContentDigest(dec)
                                                );
                                            }
                                        } catch {}
                                    }}
                                />
                            ) : (
                            <Spin spinning={loading} tip="加载中...">
                                <div
                                    className={`editor-container editor-container-${mode} font-family-${fontFamily} font-size-${fontSize} ${showFormatToolbar ? 'has-format-toolbar' : 'hide-format-toolbar'}`}
                                    onClick={handlePreviewContainerClick}
                                >
                                    {mode === 'preview' ? (
                                        <div className="preview-only-wrapper">
                                            <div className="preview-only">
                                                <Viewer value={content} plugins={basePlugins} />
                                                {!companionOpen && (
                                                    <BacklinksPanel
                                                        noteId={selectedNote}
                                                        noteTitle={noteTitle}
                                                        content={content}
                                                        onNavigateNote={onSelectNote}
                                                        onOpenLocalGraph={() => openCompanionTab('graph')}
                                                        onInsertText={insertTextAtCursor}
                                                        onWeaveBacklink={item => weaveBacklinksToDocument([item])}
                                                        onWeaveAllBacklinks={items => weaveBacklinksToDocument(items)}
                                                        onOpenSplitNote={targetNoteId => {
                                                            if (secondaryPinned) {
                                                                message.info('副屏已锁定当前参考笔记，请先点击副屏右上角固定按钮解锁后再切换');
                                                                return;
                                                            }
                                                            setSecondaryNoteId(targetNoteId);
                                                            setSplitActive(true);
                                                        }}
                                                        isPinned={false}
                                                        onTogglePin={() => openCompanionTab('backlinks')}
                                                    />
                                                )}
                                            </div>
                                            <div className="bytemd-status preview-status-bar">
                                                <EditorStatusMetrics
                                                    effectiveWords={contentAnalytics.effectiveWords}
                                                    readingTimeMinutes={contentAnalytics.readingTimeMinutes}
                                                    lines={contentAnalytics.lines}
                                                />
                                                <div className="bytemd-status-right">
                                                    {renderSaveStatus()}
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <Editor
                                            value={content}
                                            plugins={editorPlugins}
                                            onChange={handleChange}
                                            mode="split"
                                            locale={locale}
                                        />
                                    )}
                                </div>
                            </Spin>
                            )}
                        </div>
                        <EditorContextMenu
                            open={editorContextMenu.open}
                            x={editorContextMenu.x}
                            y={editorContextMenu.y}
                            onClose={handleCloseEditorContextMenu}
                            selectedText={editorContextMenu.selectedText}
                            targetImg={editorContextMenu.targetImg}
                            onCut={handleEditorCut}
                            onCopy={handleEditorCopy}
                            onPaste={handleEditorPaste}
                            onUndo={handleEditorUndo}
                            onRedo={handleEditorRedo}
                            onSelectAll={handleEditorSelectAll}
                            onFormat={handleEditorFormat}
                            onInsertTimestamp={handleEditorInsertTimestamp}
                            onInsertDivider={handleEditorInsertDivider}
                            onAIAction={handleEditorAIAction}
                            onCopyImageUrl={handleEditorCopyImageUrl}
                            onPreviewImage={handleEditorPreviewImage}
                        />
                    </div>

                    {splitActive && (
                        <>
                            <div
                                className={`split-resizer ${isDraggingSplitter ? 'is-active' : ''}`}
                                onMouseDown={handleSplitterMouseDown}
                                onDoubleClick={handleSplitterDoubleClick}
                                title="拖拽调整分屏宽度，双击复位至 50:50"
                            >
                                <div className="split-resizer-line" />
                                <div className="split-resizer-handle">
                                    <span className="dot" />
                                    <span className="dot" />
                                    <span className="dot" />
                                </div>
                            </div>

                            <div
                                className="split-pane secondary-split-pane"
                                style={{ width: `${100 - splitPaneRatio}%` }}
                            >
                                <SecondaryNotePane
                                    ref={secondaryPaneRef}
                                    noteId={secondaryNoteId}
                                    tabs={secondaryTabs}
                                    activeTabId={secondaryActiveId}
                                    onSelectTab={id => {
                                        setActivePane('secondary');
                                        openTab(id, { pane: 'secondary' });
                                    }}
                                    onCloseTab={id => handleTabCloseRequest(id, 'secondary')}
                                    onCloseOtherTabs={id => closeOtherTabs(id, 'secondary')}
                                    onCloseTabsToRight={id => closeTabsToRight(id, 'secondary')}
                                    onTogglePin={id => togglePinTab(id || secondaryActiveId, 'secondary')}
                                    onMakeTabPermanent={id => makeTabPermanent(id, 'secondary')}
                                    onOpenInOppositePane={id => openInOppositePane(id, 'secondary')}
                                    onReorderTabs={(src, tgt) => reorderTabs(src, tgt, 'secondary')}
                                    onCrossPaneDrop={moveTabCrossPane}
                                    onCreateTab={() => {
                                        createNote({
                                            title: '副屏参考笔记',
                                            content: '',
                                            notebookId: selectedNotebook || undefined,
                                            type: 'note'
                                        }).then(res => {
                                            const newId = res?.note?._id || res?.data?.note?._id || res?._id;
                                            if (newId) openTab(newId, { pane: 'secondary', forcePermanent: true });
                                        }).catch(() => {
                                            message.error('创建副屏笔记失败');
                                        });
                                    }}
                                    isPinned={secondaryPinned}
                                    onSwap={handleSwapPanes}
                                    onClose={handleCloseSecondaryPane}
                                    onSelectNote={setSecondaryNoteId}
                                    onNavigateMainNote={onSelectNote}
                                    selectedNotebook={selectedNotebook}
                                    onDirtyChange={(tabId, dirty) => setTabDirty(tabId, dirty, 'secondary')}
                                    onOpenConflict={id => setConflictModalNoteId(id)}
                                />
                            </div>
                        </>
                    )}
                </div>

                {!zenMode && (
                    <RightCompanionPanel
                        open={companionOpen}
                        activeTab={companionTab}
                        onTabChange={setCompanionTab}
                        onClose={() => setCompanionOpen(false)}
                        isOverlay={companionIsOverlay}
                        noteId={selectedNote}
                        noteTitle={noteTitle}
                        notebookId={selectedNotebook?._id || selectedNotebook?.id || (typeof selectedNotebook === 'string' ? selectedNotebook : null)}
                        notebookName={selectedNotebook?.name || ''}
                        content={content}
                        editorContextRef={editorContextRef}
                        onNavigateNote={targetId => {
                            if (openTab) {
                                openTab(targetId);
                            } else if (onSelectNote) {
                                onSelectNote(targetId);
                            }
                        }}
                        onInsertText={insertTextAtCursor}
                        onWeaveBacklink={item => weaveBacklinksToDocument([item])}
                        onWeaveAllBacklinks={items => weaveBacklinksToDocument(items)}
                        onOpenSplitNote={targetNoteId => {
                            if (secondaryPinned) {
                                message.info('副屏已锁定当前参考笔记，请先点击副屏右上角固定按钮解锁后再切换');
                                return;
                            }
                            setSecondaryNoteId(targetNoteId);
                            setSplitActive(true);
                        }}
                    />
                )}

                <SelectionCopyBubble
                    containerRef={editorContainerRef}
                    editorContextRef={editorContextRef}
                />
                <LinkSuggestPopup
                    containerRef={editorContainerRef}
                    editorContextRef={editorContextRef}
                />
                <SlashCommandPopup
                    containerRef={editorContainerRef}
                    editorContextRef={editorContextRef}
                    noteTitle={noteTitle}
                />
                <GhostLink
                    containerRef={editorContainerRef}
                    editorContextRef={editorContextRef}
                    noteTitle={noteTitle}
                    noteId={selectedNote}
                    enabled={ghostLinkEnabled}
                />
            </div>

            {readingTimeAnchorEl && createPortal(
                <ReadingTimeStat minutes={contentAnalytics.readingTimeMinutes} />,
                readingTimeAnchorEl
            )}
            {statusAnchorEl && createPortal(renderSaveStatus(), statusAnchorEl)}
            {backlinksAnchorEl && !companionOpen && createPortal(
                <BacklinksPanel
                    noteId={selectedNote}
                    noteTitle={noteTitle}
                    content={content}
                    onNavigateNote={onSelectNote}
                    onOpenLocalGraph={() => openCompanionTab('graph')}
                    onInsertText={insertTextAtCursor}
                    onWeaveBacklink={item => weaveBacklinksToDocument([item])}
                    onWeaveAllBacklinks={items => weaveBacklinksToDocument(items)}
                    onOpenSplitNote={targetNoteId => {
                        if (secondaryPinned) {
                            message.info('副屏已锁定当前参考笔记，请先点击副屏右上角固定按钮解锁后再切换');
                            return;
                        }
                        setSecondaryNoteId(targetNoteId);
                        setSplitActive(true);
                    }}
                    isPinned={false}
                    onTogglePin={() => openCompanionTab('backlinks')}
                />,
                backlinksAnchorEl
            )}

            <VersionHistoryModal
                visible={historyModalVisible}
                onClose={() => setHistoryModalVisible(false)}
                noteId={selectedNote}
                currentNoteTitle={noteTitle}
                currentContent={content}
                onRollbackSuccess={handleRollbackSuccess}
            />

            <AIFullNoteModal
                open={aiModalVisible}
                onClose={() => setAiModalVisible(false)}
                action={aiModalAction}
                noteTitle={noteTitle}
                noteContent={content}
                onInsertContent={handleInsertAIContent}
            />

            <div style={{ display: 'none' }}>
                <Image.PreviewGroup
                    preview={{
                        visible: imagePreview.visible,
                        onVisibleChange: visible => {
                            setImagePreview(prev => ({ ...prev, visible }));
                        },
                        current: imagePreview.current,
                        onChange: current => {
                            setImagePreview(prev => ({ ...prev, current }));
                        },
                        rootClassName: `cloud-note-image-preview ${imagePreview.images[imagePreview.current]?.isTall ? 'is-tall-image' : ''}`,
                        minScale: 1,
                        maxScale: 5,
                        scaleStep: 0.5,
                        movable: !Boolean(imagePreview.images[imagePreview.current]?.isTall),
                        imageRender: (originalNode, info) => {
                            const scale = info?.transform?.scale || 1;
                            const activeIndex = typeof info?.current === 'number' ? info.current : imagePreview.current;
                            const currentImg = imagePreview.images[activeIndex];
                            const isTall = Boolean(currentImg?.isTall);
                            let nodeStyle = originalNode.props.style || {};

                            if (isTall) {
                                const currentTransform = nodeStyle.transform || '';
                                // 严格锁定长图 X 轴为 0px，保证水平居中，纵向位移全权交由滚动容器处理，彻底解决左右跑偏与图片消失
                                const cleanTransform = currentTransform.replace(/translate3d\([^)]+\)/, 'translate3d(0px, 0px, 0px)');
                                nodeStyle = {
                                    ...nodeStyle,
                                    transform: cleanTransform,
                                    transformOrigin: 'top center'
                                };
                            }

                            return React.cloneElement(originalNode, {
                                className: `${originalNode.props.className || ''} ${scale > 1 ? 'is-zoomed' : ''}`.trim(),
                                style: {
                                    ...nodeStyle,
                                    cursor: isTall ? 'grab' : scale > 1 ? 'grab' : originalNode.props.style?.cursor
                                },
                                draggable: false,
                                onWheel: e => {
                                    // 当处于长图/需滚动大图预览且未放大（scale <= 1）时，拦截默认缩放，直接驱动外层平滑纵向滚动
                                    if (isTall && scale <= 1 && !e.ctrlKey) {
                                        e.stopPropagation();
                                        const wrap = document.querySelector('.cloud-note-image-preview.is-tall-image .ant-image-preview-wrap');
                                        if (wrap) {
                                            wrap.scrollBy({ top: e.deltaY, behavior: 'auto' });
                                        }
                                    }
                                }
                            });
                        },
                        toolbarRender: (originalNode, info) => {
                            const scale = info?.transform?.scale || 1;
                            const isTall = Boolean(imagePreview.images[imagePreview.current]?.isTall);
                            return (
                                <Space size={12} className="cloud-note-preview-custom-toolbar">
                                    {originalNode}
                                    <Tooltip title={scale > 1 ? '复位至自适应最佳尺寸' : '当前已是自适应最佳尺寸'}>
                                        <OneToOneOutlined
                                            className={`cloud-note-preview-toolbar-btn ${scale <= 1 ? 'is-disabled' : ''}`}
                                            onClick={() => {
                                                if (scale > 1) {
                                                    info?.actions?.onReset?.();
                                                    if (isTall) {
                                                        const wrap = document.querySelector('.cloud-note-image-preview.is-tall-image .ant-image-preview-wrap');
                                                        if (wrap) wrap.scrollTo({ top: 0, behavior: 'smooth' });
                                                    }
                                                }
                                            }}
                                            style={scale <= 1 ? { opacity: 0.45, cursor: 'not-allowed' } : {}}
                                        />
                                    </Tooltip>
                                    <Tooltip title="在新标签页查看原图">
                                        <ExportOutlined
                                            className="cloud-note-preview-toolbar-btn"
                                            onClick={() => {
                                                const activeImg = imagePreview.images[imagePreview.current]?.src;
                                                if (activeImg) {
                                                    window.open(activeImg, '_blank');
                                                }
                                            }}
                                        />
                                    </Tooltip>
                                </Space>
                            );
                        }
                    }}
                >
                    {imagePreview.images.map((item, index) => (
                        <Image key={`${item.src}-${index}`} src={item.src} alt={item.alt} />
                    ))}
                </Image.PreviewGroup>
            </div>

            <WikiLinkHoverCard
                onSelectNote={onSelectNote}
                onCreateNote={handleCreateWikiLinkNote}
                onOpenSplitNote={targetNoteId => {
                    if (secondaryPinned) {
                        message.info('副屏已锁定当前参考笔记，请先点击副屏右上角固定按钮解锁后再切换');
                        return;
                    }
                    setSecondaryNoteId(targetNoteId);
                    setSplitActive(true);
                }}
            />

            <ConflictResolveModal
                open={Boolean(conflictModalNoteId)}
                noteId={conflictModalNoteId}
                onClose={() => setConflictModalNoteId(null)}
            />
        </div>
    );
};

export default NoteEditor;

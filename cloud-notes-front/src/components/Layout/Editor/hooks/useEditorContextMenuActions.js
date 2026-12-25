import { useCallback, useState } from 'react';
import { message } from 'antd';
import dayjs from 'dayjs';
import { copyTextToClipboard } from '@/utils/formatters';

/**
 * 编辑器右键上下文菜单状态与剪切/复制/格式包裹/图片预览动作
 */
export function useEditorContextMenuActions({
    selectedNote,
    editorContextRef,
    syncContentFromEditor,
    insertTextAtCursor,
    setAiModalAction,
    setAiModalVisible,
    setImagePreview
}) {
    const [editorContextMenu, setEditorContextMenu] = useState({
        open: false,
        x: 0,
        y: 0,
        selectedText: '',
        targetImg: null
    });

    const handleEditorContextMenu = useCallback(e => {
        // 放行安全箱解锁卡片、反向链接面板与冲突横幅上的原生右键行为，不误劫持非正文区域
        if (e.target?.closest?.('.vault-unlock-card, .backlinks-panel, .editor-conflict-banner')) {
            return;
        }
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
    }, [editorContextRef]);

    const handleCloseEditorContextMenu = useCallback(() => {
        setEditorContextMenu(prev => ({ ...prev, open: false, targetImg: null }));
    }, []);

    const handleEditorCut = useCallback(() => {
        const cm = editorContextRef.current?.editor;
        if (cm && cm.getSelection()) {
            const text = cm.getSelection();
            copyTextToClipboard(text).catch(() => {});
            cm.replaceSelection('');
            syncContentFromEditor(cm);
            message.success('已剪切');
        }
    }, [editorContextRef, syncContentFromEditor]);

    const handleEditorCopy = useCallback(() => {
        const cm = editorContextRef.current?.editor;
        const text = cm?.getSelection?.() || window.getSelection()?.toString() || '';
        if (text) {
            copyTextToClipboard(text).catch(() => {});
            message.success('已复制');
        }
    }, [editorContextRef]);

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
    }, [editorContextRef]);

    const handleEditorRedo = useCallback(() => {
        editorContextRef.current?.editor?.redo?.();
    }, [editorContextRef]);

    const handleEditorSelectAll = useCallback(() => {
        editorContextRef.current?.editor?.execCommand?.('selectAll');
    }, [editorContextRef]);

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
    }, [editorContextRef, syncContentFromEditor]);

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
    }, [selectedNote, setAiModalAction, setAiModalVisible]);

    const handleEditorCopyImageUrl = useCallback(() => {
        if (editorContextMenu.targetImg?.src) {
            copyTextToClipboard(editorContextMenu.targetImg.src).catch(() => {});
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
    }, [editorContextMenu.targetImg, setImagePreview]);

    return {
        editorContextMenu,
        handleEditorContextMenu,
        handleCloseEditorContextMenu,
        handleEditorCut,
        handleEditorCopy,
        handleEditorPaste,
        handleEditorUndo,
        handleEditorRedo,
        handleEditorSelectAll,
        handleEditorFormat,
        handleEditorInsertTimestamp,
        handleEditorInsertDivider,
        handleEditorAIAction,
        handleEditorCopyImageUrl,
        handleEditorPreviewImage
    };
}

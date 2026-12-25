import { useCallback, useEffect } from 'react';
import { Modal, message } from 'antd';
import { createNote, suggestNoteLinks } from '@/api/notes';
import { computeBacklinkWeavePlan } from '../utils/editorContentUtils';

const resolveNotebookId = selectedNotebook =>
    selectedNotebook?._id || selectedNotebook?.id || (typeof selectedNotebook === 'string' ? selectedNotebook : undefined);

/**
 * 双向链接主/副屏跳转、缺失双链快捷创建、反向回织与 AI 正文追加 Hook
 */
export function useWikiLinkNavigation({
    selectedNotebook,
    onSelectNote,
    secondaryPinned,
    setSecondaryNoteId,
    setSplitActive,
    editorContextRef,
    contentRef,
    syncContentFromEditor,
    syncContentState
}) {
    const notebookId = resolveNotebookId(selectedNotebook);

    const handleCreateWikiLinkNote = useCallback(
        async targetTitle => {
            try {
                const newNoteRes = await createNote({
                    title: targetTitle,
                    content: '',
                    notebookId,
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
        [notebookId, onSelectNote]
    );

    const handleOpenSplitNote = useCallback(targetNoteId => {
        if (secondaryPinned) {
            message.info('副屏已锁定当前参考笔记，请先点击副屏右上角固定按钮解锁后再切换');
            return;
        }
        setSecondaryNoteId(targetNoteId);
        setSplitActive(true);
    }, [secondaryPinned, setSecondaryNoteId, setSplitActive]);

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
                        onOk: () => handleCreateWikiLinkNote(targetTitle)
                    });
                }
            } catch {
                message.error('检索关联笔记失败');
            }
        };

        window.addEventListener('open-wiki-link', handleOpenWikiLink);
        return () => window.removeEventListener('open-wiki-link', handleOpenWikiLink);
    }, [handleCreateWikiLinkNote, onSelectNote]);

    useEffect(() => {
        const handleOpenWikiLinkSplit = async e => {
            const { noteId: targetId, title: targetTitle } = e.detail || {};
            if (!targetId && !targetTitle) return;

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
                                        notebookId,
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
    }, [notebookId, secondaryPinned, setSecondaryNoteId, setSplitActive]);

    const weaveBacklinksToDocument = useCallback(items => {
        if (!Array.isArray(items) || items.length === 0) return;

        const editorInstance = editorContextRef.current?.editor;
        const currentDoc = editorInstance?.getValue ? editorInstance.getValue() : contentRef.current || '';
        const plan = computeBacklinkWeavePlan(currentDoc, items);

        if (plan.unweavedItems.length === 0) {
            message.info('所选笔记的反向双链已全部存在于当前正文中');
            return;
        }

        if (editorInstance?.posFromIndex && editorInstance?.replaceRange) {
            const insertPos = editorInstance.posFromIndex(plan.insertIndex);
            editorInstance.replaceRange(plan.textToInsert, insertPos);
            syncContentFromEditor(editorInstance);
            editorInstance.focus();
        } else {
            syncContentState(plan.nextContent);
        }

        message.success(
            plan.unweavedItems.length === 1
                ? `已成功回织《${plan.unweavedItems[0].title}》`
                : `已批量回织 ${plan.unweavedItems.length} 篇反向链接`
        );
    }, [contentRef, editorContextRef, syncContentFromEditor, syncContentState]);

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
    }, [contentRef, editorContextRef, syncContentFromEditor, syncContentState]);

    return {
        handleCreateWikiLinkNote,
        handleOpenSplitNote,
        weaveBacklinksToDocument,
        handleInsertAIContent
    };
}

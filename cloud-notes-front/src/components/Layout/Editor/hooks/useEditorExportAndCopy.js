import { useCallback } from 'react';
import { message } from 'antd';
import { exportNoteZip } from '@/api/notes';
import { executePrintPdfExport } from '@/utils/export/printPdfExport';
import { executeLongImageExport } from '@/utils/export/longImageExport';
import { copyTextToClipboard, sanitizeDownloadFileName } from '@/utils/formatters';
import {
    createExportHtmlDocument,
    createHtmlFileName,
    createMarkdownFileName
} from '../utils/editorContentUtils';

const triggerBlobDownload = (blob, filename) => {
    const downloadUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = downloadUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(downloadUrl);
};

/**
 * 编辑器多格式导出（Markdown / HTML / PDF / 高清长图 / 离线 Zip）与一键复制 Hook
 */
export function useEditorExportAndCopy({ selectedNote, noteTitle, notebookName, content }) {
    const getPreviewHtml = () => {
        const previewContainer = document.querySelector('.preview-only .markdown-body, .bytemd-preview .markdown-body');
        return previewContainer?.innerHTML || '';
    };

    const handleExportMarkdown = useCallback(async () => {
        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return;
        }
        const suggestedName = createMarkdownFileName(noteTitle);
        try {
            if (window.electronAPI?.saveMarkdownFile) {
                const result = await window.electronAPI.saveMarkdownFile({ content, suggestedName });
                if (!result?.canceled) {
                    message.success('Markdown 导出成功');
                }
                return;
            }
            triggerBlobDownload(new Blob([content], { type: 'text/markdown;charset=utf-8' }), suggestedName);
            message.success('Markdown 导出成功');
        } catch {
            message.error('Markdown 导出失败，请稍后重试');
        }
    }, [content, noteTitle, selectedNote]);

    const handleExportHtml = useCallback(async () => {
        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return;
        }
        const htmlContent = getPreviewHtml();
        if (!htmlContent) {
            message.warning('当前预览内容尚未准备完成，请稍后重试');
            return;
        }
        const suggestedName = createHtmlFileName(noteTitle);
        const htmlDocument = createExportHtmlDocument({ title: noteTitle, bodyHtml: htmlContent });

        try {
            if (window.electronAPI?.saveHtmlFile) {
                const result = await window.electronAPI.saveHtmlFile({ content: htmlDocument, suggestedName });
                if (!result?.canceled) {
                    message.success('HTML 导出成功');
                }
                return;
            }
            triggerBlobDownload(new Blob([htmlDocument], { type: 'text/html;charset=utf-8' }), suggestedName);
            message.success('HTML 导出成功');
        } catch {
            message.error('HTML 导出失败，请稍后重试');
        }
    }, [noteTitle, selectedNote]);

    const handleExportPdf = useCallback(async () => {
        if (!selectedNote) {
            message.warning('请选择一篇笔记');
            return;
        }
        const htmlContent = getPreviewHtml();
        if (!htmlContent) {
            message.warning('当前预览尚未准备好，请稍后重试');
            return;
        }
        const hideLoading = message.loading('正在排版并准备导出 PDF...', 0);
        try {
            await executePrintPdfExport({
                title: noteTitle,
                notebookName,
                contentHtml: htmlContent
            });
        } catch (error) {
            message.error(error.message || 'PDF 导出失败');
        } finally {
            hideLoading();
        }
    }, [noteTitle, notebookName, selectedNote]);

    const handleExportLongImage = useCallback(async () => {
        if (!selectedNote) {
            message.warning('请选择一篇笔记');
            return;
        }
        const htmlContent = getPreviewHtml();
        if (!htmlContent) {
            message.warning('当前预览尚未准备好，请稍后重试');
            return;
        }
        const hideLoading = message.loading('正在渲染高清长图，请稍候...', 0);
        try {
            await executeLongImageExport({
                title: noteTitle,
                notebookName,
                contentHtml: htmlContent
            });
            message.success('高清长图导出成功');
        } catch (error) {
            message.error(error.message || '长图导出失败');
        } finally {
            hideLoading();
        }
    }, [noteTitle, notebookName, selectedNote]);

    const handleExportZip = useCallback(async () => {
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

            const safeFilename = `${sanitizeDownloadFileName(noteTitle, '笔记')}.zip`;
            triggerBlobDownload(blob, safeFilename);
            message.success('离线归档包导出成功');
        } catch (error) {
            message.error(error.message || '归档包导出失败');
        } finally {
            hideLoading();
        }
    }, [noteTitle, selectedNote]);

    const handleCopyAll = useCallback(async (type = 'source') => {
        if (!content) {
            message.warning('笔记内容为空');
            return;
        }

        if (type === 'source') {
            try {
                await copyTextToClipboard(content);
                message.success('已复制 Markdown 源码');
            } catch {
                message.error('复制失败，请重试');
            }
            return;
        }

        try {
            const previewEl = document.querySelector('.bytemd-preview .markdown-body, .preview-only .markdown-body');
            if (!previewEl) {
                await copyTextToClipboard(content);
                message.success('已复制 Markdown 源码');
                return;
            }

            const html = previewEl.innerHTML;
            const plainText = previewEl.innerText;

            if (navigator.clipboard && window.ClipboardItem) {
                await navigator.clipboard.write([
                    new ClipboardItem({
                        'text/html': new Blob([html], { type: 'text/html' }),
                        'text/plain': new Blob([plainText], { type: 'text/plain' })
                    })
                ]);
            } else {
                await copyTextToClipboard(plainText);
            }
            message.success('已复制预览排版内容 (富文本)');
        } catch {
            try {
                await copyTextToClipboard(content);
                message.success('已复制 Markdown 源码');
            } catch {
                message.error('复制失败');
            }
        }
    }, [content]);

    const handleShareClick = useCallback(() => {
        message.info('分享功能暂未开放');
    }, []);

    return {
        handleExportMarkdown,
        handleExportHtml,
        handleExportPdf,
        handleExportLongImage,
        handleExportZip,
        handleCopyAll,
        handleShareClick
    };
}

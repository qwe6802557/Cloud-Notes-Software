import { useCallback, useState } from 'react';
import { Modal, message } from 'antd';

/**
 * 统一编排编辑器重型生产力工具（转 PPT / 联网核查 / 语音播客 / 派发 ERJ Code / 发布博客 MDX）
 * 并内置零知识加密安全箱硬边界校验
 */
export function useEditorHeavyTools({
    selectedNote,
    noteTitle,
    content,
    isEncrypted = false,
    onReplaceFullContent
}) {
    const [pptModalOpen, setPptModalOpen] = useState(false);
    const [factCheckModalOpen, setFactCheckModalOpen] = useState(false);
    const [podcastBarOpen, setPodcastBarOpen] = useState(false);
    const [blogModalOpen, setBlogModalOpen] = useState(false);
    const [erjCodeModalOpen, setErjCodeModalOpen] = useState(false);

    const confirmEncryptedTransfer = useCallback((toolName, onProceed) => {
        if (!isEncrypted) {
            onProceed();
            return;
        }
        Modal.confirm({
            title: `加密安全箱隐私确认（${toolName}）`,
            content: '当前笔记位于零知识加密安全箱中。继续操作将把已解密正文发送至 AI-Chat 引擎进行处理，是否确认继续？',
            okText: '确认发送处理',
            cancelText: '取消',
            onOk: onProceed
        });
    }, [isEncrypted]);

    const handleTriggerHeavyTool = useCallback(toolKey => {
        if (!selectedNote) {
            message.warning('请先打开一篇笔记');
            return;
        }

        if (toolKey === 'erjcode') {
            if (isEncrypted) {
                message.warning('加密安全箱笔记严禁经 MCP 派发至 ERJ Code');
                return;
            }
            setErjCodeModalOpen(true);
            return;
        }

        if (toolKey === 'blog') {
            if (isEncrypted) {
                message.warning('加密安全箱笔记严禁导出或发布至公开博客');
                return;
            }
            setBlogModalOpen(true);
            return;
        }

        if (!content || !content.trim()) {
            message.warning('当前笔记正文为空，请先撰写内容');
            return;
        }

        if (toolKey === 'ppt') {
            confirmEncryptedTransfer('一键转 PPT', () => setPptModalOpen(true));
        } else if (toolKey === 'factcheck') {
            confirmEncryptedTransfer('联网事实核查', () => setFactCheckModalOpen(true));
        } else if (toolKey === 'podcast') {
            confirmEncryptedTransfer('语音播客合成', () => setPodcastBarOpen(true));
        }
    }, [selectedNote, isEncrypted, content, confirmEncryptedTransfer]);

    const handleInsertPptCardToTop = useCallback(cardMarkdown => {
        const current = String(content || '');
        const next = `${cardMarkdown.trimEnd()}\n\n${current.replace(/^\n+/, '')}`;
        onReplaceFullContent?.(next);
    }, [content, onReplaceFullContent]);

    const handleApplyFactCheckContent = useCallback(revisedMarkdown => {
        if (!revisedMarkdown) return;
        onReplaceFullContent?.(revisedMarkdown);
    }, [onReplaceFullContent]);

    return {
        pptModalOpen,
        setPptModalOpen,
        factCheckModalOpen,
        setFactCheckModalOpen,
        podcastBarOpen,
        setPodcastBarOpen,
        blogModalOpen,
        setBlogModalOpen,
        erjCodeModalOpen,
        setErjCodeModalOpen,
        noteTitle,
        handleTriggerHeavyTool,
        handleInsertPptCardToTop,
        handleApplyFactCheckContent
    };
}

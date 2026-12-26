import React, { useMemo } from 'react';
import { Button, Modal, Tag, message } from 'antd';
import { CodeOutlined, CopyOutlined, RocketOutlined } from '@ant-design/icons';
import { getApiBaseUrl, isElectronApp } from '@/utils/env';
import { copyTextToClipboard } from '@/utils/formatters';
import './index.less';

/**
 * 派发至 ERJ Code 桌面端实现弹窗（支持 erjcode://task Deep Link 拉起 + MCP 任务提示词兜底复制）
 */
const DispatchErjCodeModal = ({
    open,
    onClose,
    noteId,
    noteTitle = '',
    notebookName = ''
}) => {
    const isDesktop = isElectronApp();

    const mcpEndpoint = useMemo(() => {
        const base = getApiBaseUrl().replace(/\/+$/, '');
        if (/^https?:\/\//i.test(base)) {
            return `${base}/mcp`;
        }
        if (typeof window !== 'undefined' && window.location?.origin) {
            return `${window.location.origin}${base.startsWith('/') ? base : `/${base}`}/mcp`;
        }
        return 'https://notes.yanggenbwebsite.site/api/mcp';
    }, []);

    const deepLinkUrl = useMemo(() => {
        if (!noteId) return '';
        const params = new URLSearchParams({
            noteId: String(noteId),
            title: String(noteTitle || '需求文档').slice(0, 120),
            notebook: String(notebookName || '默认笔记本').slice(0, 60),
            endpoint: mcpEndpoint
        });
        return `erjcode://task?${params.toString()}`;
    }, [noteId, noteTitle, notebookName, mcpEndpoint]);

    const fallbackPrompt = useMemo(() => {
        return `请通过已接入的 cloud-notes MCP 工具调用 get_note_with_graph(noteId="${noteId}") 读取我的设计/需求笔记《${noteTitle || '未命名笔记'}》及其 1-hop 关联双链，梳理实现方案并开始编码。`;
    }, [noteId, noteTitle]);

    const handleLaunchErjCode = async () => {
        if (!deepLinkUrl) return;
        if (isDesktop && window.electronAPI?.openDeepLink) {
            try {
                await window.electronAPI.openDeepLink(deepLinkUrl);
                message.success('已向系统派发 erjcode:// 协议，正在唤醒 ERJ Code');
                onClose?.();
            } catch (err) {
                message.error(err?.message || '唤起 ERJ Code 失败，请确认本机已安装 ERJ Code 桌面端');
            }
            return;
        }
        window.location.href = deepLinkUrl;
        message.info('已尝试唤起本地 ERJ Code；如未自动拉起，可复制下方 MCP 任务指令');
    };

    const handleCopyPrompt = () => {
        copyTextToClipboard(fallbackPrompt).then(() => {
            message.success('已复制 ERJ Code MCP 任务提示词');
        });
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={580}
            centered
            wrapClassName="cn-heavy-modal-wrap"
            destroyOnClose
            title={
                <div className="cn-heavy-modal-title">
                    <CodeOutlined className="cn-heavy-title-icon" />
                    <span>交由 ERJ Code 实现</span>
                    <Tag color="blue">{isDesktop ? 'Electron 桌面直连' : 'Deep Link 唤起'}</Tag>
                </div>
            }
            footer={
                <div className="cn-heavy-modal-footer">
                    <Button onClick={onClose}>取消</Button>
                    <div className="cn-heavy-footer-right">
                        <Button icon={<CopyOutlined />} onClick={handleCopyPrompt}>
                            复制 MCP 任务指令
                        </Button>
                        <Button
                            type="primary"
                            icon={<RocketOutlined />}
                            disabled={!deepLinkUrl}
                            onClick={handleLaunchErjCode}
                        >
                            立即拉起 ERJ Code
                        </Button>
                    </div>
                </div>
            }
        >
            <div className="dispatch-erjcode-body">
                <div className="dispatch-meta-card">
                    <div className="dispatch-row">
                        <span className="row-label">目标需求笔记</span>
                        <span className="row-value">{noteTitle || '未命名笔记'}</span>
                    </div>
                    <div className="dispatch-row">
                        <span className="row-label">所属笔记本</span>
                        <span className="row-value">{notebookName || '默认笔记本'}</span>
                    </div>
                    <div className="dispatch-row">
                        <span className="row-label">Deep Link 协议</span>
                        <code className="row-code">{deepLinkUrl}</code>
                    </div>
                </div>
                <div className="dispatch-hint">
                    ERJ Code 被唤起后将自动通过第一方 <code>cloud-notes</code> MCP Server 调用 <code>get_note_with_graph</code> 加载本篇正文及 1-hop 双链关联作为初始任务上下文（加密安全箱笔记不可派发）。
                </div>
            </div>
        </Modal>
    );
};

export default DispatchErjCodeModal;

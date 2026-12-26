import React, { useState } from 'react';
import { Button, Input, Modal, Spin, Tag, message } from 'antd';
import {
    CheckOutlined,
    GlobalOutlined,
    LinkOutlined,
    ReloadOutlined
} from '@ant-design/icons';
import { factCheckNote } from '@/api/aiTools';
import DiffViewer from '../DiffViewer';
import './index.less';

const STATUS_META = {
    verified: { label: '已验证', color: 'green' },
    outdated: { label: '已过时', color: 'red' },
    supplemented: { label: '建议增补', color: 'blue' },
    uncertain: { label: '待确认', color: 'orange' }
};

/**
 * 联网事实核查与增补弹窗（复用现有 DiffViewer 并排词级差异高亮 + 一键合并至编辑器）
 */
const FactCheckDiffModal = ({
    open,
    onClose,
    noteId,
    noteTitle = '',
    noteContent = '',
    isEncrypted = false,
    onApplyMergedContent
}) => {
    const [focusPrompt, setFocusPrompt] = useState('');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);

    const handleRunFactCheck = async () => {
        if (!noteContent || noteContent.trim().length < 10) {
            message.warning('当前笔记内容过短，无法执行联网事实核查');
            return;
        }
        setLoading(true);
        try {
            const res = await factCheckNote({
                noteId,
                title: noteTitle || '未命名笔记',
                content: noteContent,
                focusPrompt: focusPrompt.trim() || undefined,
                allowDecryptedExport: Boolean(isEncrypted)
            });
            setResult(res?.data || res);
        } catch (err) {
            message.error(err?.message || '联网事实核查失败');
        } finally {
            setLoading(false);
        }
    };

    const handleApply = () => {
        if (!result?.revisedMarkdown) return;
        onApplyMergedContent?.(result.revisedMarkdown);
        message.success('已将联网修订稿合并至编辑器（可随时 Ctrl+Z 撤销）');
        onClose?.();
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={1060}
            centered
            wrapClassName="cn-heavy-modal-wrap cn-fact-check-modal-wrap"
            destroyOnClose
            title={
                <div className="cn-heavy-modal-title">
                    <GlobalOutlined className="cn-heavy-title-icon" />
                    <span>联网事实核查与增补</span>
                    <span className="cn-heavy-badge">并排 Diff 审查</span>
                </div>
            }
            footer={
                <div className="cn-heavy-modal-footer">
                    <Button onClick={onClose}>关闭</Button>
                    <div className="cn-heavy-footer-right">
                        <Button
                            icon={result ? <ReloadOutlined /> : <GlobalOutlined />}
                            loading={loading}
                            onClick={handleRunFactCheck}
                        >
                            {result ? '重新联网核查' : '开始联网核查'}
                        </Button>
                        <Button
                            type="primary"
                            icon={<CheckOutlined />}
                            disabled={!result?.revisedMarkdown || loading}
                            onClick={handleApply}
                        >
                            一键合并至当前笔记
                        </Button>
                    </div>
                </div>
            }
        >
            <div className={`fact-check-modal-body ${!loading && result ? 'has-result' : ''}`}>
                <div className="fact-check-toolbar">
                    <Input
                        value={focusPrompt}
                        onChange={e => setFocusPrompt(e.target.value)}
                        onPressEnter={handleRunFactCheck}
                        disabled={loading}
                        placeholder="可选：指定重点核查方向（如：校验 Node.js / React 最新版本号、核对废弃 API 变更）..."
                    />
                    <Button
                        type="primary"
                        icon={<GlobalOutlined />}
                        loading={loading}
                        onClick={handleRunFactCheck}
                    >
                        执行核查
                    </Button>
                </div>

                {loading && (
                    <div className="fact-check-loading">
                        <Spin />
                        <span>正在联网检索最新权威资料并生成修订对比稿...</span>
                    </div>
                )}

                {!loading && result && (
                    <>
                        <div className="fact-check-summary-card">
                            <div className="fact-check-summary-text">{result.summary}</div>
                            {Array.isArray(result.findings) && result.findings.length > 0 && (
                                <div className="fact-check-findings">
                                    {result.findings.slice(0, 6).map((item, idx) => {
                                        const meta = STATUS_META[item.status] || STATUS_META.supplemented;
                                        return (
                                            <div key={idx} className="fact-check-finding-row">
                                                <Tag color={meta.color}>{meta.label}</Tag>
                                                <div className="finding-text-col">
                                                    <span className="finding-claim">{item.claim}</span>
                                                    {item.correction && (
                                                        <span className="finding-correction" title={item.correction}>
                                                            {item.correction}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {Array.isArray(result.sources) && result.sources.length > 0 && (
                                <div className="fact-check-sources">
                                    <span className="sources-label">参考来源：</span>
                                    {result.sources.map(src => (
                                        <a
                                            key={src.id}
                                            href={src.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="source-chip"
                                        >
                                            <LinkOutlined />
                                            <span>[{src.id}] {src.sitename || src.title}</span>
                                        </a>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="fact-check-diff-wrap">
                            <DiffViewer
                                oldValue={noteContent}
                                newValue={result.revisedMarkdown}
                                oldTitle="当前笔记原文"
                                newTitle="联网核查修订稿"
                                layout="split"
                            />
                        </div>
                    </>
                )}

                {!loading && !result && (
                    <div className="fact-check-empty-guide">
                        点击「执行核查」后，将通过 ERJ Chat 实时联网搜索校验当前笔记中的版本号、API 与技术结论，并在此处以并排 Diff 展示逐行差异供您审查后一键合并。
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default FactCheckDiffModal;

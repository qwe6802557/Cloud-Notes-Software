import React, { useEffect, useRef, useState } from 'react';
import { Button, InputNumber, Modal, Progress, Radio, Select, message } from 'antd';
import {
    DownloadOutlined,
    FilePptOutlined,
    FullscreenOutlined,
    InsertRowAboveOutlined,
    ReloadOutlined
} from '@ant-design/icons';
import {
    getNotePptJobStatus,
    resolveCloudNotesAssetUrl,
    submitNoteToPpt
} from '@/api/aiTools';
import './index.less';

const THEME_OPTIONS = [
    { label: '编辑部钴蓝（浅色推荐）', value: 'editorial_cobalt' },
    { label: '曜石板岩（深色专业）', value: 'obsidian_slate' },
    { label: '翡翠财经（冷静克制）', value: 'emerald_finance' },
    { label: '暖砂纸墨（人文汇报）', value: 'warm_sand' },
    { label: '深海午夜（技术发布）', value: 'midnight_ocean' },
    { label: '陶土工作室（方案提案）', value: 'terracotta_atelier' }
];

const VISUAL_MODE_OPTIONS = [
    { label: '纯矢量极速', value: 'none' },
    { label: '精装插图 (2-3图)', value: 'editorial' },
    { label: '画报模式 (≤4图)', value: 'showcase' }
];

/**
 * 笔记一键转 PPTX / 16:9 HTML 演示稿弹窗（异步轮询 + 站内放映预览 + 卡片插回笔记顶部）
 */
const NoteToPptModal = ({
    open,
    onClose,
    noteId,
    noteTitle = '',
    noteContent = '',
    isEncrypted = false,
    onInsertCardToTop
}) => {
    const [theme, setTheme] = useState('editorial_cobalt');
    const [visualMode, setVisualMode] = useState('none');
    const [slideCount, setSlideCount] = useState(8);
    const [submitting, setSubmitting] = useState(false);
    const [job, setJob] = useState(null);
    const pollTimerRef = useRef(null);

    const stopPolling = () => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    };

    useEffect(() => {
        if (!open) {
            stopPolling();
        }
        return () => stopPolling();
    }, [open]);

    const handleGenerate = async () => {
        if (!noteContent || noteContent.trim().length < 10) {
            message.warning('请确保笔记包含至少 10 个字的正文内容');
            return;
        }
        stopPolling();
        setSubmitting(true);
        setJob({
            status: 'queued',
            progress: 12,
            stageLabel: '正在提交至 ERJ Chat 演示文稿引擎...'
        });

        try {
            const res = await submitNoteToPpt({
                noteId,
                title: noteTitle || '未命名笔记',
                content: noteContent,
                theme,
                visualMode,
                slideCount,
                allowDecryptedExport: Boolean(isEncrypted)
            });
            const createdJob = res?.data || res;
            setJob(createdJob);

            const pollOnce = async () => {
                try {
                    const statusRes = await getNotePptJobStatus(createdJob.jobId);
                    const next = statusRes?.data || statusRes;
                    setJob(next);
                    if (next?.status === 'completed' || next?.status === 'failed') {
                        stopPolling();
                        setSubmitting(false);
                        if (next.status === 'failed') {
                            message.error(next.error || 'PPT 生成失败');
                        } else {
                            message.success('PPT 演示稿已生成完毕');
                        }
                    }
                } catch (pollErr) {
                    stopPolling();
                    setSubmitting(false);
                    message.error(pollErr?.message || '查询 PPT 生成进度失败');
                }
            };

            pollTimerRef.current = setInterval(pollOnce, 1800);
        } catch (err) {
            setSubmitting(false);
            setJob(null);
            message.error(err?.message || '提交 PPT 生成任务失败');
        }
    };

    const result = job?.status === 'completed' ? job.result : null;
    const previewUrl = result
        ? resolveCloudNotesAssetUrl(result.localPreviewUrl || result.previewUrl)
        : '';
    const downloadUrl = result
        ? resolveCloudNotesAssetUrl(result.localDownloadUrl || result.downloadUrl)
        : '';

    const handleInsertCard = () => {
        if (!result) return;
        const cardMd = [
            `> [!TIP] PPT 演示稿：《${result.title}》（共 ${result.slideCount} 页 · ${result.themeLabel}）`,
            `> [在线 16:9 放映预览](${previewUrl}) ｜ [下载原生可编辑 .pptx](${downloadUrl})`,
            ''
        ].join('\n');
        onInsertCardToTop?.(cardMd);
        message.success('已将演示稿卡片插入笔记顶部');
        onClose?.();
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={820}
            centered
            wrapClassName="cn-heavy-modal-wrap"
            destroyOnClose
            title={
                <div className="cn-heavy-modal-title">
                    <FilePptOutlined className="cn-heavy-title-icon" />
                    <span>一键转 PPT 演示稿</span>
                    <span className="cn-heavy-badge">ERJ Chat 演示引擎</span>
                </div>
            }
            footer={
                <div className="cn-heavy-modal-footer">
                    <Button onClick={onClose}>关闭</Button>
                    <div className="cn-heavy-footer-right">
                        {result && (
                            <>
                                <Button
                                    icon={<DownloadOutlined />}
                                    href={downloadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    下载 .pptx
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<InsertRowAboveOutlined />}
                                    onClick={handleInsertCard}
                                >
                                    插入卡片到笔记顶部
                                </Button>
                            </>
                        )}
                        <Button
                            type={result ? 'default' : 'primary'}
                            icon={result ? <ReloadOutlined /> : <FilePptOutlined />}
                            loading={submitting}
                            onClick={handleGenerate}
                        >
                            {result ? '重新生成' : '开始生成 PPT'}
                        </Button>
                    </div>
                </div>
            }
        >
            <div className="note-to-ppt-body">
                <div className="ppt-config-grid">
                    <div className="ppt-config-item">
                        <label className="ppt-field-label">演示主题</label>
                        <Select
                            value={theme}
                            onChange={setTheme}
                            options={THEME_OPTIONS}
                            disabled={submitting}
                            style={{ width: '100%' }}
                        />
                    </div>
                    <div className="ppt-config-item">
                        <label className="ppt-field-label">配图档位</label>
                        <Radio.Group
                            value={visualMode}
                            onChange={e => setVisualMode(e.target.value)}
                            options={VISUAL_MODE_OPTIONS}
                            optionType="button"
                            size="small"
                            disabled={submitting}
                        />
                    </div>
                    <div className="ppt-config-item ppt-config-item-sm">
                        <label className="ppt-field-label">目标页数</label>
                        <InputNumber
                            min={5}
                            max={16}
                            value={slideCount}
                            onChange={val => setSlideCount(val || 8)}
                            disabled={submitting}
                            style={{ width: '100%' }}
                        />
                    </div>
                </div>

                {job && job.status !== 'completed' && (
                    <div className="ppt-progress-panel">
                        <div className="ppt-progress-label">
                            <span>{job.stageLabel || '正在生成演示文稿...'}</span>
                            <span className="ppt-progress-pct">{job.progress || 0}%</span>
                        </div>
                        <Progress
                            percent={job.progress || 0}
                            status={job.status === 'failed' ? 'exception' : 'active'}
                            showInfo={false}
                            strokeColor="#0958d9"
                        />
                        {job.error && <div className="ppt-error-text">{job.error}</div>}
                    </div>
                )}

                {result && (
                    <div className="ppt-preview-section">
                        <div className="ppt-preview-bar">
                            <span className="ppt-preview-meta" title={`《${result.title}》 · ${result.slideCount} 页 · ${result.themeLabel}`}>
                                《{result.title}》 · {result.slideCount} 页 · {result.themeLabel}
                            </span>
                            <Button
                                size="small"
                                type="link"
                                icon={<FullscreenOutlined />}
                                href={previewUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                新窗口全屏放映
                            </Button>
                        </div>
                        <div className="ppt-iframe-shell">
                            <iframe
                                title={`PPT 预览：${result.title}`}
                                src={previewUrl}
                                className="ppt-preview-iframe"
                                sandbox="allow-scripts allow-same-origin"
                            />
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default NoteToPptModal;

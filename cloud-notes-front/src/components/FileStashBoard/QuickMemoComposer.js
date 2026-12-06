import React from 'react';
import { Button, Tooltip } from 'antd';
import {
    ClockCircleOutlined,
    CloseOutlined,
    FileAddOutlined,
    FileOutlined,
    FolderAddOutlined,
    SaveOutlined,
    SendOutlined
} from '@ant-design/icons';
import { formatBytes, getUtf8ByteLength, MAX_TEXT_MEMO_BYTES } from '@/utils/quickMemoHelper';

/**
 * 随心记吸底输入区：支持 Enter 发送 / Shift+Enter 换行、IME 防误触、Ctrl+V 待发附件胶囊与超 200KB 自动转 .txt
 */
export default function QuickMemoComposer({
    storageType = 'temp',
    onStorageTypeChange,
    text = '',
    onTextChange,
    pendingAttachments = [],
    onRemoveAttachment,
    onClearAttachments,
    onSend,
    onPickFiles,
    onPickFolder,
    onPasteFiles,
    onConvertLongTextToFile,
    uploading = false,
    sending = false,
    inputRef
}) {
    const textBytes = getUtf8ByteLength(text);
    const isOverTextLimit = textBytes > MAX_TEXT_MEMO_BYTES;
    const canSend = (Boolean(text.trim()) || pendingAttachments.length > 0) && !uploading && !sending;

    const handleKeyDown = e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
            e.preventDefault();
            if (canSend) {
                onSend?.();
            }
        }
    };

    const handlePaste = e => {
        const items = Array.from(e.clipboardData?.items || []);
        const files = items
            .filter(it => it.kind === 'file')
            .map(it => it.getAsFile())
            .filter(Boolean);

        if (files.length > 0) {
            e.preventDefault();
            onPasteFiles?.(files);
            return;
        }

        const pastedText = e.clipboardData?.getData('text/plain') || '';
        if (!pastedText || !onConvertLongTextToFile) return;

        // 在文本写入受控 textarea 前合并选区计算字节长度，超限直接转为 .txt 胶囊防止大文本卡顿
        const el = e.currentTarget;
        const start = typeof el?.selectionStart === 'number' ? el.selectionStart : text.length;
        const end = typeof el?.selectionEnd === 'number' ? el.selectionEnd : text.length;
        const mergedText = text.slice(0, start) + pastedText + text.slice(end);
        if (getUtf8ByteLength(mergedText) > MAX_TEXT_MEMO_BYTES) {
            e.preventDefault();
            onConvertLongTextToFile(mergedText);
        }
    };

    return (
        <div className="memo-composer-shell">
            {pendingAttachments.length > 0 && (
                <div className="pending-attachments-bar">
                    <div className="pending-capsules-list">
                        {pendingAttachments.map(att => (
                            <div key={att.uid} className="pending-attachment-capsule">
                                {att.isImage && att.previewUrl ? (
                                    <img src={att.previewUrl} alt={att.name} className="capsule-thumb" />
                                ) : (
                                    <span className="capsule-icon">
                                        <FileOutlined />
                                    </span>
                                )}
                                <span className="capsule-name" title={att.name}>
                                    {att.name}
                                </span>
                                <span className="capsule-size">{formatBytes(att.size)}</span>
                                <button
                                    type="button"
                                    className="capsule-remove-btn"
                                    onClick={() => onRemoveAttachment?.(att.uid)}
                                    title="移除附件"
                                    aria-label="移除附件"
                                >
                                    <CloseOutlined />
                                </button>
                            </div>
                        ))}
                    </div>
                    <button
                        type="button"
                        className="pending-clear-btn"
                        onClick={onClearAttachments}
                    >
                        清空 ({pendingAttachments.length})
                    </button>
                </div>
            )}

            <div className="composer-input-wrap">
                <textarea
                    ref={inputRef}
                    className="composer-textarea"
                    rows={2}
                    value={text}
                    onChange={e => onTextChange?.(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    placeholder="随手记文字、粘贴链接或 Ctrl+V 粘贴截图/文件（Enter 发送，Shift+Enter 换行）"
                    disabled={uploading}
                />
            </div>

            <div className="composer-toolbar">
                <div className="composer-left-controls">
                    <Tooltip title="选择文件上传">
                        <Button
                            type="text"
                            size="small"
                            icon={<FileAddOutlined />}
                            onClick={onPickFiles}
                            disabled={uploading}
                            className="composer-tool-btn"
                        >
                            上传文件
                        </Button>
                    </Tooltip>

                    <Tooltip title="上传完整文件夹">
                        <Button
                            type="text"
                            size="small"
                            icon={<FolderAddOutlined />}
                            onClick={onPickFolder}
                            disabled={uploading}
                            className="composer-tool-btn"
                        >
                            上传文件夹
                        </Button>
                    </Tooltip>
                </div>

                <div className="composer-right-controls">
                    {textBytes > 0 && (
                        <span className={`composer-byte-counter ${isOverTextLimit ? 'is-over' : ''}`}>
                            {formatBytes(textBytes)} / 200 KB
                        </span>
                    )}
                    {isOverTextLimit && onConvertLongTextToFile && (
                        <button
                            type="button"
                            className="composer-convert-txt-btn"
                            onClick={() => onConvertLongTextToFile(text)}
                        >
                            转为 .txt
                        </button>
                    )}

                    <div className="ttl-mode-switch" role="radiogroup" aria-label="保存时长">
                        <button
                            type="button"
                            role="radio"
                            aria-checked={storageType === 'temp'}
                            className={`ttl-pill is-temp ${storageType === 'temp' ? 'is-active' : ''}`}
                            onClick={() => onStorageTypeChange?.('temp')}
                        >
                            <ClockCircleOutlined />
                            <span>临时 20 分钟</span>
                        </button>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={storageType === 'permanent'}
                            className={`ttl-pill is-perm ${storageType === 'permanent' ? 'is-active' : ''}`}
                            onClick={() => onStorageTypeChange?.('permanent')}
                        >
                            <SaveOutlined />
                            <span>永久保留</span>
                        </button>
                    </div>

                    <Button
                        type="primary"
                        size="small"
                        icon={<SendOutlined />}
                        disabled={!canSend}
                        loading={sending || uploading}
                        onClick={onSend}
                        className="composer-send-btn"
                    >
                        发送
                    </Button>
                </div>
            </div>
        </div>
    );
}

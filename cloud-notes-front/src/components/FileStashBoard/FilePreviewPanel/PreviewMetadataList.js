import React from 'react';
import CountdownBadge from '../CountdownBadge';

/**
 * 格式化预览面板等宽时间戳 (YYYY-MM-DD HH:mm)
 * @param {string|number|Date} value 时间值
 * @returns {string}
 */
const formatMetaTime = value => {
    if (!value) return '-';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '-';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * 随心记文件预览面板 — 结构化等宽元数据列表
 * 对齐 Stitch Screen 5：文件大小、格式、剩余有效期、上传时间/目录（全量采用 JetBrains Mono + tabular-nums）
 */
const PreviewMetadataList = ({
    file,
    attachment,
    sizeLabel = '-',
    isTemp = false,
    clockOffsetMs = 0
}) => {
    const mimeLabel = attachment?.mimetype || 'application/octet-stream';
    const folderName = attachment?.folderName || '';

    return (
        <div className="preview-metadata-list" role="region" aria-label="文件属性元数据">
            <div className="meta-row">
                <span className="meta-label">文件大小</span>
                <span className="meta-value is-mono">{sizeLabel}</span>
            </div>
            <div className="meta-row">
                <span className="meta-label">格式</span>
                <span className="meta-value is-mono" title={mimeLabel}>{mimeLabel}</span>
            </div>
            <div className="meta-row">
                <span className="meta-label">剩余有效期</span>
                <span className="meta-value">
                    {isTemp && file?.expireAt ? (
                        <CountdownBadge expireAt={file.expireAt} clockOffsetMs={clockOffsetMs} />
                    ) : (
                        <span className="meta-perm-badge">永久保留</span>
                    )}
                </span>
            </div>
            <div className="meta-row">
                <span className="meta-label">{folderName ? '所属目录' : '上传时间'}</span>
                <span className="meta-value is-mono" title={folderName || undefined}>
                    {folderName || formatMetaTime(file?.createdAt || file?.updatedAt)}
                </span>
            </div>
        </div>
    );
};

export default PreviewMetadataList;

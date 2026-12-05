import React from 'react';
import { Button } from 'antd';
import {
    DownloadOutlined,
    SaveOutlined,
    FileAddOutlined,
    LinkOutlined
} from '@ant-design/icons';

/**
 * 随心记文件预览面板 — 底部结构化操作按钮区
 * 对齐 Stitch Screen 5：Primary 直接下载 + outline 转为永久 + outline 转存为正式笔记 + ghost 复制直链
 */
const PreviewActionFooter = ({
    file,
    isTemp = false,
    onDownload,
    onPromote,
    onConvertToNote,
    onCopyUrl
}) => (
    <div className="preview-action-footer">
        <Button
            type="primary"
            block
            icon={<DownloadOutlined />}
            onClick={onDownload}
            className="footer-primary-btn"
        >
            直接下载
        </Button>

        <div className="footer-secondary-grid">
            {isTemp && onPromote && (
                <Button
                    icon={<SaveOutlined />}
                    onClick={() => onPromote(file)}
                    className="footer-outline-btn"
                >
                    转为永久
                </Button>
            )}
            {onConvertToNote && (
                <Button
                    icon={<FileAddOutlined />}
                    onClick={() => onConvertToNote(file)}
                    className="footer-outline-btn"
                >
                    转存为正式笔记
                </Button>
            )}
            <Button
                type="text"
                icon={<LinkOutlined />}
                onClick={onCopyUrl}
                className="footer-ghost-btn"
            >
                复制直链
            </Button>
        </div>
    </div>
);

export default PreviewActionFooter;

import React from 'react';
import { message } from 'antd';
import {
    CodeOutlined,
    FileExcelOutlined,
    FileImageOutlined,
    FileOutlined,
    FilePdfOutlined,
    FileTextOutlined,
    FileWordOutlined,
    FileZipOutlined,
    PlaySquareOutlined
} from '@ant-design/icons';
import { copyTextToClipboard } from '@/utils/formatters';

/**
 * 统一解析随心记附件的文件类型图标与语义样式类（QuickMemoCard 与 FolderExplorerView 共享）
 */
export const getMemoFileTypeMeta = (filename = '', mimetype = '') => {
    const ext = filename.split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext) || mimetype.startsWith('image/')) {
        return { icon: <FileImageOutlined />, className: 'type-image' };
    }
    if (ext === 'pdf' || mimetype.includes('pdf')) {
        return { icon: <FilePdfOutlined />, className: 'type-doc' };
    }
    if (['doc', 'docx'].includes(ext) || mimetype.includes('word')) {
        return { icon: <FileWordOutlined />, className: 'type-doc' };
    }
    if (['xls', 'xlsx', 'csv'].includes(ext) || mimetype.includes('sheet') || mimetype.includes('excel')) {
        return { icon: <FileExcelOutlined />, className: 'type-doc' };
    }
    if (['txt', 'md', 'markdown'].includes(ext) || mimetype.startsWith('text/')) {
        return { icon: <FileTextOutlined />, className: 'type-doc' };
    }
    if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || mimetype.includes('zip') || mimetype.includes('compressed')) {
        return { icon: <FileZipOutlined />, className: 'type-archive' };
    }
    if (['mp4', 'mov', 'avi', 'mkv', 'webm', 'mp3', 'wav', 'flac'].includes(ext) || mimetype.startsWith('video/') || mimetype.startsWith('audio/')) {
        return { icon: <PlaySquareOutlined />, className: 'type-video' };
    }
    if (['js', 'jsx', 'ts', 'tsx', 'html', 'css', 'json', 'py', 'java', 'c', 'cpp', 'go', 'rs', 'sql', 'sh'].includes(ext)) {
        return { icon: <CodeOutlined />, className: 'type-code' };
    }
    return { icon: <FileOutlined />, className: 'type-other' };
};

export const copyMemoTextWithToast = async (value, successMsg = '已复制') => {
    if (!value) return;
    try {
        await copyTextToClipboard(value);
        message.success(successMsg);
    } catch {
        message.error('复制失败，请检查剪贴板权限');
    }
};

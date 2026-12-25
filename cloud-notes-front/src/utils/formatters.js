/**
 * formatters.js - Web 端共享的日期格式化、字数统计、安全文件名与剪贴板工具
 */

const pad2 = n => String(n).padStart(2, '0');

/**
 * 格式化日期时间为 YYYY-MM-DD HH:mm
 */
export function formatDateTime(input) {
    if (!input) return '';
    const date = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * 格式化短日期（今年显示 MM-DD HH:mm，跨年显示 YYYY-MM-DD）
 */
export function formatShortDate(input) {
    if (!input) return '';
    const date = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    if (date.getFullYear() === now.getFullYear()) {
        return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * 格式化人类可读的相对时间
 */
export function formatRelativeTime(input, nowMs = Date.now()) {
    if (!input) return '';
    const date = input instanceof Date ? input : new Date(input);
    const ts = date.getTime();
    if (Number.isNaN(ts)) return '';

    const diffSec = Math.floor((nowMs - ts) / 1000);
    if (diffSec < 60) return '刚刚';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
    if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
    return formatShortDate(date);
}

/**
 * 统计文本字数（中文按字、英文/数字按词计数，排除多余空白）
 */
export function countTextWords(text = '') {
    const raw = String(text || '').trim();
    if (!raw) return 0;
    const cjkMatches = raw.match(/[\u4e00-\u9fa5]/g) || [];
    const nonCjkText = raw.replace(/[\u4e00-\u9fa5]/g, ' ');
    const wordMatches = nonCjkText.match(/[A-Za-z0-9_]+/g) || [];
    return cjkMatches.length + wordMatches.length;
}

/**
 * 净化下载文件名中的路径分隔符与系统保留字符
 */
export function sanitizeDownloadFileName(name, fallback = '未命名笔记') {
    const raw = String(name || '').trim();
    let cleaned = '';
    for (let i = 0; i < raw.length; i += 1) {
        const ch = raw[i];
        const code = raw.charCodeAt(i);
        if (code < 32) continue;
        cleaned += '<>:"/\\|?*'.includes(ch) ? '-' : ch;
    }
    const normalized = cleaned.replace(/\s+/g, ' ').trim();
    return normalized || fallback;
}

/**
 * 将纯文本写入系统剪贴板（兼容无 Clipboard API 环境）
 */
export async function copyTextToClipboard(text) {
    const value = String(text ?? '');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
    }
    if (typeof document === 'undefined') {
        return false;
    }
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } finally {
        document.body.removeChild(textarea);
    }
    return ok;
}

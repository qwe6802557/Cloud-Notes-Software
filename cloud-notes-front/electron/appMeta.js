const fs = require('fs');
const path = require('path');

const DEFAULT_PROD_API_URL = 'https://notes.yanggenbwebsite.site/api';
const DEFAULT_DEV_API_URL = 'http://localhost:3001/api';

/**
 * 读取桌面端 package.json 中的版本与构建号元数据
 */
function readPackageMeta() {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
        return {
            version: pkg.version || '1.0.0',
            buildNumber: Number(pkg.buildNumber) || 1
        };
    } catch {
        return { version: '1.0.0', buildNumber: 1 };
    }
}

/**
 * 解析当前环境生效的后端 API 根地址
 */
function getApiBaseUrl(isDev) {
    const raw = (process.env.CLOUD_NOTES_API_URL || '').trim();
    if (raw) return raw.replace(/\/+$/, '');
    return isDev ? DEFAULT_DEV_API_URL : DEFAULT_PROD_API_URL;
}

function getApiOrigin(isDev) {
    try {
        return new URL(getApiBaseUrl(isDev)).origin;
    } catch {
        return 'https://notes.yanggenbwebsite.site';
    }
}

/**
 * 清理导出文件名中的非法控制字符与路径保留符号
 */
function sanitizeFileName(fileName) {
    const raw = String(fileName || 'note');
    let cleaned = '';
    for (let i = 0; i < raw.length; i += 1) {
        const ch = raw[i];
        const code = raw.charCodeAt(i);
        cleaned += code < 32 || '<>:"/\\|?*'.includes(ch) ? '-' : ch;
    }
    return cleaned.replace(/\s+/g, ' ').trim() || 'note';
}

module.exports = {
    DEFAULT_PROD_API_URL,
    DEFAULT_DEV_API_URL,
    readPackageMeta,
    getApiBaseUrl,
    getApiOrigin,
    sanitizeFileName
};

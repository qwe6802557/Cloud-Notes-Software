const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('archiver');
const config = require('../config');
const { escapeRegExp } = require('./regexHelpers');

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg']);
const URL_CANDIDATE_RE = /https?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef\u4e00-\u9fff]+/gi;
const TRAILING_PUNCT_RE = /[.,;:!?'"]+$/;
const MAX_TEMP_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const execLean = queryOrRows => (
    queryOrRows && typeof queryOrRows.lean === 'function' ? queryOrRows.lean() : queryOrRows
);

// 修复 Multer/Busboy 将 UTF-8 文件名按 Latin-1 解码产生的乱码；含非单字节字符时原样返回防截断破坏
const fixEncoding = str => {
    if (!str || typeof str !== 'string') return '';
    if (/[^\u0000-\u00ff]/.test(str)) {
        return str;
    }
    try {
        const restored = Buffer.from(str, 'latin1').toString('utf8');
        if (
            restored &&
            restored !== str &&
            !restored.includes('\uFFFD') &&
            Buffer.from(restored, 'utf8').toString('latin1') === str
        ) {
            return restored;
        }
    } catch {
        // 保留原值
    }
    return str;
};

const getBaseUrl = req => {
    if (config.publicBaseUrl) {
        return config.publicBaseUrl;
    }
    return `${req.protocol}://${req.get('host')}`;
};

// 安全删除磁盘文件，文件已不存在视为清理成功，IO 异常返回 false 以便重试
const safeUnlink = async filePath => {
    if (!filePath) return true;
    try {
        await fs.promises.unlink(filePath);
        return true;
    } catch (err) {
        if (err && err.code === 'ENOENT') {
            return true;
        }
        console.error(`[StashCleanup] 删除物理文件异常 (${filePath}):`, err?.message || err);
        return false;
    }
};

const sanitizeRelativePath = rawPath => {
    return fixEncoding(String(rawPath || '').trim())
        .replace(/\\/g, '/')
        .split('/')
        .filter(seg => seg && seg !== '.' && seg !== '..')
        .join('/');
};

const normalizeZipEntryPath = (rawPath, fallbackName) => {
    const cleaned = sanitizeRelativePath(rawPath);
    return cleaned || String(fallbackName || 'file').replace(/[\\/:*?"<>|]/g, '_');
};

const buildZipDownloadHeaders = (res, folderName) => {
    const safeName = encodeURIComponent(folderName || 'archive');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.zip"; filename*=UTF-8''${safeName}.zip`);
};

const isImageAttachment = (mimetype = '', originalName = '') => {
    if (typeof mimetype === 'string' && mimetype.toLowerCase().startsWith('image/')) {
        return true;
    }
    const ext = path.extname(originalName || '').toLowerCase();
    return IMAGE_EXTENSIONS.has(ext);
};

// 从正文中安全提取 http/https 外链，拦截 javascript:/data: 等危险协议
const extractHttpLinks = (text = '') => {
    if (!text || typeof text !== 'string') return [];
    const seen = new Set();
    const links = [];
    const matches = text.match(URL_CANDIDATE_RE) || [];

    for (const raw of matches) {
        let candidate = raw.replace(TRAILING_PUNCT_RE, '');
        while (candidate.endsWith(')') && (candidate.match(/\(/g) || []).length < (candidate.match(/\)/g) || []).length) {
            candidate = candidate.slice(0, -1);
        }
        while (candidate.endsWith(']') && (candidate.match(/\[/g) || []).length < (candidate.match(/\]/g) || []).length) {
            candidate = candidate.slice(0, -1);
        }
        if (!candidate) continue;

        try {
            const parsed = new URL(candidate);
            if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.host) {
                continue;
            }
            if (seen.has(candidate)) continue;
            seen.add(candidate);
            links.push({ url: candidate, host: parsed.host });
        } catch {
            // 忽略非法 URL
        }
    }

    return links;
};

const parsePositiveTtlMinutes = (value, fallback) => {
    const parsed = parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return fallback;
    }
    return Math.min(parsed, 7 * 24 * 60);
};

// 将临时条目到期时间统一钳制在 (now, now + 7天] 范围内，防止畸形 batchExpireAt 或无限续期绕过配额
const clampTempExpireAt = (candidateDate, nowMs, fallbackMinutes = config.quickNotes.defaultTtlMinutes) => {
    const maxExpireMs = nowMs + MAX_TEMP_TTL_MS;
    if (!candidateDate || Number.isNaN(candidateDate.getTime()) || candidateDate.getTime() <= nowMs) {
        return new Date(Math.min(nowMs + fallbackMinutes * 60 * 1000, maxExpireMs));
    }
    return new Date(Math.min(candidateDate.getTime(), maxExpireMs));
};

const getMemoStorageBytes = memo => {
    if (memo?.attachment && Number.isFinite(Number(memo.attachment.size))) {
        return Math.max(0, Number(memo.attachment.size));
    }
    return Buffer.byteLength(memo?.content || '', 'utf8');
};

const isExpiredDoc = (doc, nowMs) => (
    doc.storageType === 'temp' && doc.expireAt && new Date(doc.expireAt).getTime() <= nowMs
);

const resolveUploadMetadata = (req, file) => {
    const relativePath = sanitizeRelativePath(req.body?.relativePath);
    let folderName = sanitizeRelativePath(req.body?.folderName).split('/')[0] || '';
    if (!folderName && relativePath.includes('/')) {
        folderName = relativePath.split('/')[0];
    }

    let originalName = (req.body?.originalName || '').trim();
    if (!originalName && file.originalname) {
        originalName = fixEncoding(file.originalname);
    }
    if (!originalName) {
        originalName = file.filename;
    }

    return {
        relativePath,
        folderName,
        originalName,
        mimetype: file.mimetype || 'application/octet-stream',
        fileUrl: `${getBaseUrl(req)}/uploads/stash/${file.filename}`
    };
};

const formatQuickMemoDto = (memo, nowMs = Date.now()) => {
    const idStr = String(memo._id);
    const expireAtIso = memo.expireAt ? new Date(memo.expireAt).toISOString() : null;
    const remainingSeconds = memo.storageType === 'temp' && memo.expireAt && !memo.isDeleted
        ? Math.max(0, Math.floor((new Date(memo.expireAt).getTime() - nowMs) / 1000))
        : null;

    const attachment = memo.attachment
        ? {
            filename: memo.attachment.filename,
            originalName: fixEncoding(memo.attachment.originalName),
            relativePath: fixEncoding(memo.attachment.relativePath || ''),
            folderName: fixEncoding(memo.attachment.folderName || ''),
            size: Number(memo.attachment.size) || 0,
            mimetype: memo.attachment.mimetype || 'application/octet-stream',
            url: memo.attachment.url
        }
        : null;

    return {
        _id: idStr,
        id: idStr,
        kind: memo.kind,
        content: memo.content || '',
        links: Array.isArray(memo.links)
            ? memo.links.map(l => ({ url: l.url, host: l.host || '' }))
            : [],
        attachment,
        storageType: memo.storageType,
        expireAt: expireAtIso,
        remainingSeconds,
        convertedNoteId: memo.convertedNoteId ? String(memo.convertedNoteId) : null,
        isDeleted: Boolean(memo.isDeleted),
        createdAt: memo.createdAt,
        updatedAt: memo.updatedAt
    };
};

const formatLegacyStashDto = (file, nowMs = Date.now()) => {
    const idStr = String(file._id);
    const originalName = fixEncoding(file.originalName);
    const relativePath = fixEncoding(file.relativePath || '');
    const folderName = fixEncoding(file.folderName || '');
    const expireAtIso = file.expireAt ? new Date(file.expireAt).toISOString() : null;
    const remainingSeconds = file.storageType === 'temp' && file.expireAt
        ? Math.max(0, Math.floor((new Date(file.expireAt).getTime() - nowMs) / 1000))
        : null;

    return {
        _id: idStr,
        id: idStr,
        kind: isImageAttachment(file.mimetype, originalName) ? 'image' : 'file',
        content: '',
        links: [],
        attachment: {
            filename: file.filename,
            originalName,
            relativePath,
            folderName,
            size: Number(file.size) || 0,
            mimetype: file.mimetype || 'application/octet-stream',
            url: file.url
        },
        storageType: file.storageType,
        expireAt: expireAtIso,
        remainingSeconds,
        convertedNoteId: file.convertedNoteId ? String(file.convertedNoteId) : null,
        legacySource: 'stash',
        isDeleted: false,
        createdAt: file.createdAt,
        updatedAt: file.updatedAt
    };
};

const deriveNoteTitle = (requestedTitle, memoOrStash) => {
    if (typeof requestedTitle === 'string' && requestedTitle.trim()) {
        return requestedTitle.trim().slice(0, 200);
    }

    const attachmentName = memoOrStash.attachment?.originalName || memoOrStash.originalName;
    if (attachmentName) {
        return fixEncoding(attachmentName).slice(0, 200);
    }

    const firstLine = String(memoOrStash.content || '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .find(Boolean);
    if (firstLine) {
        return firstLine.slice(0, 40);
    }

    return '随心记转存笔记';
};

// 同时兼容顶层目录名与嵌套相对路径（如 a/b），防止操作子目录时波及父级或兄弟目录
const buildFolderScopeFilter = (folderName, rawFolderName, { folderField, relativePathField }) => {
    const cleanPath = String(folderName || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const rawClean = String(rawFolderName || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const conditions = [];

    if (cleanPath.includes('/')) {
        conditions.push({ [relativePathField]: { $regex: `^${escapeRegExp(cleanPath)}/` } });
        if (rawClean && rawClean !== cleanPath) {
            conditions.push({ [relativePathField]: { $regex: `^${escapeRegExp(rawClean)}/` } });
        }
    } else {
        conditions.push({ [folderField]: cleanPath });
        conditions.push({ [relativePathField]: { $regex: `^${escapeRegExp(cleanPath)}/` } });
        if (rawClean && rawClean !== cleanPath) {
            conditions.push({ [folderField]: rawClean });
            conditions.push({ [relativePathField]: { $regex: `^${escapeRegExp(rawClean)}/` } });
        }
    }
    return { $or: conditions };
};

// 统一流式打包目录为 ZIP，支持重名去重与客户端断连 abort 释放磁盘流
const streamFolderZipArchive = async ({ res, folderName, entries, stashDir }) => {
    const archive = new ZipArchive({ zlib: { level: 6 } });
    const displayName = folderName.includes('/') ? folderName.split('/').pop() : folderName;
    buildZipDownloadHeaders(res, displayName);

    archive.on('error', err => {
        console.error('[FolderZip] ZIP 打包流异常:', err);
        if (!res.headersSent) {
            res.status(500).json({ code: 500, message: '打包下载文件夹失败' });
        } else {
            res.destroy(err);
        }
    });
    if (typeof res.on === 'function') {
        res.on('close', () => {
            if (!res.writableEnded) {
                archive.abort();
            }
        });
    }

    archive.pipe(res);

    const usedEntryNames = new Set();
    for (const item of entries) {
        const filePath = path.join(stashDir, path.basename(item.filename));
        if (fs.existsSync(filePath)) {
            const safeOriginal = fixEncoding(item.originalName);
            const safeRelative = fixEncoding(item.relativePath);
            let entryName = normalizeZipEntryPath(safeRelative || `${folderName}/${safeOriginal}`, safeOriginal);
            if (usedEntryNames.has(entryName)) {
                entryName = `${item.id}-${entryName}`;
            }
            usedEntryNames.add(entryName);
            archive.file(filePath, { name: entryName });
        }
    }

    await archive.finalize();
};

module.exports = {
    execLean,
    fixEncoding,
    getBaseUrl,
    safeUnlink,
    sanitizeRelativePath,
    normalizeZipEntryPath,
    buildZipDownloadHeaders,
    isImageAttachment,
    extractHttpLinks,
    parsePositiveTtlMinutes,
    clampTempExpireAt,
    getMemoStorageBytes,
    isExpiredDoc,
    resolveUploadMetadata,
    formatQuickMemoDto,
    formatLegacyStashDto,
    deriveNoteTitle,
    buildFolderScopeFilter,
    streamFolderZipArchive
};

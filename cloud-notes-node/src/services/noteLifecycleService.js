const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('archiver');
const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const NoteHistory = require('../models/NoteHistory');
const NoteChunk = require('../models/NoteChunk');
const config = require('../config');
const AppError = require('../utils/AppError');
const { safeUnlink } = require('../utils/stashHelpers');
const { escapeRegExp } = require('../utils/regexHelpers');
const { invalidateUserSemanticCache } = require('./semanticRelationService');
const { invalidateUserVectorCache } = require('./vectorCacheService');

const DEFAULT_TRASH_RETENTION_DAYS = 30;
const UPLOAD_NOTE_IMAGE_RE = /\/uploads\/notes\/([A-Za-z0-9._-]+\.(?:png|jpe?g|gif|webp))/gi;
const EXPORT_NOTE_UPLOAD_RE = /(?:https?:\/\/[^/\s)]+)?\/uploads\/notes\/([A-Za-z0-9._-]+)/g;

// 从正文或快照提取合法的本地笔记图片文件名，防止路径穿越
const extractNoteUploadFilenames = text => {
    if (typeof text !== 'string' || !text.includes('/uploads/notes/')) {
        return [];
    }
    const found = new Set();
    let match;
    UPLOAD_NOTE_IMAGE_RE.lastIndex = 0;
    while ((match = UPLOAD_NOTE_IMAGE_RE.exec(text)) !== null) {
        const cleanName = path.basename(match[1]);
        if (cleanName && cleanName === match[1]) {
            found.add(cleanName);
        }
    }
    return Array.from(found);
};

// 回收全库已无任何剩余笔记或历史快照引用的 /uploads/notes 孤儿图片
const reclaimOrphanNoteImages = async candidateFilenames => {
    if (!candidateFilenames || candidateFilenames.length === 0) {
        return 0;
    }
    const notesUploadDir = path.join(config.uploads.path, 'notes');
    let reclaimedCount = 0;
    for (const filename of candidateFilenames) {
        const refRegex = new RegExp(`/uploads/notes/${escapeRegExp(filename)}(?![A-Za-z0-9._-])`, 'i');
        const [noteRef, historyRef] = await Promise.all([
            typeof Note.exists === 'function' ? Note.exists({ content: refRegex }) : null,
            typeof NoteHistory.exists === 'function' ? NoteHistory.exists({ content: refRegex }) : null
        ]);
        if (noteRef || historyRef) continue;
        const targetPath = path.join(notesUploadDir, filename);
        if (await safeUnlink(targetPath)) {
            reclaimedCount += 1;
        }
    }
    return reclaimedCount;
};

const sanitizeZipSegment = raw => {
    const cleaned = String(raw || 'untitled')
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/^\.+/, '_')
        .trim();
    return cleaned || 'untitled';
};

const collectTrashDescendantIds = async (rootIds, userId) => {
    const allIds = [];
    let currentParentIds = [...rootIds];
    while (currentParentIds.length > 0) {
        const children = await Note.find({
            userId,
            parentId: { $in: currentParentIds },
            isDeleted: true
        })
            .select('_id')
            .lean();
        const childIds = children.map(c => c._id);
        allIds.push(...childIds);
        currentParentIds = childIds;
    }
    return allIds;
};

const purgeNotesByIds = async (ids, userIdsToInvalidate = []) => {
    if (!ids || ids.length === 0) {
        return 0;
    }
    const candidateImages = new Set();
    if (typeof Note.find === 'function') {
        const [noteDocs, historyDocs] = await Promise.all([
            Note.find({ _id: { $in: ids } }).select('content').lean().catch(() => []),
            typeof NoteHistory.find === 'function'
                ? NoteHistory.find({ noteId: { $in: ids } }).select('content').lean().catch(() => [])
                : []
        ]);
        for (const doc of noteDocs || []) {
            for (const name of extractNoteUploadFilenames(doc?.content)) {
                candidateImages.add(name);
            }
        }
        for (const doc of historyDocs || []) {
            for (const name of extractNoteUploadFilenames(doc?.content)) {
                candidateImages.add(name);
            }
        }
    }

    const [noteDeleteRes] = await Promise.all([
        Note.deleteMany({ _id: { $in: ids } }),
        NoteHistory.deleteMany({ noteId: { $in: ids } }),
        NoteChunk.deleteMany({ noteId: { $in: ids } })
    ]);
    await reclaimOrphanNoteImages(Array.from(candidateImages));
    for (const uId of userIdsToInvalidate) {
        invalidateUserSemanticCache(uId);
        invalidateUserVectorCache(uId);
    }
    return noteDeleteRes?.deletedCount || ids.length;
};

/**
 * 彻底物理删除回收站中的单篇笔记或目录及其全部关联快照与向量切片
 * 注：软删除时已同步扣减 Tag.count，此处不再重复扣减以保持计数对称
 */
const permanentlyDeleteNote = async (userId, noteId) => {
    const target = await Note.findOne({ _id: noteId, userId, isDeleted: true });
    if (!target) {
        throw new AppError('回收站中未找到该笔记或目录', 404);
    }

    const idsToPurge = [target._id];
    if (target.type === 'folder') {
        const descendantIds = await collectTrashDescendantIds([target._id], userId);
        idsToPurge.push(...descendantIds);
    }

    const deletedCount = await purgeNotesByIds(idsToPurge, [userId]);
    return { deletedCount };
};

/**
 * 一键清空当前用户回收站并级联清理关联历史快照与向量切片
 */
const emptyUserTrash = async userId => {
    const trashed = await Note.find({ userId, isDeleted: true }).select('_id').lean();
    const ids = trashed.map(item => item._id);
    if (ids.length === 0) {
        return { deletedCount: 0 };
    }
    const deletedCount = await purgeNotesByIds(ids, [userId]);
    return { deletedCount };
};

/**
 * 定时物理清除超出保留天数的回收站记录
 */
const purgeExpiredTrashNotes = async (retentionDays = DEFAULT_TRASH_RETENTION_DAYS) => {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const expiredNotes = await Note.find({
        isDeleted: true,
        deletedAt: { $lte: cutoff }
    })
        .select('_id userId')
        .lean();

    if (expiredNotes.length === 0) {
        return 0;
    }

    const ids = expiredNotes.map(n => n._id);
    const userIds = Array.from(new Set(expiredNotes.map(n => String(n.userId))));
    return await purgeNotesByIds(ids, userIds);
};

/**
 * 将整个笔记本的非加密 Markdown 笔记按目录树流式导出为 ZIP 备份包
 */
const exportNotebookMarkdownZip = async (userId, notebookId, res) => {
    const notebook = await Notebook.findOne({ _id: notebookId, userId, isDeleted: false }).lean();
    if (!notebook) {
        throw new AppError('笔记本不存在', 404);
    }

    const nodes = await Note.find({ userId, notebookId, isDeleted: false })
        .select('_id title content type parentId isEncrypted updatedAt')
        .lean();

    const folderMap = new Map();
    for (const node of nodes) {
        if (node.type === 'folder') {
            folderMap.set(String(node._id), node);
        }
    }

    const resolveFolderPath = parentId => {
        const segments = [];
        const visited = new Set();
        let cur = parentId ? String(parentId) : null;
        while (cur && folderMap.has(cur) && !visited.has(cur)) {
            visited.add(cur);
            const folder = folderMap.get(cur);
            segments.unshift(sanitizeZipSegment(folder.title));
            cur = folder.parentId ? String(folder.parentId) : null;
        }
        return segments.join('/');
    };

    const archive = new ZipArchive({ zlib: { level: 6 } });
    const safeName = sanitizeZipSegment(notebook.name);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(`${safeName}-backup.zip`)}`
    );
    archive.on('error', err => {
        console.error('[NoteLifecycle] 笔记本导出 ZIP 流异常:', err.message);
        if (!res.headersSent) {
            res.status(500).json({ code: 500, message: '导出笔记本压缩包失败' });
        } else {
            res.destroy(err);
        }
    });
    res.on('close', () => {
        if (!res.writableEnded) {
            archive.abort();
        }
    });
    archive.pipe(res);

    const usedPaths = new Set();
    let exportedCount = 0;
    let skippedEncrypted = 0;

    for (const node of nodes) {
        if (node.type !== 'note') continue;
        if (node.isEncrypted) {
            skippedEncrypted += 1;
            continue;
        }
        const dirPath = resolveFolderPath(node.parentId);
        const baseName = sanitizeZipSegment(node.title || '无标题笔记');
        let relPath = dirPath ? `${dirPath}/${baseName}.md` : `${baseName}.md`;
        let suffix = 1;
        while (usedPaths.has(relPath.toLowerCase())) {
            relPath = dirPath ? `${dirPath}/${baseName}-${suffix}.md` : `${baseName}-${suffix}.md`;
            suffix += 1;
        }
        usedPaths.add(relPath.toLowerCase());
        archive.append(node.content || '', { name: relPath });
        exportedCount += 1;
    }

    archive.append(
        JSON.stringify(
            {
                notebook: notebook.name,
                exportedAt: new Date().toISOString(),
                exportedCount,
                skippedEncrypted
            },
            null,
            2
        ),
        { name: 'MANIFEST.json' }
    );

    await archive.finalize();
};

/**
 * 将单篇非加密笔记及其引用的合法 /uploads/notes 媒体资产流式打包为独立 ZIP
 */
const exportNoteZip = async (userId, noteId, res) => {
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false }).lean();
    if (!note) {
        throw new AppError('笔记不存在或已被删除', 404);
    }
    if (note.isEncrypted) {
        throw new AppError('加密笔记不支持服务端直接导出 ZIP，请在客户端解锁后导出', 400);
    }

    const archive = new ZipArchive({ zlib: { level: 9 } });
    const safeTitle = sanitizeZipSegment(note.title || '无标题笔记');
    const zipFilename = `${safeTitle}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(zipFilename)}"; filename*=UTF-8''${encodeURIComponent(zipFilename)}`
    );
    archive.on('error', err => {
        console.error('[NoteLifecycle] 单篇笔记导出 ZIP 流异常:', err.message);
        if (!res.headersSent) {
            res.status(500).json({ code: 500, message: '导出笔记压缩包失败' });
        } else {
            res.destroy(err);
        }
    });
    res.on('close', () => {
        if (!res.writableEnded) {
            archive.abort();
        }
    });
    archive.pipe(res);

    const content = note.content || '';
    const notesUploadDir = path.resolve(config.uploads.path, 'notes');
    const addedFiles = new Set();

    EXPORT_NOTE_UPLOAD_RE.lastIndex = 0;
    let match;
    while ((match = EXPORT_NOTE_UPLOAD_RE.exec(content)) !== null) {
        const rawFilename = match[1];
        const cleanFilename = path.basename(rawFilename);
        if (!cleanFilename || cleanFilename !== rawFilename || cleanFilename.includes('..')) {
            continue;
        }
        if (addedFiles.has(cleanFilename)) continue;

        const diskPath = path.resolve(notesUploadDir, cleanFilename);
        if (!diskPath.startsWith(`${notesUploadDir}${path.sep}`)) continue;

        try {
            const stat = await fs.promises.stat(diskPath);
            if (stat.isFile()) {
                archive.file(diskPath, { name: `assets/${cleanFilename}` });
                addedFiles.add(cleanFilename);
            }
        } catch {
            // 磁盘资产已不存在时跳过打包，避免中断整篇正文导出
        }
    }

    const rewrittenContent = content.replace(EXPORT_NOTE_UPLOAD_RE, (_full, filename) => {
        const clean = path.basename(filename);
        return addedFiles.has(clean) ? `./assets/${clean}` : _full;
    });
    archive.append(rewrittenContent, { name: `${safeTitle}.md` });

    await archive.finalize();
};

module.exports = {
    permanentlyDeleteNote,
    emptyUserTrash,
    purgeExpiredTrashNotes,
    exportNotebookMarkdownZip,
    exportNoteZip,
    extractNoteUploadFilenames,
    reclaimOrphanNoteImages
};

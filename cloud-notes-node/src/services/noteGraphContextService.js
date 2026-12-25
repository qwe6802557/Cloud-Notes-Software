const mongoose = require('mongoose');
const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const noteLinkService = require('./noteLinkService');
const noteMutationService = require('./noteMutationService');
const notebookService = require('./notebookService');
const { indexSingleNote } = require('./ragIndexService');
const AppError = require('../utils/AppError');

const DEFAULT_APPEND_SEPARATOR = '\n\n---\n\n';
const MAX_SUMMARY_LENGTH = 180;

/**
 * 提取 Markdown 正文的精简纯文本摘要（用于 1-hop 出链预览）
 */
const extractPlainSummary = (content, maxLen = MAX_SUMMARY_LENGTH) => {
    if (!content || typeof content !== 'string') return '';
    const cleaned = content
        .replace(/```[\s\S]*?```/g, ' [代码块] ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/[*_`>~]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (cleaned.length <= maxLen) return cleaned;
    return `${cleaned.slice(0, maxLen)}...`;
};

/**
 * 解析目标可访问笔记本（支持 ID 或精确名称，PAT 模式下严格阻断加密安全箱笔记本）
 */
const resolveAccessibleNotebook = async (userId, { notebookId, notebook } = {}, options = {}) => {
    const excludeEncrypted = Boolean(options.excludeEncrypted);
    const baseFilter = { userId, isDeleted: false };

    let target = null;
    const rawId = typeof notebookId === 'string' && notebookId.trim() ? notebookId.trim() : '';
    const rawName = typeof notebook === 'string' && notebook.trim() ? notebook.trim() : '';

    if (rawId && mongoose.Types.ObjectId.isValid(rawId)) {
        target = await Notebook.findOne({ ...baseFilter, _id: rawId }).lean();
        if (!target) {
            throw new AppError('目标笔记本不存在', 404);
        }
    } else if (rawName) {
        if (mongoose.Types.ObjectId.isValid(rawName)) {
            target = await Notebook.findOne({ ...baseFilter, _id: rawName }).lean();
        }
        if (!target) {
            target = await Notebook.findOne({ ...baseFilter, name: rawName }).lean();
        }
        if (!target) {
            throw new AppError(`未找到名为「${rawName}」的笔记本`, 404);
        }
    } else {
        const defaultQuery = excludeEncrypted
            ? { ...baseFilter, isEncrypted: { $ne: true } }
            : baseFilter;
        target = await Notebook.findOne(defaultQuery)
            .sort({ isDefault: -1, sort: 1, createdAt: 1 })
            .lean();
        if (!target) {
            throw new AppError('未找到可用的非加密笔记本', 404);
        }
    }

    if (excludeEncrypted && target.isEncrypted) {
        throw new AppError('个人访问令牌无权访问或写入加密安全箱笔记本', 403);
    }

    return target;
};

/**
 * 读取单篇非加密笔记正文及其 1-hop 双向链接（出链摘要 + 反链上下文）
 */
const getNoteWithGraph = async (userId, noteId, options = {}) => {
    const excludeEncrypted = Boolean(options.excludeEncrypted);
    if (!noteId || !mongoose.Types.ObjectId.isValid(String(noteId))) {
        throw new AppError('笔记 ID 格式无效', 400);
    }

    const note = await noteMutationService.getNote(userId, noteId, { excludeEncrypted });
    if (note.type === 'folder') {
        throw new AppError('目标节点为目录而非笔记文档', 400);
    }

    let notebookInfo = null;
    if (note.notebookId) {
        notebookInfo = await Notebook.findOne({
            _id: note.notebookId,
            userId,
            isDeleted: false
        }).select('_id name color isEncrypted').lean();
        if (excludeEncrypted && notebookInfo?.isEncrypted) {
            throw new AppError('个人访问令牌无权访问加密安全箱内容', 403);
        }
    }

    const encryptedGuard = excludeEncrypted ? { isEncrypted: { $ne: true } } : {};
    const outlinkIds = Array.isArray(note.outlinks) ? note.outlinks : [];

    const [outlinkDocs, backlinkResult] = await Promise.all([
        outlinkIds.length > 0
            ? Note.find({
                _id: { $in: outlinkIds },
                userId,
                isDeleted: false,
                type: 'note',
                ...encryptedGuard
            })
                .populate('notebookId', 'name color isEncrypted')
                .select('_id title content notebookId updatedAt isEncrypted')
                .lean()
            : Promise.resolve([]),
        noteLinkService.getBacklinksWithContext(userId, note._id, { excludeEncrypted })
    ]);

    const outlinks = outlinkDocs
        .filter(doc => !(excludeEncrypted && (doc.isEncrypted || doc.notebookId?.isEncrypted)))
        .map(doc => ({
            id: doc._id.toString(),
            title: doc.title,
            notebookId: doc.notebookId?._id ? doc.notebookId._id.toString() : null,
            notebookName: doc.notebookId?.name || '默认笔记本',
            updatedAt: doc.updatedAt,
            summary: extractPlainSummary(doc.content)
        }));

    const backlinks = (backlinkResult.backlinks || []).map(item => ({
        id: item._id.toString(),
        title: item.title,
        notebookId: item.notebook?._id ? item.notebook._id.toString() : null,
        notebookName: item.notebook?.name || '默认笔记本',
        updatedAt: item.updatedAt,
        snippet: item.snippet || ''
    }));

    const unresolvedBacklinks = (backlinkResult.unresolvedBacklinks || []).map(item => ({
        id: item._id.toString(),
        title: item.title,
        notebookName: item.notebook?.name || '默认笔记本',
        snippet: item.snippet || ''
    }));

    return {
        note: {
            id: note._id.toString(),
            title: note.title,
            notebookId: notebookInfo?._id ? notebookInfo._id.toString() : (note.notebookId ? note.notebookId.toString() : null),
            notebookName: notebookInfo?.name || '默认笔记本',
            content: note.content || '',
            contentVersion: note.contentVersion || 1,
            updatedAt: note.updatedAt,
            outlinkCount: outlinks.length,
            backlinkCount: backlinks.length,
            unresolvedLinks: Array.isArray(note.unresolvedLinks) ? note.unresolvedLinks : []
        },
        outlinks,
        backlinks,
        unresolvedBacklinks
    };
};

/**
 * 创建或按标题/clientId 追加与更新非加密笔记（支持自动定位或创建目标子目录，并异步更新 1024 维向量索引）
 */
const createOrAppendNote = async (userId, user, payload = {}, options = {}) => {
    const excludeEncrypted = Boolean(options.excludeEncrypted);
    const cleanTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
    const rawContent = typeof payload.content === 'string' ? payload.content : '';
    const mode = ['append', 'create', 'overwrite'].includes(payload.mode) ? payload.mode : 'append';
    const separator = typeof payload.separator === 'string' ? payload.separator : DEFAULT_APPEND_SEPARATOR;
    const cleanClientId = typeof payload.clientId === 'string' && payload.clientId.trim()
        ? payload.clientId.trim()
        : null;

    if (!cleanTitle) {
        throw new AppError('笔记标题不能为空', 400);
    }

    const targetNotebook = await resolveAccessibleNotebook(
        userId,
        { notebookId: payload.notebookId, notebook: payload.notebook },
        { excludeEncrypted }
    );

    let resolvedParentId = null;
    let resolvedFolder = null;
    const folderName = typeof payload.folder === 'string' ? payload.folder.trim() : '';

    if (payload.parentId && mongoose.Types.ObjectId.isValid(String(payload.parentId))) {
        const parentNode = await Note.findOne({
            _id: payload.parentId,
            userId,
            notebookId: targetNotebook._id,
            type: 'folder',
            isDeleted: false
        }).lean();
        if (!parentNode) {
            throw new AppError('目标父目录不存在', 404);
        }
        if (excludeEncrypted && parentNode.isEncrypted) {
            throw new AppError('个人访问令牌无权写入加密安全箱目录', 403);
        }
        resolvedParentId = parentNode._id;
        resolvedFolder = { id: parentNode._id.toString(), name: parentNode.title };
    } else if (folderName) {
        let folderNode = await Note.findOne({
            userId,
            notebookId: targetNotebook._id,
            parentId: null,
            type: 'folder',
            title: folderName,
            isDeleted: false
        }).lean();

        if (folderNode) {
            if (excludeEncrypted && folderNode.isEncrypted) {
                throw new AppError(`目录「${folderName}」位于加密安全箱中，拒绝访问`, 403);
            }
        } else {
            const createdFolder = await noteMutationService.createNote(
                userId,
                {
                    title: folderName,
                    type: 'folder',
                    notebookId: targetNotebook._id,
                    parentId: null
                },
                { excludeEncrypted }
            );
            folderNode = createdFolder.note;
        }
        resolvedParentId = folderNode._id;
        resolvedFolder = { id: folderNode._id.toString(), name: folderNode.title };
    }

    let existingNote = null;
    if (mode !== 'create') {
        if (cleanClientId) {
            existingNote = await Note.findOne({
                userId,
                clientId: cleanClientId,
                type: 'note',
                isDeleted: false
            }).lean();
        }
        if (!existingNote) {
            existingNote = await Note.findOne({
                userId,
                notebookId: targetNotebook._id,
                parentId: resolvedParentId,
                type: 'note',
                title: cleanTitle,
                isDeleted: false
            }).sort({ updatedAt: -1 }).lean();
        }
    }

    if (existingNote) {
        if (excludeEncrypted && existingNote.isEncrypted) {
            throw new AppError('目标同名笔记属于加密安全箱，个人访问令牌无权修改', 403);
        }

        const nextContent = mode === 'overwrite'
            ? rawContent
            : (existingNote.content?.trim()
                ? `${existingNote.content.trimEnd()}${separator}${rawContent}`
                : rawContent);

        const updated = await noteMutationService.updateNote(
            userId,
            existingNote._id,
            {
                title: cleanTitle,
                content: nextContent,
                saveType: 'manual'
            },
            user,
            { excludeEncrypted }
        );

        return {
            action: mode === 'overwrite' ? 'overwritten' : 'appended',
            note: updated.note,
            notebook: { id: targetNotebook._id.toString(), name: targetNotebook.name },
            folder: resolvedFolder
        };
    }

    const created = await noteMutationService.createNote(
        userId,
        {
            title: cleanTitle,
            content: rawContent,
            notebookId: targetNotebook._id,
            parentId: resolvedParentId,
            type: 'note',
            clientId: cleanClientId
        },
        { excludeEncrypted }
    );

    if (created.note && user && rawContent.trim()) {
        indexSingleNote(created.note._id, user).catch(err => {
            console.warn('[NoteGraphContextService] 新建笔记异步建索引失败:', err.message);
        });
    }

    return {
        action: 'created',
        note: created.note,
        notebook: { id: targetNotebook._id.toString(), name: targetNotebook.name },
        folder: resolvedFolder
    };
};

/**
 * 列出用户所有可访问的非加密笔记本及其根目录结构
 */
const listAccessibleNotebooksAndFolders = async (userId, options = {}) => {
    const excludeEncrypted = Boolean(options.excludeEncrypted);
    const notebooks = await notebookService.getUserNotebooks(userId, { excludeEncrypted });
    if (notebooks.length === 0) {
        return [];
    }

    const folders = await Note.find({
        userId,
        type: 'folder',
        isDeleted: false,
        parentId: null,
        notebookId: { $in: notebooks.map(nb => nb._id) },
        ...(excludeEncrypted ? { isEncrypted: { $ne: true } } : {})
    })
        .select('_id title notebookId')
        .sort({ sort: 1, title: 1 })
        .lean();

    const folderMap = new Map();
    for (const f of folders) {
        const key = String(f.notebookId);
        if (!folderMap.has(key)) folderMap.set(key, []);
        folderMap.get(key).push({ id: f._id.toString(), name: f.title });
    }

    return notebooks.map(nb => ({
        id: nb._id.toString(),
        name: nb.name,
        description: nb.description || '',
        isDefault: Boolean(nb.isDefault),
        noteCount: nb.noteCount || 0,
        folders: folderMap.get(nb._id.toString()) || []
    }));
};

module.exports = {
    extractPlainSummary,
    resolveAccessibleNotebook,
    getNoteWithGraph,
    createOrAppendNote,
    listAccessibleNotebooksAndFolders
};

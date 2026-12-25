const mongoose = require('mongoose');
const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const AppError = require('../utils/AppError');
const { computeNoteContentHash } = require('../utils/noteHash');
const { escapeRegExp } = require('../utils/regexHelpers');

const MAX_DICTIONARY_LIMIT = 5000;
const MAX_INDEX_SYNC_LIMIT = 2000;

const stripMarkdown = (md = '') => {
    return String(md || '')
        .replace(/!\[.*?\]\(.*?\)/g, '')
        .replace(/\[(.*?)\]\(.*?\)/g, '$1')
        .replace(/\[\[(.*?)(?:\|.*?)?\]\]/g, '$1')
        .replace(/`{1,3}[\s\S]*?`{1,3}/g, '')
        .replace(/#+\s+/g, '')
        .replace(/(\*\*|__)(.*?)\1/g, '$2')
        .replace(/(\*|_)(.*?)\1/g, '$2')
        .replace(/>\s+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
};

// 全文关键词搜索：转义正则元字符防 ReDoS，并排除加密笔记正文防密文泄露
const searchNotes = async (userId, rawQuery, options = {}) => {
    const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
    if (!query) {
        throw new AppError('请提供搜索关键词', 400);
    }

    const escaped = escapeRegExp(query);
    const findQuery = {
        userId,
        isDeleted: false,
        ...(options.excludeEncrypted ? { isEncrypted: { $ne: true } } : {}),
        $or: [
            { title: { $regex: escaped, $options: 'i' } },
            { isEncrypted: { $ne: true }, content: { $regex: escaped, $options: 'i' } }
        ]
    };
    const notes = await Note.find(findQuery)
        .sort('-updatedAt')
        .limit(20)
        .select('title content isEncrypted updatedAt createdAt notebookId type parentId')
        .populate('notebookId', 'name')
        .lean();

    const lowerQuery = query.toLowerCase();
    return notes.map(item => {
        let snippet = '';
        if (!item.isEncrypted && item.content) {
            const lowerContent = item.content.toLowerCase();
            const matchIndex = lowerContent.indexOf(lowerQuery);
            if (matchIndex >= 0) {
                const start = Math.max(0, matchIndex - 30);
                const end = Math.min(item.content.length, matchIndex + query.length + 50);
                snippet = (start > 0 ? '...' : '') + item.content.slice(start, end).replace(/\s+/g, ' ') + (end < item.content.length ? '...' : '');
            } else {
                snippet = item.content.slice(0, 80).replace(/\s+/g, ' ') + (item.content.length > 80 ? '...' : '');
            }
        }

        return {
            _id: item._id,
            title: item.title,
            notebook: item.notebookId ? { _id: item.notebookId._id, name: item.notebookId.name } : null,
            snippet,
            updatedAt: item.updatedAt,
            createdAt: item.createdAt,
            type: item.type
        };
    });
};

const suggestNoteLinks = async (userId, keyword = '', options = {}) => {
    const trimmed = String(keyword || '').trim();
    const query = {
        userId,
        isDeleted: false,
        type: 'note',
        ...(options.excludeEncrypted ? { isEncrypted: { $ne: true } } : {})
    };

    if (trimmed) {
        query.title = { $regex: escapeRegExp(trimmed), $options: 'i' };
    }

    const notes = await Note.find(query)
        .select('_id title notebookId updatedAt backlinkCount isEncrypted content rawContent')
        .populate('notebookId', 'name color')
        .sort({ backlinkCount: -1, updatedAt: -1 })
        .limit(15)
        .lean();

    return notes.map(n => ({
        _id: n._id,
        title: n.title,
        notebookName: n.notebookId?.name || '默认笔记本',
        notebookColor: n.notebookId?.color || '#3b82f6',
        updatedAt: n.updatedAt,
        backlinkCount: n.backlinkCount || 0,
        snippet: n.isEncrypted ? '' : stripMarkdown(n.content || n.rawContent || '').slice(0, 180)
    }));
};

const getNoteDictionary = async (userId, options = {}) => {
    const notes = await Note.find({
        userId,
        isDeleted: false,
        type: 'note',
        ...(options.excludeEncrypted ? { isEncrypted: { $ne: true } } : {})
    })
        .select('_id title notebookId updatedAt')
        .populate('notebookId', 'name color')
        .sort({ updatedAt: -1 })
        .limit(MAX_DICTIONARY_LIMIT)
        .lean();

    return notes
        .filter(n => n.title && n.title.trim().length >= 2)
        .map(n => ({
            _id: n._id,
            title: n.title.trim(),
            notebookName: n.notebookId?.name || '默认笔记本',
            notebookColor: n.notebookId?.color || '#3b82f6',
            updatedAt: n.updatedAt
        }));
};

const syncNoteIndex = async (userId, since, options = {}) => {
    const query = {
        userId,
        isDeleted: false,
        type: 'note',
        ...(options.excludeEncrypted ? { isEncrypted: { $ne: true } } : {})
    };

    if (since) {
        const sinceDate = new Date(since);
        if (!Number.isNaN(sinceDate.getTime())) {
            query.updatedAt = { $gt: sinceDate };
        }
    }

    const notes = await Note.find(query)
        .select('_id title content rawContent isEncrypted notebookId updatedAt createdAt isStarred')
        .populate('notebookId', 'name color')
        .sort({ updatedAt: -1 })
        .limit(MAX_INDEX_SYNC_LIMIT)
        .lean();

    const items = notes.map(n => {
        const raw = n.isEncrypted ? '' : (n.rawContent || n.content || '');
        const cleanText = stripMarkdown(raw);
        return {
            id: n._id.toString(),
            title: n.title || '无标题笔记',
            snippet: cleanText.slice(0, 300),
            notebookId: n.notebookId?._id?.toString() || '',
            notebookName: n.notebookId?.name || '默认笔记本',
            notebookColor: n.notebookId?.color || '#3b82f6',
            updatedAt: n.updatedAt,
            createdAt: n.createdAt,
            isStarred: Boolean(n.isStarred)
        };
    });

    return {
        items,
        serverTime: new Date().toISOString()
    };
};

const deltaSyncNotes = async (userId, queryParams = {}) => {
    const { since, cursorId, limit, includeContent = 'true' } = queryParams;
    const rawLimit = parseInt(limit, 10);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 200;
    const shouldIncludeContent = includeContent !== 'false';

    const query = { userId };

    if (since) {
        const sinceDate = new Date(since);
        if (!Number.isNaN(sinceDate.getTime())) {
            if (cursorId && mongoose.Types.ObjectId.isValid(cursorId)) {
                const cursorObjectId = new mongoose.Types.ObjectId(cursorId);
                query.$or = [
                    { updatedAt: { $gt: sinceDate } },
                    { updatedAt: sinceDate, _id: { $gt: cursorObjectId } }
                ];
            } else {
                query.updatedAt = { $gt: sinceDate };
            }
        }
    }

    const serverTime = new Date().toISOString();
    const selectFields = [
        '_id', 'title', 'type', 'notebookId', 'parentId', 'order', 'tags',
        'isStarred', 'isArchived', 'isDeleted', 'deletedAt', 'isEncrypted',
        'encryptedData', 'contentVersion', 'contentUpdatedAt', 'contentHash',
        'clientId', 'createdAt', 'updatedAt', 'lastOpenedAt'
    ];
    if (shouldIncludeContent) {
        selectFields.push('content', 'rawContent');
    }

    const [docs, activeNotebooks] = await Promise.all([
        Note.find(query)
            .sort({ updatedAt: 1, _id: 1 })
            .limit(safeLimit + 1)
            .select(selectFields.join(' '))
            .lean(),
        Notebook.find({ userId, isDeleted: false })
            .sort({ isDefault: -1, sort: 1, createdAt: 1 })
            .select('_id name color isEncrypted isDefault')
            .lean()
    ]);

    const hasMore = docs.length > safeLimit;
    const pageDocs = hasMore ? docs.slice(0, safeLimit) : docs;

    const items = pageDocs.map(n => {
        const encrypted = Boolean(n.isEncrypted);
        const item = {
            _id: n._id.toString(),
            id: n._id.toString(),
            title: n.title,
            type: n.type || 'note',
            notebookId: n.notebookId ? n.notebookId.toString() : '',
            parentId: n.parentId ? n.parentId.toString() : null,
            order: n.order || 0,
            tags: Array.isArray(n.tags) ? n.tags.map(t => t.toString()) : [],
            isStarred: Boolean(n.isStarred),
            isArchived: Boolean(n.isArchived),
            isDeleted: Boolean(n.isDeleted),
            deletedAt: n.deletedAt || null,
            isEncrypted: encrypted,
            encryptedData: encrypted ? (n.encryptedData || null) : null,
            contentVersion: n.contentVersion || 1,
            contentUpdatedAt: n.contentUpdatedAt || n.updatedAt,
            contentHash: n.contentHash || '',
            clientId: n.clientId || null,
            createdAt: n.createdAt,
            updatedAt: n.updatedAt,
            lastOpenedAt: n.lastOpenedAt || null
        };

        if (!encrypted && shouldIncludeContent) {
            const noteBody = n.content !== undefined && n.content !== null ? n.content : (n.rawContent || '');
            item.content = n.type === 'folder' ? '' : noteBody;
            if (!item.contentHash) {
                item.contentHash = computeNoteContentHash({
                    title: item.title,
                    content: item.content,
                    isEncrypted: false,
                    encryptedData: null
                });
            }
        } else if (encrypted && !item.contentHash) {
            item.contentHash = computeNoteContentHash({
                title: item.title,
                content: '',
                isEncrypted: true,
                encryptedData: item.encryptedData
            });
        }

        return item;
    });

    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    const nextCursor = hasMore && lastDoc
        ? {
            since: new Date(lastDoc.updatedAt).toISOString(),
            cursorId: lastDoc._id.toString()
        }
        : null;

    const notebooks = activeNotebooks.map(nb => ({
        _id: nb._id.toString(),
        id: nb._id.toString(),
        name: nb.name,
        color: nb.color || '#3b82f6',
        isEncrypted: Boolean(nb.isEncrypted),
        isDefault: Boolean(nb.isDefault)
    }));

    return { items, notebooks, nextCursor, hasMore, serverTime };
};

module.exports = {
    stripMarkdown,
    searchNotes,
    suggestNoteLinks,
    getNoteDictionary,
    syncNoteIndex,
    deltaSyncNotes
};

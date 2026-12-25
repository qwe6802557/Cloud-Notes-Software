const mongoose = require('mongoose');
const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const { escapeRegExp } = require('../utils/regexHelpers');

// 将字符串排序参数（如 "-deletedAt" / "updatedAt"）安全转换为 MongoDB aggregate $sort 对象
const parseSortSpec = (sortInput, defaultSpec = { updatedAt: -1 }) => {
    if (sortInput && typeof sortInput === 'object') {
        return sortInput;
    }
    const raw = String(sortInput || '').trim();
    if (!raw) return defaultSpec;
    const isDesc = raw.startsWith('-');
    const field = isDesc ? raw.slice(1) : raw;
    if (!/^[a-zA-Z0-9_]+$/.test(field)) {
        return defaultSpec;
    }
    return { [field]: isDesc ? -1 : 1 };
};

// 提取列表卡片纯文本摘要，保留 [[双链]] 标记并避免向加密笔记泄露密文
const extractNoteExcerpt = (rawContent, isEncrypted = false) => {
    if (isEncrypted || typeof rawContent !== 'string' || !rawContent.trim()) {
        return '';
    }

    return rawContent
        .slice(0, 480)
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
        .replace(/!\[[^\]]*\]\([^)]*$/g, '[图片]')
        .replace(/!\[[^\]]*$/g, '[图片]')
        .replace(/(?:\[图片\]\s*){2,}/g, '[图片] ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/^>\s?/gm, '')
        .replace(/^[-*+]\s+/gm, '')
        .replace(/(\*\*|__|\*|_|~~|`)/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/!$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);
};

// 构建统一列表投影：数据库侧截取前 420 字符摘要，屏蔽加密与文件夹正文传输
const buildListProjectionStage = (extraFields = {}) => ({
    $project: {
        title: 1,
        type: 1,
        parentId: 1,
        updatedAt: 1,
        createdAt: 1,
        isStarred: 1,
        isEncrypted: 1,
        backlinkCount: 1,
        outlinkCount: { $size: { $ifNull: ['$outlinks', []] } },
        tags: 1,
        notebookId: 1,
        ...extraFields,
        contentHead: {
            $cond: [
                { $or: [{ $eq: ['$isEncrypted', true] }, { $eq: ['$type', 'folder'] }] },
                '',
                { $substrCP: [{ $ifNull: ['$content', ''] }, 0, 420] }
            ]
        }
    }
});

const buildKeywordFilter = keyword => {
    const value = (keyword || '').trim();
    if (!value) return null;
    const escapedValue = escapeRegExp(value);
    return {
        $or: [
            { title: { $regex: escapedValue, $options: 'i' } },
            { isEncrypted: { $ne: true }, content: { $regex: escapedValue, $options: 'i' } }
        ]
    };
};

// 批量聚合文件夹直接子项数量并补齐摘要与双链统计字段
const attachListMetadata = async (rawDocs, userId) => {
    const items = rawDocs.map(doc => (doc.toObject ? doc.toObject() : { ...doc }));
    const folderIds = items
        .filter(item => item.type === 'folder' && item._id)
        .map(item => item._id);

    const childCountMap = new Map();
    if (folderIds.length > 0) {
        const counts = await Note.aggregate([
            {
                $match: {
                    userId: new mongoose.Types.ObjectId(userId),
                    isDeleted: false,
                    parentId: { $in: folderIds }
                }
            },
            {
                $group: {
                    _id: '$parentId',
                    count: { $sum: 1 }
                }
            }
        ]);
        counts.forEach(entry => {
            if (entry._id) {
                childCountMap.set(entry._id.toString(), entry.count);
            }
        });
    }

    return items.map(item => {
        const { contentHead, outlinks, ...rest } = item;
        const sourceText = contentHead !== undefined ? contentHead : item.content;
        const outlinkCount = Number.isFinite(item.outlinkCount)
            ? item.outlinkCount
            : (Array.isArray(outlinks) ? outlinks.length : 0);

        return {
            ...rest,
            isEncrypted: Boolean(item.isEncrypted),
            backlinkCount: Number.isFinite(item.backlinkCount) ? item.backlinkCount : 0,
            outlinkCount,
            excerpt: item.type === 'folder' ? '' : extractNoteExcerpt(sourceText, Boolean(item.isEncrypted)),
            ...(item.type === 'folder' ? { childCount: childCountMap.get(String(item._id)) || 0 } : {})
        };
    });
};

const buildNodeTree = items => {
    const itemMap = new Map();
    const rootNodes = [];

    items.forEach(item => {
        const itemObj = item.toObject ? item.toObject() : item;
        itemMap.set(itemObj._id.toString(), {
            ...itemObj,
            key: itemObj._id.toString(),
            children: []
        });
    });

    items.forEach(item => {
        const id = item._id.toString();
        const node = itemMap.get(id);
        const pId = item.parentId ? item.parentId.toString() : null;

        if (pId && itemMap.has(pId)) {
            itemMap.get(pId).children.push(node);
        } else {
            rootNodes.push(node);
        }
    });

    return rootNodes;
};

const parsePagination = (query = {}) => {
    const parsedLimit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 100);
    const parsedPage = Math.max(parseInt(query.page, 10) || 1, 1);
    return { parsedLimit, skip: (parsedPage - 1) * parsedLimit };
};

const getNotebookNotes = async (userId, notebookId, query = {}, options = {}) => {
    const { parentId, all } = query;
    const keywordFilter = buildKeywordFilter(query.keyword || query.search);

    if (!mongoose.Types.ObjectId.isValid(notebookId)) {
        return { notes: [], tree: [], total: 0 };
    }

    const matchStage = {
        notebookId: new mongoose.Types.ObjectId(notebookId),
        userId: new mongoose.Types.ObjectId(userId),
        isDeleted: false
    };
    if (options.excludeEncrypted) {
        matchStage.isEncrypted = { $ne: true };
    }

    if (keywordFilter) {
        Object.assign(matchStage, keywordFilter);
    } else if (parentId !== undefined && all !== 'true') {
        if (parentId === 'null' || parentId === 'root' || parentId === '') {
            matchStage.parentId = null;
        } else if (mongoose.Types.ObjectId.isValid(parentId)) {
            matchStage.parentId = new mongoose.Types.ObjectId(parentId);
        } else {
            return { notes: [], tree: [], total: 0 };
        }
    }

    const rawNotes = await Note.aggregate([
        { $match: matchStage },
        { $sort: { order: 1, type: -1, updatedAt: -1 } },
        buildListProjectionStage({ order: 1 })
    ]);

    const notes = await attachListMetadata(rawNotes, userId);
    const tree = (parentId !== undefined || keywordFilter) ? notes : buildNodeTree(notes);

    return { notes, tree, total: notes.length };
};

const getStarredNotes = async (userId, query = {}, options = {}) => {
    const { parsedLimit, skip } = parsePagination(query);
    const keywordFilter = buildKeywordFilter(query.keyword || query.search);
    const filter = { userId, isDeleted: false, isStarred: true };
    if (options.excludeEncrypted) filter.isEncrypted = { $ne: true };
    if (keywordFilter) Object.assign(filter, keywordFilter);

    const [rawNotes, total] = await Promise.all([
        Note.aggregate([
            { $match: filter },
            { $sort: parseSortSpec(query.sort, { updatedAt: -1 }) },
            { $skip: skip },
            { $limit: parsedLimit },
            buildListProjectionStage()
        ]),
        Note.countDocuments(filter)
    ]);

    const notes = await attachListMetadata(rawNotes, userId);
    return { notes, results: notes.length, total };
};

const getRecentNotes = async (userId, query = {}, options = {}) => {
    const { parsedLimit, skip } = parsePagination(query);
    const { type, rootOnly, sort } = query;
    const keywordFilter = buildKeywordFilter(query.keyword || query.search);
    const filter = { userId, isDeleted: false };

    if (options.excludeEncrypted) filter.isEncrypted = { $ne: true };
    if (type === 'note' || type === 'folder') filter.type = type;
    if (rootOnly === 'true' || rootOnly === '1') filter.parentId = null;
    if (keywordFilter) Object.assign(filter, keywordFilter);

    const sortSpec = sort === 'updated'
        ? { updatedAt: -1 }
        : { lastOpenedAt: -1, updatedAt: -1 };

    const [rawNotes, total] = await Promise.all([
        Note.aggregate([
            { $match: filter },
            { $sort: sortSpec },
            { $skip: skip },
            { $limit: parsedLimit },
            buildListProjectionStage({ lastOpenedAt: 1 })
        ]),
        Note.countDocuments(filter)
    ]);

    const notes = await attachListMetadata(rawNotes, userId);
    return { notes, results: notes.length, total };
};

const getDeletedNotes = async (userId, query = {}) => {
    const { parsedLimit, skip } = parsePagination(query);
    const keywordFilter = buildKeywordFilter(query.keyword || query.search);
    const filter = { userId, isDeleted: true };
    if (keywordFilter) Object.assign(filter, keywordFilter);

    const [rawNotes, total] = await Promise.all([
        Note.aggregate([
            { $match: filter },
            { $sort: parseSortSpec(query.sort, { deletedAt: -1 }) },
            { $skip: skip },
            { $limit: parsedLimit },
            buildListProjectionStage({ deletedAt: 1 })
        ]),
        Note.countDocuments(filter)
    ]);

    const notes = await attachListMetadata(rawNotes, userId);
    return { notes, results: notes.length, total };
};

// O(N) 按父级分组构建嵌套目录树，避免每层全量 filter 退化为 O(N^2)
const buildDestinationFolderTree = folders => {
    const childrenByParent = new Map();
    for (const item of folders) {
        const key = item.parentId || '__root__';
        if (!childrenByParent.has(key)) {
            childrenByParent.set(key, []);
        }
        childrenByParent.get(key).push(item);
    }

    const assemble = (parentKey, visited = new Set()) => {
        const list = childrenByParent.get(parentKey) || [];
        return list.map(item => {
            if (visited.has(item.id)) {
                return { id: item.id, title: item.title, parentId: item.parentId, notebookId: item.notebookId, children: [] };
            }
            const nextVisited = new Set(visited);
            nextVisited.add(item.id);
            return {
                id: item.id,
                title: item.title,
                parentId: item.parentId,
                notebookId: item.notebookId,
                children: assemble(item.id, nextVisited)
            };
        });
    };

    return assemble('__root__');
};

const getTargetDestinations = async (userId, options = {}) => {
    const notebookFilter = { userId, isDeleted: false };
    const folderFilter = { userId, type: 'folder', isDeleted: false };
    if (options.excludeEncrypted) {
        notebookFilter.isEncrypted = { $ne: true };
        folderFilter.isEncrypted = { $ne: true };
    }
    const [notebooks, folders] = await Promise.all([
        Notebook.find(notebookFilter)
            .sort({ isDefault: -1, sort: 1, createdAt: 1 })
            .select('_id name isDefault')
            .lean(),
        Note.find(folderFilter)
            .sort({ order: 1, createdAt: 1 })
            .select('_id title parentId notebookId order')
            .lean()
    ]);

    const folderMapByNotebook = new Map();
    for (const folder of folders) {
        const nbId = folder.notebookId.toString();
        if (!folderMapByNotebook.has(nbId)) {
            folderMapByNotebook.set(nbId, []);
        }
        folderMapByNotebook.get(nbId).push({
            id: folder._id.toString(),
            title: folder.title,
            parentId: folder.parentId ? folder.parentId.toString() : null,
            notebookId: nbId,
            order: folder.order || 0
        });
    }

    return notebooks.map(nb => {
        const nbId = nb._id.toString();
        return {
            id: nbId,
            name: nb.name,
            isDefault: Boolean(nb.isDefault),
            folders: buildDestinationFolderTree(folderMapByNotebook.get(nbId) || [])
        };
    });
};

module.exports = {
    parseSortSpec,
    extractNoteExcerpt,
    attachListMetadata,
    buildNodeTree,
    buildDestinationFolderTree,
    getNotebookNotes,
    getStarredNotes,
    getRecentNotes,
    getDeletedNotes,
    getTargetDestinations
};

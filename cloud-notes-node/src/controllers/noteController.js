const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { ZipArchive } = require('archiver');
const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const Tag = require('../models/Tag');
const NoteHistory = require('../models/NoteHistory');
const noteLinkService = require('../services/noteLinkService');
const NoteChunk = require('../models/NoteChunk');
const { indexSingleNote, clearNoteIndex } = require('../services/ragIndexService');
const { invalidateUserSemanticCache } = require('../services/semanticRelationService');
const { permanentlyDeleteNote: purgeSingleTrashNode, emptyUserTrash } = require('../services/noteLifecycleService');
const config = require('../config');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { computeNoteContentHash } = require('../utils/noteHash');

const CONTENT_MUTATION_KEYS = new Set(['title', 'content', 'rawContent', 'isEncrypted', 'encryptedData']);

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

// 提取用于列表卡片展示的纯文本摘要，保留 [[双链]] 标记并避免向加密笔记泄露密文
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

// 统一评估更新载荷相对当前文档是否存在实质内容变更及非内容元数据变更
const evaluateNoteSnapshotChange = (noteDoc, updateData) => {
    const nextTitle = updateData.title !== undefined ? String(updateData.title).trim() : noteDoc.title;
    const nextContent = updateData.content !== undefined ? updateData.content : noteDoc.content;
    const nextIsEncrypted = updateData.isEncrypted !== undefined
        ? Boolean(updateData.isEncrypted)
        : Boolean(noteDoc.isEncrypted);
    const nextEncryptedData = updateData.encryptedData !== undefined
        ? (updateData.encryptedData || null)
        : (noteDoc.encryptedData || null);

    const hasContentChange =
        (updateData.title !== undefined && nextTitle !== (noteDoc.title || '').trim()) ||
        (updateData.content !== undefined && updateData.content !== (noteDoc.content ?? '')) ||
        (updateData.rawContent !== undefined && updateData.rawContent !== noteDoc.rawContent) ||
        (updateData.isEncrypted !== undefined && nextIsEncrypted !== Boolean(noteDoc.isEncrypted)) ||
        (updateData.encryptedData !== undefined && nextEncryptedData !== (noteDoc.encryptedData || null));

    const recomputedServerHash = computeNoteContentHash({
        title: (noteDoc.title || '').trim(),
        content: noteDoc.content ?? '',
        isEncrypted: Boolean(noteDoc.isEncrypted),
        encryptedData: noteDoc.encryptedData || null
    });
    const serverHash = noteDoc.contentHash || recomputedServerHash;
    const incomingHash = computeNoteContentHash({
        title: nextTitle,
        content: nextContent,
        isEncrypted: nextIsEncrypted,
        encryptedData: nextEncryptedData
    });

    const isSameSnapshot = !hasContentChange && (incomingHash === serverHash || incomingHash === recomputedServerHash);
    const hasNonContentUpdate = Object.keys(updateData).some(key => !CONTENT_MUTATION_KEYS.has(key));

    return {
        nextTitle,
        nextContent,
        nextIsEncrypted,
        nextEncryptedData,
        hasContentChange,
        isSameSnapshot,
        hasNonContentUpdate
    };
};

// 安全填充标签关联字段，兼容测试桩对象或标准 Mongoose Query
const hydrateNoteWithTags = async (noteId, userId, fallbackDoc) => {
    const queryOrDoc = Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (queryOrDoc && typeof queryOrDoc.populate === 'function') {
        return (await queryOrDoc.populate('tags', 'name color')) || fallbackDoc;
    }
    return (await queryOrDoc) || fallbackDoc;
};

// 构造 409 冲突响应中的服务端最新笔记快照
const buildServerNoteSnapshot = noteDoc => ({
    _id: noteDoc._id,
    id: noteDoc._id.toString(),
    title: noteDoc.title,
    content: noteDoc.content,
    rawContent: noteDoc.rawContent,
    isEncrypted: Boolean(noteDoc.isEncrypted),
    encryptedData: noteDoc.encryptedData || null,
    contentVersion: noteDoc.contentVersion || 1,
    contentUpdatedAt: noteDoc.contentUpdatedAt || noteDoc.updatedAt,
    contentHash: noteDoc.contentHash || '',
    updatedAt: noteDoc.updatedAt,
    notebookId: noteDoc.notebookId,
    parentId: noteDoc.parentId || null
});

const countWords = text => {
    if (!text) return 0;
    const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    const englishWords = (text.replace(/[\u4e00-\u9fa5]/g, ' ').trim().split(/\s+/).filter(Boolean) || []).length;
    return chineseChars + englishWords;
};

const buildKeywordFilter = keyword => {
    const value = (keyword || '').trim();
    if (!value) {
        return null;
    }
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    return {
        $or: [
            { title: { $regex: escapedValue, $options: 'i' } },
            { content: { $regex: escapedValue, $options: 'i' } }
        ]
    };
};

// 辅助：根据节点数组构建树形结构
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

// 辅助：递归查找指定父级下的所有子孙节点 ID
const findDescendantIds = async (parentIds, userId, queryDeleted = false) => {
    let allIds = [...parentIds];
    let currentParents = [...parentIds];

    while (currentParents.length > 0) {
        const children = await Note.find({
            parentId: { $in: currentParents },
            userId,
            isDeleted: queryDeleted
        }).select('_id');

        if (children.length === 0) {
            break;
        }

        const childIds = children.map(child => child._id);
        allIds.push(...childIds);
        currentParents = childIds;
    }

    return allIds;
};

// 创建笔记或目录
exports.createNote = asyncHandler(async (req, res, next) => {
    const { title, content, notebookId, tags, type = 'note', parentId = null, isEncrypted, encryptedData, clientId } = req.body;
    const userId = req.user._id;
    const normalizedClientId = typeof clientId === 'string' && clientId.trim() ? clientId.trim() : null;

    // 客户端离线重放幂等检查：命中同 clientId 活跃节点则直接返回已有实体
    if (normalizedClientId) {
        const existingNote = await Note.findOne({
            userId,
            clientId: normalizedClientId,
            isDeleted: false
        }).populate('tags', 'name color');

        if (existingNote) {
            return res.status(200).json({
                code: 200,
                message: existingNote.type === 'folder' ? '目录已存在' : '笔记已存在',
                data: {
                    note: existingNote
                }
            });
        }
    }

    // 校验父级节点归属
    let safeParentId = parentId && parentId !== 'null' ? parentId : null;
    if (safeParentId) {
        const parentNode = await Note.findOne({ _id: safeParentId, userId, isDeleted: false });
        if (!parentNode) {
            return next(new AppError('目标父目录不存在', 404));
        }
        if (parentNode.type !== 'folder') {
            return next(new AppError('父节点必须是目录类型', 400));
        }
    }

    let finalIsEncrypted = Boolean(isEncrypted);
    if (!finalIsEncrypted) {
        if (safeParentId) {
            const parentNode = await Note.findOne({ _id: safeParentId, userId, isDeleted: false });
            if (parentNode && parentNode.isEncrypted) finalIsEncrypted = true;
        } else if (notebookId) {
            const Notebook = require('../models/Notebook');
            const nb = await Notebook.findById(notebookId);
            if (nb && nb.isEncrypted) finalIsEncrypted = true;
        }
    }

    const now = new Date();
    const finalTitle = (title || '').trim() || (type === 'folder' ? '新建文件夹' : '无标题笔记');
    const finalContent = type === 'folder' ? '' : (content || '');
    const finalEncryptedData = encryptedData || null;
    const contentHash = computeNoteContentHash({
        title: finalTitle,
        content: finalContent,
        isEncrypted: finalIsEncrypted,
        encryptedData: finalEncryptedData
    });

    let note;
    try {
        note = await Note.create({
            title: finalTitle,
            content: finalContent,
            rawContent: finalContent,
            notebookId,
            userId,
            type,
            parentId: safeParentId,
            tags: tags || [],
            isEncrypted: finalIsEncrypted,
            encryptedData: finalEncryptedData,
            clientId: normalizedClientId,
            contentVersion: 1,
            contentUpdatedAt: now,
            contentHash
        });
    } catch (err) {
        if (err && err.code === 11000 && normalizedClientId) {
            const duplicatedNote = await Note.findOne({
                userId,
                clientId: normalizedClientId,
                isDeleted: false
            }).populate('tags', 'name color');

            if (duplicatedNote) {
                return res.status(200).json({
                    code: 200,
                    message: duplicatedNote.type === 'folder' ? '目录已存在' : '笔记已存在',
                    data: {
                        note: duplicatedNote
                    }
                });
            }
        }
        throw err;
    }

    if (tags && tags.length > 0) {
        await Tag.updateMany(
            { _id: { $in: tags } },
            { $inc: { count: 1 } }
        );
    }

    if (type === 'note' && note.content) {
        const linkResult = await noteLinkService.syncNoteLinks(userId, note._id, note.content, []);
        note.outlinks = linkResult.outlinks;
        note.unresolvedLinks = linkResult.unresolvedLinks;
        await note.save({ validateBeforeSave: false });
        await noteLinkService.resolveUnresolvedBacklinksOnTitleChange(userId, note);
    }

    res.status(201).json({
        code: 200,
        message: type === 'folder' ? '创建目录成功' : '创建笔记成功',
        data: {
            note
        }
    });
});

// 获取笔记本中的所有笔记与目录（支持 parentId 分层懒加载、轻量摘要与子项统计）
exports.getNotebookNotes = asyncHandler(async (req, res) => {
    const { notebookId } = req.params;
    const userId = req.user._id;
    const { parentId, all } = req.query;
    const keywordFilter = buildKeywordFilter(req.query.keyword || req.query.search);

    if (!mongoose.Types.ObjectId.isValid(notebookId)) {
        return res.status(200).json({
            code: 200,
            message: '获取笔记列表成功',
            data: { notes: [], tree: [], total: 0 }
        });
    }

    const matchStage = {
        notebookId: new mongoose.Types.ObjectId(notebookId),
        userId: new mongoose.Types.ObjectId(userId),
        isDeleted: false
    };

    if (keywordFilter) {
        Object.assign(matchStage, keywordFilter);
    } else if (parentId !== undefined && all !== 'true') {
        if (parentId === 'null' || parentId === 'root' || parentId === '') {
            matchStage.parentId = null;
        } else if (mongoose.Types.ObjectId.isValid(parentId)) {
            matchStage.parentId = new mongoose.Types.ObjectId(parentId);
        } else {
            return res.status(200).json({
                code: 200,
                message: '获取笔记列表成功',
                data: { notes: [], tree: [], total: 0 }
            });
        }
    }

    // 使用数据库侧 $substrCP 仅截取正文前 420 字符生成摘要，避免列表接口传输整篇大正文
    const rawNotes = await Note.aggregate([
        { $match: matchStage },
        { $sort: { order: 1, type: -1, updatedAt: -1 } },
        {
            $project: {
                title: 1,
                type: 1,
                parentId: 1,
                order: 1,
                isStarred: 1,
                isEncrypted: 1,
                backlinkCount: 1,
                outlinkCount: { $size: { $ifNull: ['$outlinks', []] } },
                tags: 1,
                updatedAt: 1,
                createdAt: 1,
                notebookId: 1,
                contentHead: {
                    $cond: [
                        { $or: [{ $eq: ['$isEncrypted', true] }, { $eq: ['$type', 'folder'] }] },
                        '',
                        { $substrCP: [{ $ifNull: ['$content', ''] }, 0, 420] }
                    ]
                }
            }
        }
    ]);

    const notes = await attachListMetadata(rawNotes, userId);

    // 如果指定了 parentId 或进行了关键词搜索，返回扁平节点；否则构建整树保持向下兼容
    const tree = (parentId !== undefined || keywordFilter) ? notes : buildNodeTree(notes);

    res.status(200).json({
        code: 200,
        message: '获取笔记列表成功',
        data: {
            notes,
            tree,
            total: notes.length
        }
    });
});

exports.getStarredNotes = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { page = 1, limit = 50, sort = '-updatedAt' } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (parsedPage - 1) * parsedLimit;
    const keywordFilter = buildKeywordFilter(req.query.keyword || req.query.search);

    const query = {
        userId,
        isDeleted: false,
        isStarred: true
    };

    if (keywordFilter) {
        Object.assign(query, keywordFilter);
    }

    // 通过数据库侧 $substrCP 截断前 420 字符生成摘要，杜绝收藏列表拉取整篇大正文
    const [rawNotes, total] = await Promise.all([
        Note.aggregate([
            { $match: query },
            { $sort: parseSortSpec(sort, { updatedAt: -1 }) },
            { $skip: skip },
            { $limit: parsedLimit },
            {
                $project: {
                    title: 1,
                    updatedAt: 1,
                    createdAt: 1,
                    isStarred: 1,
                    isEncrypted: 1,
                    backlinkCount: 1,
                    outlinkCount: { $size: { $ifNull: ['$outlinks', []] } },
                    tags: 1,
                    notebookId: 1,
                    type: 1,
                    parentId: 1,
                    contentHead: {
                        $cond: [
                            { $or: [{ $eq: ['$isEncrypted', true] }, { $eq: ['$type', 'folder'] }] },
                            '',
                            { $substrCP: [{ $ifNull: ['$content', ''] }, 0, 420] }
                        ]
                    }
                }
            }
        ]),
        Note.countDocuments(query)
    ]);

    const notes = await attachListMetadata(rawNotes, userId);

    res.status(200).json({
        code: 200,
        message: '获取收藏笔记成功',
        data: {
            notes,
            results: notes.length,
            total
        }
    });
});

exports.getRecentNotes = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { page = 1, limit = 50, type, rootOnly, sort } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (parsedPage - 1) * parsedLimit;
    const keywordFilter = buildKeywordFilter(req.query.keyword || req.query.search);

    const query = {
        userId,
        isDeleted: false
    };

    if (type === 'note' || type === 'folder') {
        query.type = type;
    }
    if (rootOnly === 'true' || rootOnly === '1') {
        query.parentId = null;
    }

    if (keywordFilter) {
        Object.assign(query, keywordFilter);
    }

    const sortSpec = sort === 'updated'
        ? { updatedAt: -1 }
        : { lastOpenedAt: -1, updatedAt: -1 };

    // 通过数据库侧 $substrCP 截断前 420 字符生成摘要，杜绝最近列表拉取整篇大正文
    const [rawNotes, total] = await Promise.all([
        Note.aggregate([
            { $match: query },
            { $sort: sortSpec },
            { $skip: skip },
            { $limit: parsedLimit },
            {
                $project: {
                    title: 1,
                    updatedAt: 1,
                    createdAt: 1,
                    lastOpenedAt: 1,
                    isStarred: 1,
                    isEncrypted: 1,
                    backlinkCount: 1,
                    outlinkCount: { $size: { $ifNull: ['$outlinks', []] } },
                    tags: 1,
                    notebookId: 1,
                    type: 1,
                    parentId: 1,
                    contentHead: {
                        $cond: [
                            { $or: [{ $eq: ['$isEncrypted', true] }, { $eq: ['$type', 'folder'] }] },
                            '',
                            { $substrCP: [{ $ifNull: ['$content', ''] }, 0, 420] }
                        ]
                    }
                }
            }
        ]),
        Note.countDocuments(query)
    ]);

    const notes = await attachListMetadata(rawNotes, userId);

    res.status(200).json({
        code: 200,
        message: '获取最近文档成功',
        data: {
            notes,
            results: notes.length,
            total
        }
    });
});

exports._extractNoteExcerpt = extractNoteExcerpt;

// 获取单个笔记
exports.getNote = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;

    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false })
        .populate('tags', 'name color');

    if (!note) {
        return next(new AppError('笔记不存在', 404));
    }

    // 仅更新访问时间，禁止触发 updatedAt 污染增量同步游标
    const now = new Date();
    await Note.updateOne(
        { _id: note._id },
        { $set: { lastOpenedAt: now } },
        { timestamps: false }
    );
    note.lastOpenedAt = now;

    res.status(200).json({
        code: 200,
        message: '获取笔记成功',
        data: {
            note
        }
    });
});

// 更新笔记
exports.updateNote = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;
    const { saveType, expectedVersion, force, ...rawUpdateData } = req.body;
    const updateData = { ...rawUpdateData };
    // 剥离服务端受控字段，避免客户端透传覆盖版本与时间戳
    delete updateData._id;
    delete updateData.userId;
    delete updateData.createdAt;
    delete updateData.updatedAt;
    delete updateData.contentVersion;
    delete updateData.contentUpdatedAt;
    delete updateData.contentHash;
    delete updateData.clientId;

    // 检查当前笔记（已软删除笔记返回 404）
    const currentNote = await Note.findOne({ _id: noteId, userId });
    if (!currentNote || currentNote.isDeleted) {
        return next(new AppError('笔记不存在', 404));
    }

    const currentVersion = currentNote.contentVersion || 1;
    const hasExpectedVersion = typeof expectedVersion === 'number' && Number.isFinite(expectedVersion);
    const snapshotEval = evaluateNoteSnapshotChange(currentNote, updateData);
    // outlinks/unresolvedLinks 由后端提取注入，判定客户端是否修改非内容元数据应以原始请求体为准
    const clientHasNonContentUpdate = snapshotEval.hasNonContentUpdate;

    // 若版本落后但请求内容哈希与服务端最新快照完全一致，视为同源滞后/重放保存，幂等收敛不误报 409
    if (hasExpectedVersion && !force && currentVersion !== expectedVersion) {
        if (!snapshotEval.isSameSnapshot) {
            return res.status(409).json({
                code: 409,
                status: 'conflict',
                message: '云端笔记存在更新版本，请对比处理冲突',
                data: {
                    serverNote: buildServerNoteSnapshot(currentNote)
                }
            });
        }
        if (!snapshotEval.hasNonContentUpdate) {
            const hydratedNote = await hydrateNoteWithTags(noteId, userId, currentNote);
            return res.status(200).json({
                code: 200,
                message: '更新笔记成功',
                data: {
                    note: hydratedNote,
                    idempotent: true
                }
            });
        }
    }

    // 检查并处理标签变更
    if (updateData.tags) {
        // 找出新增的标签
        const newTags = updateData.tags.filter(
            tag => !currentNote.tags.includes(tag)
        );

        // 找出移除的标签
        const removedTags = currentNote.tags.filter(
            tag => !updateData.tags.includes(tag.toString())
        );

        // 更新标签计数
        if (newTags.length > 0) {
            await Tag.updateMany(
                { _id: { $in: newTags } },
                { $inc: { count: 1 } }
            );
        }

        if (removedTags.length > 0) {
            await Tag.updateMany(
                { _id: { $in: removedTags } },
                { $inc: { count: -1 } }
            );
        }
    }

    // 处理正文双链提取与维护
    if (currentNote.type === 'note' && updateData.content !== undefined) {
        const linkResult = await noteLinkService.syncNoteLinks(
            userId,
            noteId,
            updateData.content,
            currentNote.outlinks || []
        );
        updateData.outlinks = linkResult.outlinks;
        updateData.unresolvedLinks = linkResult.unresolvedLinks;
    }

    if (currentNote.type === 'note' && updateData.isEncrypted === false && currentNote.encryptedData && updateData.content === undefined) {
        return next(new AppError('解除加密笔记需先解锁并提交解密正文', 400));
    }

    let folderDescendantIds = [];
    if (currentNote.type === 'folder' && updateData.isEncrypted !== undefined) {
        folderDescendantIds = await findDescendantIds([noteId], userId);
        if (folderDescendantIds.length > 0) {
            if (Boolean(updateData.isEncrypted)) {
                // 目录加密仅标记子目录与已含密文载荷的子笔记，杜绝将明文子笔记裸改导致无法解密
                await Note.updateMany(
                    {
                        _id: { $in: folderDescendantIds },
                        userId,
                        $or: [
                            { type: 'folder' },
                            { encryptedData: { $nin: [null, ''] } }
                        ]
                    },
                    { isEncrypted: true }
                );
            } else {
                // 解除目录私密时跳过已含密文载荷的子笔记，避免裸改状态造成正文不可读
                await Note.updateMany(
                    {
                        _id: { $in: folderDescendantIds },
                        userId,
                        $or: [{ encryptedData: null }, { encryptedData: '' }]
                    },
                    { isEncrypted: false }
                );
            }
        }
    }

    if (updateData.isEncrypted === true) {
        const targetIds = currentNote.type === 'folder' ? [noteId, ...folderDescendantIds] : [noteId];
        await Promise.all([
            NoteChunk.deleteMany({ userId, noteId: { $in: targetIds } }),
            // 清除开启加密前遗留的明文历史快照，防止历史接口泄露密文原文
            NoteHistory.deleteMany({ userId, noteId: { $in: targetIds }, isEncrypted: { $ne: true } })
        ]);
        invalidateUserSemanticCache(userId);
    }

    const {
        nextTitle,
        nextContent,
        nextIsEncrypted,
        nextEncryptedData,
        hasContentChange,
        isSameSnapshot
    } = snapshotEval;

    const updateFilter = { _id: noteId, userId, isDeleted: false };
    if (hasExpectedVersion && !force && !isSameSnapshot) {
        updateFilter.$or = expectedVersion === 1
            ? [{ contentVersion: 1 }, { contentVersion: { $exists: false } }, { contentVersion: null }]
            : [{ contentVersion: expectedVersion }];
    }

    const atomicUpdate = { $set: updateData };
    if (hasContentChange) {
        atomicUpdate.$set.contentUpdatedAt = new Date();
        atomicUpdate.$set.contentHash = computeNoteContentHash({
            title: nextTitle,
            content: nextContent,
            isEncrypted: nextIsEncrypted,
            encryptedData: nextEncryptedData
        });
        if (hasExpectedVersion && !force) {
            atomicUpdate.$set.contentVersion = expectedVersion + 1;
        } else if (currentNote.$isDefault('contentVersion') || typeof currentNote.contentVersion !== 'number') {
            // 兼容旧数据：数据库尚未落盘 contentVersion 时从隐含 1 推进到 2
            atomicUpdate.$set.contentVersion = 2;
        } else {
            atomicUpdate.$inc = { contentVersion: 1 };
        }
    }

    const note = await Note.findOneAndUpdate(
        updateFilter,
        atomicUpdate,
        {
            new: true,
            runValidators: true
        }
    ).populate('tags', 'name color');

    if (!note) {
        const latestNote = await Note.findOne({ _id: noteId, userId });
        if (!latestNote || latestNote.isDeleted) {
            return next(new AppError('笔记不存在', 404));
        }
        const latestEval = evaluateNoteSnapshotChange(latestNote, updateData);
        if (!force && latestEval.isSameSnapshot && !clientHasNonContentUpdate) {
            const hydratedLatest = await hydrateNoteWithTags(noteId, userId, latestNote);
            return res.status(200).json({
                code: 200,
                message: '更新笔记成功',
                data: {
                    note: hydratedLatest,
                    idempotent: true
                }
            });
        }
        return res.status(409).json({
            code: 409,
            status: 'conflict',
            message: '云端笔记存在更新版本，请对比处理冲突',
            data: {
                serverNote: buildServerNoteSnapshot(latestNote)
            }
        });
    }

    // 若标题发生变更，先同步改写既有引用方正文中的 [[旧标题]]，再激活未解析反链
    if (currentNote.type === 'note' && updateData.title && updateData.title.trim() !== currentNote.title.trim()) {
        await noteLinkService.rewriteBacklinksOnTitleRename(
            userId,
            note._id,
            currentNote.title,
            updateData.title
        );
        await noteLinkService.resolveUnresolvedBacklinksOnTitleChange(userId, note);
        invalidateUserSemanticCache(userId);
    }

    if (note.type === 'note' && (updateData.content !== undefined || updateData.title !== undefined || updateData.encryptedData !== undefined)) {
        const currentSaveType = saveType === 'auto'
            ? 'auto'
            : (saveType === 'rollback' ? 'rollback' : (saveType === 'conflict' ? 'conflict' : 'manual'));
        let shouldCreateSnapshot = false;

        if (currentSaveType === 'manual' || currentSaveType === 'rollback' || currentSaveType === 'conflict') {
            shouldCreateSnapshot = true;
        } else if (currentSaveType === 'auto') {
            const latestHistory = await NoteHistory.findOne({ noteId: note._id, userId }).sort({ createdAt: -1 });
            if (!latestHistory) {
                shouldCreateSnapshot = true;
            } else {
                const timeDiff = Date.now() - new Date(latestHistory.createdAt).getTime();
                const isContentDifferent = latestHistory.content !== note.content
                    || latestHistory.title !== note.title
                    || Boolean(latestHistory.isEncrypted) !== Boolean(note.isEncrypted)
                    || (latestHistory.encryptedData || null) !== (note.encryptedData || null);
                if (timeDiff >= 5 * 60 * 1000 && isContentDifferent) {
                    shouldCreateSnapshot = true;
                }
            }
        }

        if (shouldCreateSnapshot) {
            await NoteHistory.create({
                noteId: note._id,
                userId,
                title: note.title,
                content: note.content,
                saveType: currentSaveType,
                wordCount: countWords(note.content),
                isEncrypted: Boolean(note.isEncrypted),
                encryptedData: note.encryptedData || null
            });

            const totalHistories = await NoteHistory.countDocuments({ noteId: note._id, userId });
            if (totalHistories > 30) {
                const excess = totalHistories - 30;
                const oldestRecords = await NoteHistory.find({ noteId: note._id, userId })
                    .sort({ createdAt: 1 })
                    .limit(excess)
                    .select('_id');
                const oldestIds = oldestRecords.map(item => item._id);
                if (oldestIds.length > 0) {
                    await NoteHistory.deleteMany({ _id: { $in: oldestIds } });
                }
            }
        }
    }

    res.status(200).json({
        code: 200,
        message: '更新笔记成功',
        data: {
            note
        }
    });

    if (note.type === 'note' && (updateData.content !== undefined || updateData.title !== undefined)) {
        indexSingleNote(note._id, req.user).catch(() => {});
    }
});

exports.toggleStarred = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;
    const { isStarred } = req.body;

    const note = await Note.findOneAndUpdate(
        { _id: noteId, userId, isDeleted: false },
        {
            isStarred: Boolean(isStarred),
            updatedAt: new Date()
        },
        {
            new: true,
            runValidators: true
        }
    ).populate('tags', 'name color');

    if (!note) {
        return next(new AppError('笔记不存在', 404));
    }

    res.status(200).json({
        code: 200,
        message: isStarred ? '收藏笔记成功' : '取消收藏成功',
        data: {
            note
        }
    });
});

// 删除笔记或目录(级联软删除)
exports.deleteNote = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;

    const note = await Note.findOne({ _id: noteId, userId });
    if (!note) {
        return next(new AppError('笔记或目录不存在', 404));
    }

    const idsToDelete = [note._id];
    if (note.type === 'folder') {
        const descendantIds = await findDescendantIds([note._id], userId, false);
        idsToDelete.push(...descendantIds);
    }

    await Note.updateMany(
        { _id: { $in: idsToDelete }, userId },
        {
            isDeleted: true,
            deletedAt: new Date(),
            updatedAt: new Date()
        }
    );

    if (note.tags && note.tags.length > 0) {
        await Tag.updateMany(
            { _id: { $in: note.tags } },
            { $inc: { count: -1 } }
        );
    }

    // 清理出链的 backlinkCount
    if (note.type === 'note') {
        await noteLinkService.handleNoteDeletion(userId, note.outlinks);
    } else {
        const deletedNotes = await Note.find({ _id: { $in: idsToDelete }, type: 'note', userId });
        for (const dn of deletedNotes) {
            await noteLinkService.handleNoteDeletion(userId, dn.outlinks);
        }
    }

    if (note.type === 'note') {
        clearNoteIndex(noteId, userId).catch(() => {});
    } else {
        idsToDelete.forEach(id => clearNoteIndex(id, userId).catch(() => {}));
    }

    res.status(200).json({
        code: 200,
        message: note.type === 'folder' ? '删除目录成功' : '删除笔记成功',
        data: null
    });
});

// 获取回收站笔记与目录（数据库侧截断摘要并屏蔽加密内容）
exports.getDeletedNotes = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { page = 1, limit = 50, sort = '-deletedAt' } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (parsedPage - 1) * parsedLimit;
    const keywordFilter = buildKeywordFilter(req.query.keyword || req.query.search);

    const query = {
        userId,
        isDeleted: true
    };

    if (keywordFilter) {
        Object.assign(query, keywordFilter);
    }

    const [rawNotes, total] = await Promise.all([
        Note.aggregate([
            { $match: query },
            { $sort: parseSortSpec(sort, { deletedAt: -1 }) },
            { $skip: skip },
            { $limit: parsedLimit },
            {
                $project: {
                    title: 1,
                    type: 1,
                    parentId: 1,
                    updatedAt: 1,
                    createdAt: 1,
                    deletedAt: 1,
                    notebookId: 1,
                    tags: 1,
                    isEncrypted: 1,
                    backlinkCount: 1,
                    outlinkCount: { $size: { $ifNull: ['$outlinks', []] } },
                    contentHead: {
                        $cond: [
                            { $or: [{ $eq: ['$isEncrypted', true] }, { $eq: ['$type', 'folder'] }] },
                            '',
                            { $substrCP: [{ $ifNull: ['$content', ''] }, 0, 420] }
                        ]
                    }
                }
            }
        ]),
        Note.countDocuments(query)
    ]);

    const notes = await attachListMetadata(rawNotes, userId);

    res.status(200).json({
        code: 200,
        message: '获取回收站笔记成功',
        data: {
            notes,
            results: notes.length,
            total
        }
    });
});

// 彻底物理删除回收站单篇笔记或目录
exports.permanentlyDeleteNote = asyncHandler(async (req, res) => {
    const data = await purgeSingleTrashNode(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: '已彻底删除',
        data
    });
});

// 一键清空当前用户回收站
exports.emptyTrash = asyncHandler(async (req, res) => {
    const data = await emptyUserTrash(req.user._id);
    res.status(200).json({
        code: 200,
        message: '回收站已清空',
        data
    });
});

// 恢复笔记或目录(级联恢复)
exports.restoreNote = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;

    const note = await Note.findOne({ _id: noteId, userId, isDeleted: true });
    if (!note) {
        return next(new AppError('笔记或目录不存在', 404));
    }

    let resetParent = false;
    if (note.parentId) {
        const parentFolder = await Note.findOne({ _id: note.parentId, userId, isDeleted: false });
        if (!parentFolder) {
            resetParent = true;
        }
    }

    const idsToRestore = [note._id];
    if (note.type === 'folder') {
        const descendantIds = await findDescendantIds([note._id], userId, true);
        idsToRestore.push(...descendantIds);
    }

    await Note.updateMany(
        { _id: { $in: idsToRestore }, userId },
        {
            isDeleted: false,
            deletedAt: null,
            updatedAt: new Date()
        }
    );

    if (resetParent) {
        await Note.updateOne({ _id: note._id, userId }, { parentId: null });
    }

    // 恢复出链的 backlinkCount 并异步重建非加密笔记 RAG 向量索引
    if (note.type === 'note') {
        await noteLinkService.handleNoteRestore(userId, note.outlinks);
        if (!note.isEncrypted) {
            indexSingleNote(note._id, req.user).catch(() => {});
        }
    } else {
        const restoredNotes = await Note.find({ _id: { $in: idsToRestore }, type: 'note', userId });
        for (const rn of restoredNotes) {
            await noteLinkService.handleNoteRestore(userId, rn.outlinks);
            if (!rn.isEncrypted) {
                indexSingleNote(rn._id, req.user).catch(() => {});
            }
        }
    }
    invalidateUserSemanticCache(userId);

    const restoredNote = await Note.findById(note._id).populate('tags', 'name color');

    res.status(200).json({
        code: 200,
        message: '恢复成功',
        data: {
            note: restoredNote
        }
    });
});

// 获取所有可移动目标位置（全量笔记本与嵌套文件夹树）
exports.getTargetDestinations = asyncHandler(async (req, res) => {
    const userId = req.user._id;

    // 1. 获取所有未删除的笔记本
    const notebooks = await Notebook.find({ userId, isDeleted: false })
        .sort({ isDefault: -1, sort: 1, createdAt: 1 })
        .select('_id name isDefault');

    // 2. 获取所有未删除的文件夹
    const folders = await Note.find({ userId, type: 'folder', isDeleted: false })
        .sort({ order: 1, createdAt: 1 })
        .select('_id title parentId notebookId order');

    // 3. 构建每个笔记本下的多级文件夹树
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

    const buildTree = (items, pId = null) => {
        return items
            .filter(item => item.parentId === pId)
            .map(item => ({
                id: item.id,
                title: item.title,
                parentId: item.parentId,
                notebookId: item.notebookId,
                children: buildTree(items, item.id)
            }));
    };

    const destinations = notebooks.map(nb => {
        const nbId = nb._id.toString();
        const nbFolders = folderMapByNotebook.get(nbId) || [];
        return {
            id: nbId,
            name: nb.name,
            isDefault: Boolean(nb.isDefault),
            folders: buildTree(nbFolders, null)
        };
    });

    res.status(200).json({
        code: 200,
        message: '获取目标位置成功',
        data: {
            destinations
        }
    });
});

// 移动笔记或目录到目标父级（支持同笔记本与跨笔记本移动）
exports.moveNote = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;
    const { targetParentId = null, notebookId, orderedSiblingIds } = req.body;

    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (!note) {
        return next(new AppError('笔记或目录不存在', 404));
    }

    const safeParentId = targetParentId && targetParentId !== 'null' && targetParentId !== 'root' ? targetParentId : null;
    let targetParent = null;

    if (safeParentId) {
        if (safeParentId === noteId) {
            return next(new AppError('不能将目录移动到自身内部', 400));
        }

        targetParent = await Note.findOne({ _id: safeParentId, userId, isDeleted: false });
        if (!targetParent) {
            return next(new AppError('目标父目录不存在', 404));
        }

        if (targetParent.type !== 'folder') {
            return next(new AppError('目标父节点必须是目录', 400));
        }

        if (note.type === 'folder') {
            const descendantIds = await findDescendantIds([note._id], userId, false);
            const isChild = descendantIds.some(id => id.toString() === safeParentId.toString());
            if (isChild) {
                return next(new AppError('不能将目录移动到自身的子目录中', 400));
            }
        }
    }

    // 批量同步目标层级同级节点的排序权重及被移动节点的父级归属
    if (Array.isArray(orderedSiblingIds) && orderedSiblingIds.length > 0) {
        const bulkOps = orderedSiblingIds.map((id, index) => ({
            updateOne: {
                filter: { _id: id, userId },
                update: {
                    $set: {
                        order: index,
                        updatedAt: new Date(),
                        ...(id.toString() === noteId.toString() ? { parentId: safeParentId } : {})
                    }
                }
            }
        }));
        await Note.bulkWrite(bulkOps);
    }

    // 计算最终所属笔记本：若移入某文件夹，以该文件夹所属笔记本为准；若移入根目录，以传入的 notebookId 为准
    const effectiveNotebookId = targetParent
        ? targetParent.notebookId.toString()
        : (notebookId ? notebookId.toString() : null);

    const updateFields = {
        parentId: safeParentId,
        updatedAt: new Date()
    };

    if (effectiveNotebookId && effectiveNotebookId !== note.notebookId.toString()) {
        updateFields.notebookId = effectiveNotebookId;
        if (note.type === 'folder') {
            const descendantIds = await findDescendantIds([note._id], userId, false);
            await Note.updateMany(
                { _id: { $in: descendantIds }, userId },
                { notebookId: effectiveNotebookId, updatedAt: new Date() }
            );
        }
    }

    const updatedNote = await Note.findOneAndUpdate(
        { _id: noteId, userId },
        updateFields,
        { new: true }
    );

    res.status(200).json({
        code: 200,
        message: '移动成功',
        data: {
            note: updatedNote,
            targetNotebookId: effectiveNotebookId || note.notebookId.toString()
        }
    });
});

// 搜索笔记
exports.searchNotes = asyncHandler(async (req, res, next) => {
    const { query } = req.query;
    const userId = req.user._id;

    if (!query) {
        return next(new AppError('请提供搜索关键词', 400));
    }

    const notes = await Note.find(
        {
            userId,
            isDeleted: false,
            $or: [
                { title: { $regex: query, $options: 'i' } },
                { content: { $regex: query, $options: 'i' } }
            ]
        }
    )
        .sort('-updatedAt')
        .limit(20)
        .select('title content updatedAt createdAt notebookId type parentId')
        .populate('notebookId', 'name');

    const formattedNotes = notes.map(item => {
        let snippet = '';
        if (item.content) {
            const lowerContent = item.content.toLowerCase();
            const lowerQuery = String(query).toLowerCase();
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

    res.status(200).json({
        code: 200,
        message: '搜索笔记成功',
        data: {
            notes: formattedNotes,
            results: formattedNotes.length
        }
    });
});

// 获取笔记历史版本列表
exports.getNoteHistories = asyncHandler(async (req, res, next) => {
    const noteId = req.params.id;
    const userId = req.user._id;

    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (!note) {
        return next(new AppError('笔记不存在', 404));
    }

    const histories = await NoteHistory.find({ noteId, userId })
        .sort({ createdAt: -1 })
        .select('_id noteId title saveType wordCount isEncrypted createdAt');

    res.status(200).json({
        code: 200,
        message: '获取历史版本成功',
        data: {
            histories
        }
    });
});

// 获取单个历史版本详情
exports.getNoteHistoryDetail = asyncHandler(async (req, res, next) => {
    const { id: noteId, historyId } = req.params;
    const userId = req.user._id;

    const history = await NoteHistory.findOne({ _id: historyId, noteId, userId });
    if (!history) {
        return next(new AppError('历史版本不存在', 404));
    }

    res.status(200).json({
        code: 200,
        message: '获取版本详情成功',
        data: {
            history
        }
    });
});

// 回滚至指定历史版本
exports.rollbackNoteHistory = asyncHandler(async (req, res, next) => {
    const { id: noteId, historyId } = req.params;
    const userId = req.user._id;

    const history = await NoteHistory.findOne({ _id: historyId, noteId, userId });
    if (!history) {
        return next(new AppError('历史版本不存在', 404));
    }

    const currentNote = await Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (!currentNote) {
        return next(new AppError('笔记不存在', 404));
    }

    const historyIsEncrypted = Boolean(history.isEncrypted);
    const historyEncryptedData = history.encryptedData || null;
    const currentIsEncrypted = Boolean(currentNote.isEncrypted);
    const currentEncryptedData = currentNote.encryptedData || null;

    // 回滚前自动为当前内容创建安全快照防误触
    if (
        currentNote.content !== history.content ||
        currentNote.title !== history.title ||
        currentIsEncrypted !== historyIsEncrypted ||
        currentEncryptedData !== historyEncryptedData
    ) {
        await NoteHistory.create({
            noteId: currentNote._id,
            userId,
            title: currentNote.title,
            content: currentNote.content,
            isEncrypted: currentIsEncrypted,
            encryptedData: currentEncryptedData,
            saveType: 'manual',
            wordCount: countWords(currentNote.content)
        });
    }

    const now = new Date();
    const rollbackUpdate = {
        $set: {
            title: history.title,
            content: history.content,
            rawContent: history.content,
            isEncrypted: historyIsEncrypted,
            encryptedData: historyEncryptedData,
            contentUpdatedAt: now,
            contentHash: computeNoteContentHash({
                title: history.title,
                content: history.content,
                isEncrypted: historyIsEncrypted,
                encryptedData: historyEncryptedData
            }),
            updatedAt: now
        }
    };
    if (currentNote.$isDefault('contentVersion') || typeof currentNote.contentVersion !== 'number') {
        rollbackUpdate.$set.contentVersion = 2;
    } else {
        rollbackUpdate.$inc = { contentVersion: 1 };
    }

    const note = await Note.findOneAndUpdate(
        { _id: noteId, userId, isDeleted: false },
        rollbackUpdate,
        { new: true, runValidators: true }
    ).populate('tags', 'name color');

    if (!note) {
        return next(new AppError('笔记不存在', 404));
    }

    await NoteHistory.create({
        noteId: note._id,
        userId,
        title: note.title,
        content: note.content,
        isEncrypted: Boolean(note.isEncrypted),
        encryptedData: note.encryptedData || null,
        saveType: 'rollback',
        wordCount: countWords(note.content)
    });

    res.status(200).json({
        code: 200,
        message: '版本回滚成功',
        data: {
            note
        }
    });
});

// 获取指定笔记的反向链接及上下文语境
exports.getNoteBacklinks = asyncHandler(async (req, res, next) => {
    const { id } = req.params;
    const userId = req.user._id;

    const note = await Note.findOne({ _id: id, userId, isDeleted: false });
    if (!note) {
        return next(new AppError('笔记不存在', 404));
    }

    const result = await noteLinkService.getBacklinksWithContext(userId, id);
    res.status(200).json({
        code: 200,
        message: '获取反向链接成功',
        data: result
    });
});

// 获取用户全量或局部知识网络图谱
exports.getKnowledgeGraph = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { focusNoteId, notebookId, depth } = req.query;

    const graphData = await noteLinkService.getKnowledgeGraphData(userId, focusNoteId, notebookId, depth);
    res.status(200).json({
        code: 200,
        message: '获取知识网络图谱成功',
        data: graphData
    });
});

// 编辑器 [[ 输入联想推荐
exports.suggestNoteLinks = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { keyword = '' } = req.query;
    const trimmed = (keyword || '').trim();

    const query = {
        userId,
        isDeleted: false,
        type: 'note'
    };

    if (trimmed) {
        const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.title = { $regex: escaped, $options: 'i' };
    }

    const notes = await Note.find(query)
        .select('_id title notebookId updatedAt backlinkCount content rawContent')
        .populate('notebookId', 'name color')
        .sort({ backlinkCount: -1, updatedAt: -1 })
        .limit(15);

    const stripMarkdown = (md = '') => {
        return md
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

    res.status(200).json({
        code: 200,
        message: '获取推荐笔记成功',
        data: {
            suggestions: notes.map(n => ({
                _id: n._id,
                title: n.title,
                notebookName: n.notebookId?.name || '默认笔记本',
                notebookColor: n.notebookId?.color || '#3b82f6',
                updatedAt: n.updatedAt,
                backlinkCount: n.backlinkCount || 0,
                snippet: stripMarkdown(n.content || n.rawContent || '').slice(0, 180)
            }))
        }
    });
});

// 获取知识库轻量词典（供前端 Ghost Link 主动式概念感知毫秒级匹配）
exports.getNoteDictionary = asyncHandler(async (req, res) => {
    const userId = req.user._id;

    const notes = await Note.find({
        userId,
        isDeleted: false,
        type: 'note'
    })
        .select('_id title notebookId updatedAt')
        .populate('notebookId', 'name color')
        .sort({ updatedAt: -1 });

    res.status(200).json({
        code: 200,
        message: '获取知识库词典成功',
        data: {
            dictionary: notes
                .filter(n => n.title && n.title.trim().length >= 2)
                .map(n => ({
                    _id: n._id,
                    title: n.title.trim(),
                    notebookName: n.notebookId?.name || '默认笔记本',
                    notebookColor: n.notebookId?.color || '#3b82f6',
                    updatedAt: n.updatedAt
                }))
        }
    });
});

// 同步离线全库轻量索引（用于客户端 Local-First 离线即时倒排索引构建）
exports.syncNoteIndex = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { since } = req.query;

    const query = {
        userId,
        isDeleted: false,
        type: 'note'
    };

    if (since) {
        const sinceDate = new Date(since);
        if (!isNaN(sinceDate.getTime())) {
            query.updatedAt = { $gt: sinceDate };
        }
    }

    const notes = await Note.find(query)
        .select('_id title content rawContent notebookId updatedAt createdAt isStarred')
        .populate('notebookId', 'name color')
        .sort({ updatedAt: -1 })
        .lean();

    const stripMarkdown = (md = '') => {
        return md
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

    const items = notes.map(n => {
        const raw = n.rawContent || n.content || '';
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

    res.status(200).json({
        code: 200,
        message: '获取全库离线索引成功',
        data: {
            items,
            serverTime: new Date().toISOString()
        }
    });
});

// 统一多端增量游标同步（含目录层级、正文/密文载荷、版本摘要与软删除墓碑）
exports.deltaSyncNotes = asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { since, cursorId, limit, includeContent = 'true' } = req.query;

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
        '_id',
        'title',
        'type',
        'notebookId',
        'parentId',
        'order',
        'tags',
        'isStarred',
        'isArchived',
        'isDeleted',
        'deletedAt',
        'isEncrypted',
        'encryptedData',
        'contentVersion',
        'contentUpdatedAt',
        'contentHash',
        'clientId',
        'createdAt',
        'updatedAt',
        'lastOpenedAt'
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

    res.status(200).json({
        code: 200,
        message: '获取增量同步数据成功',
        data: {
            items,
            notebooks,
            nextCursor,
            hasMore,
            serverTime
        }
    });
});

// 导出笔记为独立离线 Zip 归档包（含相对路径重写与本地媒体资产打包）
exports.exportNoteZip = asyncHandler(async (req, res, next) => {
    const { id } = req.params;
    const userId = req.user._id;

    const note = await Note.findOne({ _id: id, userId, isDeleted: false })
        .populate('notebookId', 'name');

    if (!note) {
        return next(new AppError('笔记不存在或已被删除', 404));
    }

    const archive = new ZipArchive({
        zlib: { level: 9 }
    });

    const safeTitle = (note.title || '无标题笔记').replace(/[\\/:*?"<>|]/g, '_').trim() || '笔记';
    const zipFilename = `${safeTitle}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(zipFilename)}"; filename*=UTF-8''${encodeURIComponent(zipFilename)}`);

    archive.on('error', err => {
        if (!res.headersSent) {
            next(err);
        }
    });

    archive.pipe(res);

    const content = note.content || '';
    const uploadsRoot = path.resolve(config.uploads.path);
    const addedFiles = new Set();

    const imageRegex = /(?:https?:\/\/[^\/\s\)]+)?\/uploads\/(notes|stash)\/([a-zA-Z0-9_\-\.]+)/g;
    let match;

    while ((match = imageRegex.exec(content)) !== null) {
        const subDir = match[1];
        const filename = match[2];
        const diskPath = path.join(uploadsRoot, subDir, filename);

        if (!addedFiles.has(filename) && fs.existsSync(diskPath)) {
            archive.file(diskPath, { name: `assets/${filename}` });
            addedFiles.add(filename);
        }
    }

    const rewrittenContent = content.replace(imageRegex, './assets/$2');

    archive.append(rewrittenContent, { name: `${safeTitle}.md` });

    await archive.finalize();
});


const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const QuickMemo = require('../models/QuickMemo');
const StashFile = require('../models/StashFile');
const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const noteLinkService = require('./noteLinkService');
const { indexSingleNote } = require('./ragIndexService');
const { getStashDir } = require('./stashCleanupService');
const config = require('../config');
const AppError = require('../utils/AppError');
const { computeNoteContentHash } = require('../utils/noteHash');
const {
    execLean,
    fixEncoding,
    getBaseUrl,
    safeUnlink,
    isImageAttachment,
    extractHttpLinks,
    parsePositiveTtlMinutes,
    clampTempExpireAt,
    getMemoStorageBytes,
    isExpiredDoc,
    resolveUploadMetadata,
    formatQuickMemoDto,
    formatLegacyStashDto,
    deriveNoteTitle
} = require('../utils/stashHelpers');

const formatTextLimitLabel = maxBytes => (
    maxBytes >= 1024 && maxBytes % 1024 === 0
        ? `${maxBytes / 1024}KB`
        : `${maxBytes} 字节`
);

const summarizeCountsAndQuota = (memoRows = [], stashRows = []) => {
    let temp = 0;
    let permanent = 0;
    let permanentUsedBytes = 0;

    for (const m of memoRows) {
        if (m.storageType === 'permanent') {
            permanent += 1;
            permanentUsedBytes += getMemoStorageBytes(m);
        } else {
            temp += 1;
        }
    }

    for (const s of stashRows) {
        if (s.storageType === 'permanent') {
            permanent += 1;
            permanentUsedBytes += Math.max(0, Number(s.size) || 0);
        } else {
            temp += 1;
        }
    }

    return {
        counts: { all: temp + permanent, temp, permanent },
        quota: {
            permanentUsedBytes,
            permanentLimitBytes: config.quickNotes.permanentQuotaBytes
        }
    };
};

// 统计当前用户全部有效随心记与存量暂存文件分区数量及永久区配额占用
const computeCountsAndQuota = async (userId, now, prefetchedStashRows = null) => {
    const activeExpiryFilter = { $or: [{ storageType: 'permanent' }, { expireAt: { $gt: now } }] };
    const [memoRows, stashRows] = await Promise.all([
        execLean(
            QuickMemo.find({ userId, isDeleted: false, ...activeExpiryFilter })
                .select('storageType content attachment.size')
        ),
        prefetchedStashRows !== null
            ? Promise.resolve(prefetchedStashRows)
            : execLean(
                StashFile.find({ userId, ...activeExpiryFilter })
                    .select('storageType size')
            )
    ]);

    return summarizeCountsAndQuota(memoRows || [], stashRows || []);
};

const assertPermanentQuotaAvailable = async (userId, addingBytes, now) => {
    const { quota } = await computeCountsAndQuota(userId, now);
    if (quota.permanentUsedBytes + addingBytes > quota.permanentLimitBytes) {
        throw new AppError('永久随心记空间已超出 2GB 上限，请清理部分永久条目或改用临时发送', 413);
    }
};

// 获取随心记统一时间线流（过期过滤在查询条件完成，不再在 GET 读路径同步阻塞清理磁盘）
const listQuickNotes = async (userId, query = {}) => {
    const { type, kind, limit } = query;
    if (type !== undefined && type !== '' && !['temp', 'permanent'].includes(type)) {
        throw new AppError('无效的存储类型筛选参数', 400);
    }
    if (kind !== undefined && kind !== '' && !['text', 'link', 'image', 'file'].includes(kind)) {
        throw new AppError('无效的内容类型筛选参数', 400);
    }

    const rawLimit = parseInt(limit, 10);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 200;

    const now = new Date();
    const nowMs = now.getTime();
    const serverTime = now.toISOString();
    const activeExpiryFilter = { $or: [{ storageType: 'permanent' }, { expireAt: { $gt: now } }] };

    const memoQuery = { userId, isDeleted: false, ...activeExpiryFilter };
    if (type) memoQuery.storageType = type;
    if (kind) memoQuery.kind = kind;

    const shouldQueryStash = !kind || kind === 'image' || kind === 'file';
    const stashQuery = { userId, ...activeExpiryFilter };
    if (type) stashQuery.storageType = type;

    const isUnfiltered = !type && !kind;
    const [memoDocs, stashDocs, summary] = await Promise.all([
        execLean(QuickMemo.find(memoQuery).sort({ createdAt: 1, _id: 1 })),
        shouldQueryStash ? execLean(StashFile.find(stashQuery).sort({ createdAt: 1, _id: 1 })) : Promise.resolve([]),
        isUnfiltered ? Promise.resolve(null) : computeCountsAndQuota(userId, now)
    ]);

    const resolvedSummary = summary || summarizeCountsAndQuota(memoDocs || [], stashDocs || []);

    const mappedMemos = (memoDocs || []).map(doc => formatQuickMemoDto(doc, nowMs));
    let mappedStash = (stashDocs || []).map(doc => formatLegacyStashDto(doc, nowMs));
    if (kind === 'image' || kind === 'file') {
        mappedStash = mappedStash.filter(item => item.kind === kind);
    }

    const merged = [...mappedMemos, ...mappedStash].sort((a, b) => {
        const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return diff !== 0 ? diff : String(a._id).localeCompare(String(b._id));
    });

    const items = merged.length > safeLimit ? merged.slice(merged.length - safeLimit) : merged;

    let latestMemoDoc = null;
    for (const doc of (memoDocs || [])) {
        if (!latestMemoDoc) {
            latestMemoDoc = doc;
            continue;
        }
        const docTime = new Date(doc.updatedAt).getTime();
        const latestTime = new Date(latestMemoDoc.updatedAt).getTime();
        if (docTime > latestTime || (docTime === latestTime && String(doc._id) > String(latestMemoDoc._id))) {
            latestMemoDoc = doc;
        }
    }

    const nextCursor = latestMemoDoc
        ? { since: new Date(latestMemoDoc.updatedAt).toISOString(), cursorId: String(latestMemoDoc._id) }
        : { since: serverTime, cursorId: null };

    return {
        items,
        counts: resolvedSummary.counts,
        quota: resolvedSummary.quota,
        serverTime,
        nextCursor
    };
};

const deltaQuickNotes = async (userId, query = {}) => {
    const { since, cursorId, limit } = query;
    const rawLimit = parseInt(limit, 10);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 200;

    const now = new Date();
    const nowMs = now.getTime();
    const serverTime = now.toISOString();

    const memoQuery = { userId };
    if (since) {
        const sinceDate = new Date(since);
        if (Number.isNaN(sinceDate.getTime())) {
            throw new AppError('无效的增量同步时间游标', 400);
        }
        if (cursorId && mongoose.Types.ObjectId.isValid(cursorId)) {
            const cursorObjectId = new mongoose.Types.ObjectId(cursorId);
            memoQuery.$or = [
                { updatedAt: { $gt: sinceDate } },
                { updatedAt: sinceDate, _id: { $gt: cursorObjectId } }
            ];
        } else {
            memoQuery.updatedAt = { $gt: sinceDate };
        }
    }

    const activeStashQuery = {
        userId,
        $or: [{ storageType: 'permanent' }, { expireAt: { $gt: now } }]
    };

    const [memoDocs, stashDocs] = await Promise.all([
        execLean(QuickMemo.find(memoQuery).sort({ updatedAt: 1, _id: 1 }).limit(safeLimit + 1)),
        execLean(StashFile.find(activeStashQuery).sort({ createdAt: 1, _id: 1 }))
    ]);
    const summary = await computeCountsAndQuota(userId, now, stashDocs || []);

    const rawDocs = memoDocs || [];
    const hasMore = rawDocs.length > safeLimit;
    const pageDocs = hasMore ? rawDocs.slice(0, safeLimit) : rawDocs;

    const items = pageDocs.map(doc => formatQuickMemoDto(doc, nowMs));
    const legacyItems = (stashDocs || []).map(doc => formatLegacyStashDto(doc, nowMs));
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    const nextCursor = lastDoc
        ? { since: new Date(lastDoc.updatedAt).toISOString(), cursorId: String(lastDoc._id) }
        : null;

    return {
        items,
        legacyItems,
        counts: summary.counts,
        quota: summary.quota,
        serverTime,
        nextCursor,
        hasMore
    };
};

const createTextMemo = async (userId, body = {}) => {
    const { content, storageType: rawStorageType, ttlMinutes, clientId } = body;
    if (typeof content !== 'string' || !content.trim()) {
        throw new AppError('发送内容不能为空', 400);
    }

    const textBytes = Buffer.byteLength(content, 'utf8');
    if (textBytes > config.quickNotes.maxTextLength) {
        throw new AppError(`单条随心记文本不能超过 ${formatTextLimitLabel(config.quickNotes.maxTextLength)}`, 400);
    }

    const storageType = rawStorageType === 'permanent' ? 'permanent' : 'temp';
    const normalizedClientId = typeof clientId === 'string' && clientId.trim() ? clientId.trim() : null;

    if (normalizedClientId) {
        const existing = await QuickMemo.findOne({ userId, clientId: normalizedClientId, isDeleted: false });
        if (existing) {
            return { statusCode: 200, message: '随心记已存在', data: formatQuickMemoDto(existing) };
        }
    }

    const now = new Date();
    if (storageType === 'permanent') {
        await assertPermanentQuotaAvailable(userId, textBytes, now);
    }

    const links = extractHttpLinks(content);
    const kind = links.length > 0 ? 'link' : 'text';
    const safeTtlMinutes = parsePositiveTtlMinutes(ttlMinutes, config.quickNotes.defaultTtlMinutes);
    const expireAt = storageType === 'temp' ? new Date(now.getTime() + safeTtlMinutes * 60 * 1000) : null;

    let memo;
    try {
        memo = await QuickMemo.create({
            userId,
            kind,
            content,
            links,
            attachment: null,
            storageType,
            expireAt,
            clientId: normalizedClientId,
            isDeleted: false
        });
    } catch (err) {
        if (err && err.code === 11000 && normalizedClientId) {
            const duplicated = await QuickMemo.findOne({ userId, clientId: normalizedClientId, isDeleted: false });
            if (duplicated) {
                return { statusCode: 200, message: '随心记已存在', data: formatQuickMemoDto(duplicated) };
            }
        }
        throw err;
    }

    return {
        statusCode: 201,
        message: storageType === 'temp' ? `已发送临时随心记（${safeTtlMinutes}分钟后自动清除）` : '已永久保存随心记',
        data: formatQuickMemoDto(memo)
    };
};

const uploadFileMemo = async (req, userId) => {
    if (!req.file) {
        throw new AppError('请选择要上传的文件', 400);
    }

    const uploadedPath = req.file.path || path.join(getStashDir(), path.basename(req.file.filename));
    try {
        const { storageType: rawStorageType, ttlMinutes, batchExpireAt, content: rawContent, clientId } = req.body || {};
        const normalizedClientId = typeof clientId === 'string' && clientId.trim() ? clientId.trim() : null;

        if (normalizedClientId) {
            const existing = await QuickMemo.findOne({ userId, clientId: normalizedClientId, isDeleted: false });
            if (existing) {
                await safeUnlink(uploadedPath);
                return { statusCode: 200, message: '随心记文件已存在', data: formatQuickMemoDto(existing) };
            }
        }

        const caption = typeof rawContent === 'string' ? rawContent : '';
        if (caption && Buffer.byteLength(caption, 'utf8') > config.quickNotes.maxTextLength) {
            throw new AppError(`附言文本不能超过 ${formatTextLimitLabel(config.quickNotes.maxTextLength)}`, 400);
        }

        const storageType = rawStorageType === 'permanent' ? 'permanent' : 'temp';
        const now = new Date();
        if (storageType === 'permanent') {
            await assertPermanentQuotaAvailable(userId, Number(req.file.size) || 0, now);
        }

        const safeTtlMinutes = parsePositiveTtlMinutes(ttlMinutes, config.quickNotes.defaultTtlMinutes);
        const nowMs = now.getTime();
        const expireAt = storageType === 'temp'
            ? clampTempExpireAt(batchExpireAt ? new Date(batchExpireAt) : null, nowMs, safeTtlMinutes)
            : null;

        const { relativePath, folderName, originalName, mimetype, fileUrl } = resolveUploadMetadata(req, req.file);
        const kind = isImageAttachment(mimetype, originalName) ? 'image' : 'file';
        const links = caption ? extractHttpLinks(caption) : [];

        let memo;
        try {
            memo = await QuickMemo.create({
                userId,
                kind,
                content: caption,
                links,
                attachment: {
                    filename: req.file.filename,
                    originalName,
                    relativePath,
                    folderName,
                    size: req.file.size,
                    mimetype,
                    url: fileUrl
                },
                storageType,
                expireAt,
                clientId: normalizedClientId,
                isDeleted: false
            });
        } catch (err) {
            if (err && err.code === 11000 && normalizedClientId) {
                const duplicated = await QuickMemo.findOne({ userId, clientId: normalizedClientId, isDeleted: false });
                if (duplicated) {
                    await safeUnlink(uploadedPath);
                    return { statusCode: 200, message: '随心记文件已存在', data: formatQuickMemoDto(duplicated) };
                }
            }
            throw err;
        }

        return {
            statusCode: 201,
            message: storageType === 'temp' ? `文件已发送（${safeTtlMinutes}分钟后自动清除）` : '永久文件已发送',
            data: formatQuickMemoDto(memo)
        };
    } catch (err) {
        await safeUnlink(uploadedPath);
        throw err;
    }
};

// 查找单条活跃随心记或存量暂存文件，统一消除 promote/extend 两套镜像分支
const findActiveMemoOrLegacy = async (userId, id, nowMs) => {
    const memo = await QuickMemo.findOne({ _id: id, userId, isDeleted: false });
    if (memo) {
        if (isExpiredDoc(memo, nowMs)) {
            throw new AppError('该条目不存在或已过期清理', 404);
        }
        return { isLegacy: false, doc: memo };
    }

    const legacy = await StashFile.findOne({ _id: id, userId });
    if (!legacy || isExpiredDoc(legacy, nowMs)) {
        throw new AppError('该条目不存在或已过期清理', 404);
    }
    return { isLegacy: true, doc: legacy };
};

const promoteMemo = async (userId, id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new AppError('无效的随心记 ID', 400);
    }

    const now = new Date();
    const nowMs = now.getTime();
    const { isLegacy, doc } = await findActiveMemoOrLegacy(userId, id, nowMs);

    if (doc.storageType === 'permanent') {
        return {
            message: isLegacy ? '该文件已经是永久保存文件' : '该随心记已经是永久保留状态',
            data: isLegacy ? formatLegacyStashDto(doc, nowMs) : formatQuickMemoDto(doc, nowMs)
        };
    }

    const bytes = isLegacy ? (Number(doc.size) || 0) : getMemoStorageBytes(doc);
    await assertPermanentQuotaAvailable(userId, bytes, now);

    const Model = isLegacy ? StashFile : QuickMemo;
    const filter = {
        _id: id,
        userId,
        ...(isLegacy ? {} : { isDeleted: false }),
        $or: [{ storageType: 'permanent' }, { expireAt: { $gt: now } }]
    };
    const updated = await Model.findOneAndUpdate(
        filter,
        { $set: { storageType: 'permanent', expireAt: null } },
        { new: true }
    );
    if (!updated) {
        throw new AppError('该条目不存在或已过期清理', 404);
    }

    return {
        message: '已转为永久保留',
        data: isLegacy ? formatLegacyStashDto(updated, nowMs) : formatQuickMemoDto(updated, nowMs)
    };
};

const extendMemo = async (userId, id, ttlMinutes) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new AppError('无效的随心记 ID', 400);
    }

    const now = new Date();
    const nowMs = now.getTime();
    const extendMinutes = parsePositiveTtlMinutes(ttlMinutes, config.quickNotes.defaultTtlMinutes);
    const { isLegacy, doc } = await findActiveMemoOrLegacy(userId, id, nowMs);

    if (doc.storageType === 'permanent') {
        throw new AppError('永久保留条目无需续期', 400);
    }

    const baseMs = Math.max(nowMs, doc.expireAt ? new Date(doc.expireAt).getTime() : nowMs);
    const nextExpireAt = clampTempExpireAt(new Date(baseMs + extendMinutes * 60 * 1000), nowMs, extendMinutes);

    const Model = isLegacy ? StashFile : QuickMemo;
    const filter = {
        _id: id,
        userId,
        ...(isLegacy ? {} : { isDeleted: false }),
        storageType: 'temp',
        expireAt: { $gt: now }
    };
    const updated = await Model.findOneAndUpdate(
        filter,
        { $set: { expireAt: nextExpireAt } },
        { new: true }
    );
    if (!updated) {
        throw new AppError('该条目不存在或已过期清理', 404);
    }

    return {
        message: `已续期 ${extendMinutes} 分钟`,
        data: isLegacy ? formatLegacyStashDto(updated, nowMs) : formatQuickMemoDto(updated, nowMs)
    };
};

const deleteMemo = async (userId, id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new AppError('无效的随心记 ID', 400);
    }

    const now = new Date();
    const stashDir = getStashDir();
    const memo = await QuickMemo.findOne({ _id: id, userId, isDeleted: false });
    if (memo) {
        if (memo.attachment?.filename) {
            await safeUnlink(path.join(stashDir, path.basename(memo.attachment.filename)));
        }
        await QuickMemo.updateOne(
            { _id: id, userId, isDeleted: false },
            { $set: { isDeleted: true, deletedAt: now, updatedAt: now } }
        );
        return { message: '随心记已删除', data: { id } };
    }

    const legacy = await StashFile.findOne({ _id: id, userId });
    if (legacy) {
        await safeUnlink(path.join(stashDir, path.basename(legacy.filename)));
        await StashFile.deleteOne({ _id: id, userId });
        return { message: '文件已删除', data: { id } };
    }

    throw new AppError('指定的随心记不存在', 404);
};

const convertToNote = async (req, userId, id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new AppError('无效的随心记 ID', 400);
    }

    const { notebookId, title } = req.body || {};
    if (notebookId && !mongoose.Types.ObjectId.isValid(notebookId)) {
        throw new AppError('无效的目标笔记本 ID', 400);
    }

    const now = new Date();
    const nowMs = now.getTime();
    const memo = await QuickMemo.findOne({ _id: id, userId, isDeleted: false });
    const legacy = !memo ? await StashFile.findOne({ _id: id, userId }) : null;
    const source = memo || legacy;

    if (!source || isExpiredDoc(source, nowMs)) {
        throw new AppError('随心记不存在或已过期清理', 404);
    }

    let targetNotebook = null;
    if (notebookId) {
        targetNotebook = await Notebook.findOne({ _id: notebookId, userId, isDeleted: false });
        if (!targetNotebook) {
            throw new AppError('目标笔记本不存在', 404);
        }
    } else {
        targetNotebook = await Notebook.findOne({ userId, isDefault: true, isDeleted: false });
        if (!targetNotebook) {
            targetNotebook = await Notebook.findOne({ userId, isDeleted: false }).sort({ sort: 1, createdAt: 1 });
        }
        if (!targetNotebook) {
            throw new AppError('未找到可用笔记本，请先创建笔记本', 400);
        }
    }

    if (targetNotebook.isEncrypted) {
        throw new AppError('加密笔记本不支持服务端直接转存，请先转存至普通笔记本', 400);
    }

    const sourceAttachment = memo
        ? memo.attachment
        : { filename: legacy.filename, originalName: legacy.originalName, mimetype: legacy.mimetype };

    let copiedDestPath = null;
    let noteContent = memo ? (memo.content || '') : '';

    if (sourceAttachment && sourceAttachment.filename) {
        const srcFilename = path.basename(sourceAttachment.filename);
        const srcPath = path.join(getStashDir(), srcFilename);
        const notesDir = path.join(config.uploads.path, 'notes');
        await fs.promises.mkdir(notesDir, { recursive: true });

        const originalName = fixEncoding(sourceAttachment.originalName || srcFilename);
        const ext = path.extname(srcFilename) || path.extname(originalName) || '';
        const destFilename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
        copiedDestPath = path.join(notesDir, destFilename);

        try {
            await fs.promises.copyFile(srcPath, copiedDestPath);
        } catch (err) {
            if (err && err.code === 'ENOENT') {
                throw new AppError('源附件文件不存在或已过期清理，无法转存', 404);
            }
            throw err;
        }

        const noteMediaUrl = `${getBaseUrl(req)}/uploads/notes/${destFilename}`;
        const safeLabel = originalName.replace(/[\[\]\r\n]/g, '_');
        const mediaMarkdown = isImageAttachment(sourceAttachment.mimetype, originalName)
            ? `![${safeLabel}](${noteMediaUrl})`
            : `[${safeLabel}](${noteMediaUrl})`;

        noteContent = noteContent.trim() ? `${mediaMarkdown}\n\n${noteContent}` : mediaMarkdown;
    }

    const noteTitle = deriveNoteTitle(title, source);
    const contentHash = computeNoteContentHash({
        title: noteTitle,
        content: noteContent,
        isEncrypted: false,
        encryptedData: null
    });

    let createdNote;
    try {
        createdNote = await Note.create({
            title: noteTitle,
            content: noteContent,
            rawContent: noteContent,
            notebookId: targetNotebook._id,
            userId,
            type: 'note',
            parentId: null,
            tags: [],
            isEncrypted: false,
            encryptedData: null,
            contentVersion: 1,
            contentUpdatedAt: now,
            contentHash
        });
    } catch (err) {
        if (copiedDestPath) {
            await safeUnlink(copiedDestPath);
        }
        throw err;
    }

    if (createdNote.content) {
        const linkResult = await noteLinkService.syncNoteLinks(userId, createdNote._id, createdNote.content, []);
        createdNote.outlinks = linkResult.outlinks;
        createdNote.unresolvedLinks = linkResult.unresolvedLinks;
        if (typeof createdNote.save === 'function') {
            await createdNote.save({ validateBeforeSave: false });
        }
        await noteLinkService.resolveUnresolvedBacklinksOnTitleChange(userId, createdNote);
    }

    let formattedMemo;
    if (memo) {
        const updatedMemo = await QuickMemo.findOneAndUpdate(
            { _id: id, userId, isDeleted: false },
            { $set: { convertedNoteId: createdNote._id } },
            { new: true }
        );
        const baseMemo = typeof memo.toObject === 'function' ? memo.toObject() : memo;
        formattedMemo = formatQuickMemoDto(updatedMemo || { ...baseMemo, convertedNoteId: createdNote._id }, nowMs);
    } else {
        const updatedLegacy = await StashFile.findOneAndUpdate(
            { _id: id, userId },
            { $set: { convertedNoteId: createdNote._id } },
            { new: true }
        );
        const baseLegacy = typeof legacy.toObject === 'function' ? legacy.toObject() : legacy;
        formattedMemo = formatLegacyStashDto(updatedLegacy || { ...baseLegacy, convertedNoteId: createdNote._id }, nowMs);
    }

    if (req.user) {
        indexSingleNote(createdNote._id, req.user).catch(err => {
            console.warn('[QuickNoteService] 转存笔记异步建索失败:', err.message);
        });
    }

    return { note: createdNote, memo: formattedMemo };
};

module.exports = {
    computeCountsAndQuota,
    assertPermanentQuotaAvailable,
    listQuickNotes,
    deltaQuickNotes,
    createTextMemo,
    uploadFileMemo,
    promoteMemo,
    extendMemo,
    deleteMemo,
    convertToNote
};

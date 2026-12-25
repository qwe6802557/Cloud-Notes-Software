const path = require('path');
const QuickMemo = require('../models/QuickMemo');
const StashFile = require('../models/StashFile');
const AppError = require('../utils/AppError');
const { getStashDir } = require('./stashCleanupService');
const { assertPermanentQuotaAvailable } = require('./quickNoteService');
const {
    execLean,
    fixEncoding,
    safeUnlink,
    getMemoStorageBytes,
    buildFolderScopeFilter,
    streamFolderZipArchive
} = require('../utils/stashHelpers');

/**
 * 统一文件夹级转永久（支持合并 QuickMemo + StashFile 模式与旧 StashFile-only 模式，支持嵌套子路径）
 */
const promoteFolder = async ({ userId, rawFolderName, includeQuickMemo = true }) => {
    const folderName = fixEncoding(rawFolderName);
    if (!folderName) {
        throw new AppError('请指定要转永久的文件夹名称', 400);
    }

    const now = new Date();
    const isNestedSubfolder = folderName.includes('/');
    const activeTempExpiry = { $or: [{ expireAt: { $gt: now } }, { expireAt: null }] };

    const stashQuery = {
        userId,
        storageType: 'temp',
        $and: [
            buildFolderScopeFilter(folderName, rawFolderName, {
                folderField: 'folderName',
                relativePathField: 'relativePath'
            }),
            activeTempExpiry
        ]
    };

    let memos = [];
    if (includeQuickMemo) {
        const memoQuery = {
            userId,
            isDeleted: false,
            storageType: 'temp',
            $and: [
                buildFolderScopeFilter(folderName, rawFolderName, {
                    folderField: 'attachment.folderName',
                    relativePathField: 'attachment.relativePath'
                }),
                activeTempExpiry
            ]
        };
        memos = (await execLean(QuickMemo.find(memoQuery).select('_id attachment.size content'))) || [];
    }

    const stashes = (await execLean(StashFile.find(stashQuery).select('_id size'))) || [];
    const totalCount = memos.length + stashes.length;

    if (totalCount === 0) {
        throw new AppError('指定的文件夹不存在或已过期销毁', 404);
    }

    const addingBytes = memos.reduce((sum, m) => sum + getMemoStorageBytes(m), 0)
        + stashes.reduce((sum, s) => sum + Math.max(0, Number(s.size) || 0), 0);
    await assertPermanentQuotaAvailable(userId, addingBytes, now);

    const ops = [];
    if (memos.length > 0) {
        const memoUpdate = isNestedSubfolder
            ? { storageType: 'permanent', expireAt: null }
            : { storageType: 'permanent', 'attachment.folderName': folderName, expireAt: null };
        ops.push(QuickMemo.updateMany(
            { _id: { $in: memos.map(m => m._id) }, userId, isDeleted: false },
            { $set: memoUpdate }
        ));
    }
    if (stashes.length > 0) {
        const stashUpdate = isNestedSubfolder
            ? { storageType: 'permanent', expireAt: null }
            : { storageType: 'permanent', folderName, expireAt: null };
        ops.push(StashFile.updateMany(
            { _id: { $in: stashes.map(s => s._id) }, userId },
            { $set: stashUpdate }
        ));
    }
    await Promise.all(ops);

    return { folderName, count: totalCount };
};

/**
 * 统一文件夹级删除（联动清理物理磁盘，并对 QuickMemo 写软删墓碑）
 */
const deleteFolder = async ({ userId, rawFolderName, storageType, includeQuickMemo = true }) => {
    const folderName = fixEncoding(rawFolderName);
    if (!folderName) {
        throw new AppError('请指定要删除的文件夹名称', 400);
    }

    const now = new Date();
    const stashQuery = {
        userId,
        ...buildFolderScopeFilter(folderName, rawFolderName, {
            folderField: 'folderName',
            relativePathField: 'relativePath'
        })
    };
    const memoQuery = {
        userId,
        isDeleted: false,
        ...buildFolderScopeFilter(folderName, rawFolderName, {
            folderField: 'attachment.folderName',
            relativePathField: 'attachment.relativePath'
        })
    };

    if (storageType && ['temp', 'permanent'].includes(storageType)) {
        memoQuery.storageType = storageType;
        stashQuery.storageType = storageType;
    }

    const [memoDocs, stashDocs] = await Promise.all([
        includeQuickMemo ? execLean(QuickMemo.find(memoQuery)) : Promise.resolve([]),
        execLean(StashFile.find(stashQuery))
    ]);

    const memos = memoDocs || [];
    const stashes = stashDocs || [];
    const totalCount = memos.length + stashes.length;

    if (totalCount === 0) {
        throw new AppError('指定的文件夹不存在或已被删除', 404);
    }

    const stashDir = getStashDir();
    for (const m of memos) {
        if (m.attachment?.filename) {
            await safeUnlink(path.join(stashDir, path.basename(m.attachment.filename)));
        }
    }
    for (const s of stashes) {
        await safeUnlink(path.join(stashDir, path.basename(s.filename)));
    }

    const ops = [];
    if (memos.length > 0) {
        ops.push(QuickMemo.updateMany(
            { _id: { $in: memos.map(m => m._id) }, userId, isDeleted: false },
            { $set: { isDeleted: true, deletedAt: now, updatedAt: now } }
        ));
    }
    if (stashes.length > 0) {
        ops.push(StashFile.deleteMany({ _id: { $in: stashes.map(s => s._id) }, userId }));
    }
    await Promise.all(ops);

    return { folderName, count: totalCount };
};

/**
 * 统一文件夹流式 ZIP 下载
 */
const downloadFolder = async ({ userId, rawFolderName, storageType, res, includeQuickMemo = true }) => {
    const folderName = fixEncoding(rawFolderName);
    if (!folderName) {
        throw new AppError('请指定要下载的文件夹名称', 400);
    }

    const now = new Date();
    const activeExpiry = [{ expireAt: { $gt: now } }, { storageType: 'permanent' }];

    const memoQuery = {
        userId,
        isDeleted: false,
        $and: [
            buildFolderScopeFilter(folderName, rawFolderName, {
                folderField: 'attachment.folderName',
                relativePathField: 'attachment.relativePath'
            }),
            { $or: activeExpiry }
        ]
    };
    const stashQuery = {
        userId,
        $and: [
            buildFolderScopeFilter(folderName, rawFolderName, {
                folderField: 'folderName',
                relativePathField: 'relativePath'
            }),
            { $or: activeExpiry }
        ]
    };

    if (storageType && ['temp', 'permanent'].includes(storageType)) {
        memoQuery.storageType = storageType;
        stashQuery.storageType = storageType;
    }

    const [memoDocs, stashDocs] = await Promise.all([
        includeQuickMemo ? execLean(QuickMemo.find(memoQuery)) : Promise.resolve([]),
        execLean(StashFile.find(stashQuery))
    ]);

    const entries = [
        ...(memoDocs || [])
            .filter(m => m.attachment?.filename)
            .map(m => ({
                id: String(m._id),
                filename: m.attachment.filename,
                originalName: m.attachment.originalName,
                relativePath: m.attachment.relativePath
            })),
        ...(stashDocs || []).map(s => ({
            id: String(s._id),
            filename: s.filename,
            originalName: s.originalName,
            relativePath: s.relativePath
        }))
    ];

    if (entries.length === 0) {
        throw new AppError('该文件夹内无有效文件或已过期', 404);
    }

    await streamFolderZipArchive({
        res,
        folderName,
        entries,
        stashDir: getStashDir()
    });
};

module.exports = {
    promoteFolder,
    deleteFolder,
    downloadFolder
};

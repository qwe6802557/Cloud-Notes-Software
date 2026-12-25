const fs = require('fs');
const path = require('path');
const StashFile = require('../models/StashFile');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { getStashDir } = require('../services/stashCleanupService');
const { assertPermanentQuotaAvailable } = require('../services/quickNoteService');
const stashFolderService = require('../services/stashFolderService');
const {
    fixEncoding,
    safeUnlink,
    clampTempExpireAt,
    resolveUploadMetadata
} = require('../utils/stashHelpers');

const LEGACY_TEMP_TTL_MINUTES = 10;
const MAX_STASH_LIST_LIMIT = 500;

// 上传文件到暂存区（兼容旧版客户端，统一纳入 2GB 永久配额、7 天 TTL 钳制与异常孤儿清理）
exports.uploadFile = asyncHandler(async (req, res) => {
    if (!req.file) {
        throw new AppError('请选择要上传的文件', 400);
    }

    const uploadedPath = req.file.path || path.join(getStashDir(), path.basename(req.file.filename));
    try {
        const storageType = req.body.storageType === 'permanent' ? 'permanent' : 'temp';
        const now = new Date();
        const nowMs = now.getTime();

        if (storageType === 'permanent') {
            await assertPermanentQuotaAvailable(req.user._id, Number(req.file.size) || 0, now);
        }

        const expireAt = storageType === 'temp'
            ? clampTempExpireAt(
                req.body.batchExpireAt ? new Date(req.body.batchExpireAt) : null,
                nowMs,
                LEGACY_TEMP_TTL_MINUTES
            )
            : null;

        const { relativePath, folderName, originalName, mimetype, fileUrl } = resolveUploadMetadata(req, req.file);
        const newFile = await StashFile.create({
            userId: req.user._id,
            filename: req.file.filename,
            originalName,
            relativePath,
            folderName,
            size: req.file.size,
            mimetype,
            storageType,
            expireAt,
            url: fileUrl
        });

        const remainingSeconds = storageType === 'temp' && newFile.expireAt
            ? Math.max(0, Math.floor((new Date(newFile.expireAt).getTime() - Date.now()) / 1000))
            : null;

        res.status(201).json({
            code: 200,
            message: storageType === 'temp' ? '临时文件已暂存（10分钟后自动销毁）' : '永久文件已暂存',
            data: {
                ...(typeof newFile.toObject === 'function' ? newFile.toObject() : newFile),
                remainingSeconds
            }
        });
    } catch (err) {
        await safeUnlink(uploadedPath);
        throw err;
    }
});

// 获取用户的文件暂存列表
exports.listFiles = asyncHandler(async (req, res) => {
    const { type } = req.query;
    const now = new Date();
    const query = {
        userId: req.user._id,
        $or: [{ storageType: 'permanent' }, { expireAt: { $gt: now } }]
    };

    if (type && ['temp', 'permanent'].includes(type)) {
        query.storageType = type;
    }

    const files = await StashFile.find(query)
        .sort({ createdAt: -1 })
        .limit(MAX_STASH_LIST_LIMIT)
        .lean();

    const nowMs = now.getTime();
    const formattedFiles = files.map(file => {
        const repairedName = fixEncoding(file.originalName);
        const repairedRelPath = fixEncoding(file.relativePath);
        const repairedFolder = fixEncoding(file.folderName);

        if (
            repairedName !== file.originalName ||
            repairedRelPath !== file.relativePath ||
            repairedFolder !== file.folderName
        ) {
            StashFile.updateOne(
                { _id: file._id },
                { $set: { originalName: repairedName, relativePath: repairedRelPath, folderName: repairedFolder } }
            ).catch(err => {
                console.warn('[StashController] 异步修复旧文件名编码失败:', err.message);
            });
        }

        const remainingSeconds = file.storageType === 'temp' && file.expireAt
            ? Math.max(0, Math.floor((new Date(file.expireAt).getTime() - nowMs) / 1000))
            : null;

        return {
            ...file,
            originalName: repairedName,
            relativePath: repairedRelPath,
            folderName: repairedFolder,
            remainingSeconds
        };
    });

    const [tempCount, permanentCount] = await Promise.all([
        StashFile.countDocuments({ userId: req.user._id, storageType: 'temp', expireAt: { $gt: now } }),
        StashFile.countDocuments({ userId: req.user._id, storageType: 'permanent' })
    ]);

    res.status(200).json({
        code: 200,
        message: '获取暂存文件列表成功',
        data: { files: formattedFiles, tempCount, permanentCount }
    });
});

// 临时文件转为永久文件（纳入统一 2GB 配额校验）
exports.promoteToPermanent = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const now = new Date();

    const file = await StashFile.findOne({ _id: id, userId: req.user._id });
    if (!file) {
        throw new AppError('指定的文件不存在或已过期删除', 404);
    }

    if (file.storageType === 'permanent') {
        return res.status(200).json({
            code: 200,
            message: '该文件已经是永久文件',
            data: file
        });
    }

    await assertPermanentQuotaAvailable(req.user._id, Number(file.size) || 0, now);

    file.storageType = 'permanent';
    file.expireAt = null;
    await file.save();

    res.status(200).json({
        code: 200,
        message: '已转为永久保存文件',
        data: {
            ...(typeof file.toObject === 'function' ? file.toObject() : file),
            remainingSeconds: null
        }
    });
});

exports.deleteFile = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const file = await StashFile.findOne({ _id: id, userId: req.user._id });
    if (!file) {
        throw new AppError('指定的文件不存在', 404);
    }

    await safeUnlink(path.join(getStashDir(), path.basename(file.filename)));
    await StashFile.deleteOne({ _id: id });

    res.status(200).json({
        code: 200,
        message: '文件已删除',
        data: { id }
    });
});

exports.downloadFile = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const file = await StashFile.findOne({ _id: id, userId: req.user._id });
    if (!file) {
        throw new AppError('文件不存在或已过期', 404);
    }

    const filePath = path.join(getStashDir(), path.basename(file.filename));
    if (!fs.existsSync(filePath)) {
        throw new AppError('服务器物理文件不存在或已被自动清理', 404);
    }

    res.download(filePath, fixEncoding(file.originalName));
});

exports.promoteFolder = asyncHandler(async (req, res) => {
    const data = await stashFolderService.promoteFolder({
        userId: req.user._id,
        rawFolderName: req.body?.folderName,
        includeQuickMemo: false
    });
    res.status(200).json({
        code: 200,
        message: `文件夹【${data.folderName}】内共 ${data.count} 个文件已全部转为永久保存`,
        data
    });
});

exports.deleteFolder = asyncHandler(async (req, res) => {
    const data = await stashFolderService.deleteFolder({
        userId: req.user._id,
        rawFolderName: req.body?.folderName || req.query?.folderName,
        storageType: req.body?.storageType || req.query?.storageType,
        includeQuickMemo: false
    });
    res.status(200).json({
        code: 200,
        message: `文件夹【${data.folderName}】已删除（共清理 ${data.count} 个文件）`,
        data
    });
});

exports.downloadFolder = asyncHandler(async (req, res) => {
    await stashFolderService.downloadFolder({
        userId: req.user._id,
        rawFolderName: req.query.folderName,
        storageType: req.query.storageType,
        res,
        includeQuickMemo: false
    });
});

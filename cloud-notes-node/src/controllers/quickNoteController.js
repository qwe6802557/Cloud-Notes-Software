const asyncHandler = require('../utils/asyncHandler');
const quickNoteService = require('../services/quickNoteService');
const stashFolderService = require('../services/stashFolderService');

exports.listQuickNotes = asyncHandler(async (req, res) => {
    const data = await quickNoteService.listQuickNotes(req.user._id, req.query);
    res.status(200).json({
        code: 200,
        message: '获取随心记列表成功',
        data
    });
});

exports.deltaQuickNotes = asyncHandler(async (req, res) => {
    const data = await quickNoteService.deltaQuickNotes(req.user._id, req.query);
    res.status(200).json({
        code: 200,
        message: '获取随心记增量同步成功',
        data
    });
});

exports.createTextMemo = asyncHandler(async (req, res) => {
    const result = await quickNoteService.createTextMemo(req.user._id, req.body);
    res.status(result.statusCode).json({
        code: 200,
        message: result.message,
        data: result.data
    });
});

exports.uploadFileMemo = asyncHandler(async (req, res) => {
    const result = await quickNoteService.uploadFileMemo(req, req.user._id);
    res.status(result.statusCode).json({
        code: 200,
        message: result.message,
        data: result.data
    });
});

exports.promoteMemo = asyncHandler(async (req, res) => {
    const result = await quickNoteService.promoteMemo(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: result.message,
        data: result.data
    });
});

exports.extendMemo = asyncHandler(async (req, res) => {
    const result = await quickNoteService.extendMemo(req.user._id, req.params.id, req.body?.ttlMinutes);
    res.status(200).json({
        code: 200,
        message: result.message,
        data: result.data
    });
});

exports.deleteMemo = asyncHandler(async (req, res) => {
    const result = await quickNoteService.deleteMemo(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: result.message,
        data: result.data
    });
});

exports.convertToNote = asyncHandler(async (req, res) => {
    const data = await quickNoteService.convertToNote(req, req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: '已转存为正式笔记',
        data
    });
});

exports.promoteFolder = asyncHandler(async (req, res) => {
    const data = await stashFolderService.promoteFolder({
        userId: req.user._id,
        rawFolderName: req.body?.folderName,
        includeQuickMemo: true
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
        includeQuickMemo: true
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
        includeQuickMemo: true
    });
});

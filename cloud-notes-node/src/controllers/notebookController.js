const notebookService = require('../services/notebookService');
const { exportNotebookMarkdownZip } = require('../services/noteLifecycleService');
const { isPatRequest } = require('../middleware/auth');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

// 获取用户的所有笔记本（PAT 请求硬隔离加密安全箱笔记本）
exports.getUserNotebooks = asyncHandler(async (req, res) => {
    const notebooks = await notebookService.getUserNotebooks(req.user._id, {
        excludeEncrypted: isPatRequest(req)
    });

    res.status(200).json({
        code: 200,
        message: '获取笔记本列表成功',
        data: {
            notebooks,
            results: notebooks.length
        }
    });
});

// 创建笔记本
exports.createNotebook = asyncHandler(async (req, res) => {
    const notebook = await notebookService.createNotebook(req.body, req.user._id);

    res.status(201).json({
        code: 200,
        message: '创建笔记本成功',
        data: {
            notebook
        }
    });
});

// 获取单个笔记本
exports.getNotebook = asyncHandler(async (req, res) => {
    // req.resource 来自 checkOwnership 中间件
    const notebook = req.resource;
    if (isPatRequest(req) && notebook?.isEncrypted) {
        throw new AppError('个人访问令牌无权访问加密安全箱笔记本', 403);
    }

    res.status(200).json({
        code: 200,
        message: '获取笔记本成功',
        data: {
            notebook
        }
    });
});

// 更新笔记本
exports.updateNotebook = asyncHandler(async (req, res) => {
    const notebook = await notebookService.updateNotebook(
        req.params.id,
        req.body,
        req.user._id
    );

    res.status(200).json({
        code: 200,
        message: '更新笔记本成功',
        data: {
            notebook
        }
    });
});

// 删除笔记本
exports.deleteNotebook = asyncHandler(async (req, res) => {
    await notebookService.deleteNotebook(req.params.id, req.user._id);

    res.status(200).json({
        code: 200,
        message: '删除笔记本成功',
        data: null
    });
});

// 导出整个笔记本非加密 Markdown 目录树为 ZIP 备份包
exports.exportNotebookZip = asyncHandler(async (req, res) => {
    await exportNotebookMarkdownZip(req.user._id, req.params.id, res);
});
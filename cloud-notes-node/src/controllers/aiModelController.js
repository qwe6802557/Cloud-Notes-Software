const asyncHandler = require('../utils/asyncHandler');
const aiModelService = require('../services/aiModelService');

/**
 * 获取当前系统可用的激活对话模型列表（普通登录用户可访问）
 */
exports.getActiveModels = asyncHandler(async (req, res) => {
    const data = await aiModelService.listActiveModels();
    res.status(200).json({
        code: 200,
        message: '获取可用模型列表成功',
        data
    });
});

/**
 * 获取管理员全量模型列表与统计摘要
 */
exports.getAdminModels = asyncHandler(async (req, res) => {
    const { status = 'all', keyword = '' } = req.query;
    const data = await aiModelService.listAdminModels({ status, keyword });
    res.status(200).json({
        code: 200,
        message: '获取模型控制台列表成功',
        data
    });
});

/**
 * 从 aichat 网关同步最新启用模型列表
 */
exports.syncAdminModels = asyncHandler(async (req, res) => {
    const data = await aiModelService.syncModelsFromAichat();
    res.status(200).json({
        code: 200,
        message: `模型同步完成：新增 ${data.added} 个，更新 ${data.updated} 个${data.offline ? `，下线 ${data.offline} 个` : ''}`,
        data
    });
});

/**
 * 更新云笔记侧模型开关与展示元数据
 */
exports.updateAdminModel = asyncHandler(async (req, res) => {
    const model = await aiModelService.updateAdminModel(req.params.id, req.body || {});
    res.status(200).json({
        code: 200,
        message: '模型配置已更新',
        data: { model }
    });
});

/**
 * 将指定模型设为云笔记默认系统模型
 */
exports.setDefaultAdminModel = asyncHandler(async (req, res) => {
    const model = await aiModelService.setDefaultModel(req.params.id);
    res.status(200).json({
        code: 200,
        message: `已将 ${model.modelName} 设为默认模型`,
        data: { model }
    });
});

/**
 * 测试单个模型响应速度与可用性
 */
exports.testAdminModel = asyncHandler(async (req, res) => {
    const model = await aiModelService.testSingleModel(req.params.id);
    res.status(200).json({
        code: 200,
        message: model.lastTestStatus === 'ok'
            ? `测试通过 (${model.lastLatencyMs}ms)`
            : `测试失败: ${model.lastTestError || '连接异常'}`,
        data: { model }
    });
});

/**
 * 批量测试所有可用上游模型延迟
 */
exports.testAllAdminModels = asyncHandler(async (req, res) => {
    const data = await aiModelService.testAllModels();
    res.status(200).json({
        code: 200,
        message: `全量测试完成：成功 ${data.successCount} / ${data.total}`,
        data
    });
});

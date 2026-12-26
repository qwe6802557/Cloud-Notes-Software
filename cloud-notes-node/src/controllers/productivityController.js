const asyncHandler = require('../utils/asyncHandler');
const aichatToolsBridgeService = require('../services/aichatToolsBridgeService');
const blogExportService = require('../services/blogExportService');

exports.submitNoteToPpt = asyncHandler(async (req, res) => {
    const job = await aichatToolsBridgeService.submitNoteToPpt(req.user, req.body);
    res.status(202).json({
        code: 200,
        message: 'PPT 演示稿生成任务已提交',
        data: job
    });
});

exports.getNotePptJobStatus = asyncHandler(async (req, res) => {
    const job = await aichatToolsBridgeService.getNotePptJobStatus(req.user, req.params.jobId);
    res.status(200).json({
        code: 200,
        message: '获取 PPT 任务状态成功',
        data: job
    });
});

exports.factCheckNote = asyncHandler(async (req, res) => {
    const result = await aichatToolsBridgeService.factCheckNote(req.user, req.body);
    res.status(200).json({
        code: 200,
        message: '联网事实核查与修订完成',
        data: result
    });
});

exports.generateNotePodcast = asyncHandler(async (req, res) => {
    const result = await aichatToolsBridgeService.generateNotePodcast(req.user, req.body);
    res.status(200).json({
        code: 200,
        message: '语音播客生成成功',
        data: result
    });
});

exports.proxyPodcastAudio = asyncHandler(async (req, res) => {
    await aichatToolsBridgeService.proxyPodcastAudio(req.params.filename, req, res);
});

exports.proxySignedPptPreview = asyncHandler(async (req, res) => {
    await aichatToolsBridgeService.proxySignedPptAsset(
        {
            id: req.params.id,
            kind: 'preview',
            expires: req.query.expires,
            signature: req.query.signature
        },
        res
    );
});

exports.proxySignedPptDownload = asyncHandler(async (req, res) => {
    await aichatToolsBridgeService.proxySignedPptAsset(
        {
            id: req.params.id,
            kind: 'download',
            expires: req.query.expires,
            signature: req.query.signature
        },
        res
    );
});

exports.getBlogPublishConfig = asyncHandler(async (req, res) => {
    const data = await blogExportService.getBlogPublishConfig(req.user._id);
    res.status(200).json({
        code: 200,
        message: '获取个人博客发布配置成功',
        data
    });
});

exports.updateBlogPublishConfig = asyncHandler(async (req, res) => {
    const data = await blogExportService.updateBlogPublishConfig(req.user._id, req.body);
    res.status(200).json({
        code: 200,
        message: '保存个人博客发布配置成功',
        data
    });
});

exports.previewNoteAsBlogMdx = asyncHandler(async (req, res) => {
    const data = await blogExportService.previewNoteAsBlogMdx(req.user._id, req.params.id, req.body);
    res.status(200).json({
        code: 200,
        message: '生成 Astro MDX 博客预览成功',
        data
    });
});

exports.publishNoteToPersonalBlog = asyncHandler(async (req, res) => {
    const data = await blogExportService.publishNoteToPersonalBlog(req.user._id, req.params.id, req.body);
    res.status(200).json({
        code: 200,
        message: data.action === 'updated' ? '已更新同步至个人博客仓库' : '已发布至个人博客仓库',
        data
    });
});

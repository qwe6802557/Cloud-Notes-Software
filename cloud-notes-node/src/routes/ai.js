const express = require('express');
const aiController = require('../controllers/aiController');
const aiModelController = require('../controllers/aiModelController');
const productivityController = require('../controllers/productivityController');
const { protect, requireJwtOnly, restrictTo } = require('../middleware/auth');

const router = express.Router();

// 免登录态同源媒体/签名资产透传（严格受 HMAC 签名或 128-bit 随机音频 ID 保护）
router.get('/tools/podcast/audio/:filename', productivityController.proxyPodcastAudio);
router.get('/tools/ppt-asset/:id/preview', productivityController.proxySignedPptPreview);
router.get('/tools/ppt-asset/:id/download', productivityController.proxySignedPptDownload);

// 全路由用户鉴权保护（禁止 PAT 消耗系统模型配额或管理模型控制台）
router.use(protect, requireJwtOnly);

// AI-Chat 重型生产力工具桥接（笔记转 PPT、联网事实核查、长文语音播客）
router.post('/tools/ppt', productivityController.submitNoteToPpt);
router.get('/tools/ppt/:jobId', productivityController.getNotePptJobStatus);
router.post('/tools/fact-check', productivityController.factCheckNote);
router.post('/tools/podcast', productivityController.generateNotePodcast);

// 获取系统当前可用的模型清单
router.get('/models/active', aiModelController.getActiveModels);

// SSE 打字机流式生成接口
router.post('/stream', aiController.streamAI);

// 获取用户 AI 配置
router.get('/config', aiController.getAIConfig);

// 更新用户个人自定义 AI 配置
router.put('/config', aiController.updateAIConfig);

// 大模型端点连通性测试
router.post('/test-connection', aiController.testConnection);

// 管理员专属模型运行控制台接口
router.get('/admin/models', restrictTo('admin'), aiModelController.getAdminModels);
router.post('/admin/models/sync', restrictTo('admin'), aiModelController.syncAdminModels);
router.post('/admin/models/test-all', restrictTo('admin'), aiModelController.testAllAdminModels);
router.patch('/admin/models/:id', restrictTo('admin'), aiModelController.updateAdminModel);
router.post('/admin/models/:id/set-default', restrictTo('admin'), aiModelController.setDefaultAdminModel);
router.post('/admin/models/:id/test', restrictTo('admin'), aiModelController.testAdminModel);

module.exports = router;

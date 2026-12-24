const express = require('express');
const appReleaseController = require('../controllers/appReleaseController');
const { loginLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// 客户端检查更新 (免登录公开端点)
router.get('/check-update', appReleaseController.checkUpdate);

// Expo Updates 协议 Manifest 端点
router.get('/manifest', appReleaseController.getManifest);

// 获取版本列表
router.get('/releases', appReleaseController.getReleases);

// 提交发布新版本 (支持脚本通过独立 RELEASE_SECRET 签名发布)
router.post('/release', loginLimiter, appReleaseController.publishRelease);

module.exports = router;

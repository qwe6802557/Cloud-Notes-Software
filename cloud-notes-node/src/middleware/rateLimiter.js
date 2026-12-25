const { rateLimit } = require('express-rate-limit');
const config = require('../config');

const createRateLimitHandler = message => (req, res) => {
    res.status(429).json({
        code: 429,
        message,
        data: null
    });
};

const createLimiter = ({ windowMs, max, message, skipSuccessfulRequests = false }) => rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests,
    handler: createRateLimitHandler(message)
});

const loginLimiter = createLimiter({
    ...config.rateLimit.login,
    message: '登录尝试过于频繁，请稍后再试',
    skipSuccessfulRequests: true
});

const verifyCodeLimiter = createLimiter({
    ...config.rateLimit.verifyCode,
    message: '验证码请求过于频繁，请稍后再试'
});

const uploadLimiter = createLimiter({
    ...config.rateLimit.upload,
    message: '图片上传过于频繁，请稍后再试'
});

const quickNotesUploadLimiter = createLimiter({
    ...config.rateLimit.quickNotesUpload,
    message: '随心记文件上传过于频繁，请稍后再试'
});

const registerLimiter = createLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: '注册请求过于频繁，请稍后再试'
});

const vaultLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: '安全箱操作过于频繁，请稍后再试',
    skipSuccessfulRequests: true
});

const patManageLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: '访问令牌操作过于频繁，请稍后再试'
});

const mcpLimiter = createLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: 'MCP 工具调用过于频繁，请稍后再试'
});

module.exports = {
    loginLimiter,
    registerLimiter,
    vaultLimiter,
    patManageLimiter,
    mcpLimiter,
    verifyCodeLimiter,
    uploadLimiter,
    quickNotesUploadLimiter
};

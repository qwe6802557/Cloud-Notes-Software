const authService = require('../services/authService');
const captchaService = require('../services/captchaService');
const patService = require('../services/patService');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');

// 获取图形验证码
exports.getCaptcha = asyncHandler(async (req, res) => {
    const data = captchaService.generateCaptcha();
    res.status(200).json({
        code: 200,
        message: '获取验证码成功',
        data
    });
});

// 发送邮箱验证码
exports.sendVerificationCode = asyncHandler(async (req, res) => {
    const { email } = req.query;
    const result = await authService.sendVerificationCode(email);

    res.status(200).json({
        code: 200,
        message: '验证码已发送到邮箱',
        data: config.environment === 'development' ? { verifyCode: result } : {}
    });
});

// 用户注册（基础字段与一致性已由 Joi 中间件校验）
exports.register = asyncHandler(async (req, res) => {
    const result = await authService.register(req.body);

    res.status(200).json({
        code: 200,
        message: '注册成功',
        data: result
    });
});

// 用户登录（基础字段已由 Joi 中间件校验，此处执行图形验证码防重放校验）
exports.login = asyncHandler(async (req, res) => {
    const { account, password, captcha, captchaKey } = req.body;
    captchaService.verifyCaptcha(captchaKey, captcha);

    const result = await authService.login(account, password);

    res.status(200).json({
        code: 200,
        message: '登录成功',
        data: result
    });
});

// 获取当前用户信息 (增加手机号字段)
exports.getCurrentUser = asyncHandler(async (req, res) => {
    res.status(200).json({
        code: 200,
        message: '获取当前用户信息成功',
        data: {
            user: {
                id: req.user._id,
                username: req.user.username,
                phone: req.user.phone,
                email: req.user.email,
                avatar: req.user.avatar,
                role: req.user.role,
                createdAt: req.user.createdAt
            }
        }
    });
});

// 更新当前用户
exports.updateCurrentUser = asyncHandler(async (req, res) => {
    const result = await authService.updateCurrentUser(req.user._id, req.body);

    res.status(200).json({
        code: 200,
        message: '更新用户信息成功',
        data: result
    });
});

// 退出登录保持不变
exports.getVaultStatus = asyncHandler(async (req, res) => {
    const data = await authService.getVaultStatus(req.user._id);
    res.status(200).json({
        code: 200,
        message: '获取安全箱状态成功',
        data
    });
});

exports.setupVault = asyncHandler(async (req, res) => {
    const data = await authService.setupVault(req.user._id, req.body);
    res.status(200).json({
        code: 200,
        message: '设置安全箱成功',
        data
    });
});

exports.verifyVault = asyncHandler(async (req, res) => {
    const { pin } = req.body;
    const data = await authService.verifyVault(req.user._id, pin);
    res.status(200).json({
        code: 200,
        message: '安全箱验证通过',
        data
    });
});

exports.updateVault = asyncHandler(async (req, res) => {
    const data = await authService.updateVault(req.user._id, req.body);
    res.status(200).json({
        code: 200,
        message: '修改安全箱密码成功',
        data
    });
});

exports.logout = (req, res) => {
    res.status(200).json({
        code: 200,
        message: '退出登录成功',
        data: null
    });
};

// 获取当前用户的个人访问令牌列表（仅返回脱敏元信息）
exports.listPersonalTokens = asyncHandler(async (req, res) => {
    const tokens = await patService.listTokens(req.user._id);
    res.status(200).json({
        code: 200,
        message: '获取个人访问令牌列表成功',
        data: { tokens }
    });
});

// 签发个人访问令牌（仅本次返回明文密钥）
exports.createPersonalToken = asyncHandler(async (req, res) => {
    const result = await patService.createToken(req.user._id, req.body);
    res.status(201).json({
        code: 200,
        message: '个人访问令牌签发成功，请妥善保存明文密钥',
        data: result
    });
});

// 吊销指定个人访问令牌
exports.revokePersonalToken = asyncHandler(async (req, res) => {
    const tokenMeta = await patService.revokeToken(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: '个人访问令牌已吊销',
        data: { tokenMeta }
    });
});
const { verifyToken } = require('../utils/tokenUtils');
const User = require('../models/User');
const patService = require('../services/patService');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const extractClientIp = req => {
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || '';
};

const isPatRequest = req => req?.authContext?.type === 'pat';

// 验证用户是否已登录（JWT 支持 Header/Query；PAT 仅允许 Authorization Bearer Header 传输）
exports.protect = asyncHandler(async (req, res, next) => {
    let headerToken = '';
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        headerToken = (req.headers.authorization.split(' ')[1] || '').trim();
    }
    const queryToken = req.query && typeof req.query.token === 'string' ? req.query.token.trim() : '';

    if (!headerToken && queryToken && queryToken.startsWith(patService.PAT_PREFIX)) {
        return next(new AppError('个人访问令牌禁止通过 URL 参数传递，请使用 Authorization 请求头', 401));
    }

    const token = headerToken || queryToken;
    if (!token) {
        return next(new AppError('请先登录以获取访问权限', 401));
    }

    if (headerToken && headerToken.startsWith(patService.PAT_PREFIX)) {
        const { user, authContext } = await patService.authenticatePat(headerToken, extractClientIp(req));
        req.user = user;
        req.authContext = authContext;
        return next();
    }

    const decoded = await verifyToken(token);

    const currentUser = await User.findById(decoded.id);
    if (!currentUser) {
        return next(new AppError('此令牌的用户不再存在', 401));
    }
    if (currentUser.isActive === false) {
        return next(new AppError('账号已被停用，请联系管理员', 403));
    }

    req.user = currentUser;
    req.authContext = { type: 'jwt', scopes: null };
    next();
});

// 拦截 PAT 访问账号改密、安全箱、令牌管理与危险操作等高敏感接口
exports.requireJwtOnly = (req, res, next) => {
    if (isPatRequest(req)) {
        return next(new AppError('个人访问令牌无权执行此敏感操作，请使用账号登录态', 403));
    }
    next();
};

// 校验 PAT 是否具备所需全部权限作用域（JWT 默认全权放行）
exports.requireScope = (...requiredScopes) => (req, res, next) => {
    if (!isPatRequest(req)) {
        return next();
    }
    const granted = req.authContext?.scopes;
    const missing = requiredScopes.filter(scope => !(granted && granted.has(scope)));
    if (missing.length > 0) {
        return next(new AppError(`当前个人访问令牌缺少所需权限: ${missing.join(', ')}`, 403));
    }
    next();
};

exports.isPatRequest = isPatRequest;

// 限制角色权限
exports.restrictTo = (...roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return next(new AppError('您没有权限执行此操作', 403));
        }
        next();
    };
};

// 检查资源所有权
exports.checkOwnership = (model) => asyncHandler(async (req, res, next) => {
    const resourceId = req.params.id;
    const userId = req.user._id;

    const resource = await model.findById(resourceId);

    if (!resource) {
        return next(new AppError('未找到指定资源', 404));
    }

    // 检查资源是否属于当前用户
    if (resource.userId.toString() !== userId.toString()) {
        return next(new AppError('您没有权限访问此资源', 403));
    }

    req.resource = resource;
    next();
});
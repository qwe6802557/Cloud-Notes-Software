const { verifyToken } = require('../utils/tokenUtils');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

// 验证用户是否已登录（支持 Header Authorization 与 Query 参数 token）
exports.protect = asyncHandler(async (req, res, next) => {
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.query && req.query.token) {
        token = req.query.token;
    }

    if (!token) {
        return next(new AppError('请先登录以获取访问权限', 401));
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
    next();
});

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
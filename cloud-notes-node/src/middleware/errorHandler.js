const AppError = require('../utils/AppError');

// 开发环境错误响应
const sendErrorDev = (err, res) => {
    const errorResponse = {
        code: err.statusCode || 500,
        data: err.data || null,
        message: err.message,
        stack: err.stack
    };

    console.error('DETAILED_ERROR (Dev):\n', JSON.stringify(errorResponse, null, 2));
    res.status(errorResponse.code).json(errorResponse);
};

// 生产环境错误响应
const sendErrorProd = (err, res) => {
    if (err.isOperational) {
        res.status(err.statusCode).json({
            code: err.statusCode,
            data: err.data || null,
            message: err.message
        });
    } else {
        console.error('ERROR 💥', err);
        res.status(500).json({
            code: 500,
            data: null,
            message: '服务器内部错误'
        });
    }
};

// MongoDB错误处理
const handleCastErrorDB = err => {
    const message = `无效的${err.path}: ${err.value}`;
    return new AppError(message, 400);
};

const handleDuplicateFieldsDB = err => {
    if (err.keyValue && typeof err.keyValue === 'object') {
        const detail = Object.entries(err.keyValue)
            .map(([key, val]) => `${key}=${val}`)
            .join(', ');
        if (detail) {
            return new AppError(`字段值: ${detail} 已存在，请使用其他值`, 400);
        }
    }
    const match = typeof err.errmsg === 'string' ? err.errmsg.match(/(["'])(\\?.)*?\1/) : null;
    const message = match ? `字段值: ${match[0]} 已存在，请使用其他值` : '字段值已存在，请使用其他值';
    return new AppError(message, 400);
};

const handleValidationErrorDB = err => {
    const errors = err.errors && typeof err.errors === 'object'
        ? Object.values(err.errors).map(el => el.message)
        : [err.message || '数据校验失败'];
    const message = `无效输入数据。${errors.join('. ')}`;
    return new AppError(message, 400);
};

const handleJWTError = () => new AppError('无效的令牌，请重新登录', 401);
const handleJWTExpiredError = () => new AppError('令牌已过期，请重新登录', 401);

// 全局错误处理中间件
module.exports = (err, req, res, next) => {
    if (err.name === 'MulterError') {
        err.statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        err.isOperational = true;
        err.message = err.code === 'LIMIT_FILE_SIZE' ? '上传文件大小超出限制' : (err.message || '文件上传失败');
    }
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
        err.statusCode = 401;
        err.isOperational = true;
        err.message = '登录状态已失效，请重新登录';
    }
    err.statusCode = err.statusCode || 500;
    err.status = err.status || 'error';

    if (process.env.NODE_ENV === 'production') {
        // 显式保留 Error 原型链不可枚举字段，防止生产态 CastError/JWT 异常匹配失效
        let error = {
            ...err,
            name: err.name,
            message: err.message,
            code: err.code,
            statusCode: err.statusCode,
            isOperational: err.isOperational,
            data: err.data,
            path: err.path,
            value: err.value,
            errors: err.errors,
            keyValue: err.keyValue,
            errmsg: err.errmsg
        };

        if (error.name === 'CastError') error = handleCastErrorDB(error);
        if (error.code === 11000) error = handleDuplicateFieldsDB(error);
        if (error.name === 'ValidationError') error = handleValidationErrorDB(error);
        if (error.name === 'JsonWebTokenError') error = handleJWTError();
        if (error.name === 'TokenExpiredError') error = handleJWTExpiredError();

        sendErrorProd(error, res);
    } else {
        sendErrorDev(err, res);
    }
};

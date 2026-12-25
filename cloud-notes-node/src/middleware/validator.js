const Joi = require('joi');
const AppError = require('../utils/AppError');

// validate 验证高阶函数
const validate = (schema, dataSourceKey = 'body') => (req, res, next) => {
    let dataToValidate;

    if (dataSourceKey === 'body') {
        dataToValidate = req.body;
    } else if (dataSourceKey === 'query') {
        dataToValidate = req.query;
    } else if (dataSourceKey === 'params') {
        dataToValidate = req.params;
    } else {
        // 无效传参 则默认req.body 并抛出错误
        console.warn(`Invalid dataSourceKey: ${dataSourceKey} provided to validator. Defaulting to 'body'.`);
        dataToValidate = req.body;
    }

    // Joi 验证选项：
    // abortEarly: false - 收集所有错误，而不是在第一个错误时停止
    // allowUnknown: true - 允许对象包含 schema 中未定义的键 (对 query 和 params 特别有用)
    const validationOptions = {
        abortEarly: false,
        allowUnknown: true
    };

    const { error, value } = schema.validate(dataToValidate, validationOptions);

    if (error) {
        const errorMessages = error.details.map(detail => detail.message).join(', ');
        return next(new AppError(errorMessages, 400));
    }

    // Express 5 下 req.query 为只读 getter，仅将 trim/default 清洗结果写回 body/params
    if (dataSourceKey === 'body' || dataSourceKey === 'params') {
        req[dataSourceKey] = value;
    }

    next();
};

// 定义验证模式
const schemas = {
    // 用户注册验证
    userRegister: Joi.object({
        username: Joi.string().trim().pattern(/^[a-zA-Z0-9]{3,50}$/).required()
            .messages({
                'string.pattern.base': '用户名只能包含字母和数字',
                'string.min': '用户名至少需要3个字符',
                'string.max': '用户名最多50个字符',
                'any.required': '用户名不能为空',
                'string.empty': '用户名不能为空'
            }),
        email: Joi.string().email().required()
            .messages({
                'string.email': '请输入有效的邮箱地址',
                'any.required': '邮箱不能为空',
                'string.empty': '邮箱不能为空'
            }),
        phone: Joi.string().pattern(/^1[3-9]\d{9}$/).allow('', null)
            .messages({
                'string.pattern.base': '请输入有效的手机号'
            }),
        password: Joi.string().min(6).required()
            .messages({
                'string.min': '密码至少需要6个字符',
                'any.required': '密码不能为空',
                'string.empty': '密码不能为空'
            }),
        confirmPassword: Joi.string().valid(Joi.ref('password')).required()
            .messages({
                'any.only': '两次输入的密码不一致',
                'any.required': '请确认密码',
                'string.empty': '确认密码不能为空'
            }),
        verificationCode: Joi.string().length(6).required()
            .messages({
                'string.length': '验证码必须是6位数字',
                'any.required': '验证码不能为空',
                'string.empty': '验证码不能为空'
            })
    }),

    // 用户登录验证
    userLogin: Joi.object({
        account: Joi.string().trim().required()
            .messages({
                'any.required': '账号不能为空',
                'string.empty': '账号不能为空'
            }),
        password: Joi.string().min(6).required()
            .messages({
                'string.min': '密码至少需要6个字符',
                'any.required': '密码不能为空',
                'string.empty': '密码不能为空'
            }),
        captcha: Joi.string().trim().length(4).required()
            .messages({
                'string.length': '请输入4位验证码',
                'any.required': '请输入验证码',
                'string.empty': '请输入验证码'
            }),
        captchaKey: Joi.string().trim().required()
            .messages({
                'any.required': '验证码已失效，请刷新',
                'string.empty': '验证码已失效，请刷新'
            })
    }),
    userUpdate: Joi.object({
        username: Joi.string().trim().pattern(/^[a-zA-Z0-9]{3,50}$/)
            .messages({
                'string.pattern.base': '用户名只能包含字母和数字',
                'string.min': '用户名至少需要3个字符',
                'string.max': '用户名最多50个字符',
                'string.empty': '用户名不能为空'
            }),

        password: Joi.string().min(6).allow('', null)
            .messages({
                'string.min': '密码至少需要6个字符'
            }),
        avatar: Joi.string().max(5 * 1024 * 1024).allow('', null)
            .messages({
                'string.max': '头像文件过大'
            })
    }),
    // 笔记本创建验证
    notebookCreate: Joi.object({
        name: Joi.string().trim().max(100).required()
            .messages({
                'string.max': '笔记本名称最多100个字符',
                'any.required': '笔记本名称不能为空'
            }),
        description: Joi.string().trim().max(500).allow('', null)
            .messages({
                'string.max': '描述最多500个字符'
            }),
        isDefault: Joi.boolean(),
        isEncrypted: Joi.boolean().optional()
    }),
    notebookUpdate: Joi.object({
        name: Joi.string().trim().max(100).optional(),
        title: Joi.string().trim().max(100).optional(),
        description: Joi.string().trim().max(500).allow('', null).optional(),
        isDefault: Joi.boolean().optional(),
        isEncrypted: Joi.boolean().optional()
    }),

    // 笔记与目录创建验证
    noteCreate: Joi.object({
        title: Joi.string().trim().max(200).required()
            .messages({
                'string.max': '标题最多200个字符',
                'any.required': '标题不能为空'
            }),
        content: Joi.string().allow('').optional(),
        notebookId: Joi.string().required()
            .messages({
                'any.required': '必须指定笔记本'
            }),
        type: Joi.string().valid('note', 'folder').default('note'),
        parentId: Joi.string().allow(null, '').optional(),
        tags: Joi.array().items(Joi.string()),
        clientId: Joi.string().trim().max(128).allow(null, '').optional(),
        isEncrypted: Joi.boolean().optional(),
        encryptedData: Joi.string().allow(null, '').optional()
    }),

    // 节点移动验证
    noteMove: Joi.object({
        targetParentId: Joi.string().allow(null, '').required()
            .messages({
                'any.required': '目标父节点不能为空'
            }),
        notebookId: Joi.string().optional()
    }),

    // 发送验证码验证
    sendVerificationCode: Joi.object({
        email: Joi.string().email().required()
            .messages({
                'string.email': '请输入有效的邮箱地址',
                'any.required': '邮箱不能为空',
                'string.empty': '邮箱不能为空'
            })
    }),

    // 随心记文本/链接创建验证
    quickNoteText: Joi.object({
        content: Joi.string().required()
            .messages({
                'any.required': '发送内容不能为空',
                'string.empty': '发送内容不能为空'
            }),
        storageType: Joi.string().valid('temp', 'permanent').default('temp'),
        ttlMinutes: Joi.number().integer().min(1).max(10080).optional(),
        clientId: Joi.string().trim().max(128).allow(null, '').optional()
    }),

    // 个人访问令牌（PAT）签发验证
    patCreate: Joi.object({
        name: Joi.string().trim().min(1).max(64).required()
            .messages({
                'any.required': '令牌名称不能为空',
                'string.empty': '令牌名称不能为空',
                'string.max': '令牌名称最多64个字符'
            }),
        scopes: Joi.array()
            .items(Joi.string().valid('quicknotes:write', 'quicknotes:read', 'notes:read', 'notes:write', 'rag:search'))
            .min(1)
            .required()
            .messages({
                'array.min': '请至少选择一个访问权限范围',
                'any.required': '请至少选择一个访问权限范围'
            }),
        expiresInDays: Joi.number().integer().min(1).max(3650).allow(null, '').optional()
    })
};

module.exports = {
    validate,
    schemas
};

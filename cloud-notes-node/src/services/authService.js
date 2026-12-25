const crypto = require('crypto');
const { promisify } = require('util');
const User = require('../models/User');
const Notebook = require('../models/Notebook');
const Note = require('../models/Note');
const AppError = require('../utils/AppError');
const { generateToken } = require('../utils/tokenUtils');
const emailService = require('./emailService');

const scryptAsync = promisify(crypto.scrypt);

const formatUser = user => ({
    id: user._id,
    username: user.username,
    phone: user.phone,
    email: user.email,
    avatar: user.avatar,
    role: user.role,
    createdAt: user.createdAt
});

// 用户注册
exports.register = async (userData) => {
    const username = userData.username.trim();
    const existingUserByUsername = await User.findOne({ username });
    if (existingUserByUsername) {
        throw new AppError('该用户名已被使用', 400);
    }

    // 检查邮箱是否已存在
    const existingUserByEmail = await User.findOne({ email: userData.email });
    if (existingUserByEmail) {
        throw new AppError('该邮箱已注册', 400);
    }

    // 验证邮箱验证码
    await emailService.verifyCode(userData.email, userData.verificationCode);

    // 创建用户
    const createUserData = {
        username,
        email: userData.email,
        password: userData.password
    };
    if (userData.phone) {
        createUserData.phone = userData.phone;
    }

    const newUser = await User.create(createUserData);

    // 创建默认笔记本
    await Notebook.create({
        name: '默认笔记本',
        userId: newUser._id,
        isDefault: true
    });

    // 生成JWT
    const token = generateToken(newUser._id);

    return {
        token,
        user: formatUser(newUser)
    };
};

// 发送验证码
exports.sendVerificationCode = async (email) => {
    return await emailService.sendVerificationCode(email);
};

// 用户登录
exports.login = async (account, password) => {
    const normalizedAccount = account.trim();
    const user = await User.findOne(
        normalizedAccount.includes('@')
            ? { email: normalizedAccount.toLowerCase() }
            : { username: normalizedAccount }
    ).select('+password');
    if (!user) {
        throw new AppError('账号或密码不正确', 401);
    }
    if (user.isActive === false) {
        throw new AppError('账号已被停用，请联系管理员', 403);
    }

    const isPasswordCorrect = await user.comparePassword(password);
    if (!isPasswordCorrect) {
        throw new AppError('账号或密码不正确', 401);
    }

    // 生成JWT
    const token = generateToken(user._id);

    return {
        token,
        user: formatUser(user)
    };
};

exports.updateCurrentUser = async (userId, updateData) => {
    const user = await User.findById(userId).select('+password');
    if (!user) {
        throw new AppError('用户不存在', 404);
    }

    const { username, avatar, password } = updateData;

    if (username !== undefined) {
        const nextUsername = username.trim();
        if (nextUsername !== user.username) {
            const existingUserByUsername = await User.findOne({
                username: nextUsername,
                _id: { $ne: userId }
            });
            if (existingUserByUsername) {
                throw new AppError('该用户名已被使用', 400);
            }
        }

        user.username = nextUsername;
    }

    if (avatar !== undefined) {
        user.avatar = avatar || 'default-avatar.png';
    }

    if (password) {
        user.password = password;
    }

    await user.save();

    return {
        user: formatUser(user)
    };
};

const HEX_SALT_RE = /^[0-9a-f]{32,64}$/i;

const hashesEqualHex = (hexA, hexB) => {
    if (typeof hexA !== 'string' || typeof hexB !== 'string' || hexA.length !== hexB.length) {
        return false;
    }
    const bufA = Buffer.from(hexA, 'hex');
    const bufB = Buffer.from(hexB, 'hex');
    return bufA.length === bufB.length && bufA.length > 0 && crypto.timingSafeEqual(bufA, bufB);
};

// 获取安全箱状态
exports.getVaultStatus = async (userId) => {
    const user = await User.findById(userId);
    if (!user) throw new AppError('用户不存在', 404);
    return {
        enabled: Boolean(user.masterVault && user.masterVault.enabled),
        salt: user.masterVault && user.masterVault.salt ? user.masterVault.salt : null,
        wrappedKey: user.masterVault && user.masterVault.wrappedKey ? user.masterVault.wrappedKey : null,
        hint: (user.masterVault && user.masterVault.hint) || ''
    };
};

const deriveVaultVerifierHash = async (pin, salt) => {
    const derived = await scryptAsync(String(pin).trim(), salt, 32);
    return derived.toString('hex');
};

const applyVaultEnvelopeToUser = async (user, { pin, hint, salt: clientSalt, wrappedKey = null }) => {
    if (!pin || String(pin).trim().length < 4) {
        throw new AppError('安全密码至少4位', 400);
    }

    const normalizedClientSalt = typeof clientSalt === 'string' ? clientSalt.trim() : '';
    const salt = HEX_SALT_RE.test(normalizedClientSalt)
        ? normalizedClientSalt.toLowerCase()
        : crypto.randomBytes(16).toString('hex');
    const verifierHash = await deriveVaultVerifierHash(pin, salt);

    user.masterVault = {
        enabled: true,
        salt,
        verifierHash,
        wrappedKey: typeof wrappedKey === 'string' && wrappedKey.trim() ? wrappedKey.trim() : null,
        hint: hint ? String(hint).trim() : ''
    };
    await user.save();

    return {
        enabled: true,
        salt,
        wrappedKey: user.masterVault.wrappedKey,
        hint: user.masterVault.hint
    };
};

// 初始化设置安全箱
exports.setupVault = async (userId, payload) => {
    const user = await User.findById(userId);
    if (!user) throw new AppError('用户不存在', 404);
    return await applyVaultEnvelopeToUser(user, payload);
};

// 校验安全箱密码
exports.verifyVault = async (userId, pin) => {
    const user = await User.findById(userId);
    if (!user) throw new AppError('用户不存在', 404);
    if (!user.masterVault || !user.masterVault.enabled) {
        throw new AppError('未启用安全箱', 400);
    }

    const calculatedHash = await deriveVaultVerifierHash(pin, user.masterVault.salt);
    if (!hashesEqualHex(calculatedHash, user.masterVault.verifierHash)) {
        throw new AppError('安全密码错误', 400);
    }

    return {
        verified: true,
        salt: user.masterVault.salt,
        wrappedKey: user.masterVault.wrappedKey || null
    };
};

// 更新安全箱密码（单次查库校验并要求存量密文必须携带 wrappedKey，避免更换盐值锁死历史笔记）
exports.updateVault = async (userId, { loginPassword, oldPin, newPin, hint, salt: clientNewSalt, wrappedKey }) => {
    const user = await User.findById(userId).select('+password');
    if (!user) throw new AppError('用户不存在', 404);

    if (!loginPassword) throw new AppError('请输入当前登录密码以确认身份', 400);
    const isLoginMatch = await user.comparePassword(loginPassword);
    if (!isLoginMatch) throw new AppError('当前登录密码不正确', 400);

    if (!user.masterVault || !user.masterVault.enabled) {
        throw new AppError('未启用安全箱', 400);
    }
    const oldPinHash = await deriveVaultVerifierHash(oldPin, user.masterVault.salt);
    if (!hashesEqualHex(oldPinHash, user.masterVault.verifierHash)) {
        throw new AppError('安全密码错误', 400);
    }

    const hasWrappedKey = typeof wrappedKey === 'string' && wrappedKey.trim().length > 0;
    const hasEncryptedNotes = await Note.exists({
        userId,
        isEncrypted: true,
        encryptedData: { $nin: [null, ''] }
    });
    if (hasEncryptedNotes && !hasWrappedKey) {
        throw new AppError('缺少主密钥重包装载荷，已拦截改密以保护存量加密笔记', 400);
    }

    return await applyVaultEnvelopeToUser(user, {
        pin: newPin,
        hint,
        salt: clientNewSalt,
        wrappedKey: hasWrappedKey ? wrappedKey.trim() : user.masterVault?.wrappedKey || null
    });
};

const crypto = require('crypto');
const mongoose = require('mongoose');
const PersonalAccessToken = require('../models/PersonalAccessToken');
const User = require('../models/User');
const AppError = require('../utils/AppError');

const PAT_PREFIX = PersonalAccessToken.PAT_PREFIX || 'cn_pat_';
const ALLOWED_SCOPES_SET = new Set(PersonalAccessToken.ALLOWED_PAT_SCOPES || [
    'quicknotes:write',
    'quicknotes:read',
    'notes:read',
    'notes:write',
    'rag:search'
]);
const MAX_ACTIVE_TOKENS_PER_USER = 10;
const LAST_USED_THROTTLE_MS = 60 * 1000;

const hashPatToken = rawToken => crypto.createHash('sha256').update(String(rawToken || ''), 'utf8').digest('hex');

const buildTokenPrefix = rawToken => {
    const clean = String(rawToken || '');
    if (clean.length <= 16) return `${clean.slice(0, 10)}***`;
    return `${clean.slice(0, 13)}...${clean.slice(-4)}`;
};

const formatPatDto = doc => {
    const nowMs = Date.now();
    const expiresAt = doc.expiresAt ? new Date(doc.expiresAt) : null;
    const isExpired = Boolean(expiresAt && expiresAt.getTime() <= nowMs);
    const isRevoked = Boolean(doc.revokedAt || doc.isActive === false);
    return {
        id: String(doc._id),
        name: doc.name,
        tokenPrefix: doc.tokenPrefix,
        scopes: Array.isArray(doc.scopes) ? doc.scopes : [],
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        lastUsedAt: doc.lastUsedAt ? new Date(doc.lastUsedAt).toISOString() : null,
        lastUsedIp: doc.lastUsedIp || '',
        createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
        isActive: !isRevoked && !isExpired,
        isExpired,
        isRevoked,
        revokedAt: doc.revokedAt ? new Date(doc.revokedAt).toISOString() : null
    };
};

const normalizeScopes = rawScopes => {
    if (!Array.isArray(rawScopes) || rawScopes.length === 0) {
        throw new AppError('请至少选择一个访问权限范围', 400);
    }
    const deduped = [];
    const seen = new Set();
    for (const item of rawScopes) {
        const scope = typeof item === 'string' ? item.trim() : '';
        if (!ALLOWED_SCOPES_SET.has(scope)) {
            throw new AppError(`不支持的令牌权限范围: ${scope || '(空)'}`, 400);
        }
        if (!seen.has(scope)) {
            seen.add(scope);
            deduped.push(scope);
        }
    }
    return deduped;
};

const resolveExpiresAt = expiresInDays => {
    if (expiresInDays === null || expiresInDays === undefined || expiresInDays === '') {
        return null;
    }
    const days = Number(expiresInDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
        throw new AppError('有效期天数须为 1 至 3650 之间的整数，或留空表示永不过期', 400);
    }
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
};

// 签发个人访问令牌：仅本次返回明文，数据库只保留 SHA-256 哈希
const createToken = async (userId, { name, scopes, expiresInDays = null } = {}) => {
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName) {
        throw new AppError('令牌名称不能为空', 400);
    }
    if (trimmedName.length > 64) {
        throw new AppError('令牌名称最多64个字符', 400);
    }

    const normalizedScopes = normalizeScopes(scopes);
    const expiresAt = resolveExpiresAt(expiresInDays);

    const activeCount = await PersonalAccessToken.countDocuments({
        userId,
        isActive: true,
        revokedAt: null
    });
    if (activeCount >= MAX_ACTIVE_TOKENS_PER_USER) {
        throw new AppError(`每位用户最多同时保留 ${MAX_ACTIVE_TOKENS_PER_USER} 个有效访问令牌，请先吊销闲置令牌`, 400);
    }

    const rawToken = `${PAT_PREFIX}${crypto.randomBytes(24).toString('hex')}`;
    const doc = await PersonalAccessToken.create({
        userId,
        name: trimmedName,
        tokenHash: hashPatToken(rawToken),
        tokenPrefix: buildTokenPrefix(rawToken),
        scopes: normalizedScopes,
        expiresAt,
        isActive: true,
        revokedAt: null
    });

    return {
        token: rawToken,
        tokenMeta: formatPatDto(doc)
    };
};

const listTokens = async userId => {
    const docs = await PersonalAccessToken.find({
        userId,
        revokedAt: null,
        isActive: true
    }).sort({ createdAt: -1 });
    return docs.map(formatPatDto);
};

const revokeToken = async (userId, tokenId) => {
    if (!mongoose.Types.ObjectId.isValid(tokenId)) {
        throw new AppError('无效的访问令牌 ID', 400);
    }

    const updated = await PersonalAccessToken.findOneAndUpdate(
        { _id: tokenId, userId, revokedAt: null },
        { $set: { isActive: false, revokedAt: new Date() } },
        { new: true }
    );
    if (!updated) {
        throw new AppError('访问令牌不存在或已吊销', 404);
    }
    return formatPatDto(updated);
};

// 校验 PAT 明文并返回用户实体与作用域上下文，同时按 60 秒节流刷新最近使用记录
const authenticatePat = async (rawToken, clientIp = '') => {
    const cleanToken = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!cleanToken.startsWith(PAT_PREFIX) || cleanToken.length < PAT_PREFIX.length + 16) {
        throw new AppError('无效的个人访问令牌', 401);
    }

    const tokenHash = hashPatToken(cleanToken);
    const patDoc = await PersonalAccessToken.findOne({ tokenHash });
    if (!patDoc) {
        throw new AppError('个人访问令牌无效或不存在', 401);
    }
    if (patDoc.revokedAt || patDoc.isActive === false) {
        throw new AppError('个人访问令牌已被吊销', 401);
    }
    if (patDoc.expiresAt && new Date(patDoc.expiresAt).getTime() <= Date.now()) {
        throw new AppError('个人访问令牌已过期，请重新签发', 401);
    }

    const currentUser = await User.findById(patDoc.userId);
    if (!currentUser) {
        throw new AppError('此令牌关联的用户不存在', 401);
    }
    if (currentUser.isActive === false) {
        throw new AppError('账号已被停用，请联系管理员', 403);
    }

    const nowMs = Date.now();
    const lastUsedMs = patDoc.lastUsedAt ? new Date(patDoc.lastUsedAt).getTime() : 0;
    if (nowMs - lastUsedMs >= LAST_USED_THROTTLE_MS) {
        PersonalAccessToken.updateOne(
            { _id: patDoc._id },
            { $set: { lastUsedAt: new Date(nowMs), lastUsedIp: String(clientIp || '').slice(0, 64) } }
        ).catch(() => {});
    }

    return {
        user: currentUser,
        authContext: {
            type: 'pat',
            tokenId: String(patDoc._id),
            tokenPrefix: patDoc.tokenPrefix,
            scopes: new Set(Array.isArray(patDoc.scopes) ? patDoc.scopes : [])
        }
    };
};

module.exports = {
    PAT_PREFIX,
    MAX_ACTIVE_TOKENS_PER_USER,
    hashPatToken,
    buildTokenPrefix,
    formatPatDto,
    createToken,
    listTokens,
    revokeToken,
    authenticatePat
};

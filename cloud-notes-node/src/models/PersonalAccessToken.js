const mongoose = require('mongoose');

const PAT_PREFIX = 'cn_pat_';
const ALLOWED_PAT_SCOPES = [
    'quicknotes:write',
    'quicknotes:read',
    'notes:read',
    'notes:write',
    'rag:search'
];

// 个人访问令牌模型：仅持久化 SHA-256 哈希，不存储明文密钥
const personalAccessTokenSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: [true, '个人访问令牌必须关联用户'],
        index: true
    },
    name: {
        type: String,
        required: [true, '令牌名称不能为空'],
        trim: true,
        maxlength: [64, '令牌名称最多64个字符']
    },
    tokenHash: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    tokenPrefix: {
        type: String,
        required: true,
        trim: true,
        maxlength: 32
    },
    scopes: [{
        type: String,
        enum: ALLOWED_PAT_SCOPES
    }],
    expiresAt: {
        type: Date,
        default: null
    },
    lastUsedAt: {
        type: Date,
        default: null
    },
    lastUsedIp: {
        type: String,
        default: ''
    },
    isActive: {
        type: Boolean,
        default: true
    },
    revokedAt: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
});

personalAccessTokenSchema.index({ userId: 1, createdAt: -1 });
personalAccessTokenSchema.index({ userId: 1, isActive: 1, revokedAt: 1 });

const PersonalAccessToken = mongoose.model('PersonalAccessToken', personalAccessTokenSchema);
PersonalAccessToken.PAT_PREFIX = PAT_PREFIX;
PersonalAccessToken.ALLOWED_PAT_SCOPES = ALLOWED_PAT_SCOPES;

module.exports = PersonalAccessToken;

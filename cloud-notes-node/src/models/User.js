const mongoose = require('mongoose');
const crypto = require('crypto');

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: [true, '用户名不能为空'],
        unique: true,
        trim: true,
        minlength: [3, '用户名至少3个字符'],
        maxlength: [50, '用户名最多50个字符']
    },
    email: {
        type: String,
        // 邮箱可选
        unique: true,
        sparse: true, // 允许为空的情况下保持唯一性
        lowercase: true,
        trim: true,
        match: [/^\S+@\S+\.\S+$/, '请输入有效的邮箱地址']
    },
    phone: {
        type: String,
        unique: true,
        sparse: true,
        trim: true,
        match: [/^1[3-9]\d{9}$/, '请输入有效的手机号']
    },
    password: {
        type: String,
        required: [true, '密码不能为空'],
        minlength: [6, '密码至少6个字符'],
        select: false
    },
    avatar: {
        type: String,
        default: 'default-avatar.png'
    },
    role: {
        type: String,
        enum: ['user', 'admin'],
        default: 'user'
    },
    isActive: {
        type: Boolean,
        default: true
    },
    masterVault: {
        enabled: {
            type: Boolean,
            default: false
        },
        salt: {
            type: String,
            default: null
        },
        verifierHash: {
            type: String,
            default: null
        },
        wrappedKey: {
            type: String,
            default: null
        },
        hint: {
            type: String,
            trim: true,
            default: ''
        }
    },
    aiConfig: {
        enabled: {
            type: Boolean,
            default: false
        },
        baseUrl: {
            type: String,
            default: '',
            trim: true
        },
        apiKey: {
            type: String,
            default: '',
            trim: true
        },
        model: {
            type: String,
            default: '',
            trim: true
        },
        systemModel: {
            type: String,
            default: '',
            trim: true
        },
        aichatApiKey: {
            type: String,
            default: '',
            trim: true
        }
    },
    blogIntegration: {
        repoOwner: {
            type: String,
            default: '',
            trim: true
        },
        repoName: {
            type: String,
            default: '',
            trim: true
        },
        branch: {
            type: String,
            default: 'master',
            trim: true
        },
        contentDir: {
            type: String,
            default: 'src/content/blog',
            trim: true
        },
        siteUrl: {
            type: String,
            default: 'https://blog.yanggenbwebsite.site',
            trim: true
        },
        githubToken: {
            type: String,
            default: '',
            select: false
        },
        tokenPrefix: {
            type: String,
            default: ''
        }
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 虚拟属性: 获取用户的所有笔记本
userSchema.virtual('notebooks', {
    ref: 'Notebook',
    localField: '_id',
    foreignField: 'userId'
});

// 保存前加密密码
userSchema.pre('save', async function(next) {
    // 只有密码被修改时才重新加密
    if (!this.isModified('password')) return next();

    try {
        // 使用scrypt替代bcrypt
        const salt = crypto.randomBytes(16).toString('hex');
        this.password = await new Promise((resolve, reject) => {
            crypto.scrypt(this.password, salt, 64, (err, derivedKey) => {
                if (err) reject(err);
                resolve(salt + ':' + derivedKey.toString('hex'));
            });
        });
        next();
    } catch (error) {
        next(error);
    }
});

// 使用常量时间比较密码哈希，防时序侧信道攻击
userSchema.methods.comparePassword = async function(candidatePassword) {
    try {
        if (typeof this.password !== 'string' || !this.password.includes(':') || typeof candidatePassword !== 'string') {
            return false;
        }
        const [salt, key] = this.password.split(':');
        if (!salt || !key || key.length % 2 !== 0) {
            return false;
        }
        const expectedBuf = Buffer.from(key, 'hex');
        const derivedKey = await new Promise((resolve, reject) => {
            crypto.scrypt(candidatePassword, salt, 64, (err, derived) => {
                if (err) reject(err);
                else resolve(derived);
            });
        });
        return expectedBuf.length === derivedKey.length && crypto.timingSafeEqual(expectedBuf, derivedKey);
    } catch {
        return false;
    }
};

// 更新时间
userSchema.pre('findOneAndUpdate', function(next) {
    this.set({ updatedAt: Date.now() });
    next();
});

const User = mongoose.model('User', userSchema);

module.exports = User;
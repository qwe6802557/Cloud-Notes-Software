const svgCaptcha = require('svg-captcha');
const crypto = require('crypto');
const config = require('../config');
const AppError = require('../utils/AppError');

const CAPTCHA_TTL_MS = 2 * 60 * 1000;
const MAX_USED_NONCES = 5000;

// 仅记录短期已消费 nonce 用于防重放，校验主体保持无状态 HMAC 签名以兼容多实例部署
const consumedNonces = new Map();

const pruneConsumedNonces = now => {
    for (const [nonce, expiresAt] of consumedNonces.entries()) {
        if (expiresAt <= now) {
            consumedNonces.delete(nonce);
        }
    }
    while (consumedNonces.size > MAX_USED_NONCES) {
        const oldestNonce = consumedNonces.keys().next().value;
        consumedNonces.delete(oldestNonce);
    }
};

const signPayload = payloadB64 => {
    return crypto
        .createHmac('sha256', config.sessionKey)
        .update(payloadB64)
        .digest('base64url');
};

const computeCodeDigest = (nonce, codeLower) => {
    return crypto
        .createHmac('sha256', config.sessionKey)
        .update(`${nonce}:${codeLower}`)
        .digest('hex');
};

const timingSafeEqualString = (a, b) => {
    const bufA = Buffer.from(String(a), 'utf8');
    const bufB = Buffer.from(String(b), 'utf8');
    return bufA.length === bufB.length && bufA.length > 0 && crypto.timingSafeEqual(bufA, bufB);
};

exports.generateCaptcha = () => {
    const captcha = svgCaptcha.create({
        size: 4,
        ignoreChars: '0o1ilI',
        noise: 2,
        color: true,
        background: '#f8fafc',
        width: 120,
        height: 40,
        fontSize: 38
    });

    const nonce = crypto.randomUUID();
    const expiresAt = Date.now() + CAPTCHA_TTL_MS;
    const digest = computeCodeDigest(nonce, captcha.text.toLowerCase());
    const payloadB64 = Buffer.from(JSON.stringify({ n: nonce, e: expiresAt, h: digest }), 'utf8').toString('base64url');
    const signature = signPayload(payloadB64);

    const base64 = Buffer.from(captcha.data, 'utf-8').toString('base64');
    const dataUri = `data:image/svg+xml;base64,${base64}`;

    return {
        captchaKey: `${payloadB64}.${signature}`,
        svg: captcha.data,
        dataUri
    };
};

exports.verifyCaptcha = (captchaKey, inputCode) => {
    if (!captchaKey || typeof captchaKey !== 'string' || !captchaKey.includes('.')) {
        throw new AppError('验证码已失效，请点击刷新', 400);
    }

    const parts = captchaKey.split('.');
    if (parts.length !== 2) {
        throw new AppError('验证码已失效，请点击刷新', 400);
    }

    const [payloadB64, signature] = parts;
    const expectedSig = signPayload(payloadB64);
    if (!timingSafeEqualString(signature, expectedSig)) {
        throw new AppError('验证码签名无效，请点击刷新', 400);
    }

    let payload;
    try {
        payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
        throw new AppError('验证码已失效，请点击刷新', 400);
    }

    const now = Date.now();
    pruneConsumedNonces(now);

    if (!payload?.n || !payload?.e || !payload?.h) {
        throw new AppError('验证码已失效，请点击刷新', 400);
    }

    if (consumedNonces.has(payload.n)) {
        throw new AppError('验证码已使用或已失效，请点击刷新', 400);
    }
    consumedNonces.set(payload.n, payload.e);

    if (payload.e <= now) {
        throw new AppError('验证码已过期，请点击刷新', 400);
    }

    const normalizedCode = typeof inputCode === 'string' ? inputCode.trim().toLowerCase() : '';
    const candidateDigest = computeCodeDigest(payload.n, normalizedCode);
    if (!normalizedCode || !timingSafeEqualString(candidateDigest, payload.h)) {
        throw new AppError('验证码不正确，请重新输入', 400);
    }

    return true;
};

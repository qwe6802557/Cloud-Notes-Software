const dns = require('dns');
const net = require('net');
const AppError = require('./AppError');

const BLOCKED_HOSTNAMES = new Set([
    'localhost',
    'localhost.localdomain',
    'metadata.google.internal',
    'metadata',
    'ip6-localhost',
    'ip6-loopback'
]);

const isPrivateIpv4 = ip => {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
        return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
};

const isPrivateOrReservedIp = rawIp => {
    if (!rawIp || typeof rawIp !== 'string') return true;
    const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
    const version = net.isIP(ip);
    if (version === 4) {
        return isPrivateIpv4(ip);
    }
    if (version === 6) {
        if (ip === '::' || ip === '::1') return true;
        if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb') || ip.startsWith('ff')) {
            return true;
        }
        if (ip.startsWith('::ffff:')) {
            const mapped = ip.slice('::ffff:'.length);
            if (net.isIP(mapped) === 4) {
                return isPrivateIpv4(mapped);
            }
            return true;
        }
        return false;
    }
    return false;
};

const isLoopbackAllowed = options => {
    if (typeof options?.allowLoopback === 'boolean') {
        return options.allowLoopback;
    }
    return process.env.NODE_ENV !== 'production' && process.env.ALLOW_LOCAL_AI_BASE_URL === 'true';
};

/**
 * 同步校验用户自定义外部 Base URL 语法与内网主机黑名单，阻断 SSRF 落库与调用
 */
const validateExternalBaseUrlSyntax = (rawUrl, options = {}) => {
    const clean = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : '';
    if (!clean) {
        throw new AppError('Base URL 不能为空', 400);
    }

    let parsed;
    try {
        parsed = new URL(clean);
    } catch {
        throw new AppError('Base URL 格式无效，请填写合法的 HTTP/HTTPS 地址', 400);
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new AppError('Base URL 仅支持 HTTP/HTTPS 协议', 400);
    }

    if (parsed.username || parsed.password) {
        throw new AppError('Base URL 不允许内嵌认证凭据', 400);
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!hostname) {
        throw new AppError('Base URL 缺少有效主机名', 400);
    }

    const allowLoopback = isLoopbackAllowed(options);
    if (!allowLoopback) {
        if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
            throw new AppError('安全策略禁止访问本机或内网地址', 400);
        }
        if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
            throw new AppError('安全策略禁止访问本机、保留或私网 IP 地址', 400);
        }
    }

    return clean;
};

/**
 * 发起出站请求前执行 DNS 解析校验，防止域名解析指向回环或内网元数据 IP
 */
const assertSafeOutboundUrl = async (rawUrl, options = {}) => {
    const clean = validateExternalBaseUrlSyntax(rawUrl, options);
    if (isLoopbackAllowed(options)) {
        return clean;
    }

    const parsed = new URL(clean);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (net.isIP(hostname)) {
        return clean;
    }

    const lookupFn = options.lookup || dns.promises.lookup;
    let records;
    try {
        records = await lookupFn(hostname, { all: true });
    } catch {
        throw new AppError('无法解析目标端点域名，请检查 Base URL', 400);
    }

    if (!Array.isArray(records) || records.length === 0) {
        throw new AppError('目标端点未解析到有效 IP 地址', 400);
    }

    for (const record of records) {
        if (isPrivateOrReservedIp(record.address)) {
            throw new AppError('安全策略禁止访问解析至内网或保留段的外部地址', 400);
        }
    }

    return clean;
};

module.exports = {
    isPrivateOrReservedIp,
    validateExternalBaseUrlSyntax,
    assertSafeOutboundUrl
};

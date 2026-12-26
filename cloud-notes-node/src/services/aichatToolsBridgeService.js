const config = require('../config');
const Note = require('../models/Note');
const User = require('../models/User');
const AppError = require('../utils/AppError');

const SAFE_AUDIO_FILENAME_RE = /^tts_gw_[a-f0-9]{16}\.mp3$/;
const SAFE_PPT_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

/**
 * 解析调用 AI-Chat 重型工具网关的根地址与鉴权令牌
 * 优先复用同机配置的 AICHAT_GATEWAY_URL 与系统网关密钥，并支持用户个人 sk-erj-* 密钥覆盖
 */
async function resolveAiChatGatewayConnection(user) {
    const gatewayUrl = (config.ai.aichatGatewayUrl || '').replace(/\/+$/, '');
    if (!gatewayUrl) {
        throw new AppError('服务端尚未配置 AICHAT_GATEWAY_URL，无法唤起 AI-Chat 重型工具', 503);
    }

    let apiKey = (config.ai.aichatGatewayApiKey || '').trim();
    if (user?._id) {
        const doc = await User.findById(user._id).select('+aiConfig').lean();
        const userCustomKey = (doc?.aiConfig?.aichatApiKey || '').trim();
        if (userCustomKey && userCustomKey.startsWith('sk-erj-')) {
            apiKey = userCustomKey;
        }
    }

    if (!apiKey) {
        throw new AppError('AI-Chat 网关访问密钥未配置，请联系管理员或在设置中填写个人 sk-erj-* 密钥', 503);
    }

    const apiOrigin = gatewayUrl.replace(/\/v1$/i, '');
    return { gatewayUrl, apiOrigin, apiKey };
}

/**
 * 校验若携带 noteId 且该笔记位于加密安全箱中，未显式确认时拒绝外传至 AI-Chat
 */
async function assertNoteTransferAllowed(userId, noteId, allowDecryptedExport = false) {
    if (!noteId || allowDecryptedExport) return;
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false })
        .select('isEncrypted')
        .lean();
    if (note?.isEncrypted) {
        throw new AppError('当前笔记位于零知识加密安全箱中，需显式确认后才可发送明文至 AI 工具引擎', 403);
    }
}

async function requestAiChatGatewayJson({ url, method = 'POST', apiKey, body, timeoutMs = 45000 }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method,
            headers: {
                Authorization: `Bearer ${apiKey}`,
                ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
            },
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
            signal: controller.signal
        });

        const text = await response.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            json = null;
        }

        if (!response.ok) {
            const msg = json?.error?.message || json?.message || `AI-Chat 网关响应异常 (HTTP ${response.status})`;
            const mappedStatus = response.status === 401 || response.status === 403 ? 400 : response.status;
            throw new AppError(msg, mappedStatus);
        }

        // 兼容 NestJS 全局响应包装 { code: 0, data } 与原生直返对象
        if (json && typeof json === 'object' && 'code' in json && 'data' in json) {
            if (json.code !== 0 && json.code !== 200) {
                throw new AppError(json.message || 'AI-Chat 工具执行失败', 400);
            }
            return json.data;
        }
        return json;
    } catch (err) {
        if (err instanceof AppError) throw err;
        if (err?.name === 'AbortError') {
            throw new AppError('AI-Chat 重型工具响应超时，请稍后重试', 504);
        }
        throw new AppError(`无法连接 AI-Chat 工具引擎：${err?.message || '网络异常'}`, 502);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 将上游签名路径包装为云笔记同源代理路径，避免浏览器 iframe 预览/下载跨域或混合内容受限
 */
function enrichPptJobUrls(job) {
    if (!job || !job.result) return job;
    const r = job.result;
    const extractQuery = rawUrl => {
        const qIdx = String(rawUrl || '').indexOf('?');
        return qIdx >= 0 ? String(rawUrl).slice(qIdx) : '';
    };
    const previewQs = extractQuery(r.previewPath || r.previewUrl);
    const downloadQs = extractQuery(r.downloadPath || r.downloadUrl);
    const id = encodeURIComponent(r.presentationId || '');

    return {
        ...job,
        result: {
            ...r,
            localPreviewUrl: id && previewQs ? `/api/ai/tools/ppt-asset/${id}/preview${previewQs}` : r.previewUrl,
            localDownloadUrl: id && downloadQs ? `/api/ai/tools/ppt-asset/${id}/download${downloadQs}` : r.downloadUrl
        }
    };
}

exports.submitNoteToPpt = async (user, payload = {}) => {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const markdown = typeof payload.content === 'string'
        ? payload.content
        : (typeof payload.markdown === 'string' ? payload.markdown : '');

    if (!title || markdown.trim().length < 10) {
        throw new AppError('请确保笔记包含有效标题与不少于 10 字的正文内容', 400);
    }
    await assertNoteTransferAllowed(user._id, payload.noteId, Boolean(payload.allowDecryptedExport));

    const { gatewayUrl, apiKey } = await resolveAiChatGatewayConnection(user);
    const job = await requestAiChatGatewayJson({
        url: `${gatewayUrl}/tools/presentations/from-markdown`,
        method: 'POST',
        apiKey,
        body: {
            title,
            markdown,
            ...(payload.theme ? { theme: payload.theme } : {}),
            ...(payload.visualMode ? { visualMode: payload.visualMode } : {}),
            ...(payload.slideCount ? { slideCount: Number(payload.slideCount) } : {}),
            author: user.username || '囧人云笔记'
        },
        timeoutMs: 15000
    });
    return enrichPptJobUrls(job);
};

exports.getNotePptJobStatus = async (user, jobId) => {
    const cleanId = String(jobId || '').trim();
    if (!/^gwppt_[a-f0-9]{16}$/.test(cleanId)) {
        throw new AppError('PPT 任务 ID 格式不正确', 400);
    }
    const { gatewayUrl, apiKey } = await resolveAiChatGatewayConnection(user);
    const job = await requestAiChatGatewayJson({
        url: `${gatewayUrl}/tools/presentations/${encodeURIComponent(cleanId)}`,
        method: 'GET',
        apiKey,
        timeoutMs: 12000
    });
    return enrichPptJobUrls(job);
};

exports.factCheckNote = async (user, payload = {}) => {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const markdown = typeof payload.content === 'string'
        ? payload.content
        : (typeof payload.markdown === 'string' ? payload.markdown : '');

    if (!title || markdown.trim().length < 10) {
        throw new AppError('请确保笔记包含有效标题与正文后再执行联网核查', 400);
    }
    await assertNoteTransferAllowed(user._id, payload.noteId, Boolean(payload.allowDecryptedExport));

    const { gatewayUrl, apiKey } = await resolveAiChatGatewayConnection(user);
    return await requestAiChatGatewayJson({
        url: `${gatewayUrl}/tools/fact-check`,
        method: 'POST',
        apiKey,
        body: {
            title,
            markdown,
            ...(payload.focusPrompt ? { focusPrompt: String(payload.focusPrompt).trim().slice(0, 500) } : {}),
            ...(payload.maxSources ? { maxSources: Number(payload.maxSources) } : {})
        },
        timeoutMs: 65000
    });
};

exports.generateNotePodcast = async (user, payload = {}) => {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const input = typeof payload.content === 'string'
        ? payload.content
        : (typeof payload.input === 'string' ? payload.input : '');

    if (input.trim().length < 2) {
        throw new AppError('当前笔记正文为空，无法生成语音播客', 400);
    }
    await assertNoteTransferAllowed(user._id, payload.noteId, Boolean(payload.allowDecryptedExport));

    const { gatewayUrl, apiKey } = await resolveAiChatGatewayConnection(user);
    const speech = await requestAiChatGatewayJson({
        url: `${gatewayUrl}/audio/speech`,
        method: 'POST',
        apiKey,
        body: {
            title,
            input,
            ...(payload.voice ? { voice: String(payload.voice).trim() } : {}),
            ...(payload.speed ? { speed: Number(payload.speed) } : {}),
            ...(payload.mode ? { mode: payload.mode } : {})
        },
        timeoutMs: 90000
    });

    const filename = String(speech?.filename || '');
    return {
        ...speech,
        localAudioUrl: SAFE_AUDIO_FILENAME_RE.test(filename)
            ? `/api/ai/tools/podcast/audio/${encodeURIComponent(filename)}`
            : speech?.audioUrl
    };
};

/**
 * 同源安全透传 AI-Chat 生成的播客 MP3 音频流（支持 Range 拖动进度条）
 */
exports.proxyPodcastAudio = async (filename, req, res) => {
    const cleanName = String(filename || '').trim();
    if (!SAFE_AUDIO_FILENAME_RE.test(cleanName)) {
        throw new AppError('非法的音频文件标识', 400);
    }
    const { apiOrigin } = await resolveAiChatGatewayConnection(null);
    const upstreamHeaders = {};
    if (req.headers.range) {
        upstreamHeaders.Range = req.headers.range;
    }

    const upstream = await fetch(`${apiOrigin}/voice/media/${encodeURIComponent(cleanName)}`, {
        method: 'GET',
        headers: upstreamHeaders
    });

    if (!upstream.ok && upstream.status !== 206) {
        throw new AppError('语音播客音频不存在或已过期', upstream.status === 404 ? 404 : 502);
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.end(buffer);
};

/**
 * 同源安全透传带 HMAC 签名的 PPT 预览 HTML 或可编辑 .pptx 下载文件
 */
exports.proxySignedPptAsset = async ({ id, kind, expires, signature }, res) => {
    const cleanId = String(id || '').trim();
    if (!SAFE_PPT_ID_RE.test(cleanId)) {
        throw new AppError('非法的演示文稿 ID', 400);
    }
    if (!expires || !signature) {
        throw new AppError('缺少有效的访问签名参数', 403);
    }
    const targetKind = kind === 'download' ? 'download' : 'preview';
    const { apiOrigin } = await resolveAiChatGatewayConnection(null);
    const qs = new URLSearchParams({
        expires: String(expires),
        signature: String(signature)
    }).toString();

    const upstream = await fetch(
        `${apiOrigin}/files/generated/${encodeURIComponent(cleanId)}/${targetKind}?${qs}`,
        { method: 'GET' }
    );

    if (!upstream.ok) {
        throw new AppError(
            upstream.status === 403 ? '演示文稿签名已失效或无权访问' : '演示文稿文件不存在',
            upstream.status === 403 ? 403 : 404
        );
    }

    res.status(200);
    res.setHeader(
        'Content-Type',
        upstream.headers.get('content-type') ||
            (targetKind === 'download'
                ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                : 'text/html; charset=utf-8')
    );
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) {
        res.setHeader('Content-Disposition', disposition);
    }
    if (targetKind === 'preview') {
        res.setHeader(
            'Content-Security-Policy',
            "default-src 'self' data: blob: https:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; font-src 'self' data: https:; frame-ancestors 'self';"
        );
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.end(buffer);
};

exports._internals = {
    SAFE_AUDIO_FILENAME_RE,
    SAFE_PPT_ID_RE,
    enrichPptJobUrls
};

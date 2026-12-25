const { assertSafeOutboundUrl } = require('../utils/urlSafety');

const HEARTBEAT_INTERVAL_MS = 10000;

const writeSseChunk = (res, chunk) => {
    if (res.writableEnded) return;
    res.write(chunk);
    if (typeof res.flush === 'function') {
        res.flush();
    }
};

const initSseHeaders = res => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
    }
};

const extractDeltaContent = payloadStr => {
    try {
        const parsed = JSON.parse(payloadStr);
        return parsed.choices?.[0]?.delta?.content || '';
    } catch {
        return '';
    }
};

/**
 * 统一 OpenAI 兼容 SSE 流式代理引擎
 * - 通过 res.on('close')（而非 Node 18+ 已提前触发的 req.on('close')）精准感知客户端中途断连并取消上游请求
 * - 同时兼容 `data: {...}` 与无空格 `data:{...}` 帧，完整冲刷末尾未换行缓冲
 */
const proxyOpenAIChatStream = async ({
    res,
    aiConfig,
    messages,
    temperature = 0.7,
    maxTokens = 4096,
    initialFrame = null,
    formatDelta,
    formatError,
    finalFrames = [],
    onDoneFrame = null,
    fetchImpl = global.fetch
}) => {
    const safeBaseUrl = aiConfig.isCustom
        ? await assertSafeOutboundUrl(aiConfig.baseUrl)
        : aiConfig.baseUrl;
    const endpoint = `${safeBaseUrl}/chat/completions`;

    if (!res.headersSent) {
        initSseHeaders(res);
    }

    if (initialFrame) {
        writeSseChunk(res, initialFrame);
    }

    const heartbeatTimer = setInterval(() => {
        writeSseChunk(res, ': keep-alive\n\n');
    }, HEARTBEAT_INTERVAL_MS);

    const abortController = new AbortController();
    const cleanup = () => {
        clearInterval(heartbeatTimer);
    };

    if (typeof res.on === 'function') {
        res.on('close', () => {
            cleanup();
            if (!res.writableEnded) {
                abortController.abort();
            }
        });
    }

    const processDataLine = trimmed => {
        if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) {
            return false;
        }
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') {
            if (onDoneFrame) {
                writeSseChunk(res, onDoneFrame);
            }
            return true;
        }
        const delta = extractDeltaContent(payload);
        if (delta) {
            writeSseChunk(res, formatDelta(delta));
        }
        return false;
    };

    try {
        const upstreamResponse = await fetchImpl(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${aiConfig.apiKey}`
            },
            body: JSON.stringify({
                model: aiConfig.model,
                messages,
                stream: true,
                temperature,
                max_tokens: maxTokens
            }),
            signal: abortController.signal
        });

        if (!upstreamResponse.ok) {
            const errBody = await upstreamResponse.text();
            let errMsg = `上游模型响应异常 (HTTP ${upstreamResponse.status})`;
            try {
                const parsed = JSON.parse(errBody);
                errMsg = parsed?.error?.message || errMsg;
            } catch {
                errMsg = errBody.slice(0, 150) || errMsg;
            }
            writeSseChunk(res, formatError(errMsg));
            if (!res.writableEnded) res.end();
            return;
        }

        const reader = upstreamResponse.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let doneReceived = false;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                if (processDataLine(line.trim())) {
                    doneReceived = true;
                    break;
                }
            }
            if (doneReceived) break;
        }

        if (!doneReceived && buffer.trim()) {
            doneReceived = processDataLine(buffer.trim());
        }

        if (!doneReceived || finalFrames.length > 0) {
            for (const frame of finalFrames) {
                if (doneReceived && frame === onDoneFrame) continue;
                writeSseChunk(res, frame);
            }
        }
        if (!res.writableEnded) res.end();
    } catch (err) {
        const isAbort = err?.name === 'AbortError' || err?.cause?.name === 'AbortError';
        if (isAbort) return;
        console.error('[SSEStream] 流式推流异常:', err.message);
        if (!res.headersSent) {
            res.status(500).json({ code: 500, message: err.message });
        } else {
            writeSseChunk(res, formatError(err.message || '流式生成异常中断'));
            if (!res.writableEnded) res.end();
        }
    } finally {
        cleanup();
    }
};

module.exports = {
    initSseHeaders,
    proxyOpenAIChatStream
};

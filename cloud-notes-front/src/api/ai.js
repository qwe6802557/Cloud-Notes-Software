import request from '@/utils/request';
import { getToken } from '@/utils/auth';
import { getApiBaseUrl } from '@/utils/env';

/**
 * 获取当前用户的 AI 配置
 */
export const getAIConfig = () => {
    return request({
        url: '/ai/config',
        method: 'get'
    });
};

/**
 * 更新用户个人自定义 AI 模型配置
 */
export const updateAIConfig = data => {
    return request({
        url: '/ai/config',
        method: 'put',
        data
    });
};

/**
 * 获取当前系统可用的激活模型清单
 */
export const getActiveAIModels = () => {
    return request({
        url: '/ai/models/active',
        method: 'get'
    });
};

/**
 * 获取管理员模型控制台列表（需 admin 权限）
 */
export const getAdminAIModels = params => {
    return request({
        url: '/ai/admin/models',
        method: 'get',
        params
    });
};

/**
 * 从 aichat 网关同步最新可用对话模型（需 admin 权限）
 */
export const syncAdminAIModels = () => {
    return request({
        url: '/ai/admin/models/sync',
        method: 'post',
        timeout: 30000
    });
};

/**
 * 更新云笔记侧模型开关与展示详情（需 admin 权限）
 */
export const updateAdminAIModel = (id, data) => {
    return request({
        url: `/ai/admin/models/${id}`,
        method: 'patch',
        data
    });
};

/**
 * 将指定模型设为云笔记默认系统模型（需 admin 权限）
 */
export const setDefaultAdminAIModel = id => {
    return request({
        url: `/ai/admin/models/${id}/set-default`,
        method: 'post'
    });
};

/**
 * 探测单个模型响应速度与连通状态（需 admin 权限）
 */
export const testAdminAIModel = id => {
    return request({
        url: `/ai/admin/models/${id}/test`,
        method: 'post',
        timeout: 30000
    });
};

/**
 * 批量全测上游可用模型耗时（需 admin 权限）
 */
export const testAllAdminAIModels = () => {
    return request({
        url: '/ai/admin/models/test-all',
        method: 'post',
        timeout: 180000
    });
};

/**
 * 测试 AI 端点连通性
 */
export const testAIConnection = data => {
    return request({
        url: '/ai/test-connection',
        method: 'post',
        data
    });
};

/**
 * SSE 打字机流式输出请求封装
 * @param {object} params { action, text, noteTitle, customPrompt }
 * @param {object} callbacks { onDelta, onFinish, onError, signal }
 */
export const streamAICall = async (params, { onDelta, onFinish, onError, signal }) => {
    const cleanBase = getApiBaseUrl();
    const url = `${cleanBase}/ai/stream`;
    const token = getToken();

    let fullText = '';

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify(params),
            signal
        });

        if (!response.ok) {
            let errorMsg = `AI 服务响应异常 (${response.status})`;
            try {
                const errData = await response.json();
                errorMsg = errData.message || errorMsg;
            } catch {
                // fallback
            }
            throw new Error(errorMsg);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop();

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || !trimmed.startsWith('data:')) continue;

                const payloadStr = trimmed.replace(/^data:\s*/, '');
                if (payloadStr === '[DONE]') {
                    if (typeof onFinish === 'function') {
                        onFinish(fullText);
                    }
                    return fullText;
                }

                let data;
                try {
                    data = JSON.parse(payloadStr);
                } catch {
                    continue;
                }

                if (data.error) {
                    throw new Error(data.error);
                }
                if (data.delta) {
                    fullText += data.delta;
                    if (typeof onDelta === 'function') {
                        onDelta(data.delta, fullText);
                    }
                }
                if (data.done) {
                    if (typeof onFinish === 'function') {
                        onFinish(fullText);
                    }
                    return fullText;
                }
            }
        }

        const trailing = buffer.trim();
        if (trailing.startsWith('data:')) {
            const payloadStr = trailing.replace(/^data:\s*/, '');
            if (payloadStr !== '[DONE]') {
                let data = null;
                try {
                    data = JSON.parse(payloadStr);
                } catch {
                    data = null;
                }
                if (data?.error) {
                    throw new Error(data.error);
                }
                if (data?.delta) {
                    fullText += data.delta;
                    if (typeof onDelta === 'function') {
                        onDelta(data.delta, fullText);
                    }
                }
            }
        }

        if (typeof onFinish === 'function') {
            onFinish(fullText);
        }
        return fullText;
    } catch (err) {
        if (err.name === 'AbortError') {
            return fullText;
        }
        if (typeof onError === 'function') {
            onError(err);
        } else {
            console.error('[StreamAI] 错误:', err);
        }
        throw err;
    }
};

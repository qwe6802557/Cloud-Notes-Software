const { TextEncoder, TextDecoder } = require('util');

global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;

jest.mock('@/utils/request', () => jest.fn());
jest.mock('@/utils/auth', () => ({ getToken: () => 'test-token' }));
jest.mock('@/utils/env', () => ({ getApiBaseUrl: () => 'http://localhost:3001/api' }));

const { streamAICall } = require('../ai');

const createMockSseResponse = chunks => {
    const encoder = new TextEncoder();
    let idx = 0;
    return {
        ok: true,
        status: 200,
        body: {
            getReader: () => ({
                read: async () => {
                    if (idx >= chunks.length) {
                        return { done: true, value: undefined };
                    }
                    const value = encoder.encode(chunks[idx]);
                    idx += 1;
                    return { done: false, value };
                }
            })
        }
    };
};

describe('streamAICall SSE 协议解析与错误透传', () => {
    const origFetch = global.fetch;

    afterEach(() => {
        global.fetch = origFetch;
    });

    test('服务端下发 data.error 时必须触发 onError 并 reject，严禁静默吞错', async () => {
        global.fetch = jest.fn().mockResolvedValue(
            createMockSseResponse([
                'data: {"delta":"前半句"}\n\n',
                'data: {"error":"上游额度不足"}\n\n'
            ])
        );

        const onDelta = jest.fn();
        const onFinish = jest.fn();
        const onError = jest.fn();

        await expect(
            streamAICall({ action: 'polish', text: 'hello' }, { onDelta, onFinish, onError })
        ).rejects.toThrow('上游额度不足');

        expect(onDelta).toHaveBeenCalledWith('前半句', '前半句');
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onFinish).not.toHaveBeenCalled();
    });

    test('支持跨 chunk 断行拼接、无空格 data 帧及尾部未换行缓冲冲刷', async () => {
        global.fetch = jest.fn().mockResolvedValue(
            createMockSseResponse([
                'data:{"delta":"你"}\ndata: {"del',
                'ta":"好"}\ndata: {"delta":"！"}'
            ])
        );

        const onFinish = jest.fn();
        const result = await streamAICall({ action: 'polish', text: 'hi' }, { onFinish });

        expect(result).toBe('你好！');
        expect(onFinish).toHaveBeenCalledWith('你好！');
    });
});

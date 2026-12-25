const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { installModuleStubs, loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const mobileRoot = path.resolve(__dirname, '..');
const sseClientPath = path.join(mobileRoot, 'src', 'api', 'sseClient.ts');
const aiApiPath = path.join(mobileRoot, 'src', 'api', 'aiApi.ts');
const ragApiPath = path.join(mobileRoot, 'src', 'api', 'ragApi.ts');
const clientPath = path.join(mobileRoot, 'src', 'api', 'client.ts');

let cleanupStubs = null;
const originalFetch = globalThis.fetch;
const originalXHR = globalThis.XMLHttpRequest;

afterEach(() => {
  if (cleanupStubs) {
    cleanupStubs();
    cleanupStubs = null;
  }
  globalThis.fetch = originalFetch;
  globalThis.XMLHttpRequest = originalXHR;
});

function createBaseStubs(os = 'web') {
  return {
    'react-native': { Platform: { OS: os } },
    '@react-native-async-storage/async-storage': {
      getItem: async () => 'jwt-token-xyz',
    },
    [clientPath]: {
      __esModule: true,
      default: async () => ({ code: 200, data: {} }),
      getServerUrl: () => 'https://notes.example.com/',
    },
  };
}

describe('sseClient 跨平台 SSE 客户端单次完成与资源清理测试', () => {
  it('Web ReadableStream 模式应正确拼接分块、冲洗尾行且仅触发一次 onFinish', async () => {
    cleanupStubs = installModuleStubs(createBaseStubs('web'));
    const chunks = [
      'data: {"delta":"你"}\n',
      'data: {"delta":"好',
      '世界"}\ndata: {"done":true}',
    ];
    let idx = 0;
    const encoder = new TextEncoder();

    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            if (idx >= chunks.length) return { done: true, value: undefined };
            const value = encoder.encode(chunks[idx++]);
            return { done: false, value };
          },
          cancel: async () => undefined,
        }),
      },
    });

    const { streamAICall } = loadFreshTsModule(aiApiPath);
    const deltas = [];
    let finishCount = 0;
    const finalText = await streamAICall(
      { action: 'polish', text: 'abc' },
      {
        onDelta: d => deltas.push(d),
        onFinish: () => {
          finishCount += 1;
        },
      }
    );

    assert.equal(finalText, '你好世界');
    assert.deepEqual(deltas, ['你', '好世界']);
    assert.equal(finishCount, 1);
  });

  it('原生 XHR 模式收到 done 后再触发 onload 时绝不重复调用 onFinish，并移除 abort 监听', async () => {
    cleanupStubs = installModuleStubs(createBaseStubs('android'));
    let addedListeners = 0;
    let removedListeners = 0;
    const fakeSignal = {
      aborted: false,
      addEventListener: () => {
        addedListeners += 1;
      },
      removeEventListener: () => {
        removedListeners += 1;
      },
    };

    class MockXHR {
      open() {}
      setRequestHeader() {}
      abort() {}
      send() {
        this.status = 200;
        this.responseText =
          'data: {"type":"meta","citations":[{"citationIndex":1,"noteId":"n1","noteTitle":"文档A","snippet":"摘录"}]}\n' +
          'data: {"type":"delta","text":"依据文档"}\n' +
          'data: {"type":"done"}\n';
        this.onprogress?.();
        this.onload?.();
      }
    }
    globalThis.XMLHttpRequest = MockXHR;

    // 确保重新加载 sseClient 使用 android 平台桩
    loadFreshTsModule(sseClientPath);
    const { streamRAGChat } = loadFreshTsModule(ragApiPath);

    let metaCitations = [];
    let finishCount = 0;
    const result = await streamRAGChat(
      { question: '测试' },
      {
        signal: fakeSignal,
        onMeta: m => {
          metaCitations = m.citations;
        },
        onFinish: () => {
          finishCount += 1;
        },
      }
    );

    assert.equal(result, '依据文档');
    assert.equal(metaCitations.length, 1);
    assert.equal(finishCount, 1);
    assert.equal(addedListeners, 1);
    assert.equal(removedListeners, 1);
  });
});

import request from './client';
import { ApiResponse } from './types';
import { streamSSE } from './sseClient';

export interface RAGStats {
  totalNotes: number;
  indexedNotes: number;
  totalChunks: number;
  totalTokens: number;
  embeddingModel: string;
}

export interface CitationItem {
  citationIndex: number;
  noteId: string;
  noteTitle: string;
  notebookName?: string;
  headerPath?: string;
  snippet: string;
  similarity?: number;
}

export interface StreamRAGParams {
  question: string;
  scope?: {
    type?: 'all' | 'notebook' | 'note';
    notebookId?: string;
    noteId?: string;
  };
  history?: { role: 'user' | 'assistant'; content: string }[];
}

export interface StreamRAGCallbacks {
  onMeta?: (meta: { citations: CitationItem[] }) => void;
  onDelta?: (delta: string, fullText: string) => void;
  onFinish?: (fullText: string) => void;
  onError?: (err: Error) => void;
  signal?: AbortSignal;
}

/**
 * 获取当前知识库向量化统计数据
 */
export const getRAGStats = (): Promise<ApiResponse<RAGStats>> => {
  return request({
    url: '/ai/rag/stats',
    method: 'get',
  });
};

/**
 * 触发全库重新构建向量切片与索引
 */
export const triggerRAGReindex = (): Promise<ApiResponse<{ indexedNotes: number; totalChunks: number }>> => {
  return request({
    url: '/ai/rag/reindex',
    method: 'post',
  });
};

/**
 * 获取全库 AI 语义引力连线（用于知识星系图谱青碧色虚线渲染）
 */
export const getSemanticGraph = (
  threshold = 0.68
): Promise<ApiResponse<{ source: string; target: string; similarity: number }[]>> => {
  return request({
    url: '/ai/rag/semantic-graph',
    method: 'get',
    params: { threshold },
  });
};

/**
 * 获取单篇笔记的语义近邻推荐
 */
export const getRelatedNotes = (
  noteId: string,
  topK = 6
): Promise<
  ApiResponse<
    {
      noteId: string;
      title: string;
      notebookName?: string;
      similarity: number;
    }[]
  >
> => {
  return request({
    url: `/ai/rag/related-notes/${noteId}`,
    method: 'get',
    params: { topK },
  });
};

/**
 * 知识库混合检索
 */
export const searchRAGKnowledge = (
  query: string,
  scope?: StreamRAGParams['scope']
): Promise<ApiResponse<CitationItem[]>> => {
  return request({
    url: '/ai/rag/search',
    method: 'post',
    data: { query, scope },
  });
};

/**
 * 跨平台知识库 SSE 流式问答（支持 Web 与 React Native 原生端）
 */
export const streamRAGChat = (
  params: StreamRAGParams,
  { onMeta, onDelta, onFinish, onError, signal }: StreamRAGCallbacks
): Promise<string> => {
  let accumulated = '';
  return streamSSE({
    endpointPath: '/api/ai/rag/chat',
    body: params,
    serviceLabel: '知识库服务',
    signal,
    onFinish,
    onError,
    onEvent: (data, control) => {
      if (data.type === 'error') {
        const msg = typeof data.error === 'string' && data.error ? data.error : '知识库推理异常';
        control.fail(new Error(msg));
        return;
      }
      if (data.type === 'meta') {
        const citations = Array.isArray(data.citations) ? (data.citations as CitationItem[]) : [];
        onMeta?.({ citations });
        return;
      }
      if (data.type === 'delta' && typeof data.text === 'string' && data.text) {
        accumulated += data.text;
        control.appendText(data.text);
        onDelta?.(data.text, accumulated);
        return;
      }
      if (data.type === 'done') {
        control.finish();
      }
    },
  });
};

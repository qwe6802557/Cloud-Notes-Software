import request from './client';
import { ApiResponse } from './types';
import { streamSSE } from './sseClient';

export interface AIConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  defaultModel?: string;
  systemModel?: string;
  systemModelName?: string;
  enabled?: boolean;
}

export interface ActiveAIModel {
  id: string;
  modelId: string;
  modelName: string;
  providerName: string;
  supportsVision: boolean;
  supportsReasoning?: boolean;
  description: string;
  isDefault: boolean;
  sortOrder: number;
  lastLatencyMs?: number | null;
  lastTestStatus?: 'idle' | 'ok' | 'error';
}

export interface ActiveAIModelsResponse {
  models: ActiveAIModel[];
  defaultModelId: string;
}

export interface NotePodcastPayload {
  noteId?: string;
  title?: string;
  content: string;
  voice?: string;
  speed?: number;
  mode?: 'direct' | 'podcast_script';
  allowDecryptedExport?: boolean;
}

export interface NotePodcastResult {
  filename: string;
  audioPath: string;
  audioUrl: string;
  localAudioUrl?: string;
  voice: string;
  speed: number;
  mode: 'direct' | 'podcast_script';
  scriptCharCount: number;
  scriptPreview: string;
  sizeBytes: number;
  estimatedDurationSec: number;
}

export interface StreamAIParams {
  action: string;
  text?: string;
  noteTitle?: string;
  customPrompt?: string;
}

export interface StreamAICallbacks {
  onDelta?: (delta: string, fullText: string) => void;
  onFinish?: (fullText: string) => void;
  onError?: (err: Error) => void;
  signal?: AbortSignal;
}

/**
 * 获取当前可用的系统模型清单
 */
export const getActiveAIModels = (): Promise<ApiResponse<ActiveAIModelsResponse>> => {
  return request({
    url: '/ai/models/active',
    method: 'get',
  });
};

/**
 * 获取当前用户的自定义 AI 配置
 */
export const getAIConfig = (): Promise<ApiResponse<AIConfig>> => {
  return request({
    url: '/ai/config',
    method: 'get',
  });
};

/**
 * 更新用户个人自定义 AI 模型配置
 */
export const updateAIConfig = (data: Partial<AIConfig>): Promise<ApiResponse<AIConfig>> => {
  return request({
    url: '/ai/config',
    method: 'put',
    data,
  });
};

/**
 * 测试 AI 端点连通性
 */
export const testAIConnection = (
  data: Partial<AIConfig>
): Promise<ApiResponse<{ message: string; reply?: string }>> => {
  return request({
    url: '/ai/test-connection',
    method: 'post',
    data,
  });
};

/**
 * 合成当前笔记语音播客 MP3（复用 AI-Chat 零成本 Edge-TTS 引擎）
 */
export const generateNotePodcast = (
  data: NotePodcastPayload
): Promise<ApiResponse<NotePodcastResult>> => {
  return request({
    url: '/ai/tools/podcast',
    method: 'post',
    data,
    timeout: 95000,
  });
};

/**
 * 跨平台打字机流式 SSE 请求（支持 Web 与 React Native 原生环境）
 */
export const streamAICall = (
  params: StreamAIParams,
  { onDelta, onFinish, onError, signal }: StreamAICallbacks
): Promise<string> => {
  let accumulated = '';
  return streamSSE({
    endpointPath: '/api/ai/stream',
    body: params,
    serviceLabel: 'AI 服务',
    signal,
    onFinish,
    onError,
    onEvent: (data, control) => {
      if (typeof data.error === 'string' && data.error) {
        control.fail(new Error(data.error));
        return;
      }
      if (typeof data.delta === 'string' && data.delta) {
        accumulated += data.delta;
        control.appendText(data.delta);
        onDelta?.(data.delta, accumulated);
      }
      if (data.done) {
        control.finish();
      }
    },
  });
};

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../constants/Config';
import { getServerUrl } from './client';
import { getErrorMessage } from '../utils/uiFeedback';

export interface SSEEventControl {
  appendText: (delta: string) => void;
  finish: () => void;
  fail: (err: Error) => void;
}

export interface StreamSSEOptions {
  endpointPath: string;
  body: unknown;
  serviceLabel?: string;
  signal?: AbortSignal;
  onEvent: (payload: Record<string, unknown>, control: SSEEventControl) => void;
  onFinish?: (fullText: string) => void;
  onError?: (err: Error) => void;
}

function parseSseLine(
  rawLine: string,
  onEvent: StreamSSEOptions['onEvent'],
  control: SSEEventControl
): boolean {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) {
    return false;
  }
  const payloadStr = trimmed.replace(/^data:\s*/, '');
  if (payloadStr === '[DONE]') {
    control.finish();
    return true;
  }
  try {
    const parsed = JSON.parse(payloadStr) as Record<string, unknown>;
    onEvent(parsed, control);
  } catch (err: unknown) {
    const msg = getErrorMessage(err, '');
    if (msg && !msg.includes('JSON')) {
      control.fail(err instanceof Error ? err : new Error(msg));
      return true;
    }
  }
  return false;
}

/**
 * 跨平台统一 SSE POST 流客户端（Web 使用 Fetch ReadableStream，原生端使用 XHR onprogress）
 * 严格保证单次 onFinish 语义、尾行冲洗以及 AbortSignal 监听卸载
 */
export async function streamSSE({
  endpointPath,
  body,
  serviceLabel = 'AI 服务',
  signal,
  onEvent,
  onFinish,
  onError,
}: StreamSSEOptions): Promise<string> {
  const serverUrl = getServerUrl();
  const cleanBase = serverUrl.replace(/\/+$/, '');
  const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const url = `${cleanBase}${normalizedPath}`;
  const token = await AsyncStorage.getItem(Config.storageKeys.token);

  let fullText = '';
  let settled = false;

  const triggerFinishOnce = () => {
    if (settled) return;
    settled = true;
    onFinish?.(fullText);
  };

  if (signal?.aborted) {
    return fullText;
  }

  if (Platform.OS === 'web' && typeof fetch !== 'undefined') {
    let streamError: Error | null = null;
    const control: SSEEventControl = {
      appendText: (delta: string) => {
        fullText += delta;
      },
      finish: () => {
        triggerFinishOnce();
      },
      fail: (err: Error) => {
        streamError = err;
      },
    };

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
        signal,
      });

      if (!response.ok) {
        let errorMsg = `${serviceLabel}响应异常 (${response.status})`;
        try {
          const errData = (await response.json()) as { message?: string };
          if (errData?.message) errorMsg = errData.message;
        } catch {}
        throw new Error(errorMsg);
      }

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!settled) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            parseSseLine(line, onEvent, control);
            if (streamError) throw streamError;
            if (settled) {
              try {
                await reader.cancel();
              } catch {}
              return fullText;
            }
          }
        }

        const trailing = buffer + decoder.decode();
        if (!settled && trailing.trim()) {
          for (const line of trailing.split('\n')) {
            parseSseLine(line, onEvent, control);
            if (streamError) throw streamError;
            if (settled) break;
          }
        }

        triggerFinishOnce();
        return fullText;
      }
    } catch (err: unknown) {
      const isAbort =
        (err instanceof Error && err.name === 'AbortError') || Boolean(signal?.aborted);
      if (isAbort) {
        return fullText;
      }
      const wrapped = err instanceof Error ? err : new Error(getErrorMessage(err));
      if (!settled) {
        settled = true;
        onError?.(wrapped);
      }
      throw wrapped;
    }
  }

  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let processedLength = 0;
    let buffer = '';

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    const resolveOnce = () => {
      if (settled) return;
      settled = true;
      cleanup();
      onFinish?.(fullText);
      resolve(fullText);
    };

    const rejectOnce = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      onError?.(err);
      reject(err);
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      xhr.abort();
      resolve(fullText);
    };

    const control: SSEEventControl = {
      appendText: (delta: string) => {
        fullText += delta;
      },
      finish: () => {
        resolveOnce();
      },
      fail: (err: Error) => {
        rejectOnce(err);
      },
    };

    const processChunk = (chunk: string, flushTrailing = false) => {
      if (settled) return;
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = flushTrailing ? '' : lines.pop() || '';

      for (const line of lines) {
        if (settled) return;
        parseSseLine(line, onEvent, control);
      }
    };

    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.onprogress = () => {
      if (settled) return;
      const responseText = xhr.responseText || '';
      if (responseText.length > processedLength) {
        const newChunk = responseText.slice(processedLength);
        processedLength = responseText.length;
        processChunk(newChunk, false);
      }
    };

    xhr.onload = () => {
      if (settled) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        const responseText = xhr.responseText || '';
        const remaining = responseText.length > processedLength
          ? responseText.slice(processedLength)
          : '';
        processedLength = responseText.length;
        processChunk(remaining, true);
        resolveOnce();
      } else {
        let msg = `${serviceLabel}响应异常 (${xhr.status})`;
        try {
          const resJson = JSON.parse(xhr.responseText) as { message?: string };
          if (resJson?.message) msg = resJson.message;
        } catch {}
        rejectOnce(new Error(msg));
      }
    };

    xhr.onerror = () => {
      rejectOnce(new Error(`网络连接异常，无法连接到${serviceLabel}`));
    };

    if (signal) {
      if (signal.aborted) {
        handleAbort();
        return;
      }
      signal.addEventListener('abort', handleAbort);
    }

    xhr.send(JSON.stringify(body));
  });
}

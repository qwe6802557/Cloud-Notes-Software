import { Alert, Platform } from 'react-native';
import { HapticKind } from '../types/actionSheet';

export function getErrorMessage(err: unknown, fallback = '网络异常，请稍后重试'): string {
  if (typeof err === 'string' && err.trim()) return err;
  if (err && typeof err === 'object') {
    const record = err as {
      message?: unknown;
      response?: { data?: { message?: unknown; error?: unknown } };
      data?: { message?: unknown; error?: unknown };
    };
    const candidates = [
      record.response?.data?.message,
      record.response?.data?.error,
      record.data?.message,
      record.data?.error,
      record.message,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim()) {
        return candidate;
      }
    }
  }
  return fallback;
}

export function getHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as { status?: unknown; response?: { status?: unknown } };
  if (typeof record.status === 'number') return record.status;
  if (typeof record.response?.status === 'number') return record.response.status;
  return undefined;
}

/**
 * 动态探测并触发轻量触感反馈（无原生 expo-haptics 依赖时静默跳过，不破坏 OTA 兼容）
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (Platform.OS === 'web') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Haptics = require('expo-haptics');
    if (kind === 'selection' && typeof Haptics?.selectionAsync === 'function') {
      void Haptics.selectionAsync();
    } else if (
      typeof Haptics?.impactAsync === 'function' &&
      Haptics?.ImpactFeedbackStyle?.Light !== undefined
    ) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // 当前运行时未内置 expo-haptics 原生模块时静默忽略
  }
}

/**
 * 跨平台统一破坏性操作二次确认框
 */
export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void | Promise<void>,
  confirmLabel = '删除'
): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n${message}`)) {
      void onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: '取消', style: 'cancel' },
    {
      text: confirmLabel,
      style: 'destructive',
      onPress: () => {
        void onConfirm();
      },
    },
  ]);
}

/**
 * 跨平台轻量提示弹窗
 */
export function showNotice(title: string, message: string): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.alert(`${title}: ${message}`);
    }
    return;
  }
  Alert.alert(title, message);
}

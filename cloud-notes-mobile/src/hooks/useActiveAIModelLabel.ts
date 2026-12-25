import { useCallback, useEffect, useState } from 'react';
import * as aiApi from '../api/aiApi';

export interface ActiveAIModelState {
  activeModelLabel: string;
  systemModels: aiApi.ActiveAIModel[];
  aiConfig: aiApi.AIConfig | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

export function resolveActiveModelDisplayLabel(
  cfg: aiApi.AIConfig | null,
  models: aiApi.ActiveAIModel[],
  defaultModelId = ''
): string {
  if (cfg?.enabled && cfg.model) {
    return `${cfg.model}（个人自定义）`;
  }
  const activeIds = new Set(models.map(m => m.modelId));
  const chosenId =
    cfg?.systemModel && (activeIds.size === 0 || activeIds.has(cfg.systemModel))
      ? cfg.systemModel
      : defaultModelId || models[0]?.modelId || '';
  const chosen = models.find(m => m.modelId === chosenId);
  return chosen?.modelName || cfg?.systemModelName || chosenId || '系统内置默认模型';
}

/**
 * 统一拉取并解析当前生效的 AI 创作模型展示名称，避免多页面重复请求与拼接逻辑
 */
export function useActiveAIModelLabel(enabled = true): ActiveAIModelState {
  const [activeModelLabel, setActiveModelLabel] = useState('');
  const [systemModels, setSystemModels] = useState<aiApi.ActiveAIModel[]>([]);
  const [aiConfig, setAiConfig] = useState<aiApi.AIConfig | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchSnapshot = useCallback(async () => {
    const [cfgRes, modelsRes] = await Promise.all([
      aiApi.getAIConfig().catch(() => null),
      aiApi.getActiveAIModels().catch(() => null),
    ]);
    const cfg = cfgRes?.code === 200 ? cfgRes.data : null;
    const modelsPayload = modelsRes?.code === 200 ? modelsRes.data : null;
    const list = Array.isArray(modelsPayload?.models) ? modelsPayload.models : [];
    const defaultId = modelsPayload?.defaultModelId || list[0]?.modelId || '';
    return {
      cfg,
      list,
      label: resolveActiveModelDisplayLabel(cfg, list, defaultId),
    };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchSnapshot();
      setAiConfig(result.cfg);
      setSystemModels(result.list);
      setActiveModelLabel(result.label);
    } finally {
      setLoading(false);
    }
  }, [fetchSnapshot]);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    void fetchSnapshot().then(result => {
      if (!active) return;
      setAiConfig(result.cfg);
      setSystemModels(result.list);
      setActiveModelLabel(result.label);
    });
    return () => {
      active = false;
    };
  }, [enabled, fetchSnapshot]);

  return {
    activeModelLabel,
    systemModels,
    aiConfig,
    loading,
    refresh,
  };
}

import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import axios from 'axios';
import { useAuth } from '../../../context/AuthContext';
import * as aiApi from '../../../api/aiApi';
import type { ActiveAIModel } from '../../../api/aiApi';
import * as authApi from '../../../api/authApi';
import * as cryptoVault from '../../../utils/cryptoVault';
import { mobileSyncManager, SyncStateSnapshot } from '../../../utils/storage/mobileSyncManager';
import { confirmAction, getErrorMessage, showNotice } from '../../../utils/uiFeedback';

/**
 * 封装设置页的同步状态订阅、安全箱状态、AI 模型与自定义端点管理、后端服务节点连通探测与登出
 */
export function useSettingsState() {
  const router = useRouter();
  const { user, serverUrl, updateServerUrl, logout, refreshUser } = useAuth();

  const [syncState, setSyncState] = useState<SyncStateSnapshot>(() =>
    mobileSyncManager.getSnapshot()
  );
  const [vaultEnabled, setVaultEnabled] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(() => cryptoVault.hasSessionKey());
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [showTrashModal, setShowTrashModal] = useState(false);

  const [showServerModal, setShowServerModal] = useState(false);
  const [customUrl, setCustomUrl] = useState(serverUrl);
  const [isTestingPing, setIsTestingPing] = useState(false);

  const [showCustomAIModal, setShowCustomAIModal] = useState(false);
  const [activeModels, setActiveModels] = useState<ActiveAIModel[]>([]);
  const [defaultSystemModel, setDefaultSystemModel] = useState('');
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isSwitchingModel, setIsSwitchingModel] = useState(false);
  const [aiSystemModel, setAiSystemModel] = useState('');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [isTestingAI, setIsTestingAI] = useState(false);
  const [isSavingAI, setIsSavingAI] = useState(false);

  useEffect(() => {
    const unsubSync = mobileSyncManager.subscribe(setSyncState);
    const unsubVault = cryptoVault.subscribeVaultLock(() => {
      setVaultUnlocked(cryptoVault.hasSessionKey());
    });
    return () => {
      unsubSync();
      unsubVault();
    };
  }, []);

  const loadSettingsMeta = useCallback(async () => {
    try {
      setIsLoadingModels(true);
      const [cfgRes, modelsRes, vaultRes] = await Promise.all([
        aiApi.getAIConfig().catch(() => null),
        aiApi.getActiveAIModels().catch(() => null),
        authApi.getVaultStatus().catch(() => null),
      ]);

      if (vaultRes?.code === 200 && vaultRes.data) {
        setVaultEnabled(Boolean(vaultRes.data.enabled));
      }

      const modelList =
        modelsRes?.code === 200 && Array.isArray(modelsRes.data?.models)
          ? modelsRes.data.models
          : [];
      const defaultId =
        modelsRes?.code === 200
          ? modelsRes.data?.defaultModelId || modelList[0]?.modelId || ''
          : '';

      setActiveModels(modelList);
      setDefaultSystemModel(defaultId);

      if (cfgRes?.code === 200 && cfgRes.data) {
        setAiApiKey(cfgRes.data.apiKey || '');
        setAiBaseUrl(cfgRes.data.baseUrl || '');
        setAiModel(cfgRes.data.model || '');

        const activeIds = new Set(modelList.map(m => m.modelId));
        const savedId = cfgRes.data.systemModel || '';
        const chosenId =
          savedId && (activeIds.size === 0 || activeIds.has(savedId))
            ? savedId
            : defaultId || cfgRes.data.defaultModel || '';
        setAiSystemModel(chosenId);
      } else if (defaultId) {
        setAiSystemModel(defaultId);
      }
    } catch (err: unknown) {
      console.warn('Failed to load settings meta:', getErrorMessage(err));
    } finally {
      setIsLoadingModels(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshUser();
      void loadSettingsMeta();
      setVaultUnlocked(cryptoVault.hasSessionKey());
    }, [refreshUser, loadSettingsMeta])
  );

  const handleQuickSelectModel = useCallback(
    async (modelId: string) => {
      if (isSwitchingModel || modelId === aiSystemModel) return;
      const prevModelId = aiSystemModel;
      setAiSystemModel(modelId);
      setIsSwitchingModel(true);
      try {
        await aiApi.updateAIConfig({
          apiKey: aiApiKey.trim(),
          baseUrl: aiBaseUrl.trim(),
          model: aiModel.trim(),
          systemModel: modelId,
        });
      } catch (err: unknown) {
        setAiSystemModel(prevModelId);
        showNotice('切换模型失败', getErrorMessage(err, '请稍后重试'));
      } finally {
        setIsSwitchingModel(false);
      }
    },
    [isSwitchingModel, aiSystemModel, aiApiKey, aiBaseUrl, aiModel]
  );

  const handleTestAI = useCallback(async () => {
    try {
      setIsTestingAI(true);
      const res = await aiApi.testAIConnection({
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim(),
        model: aiModel.trim(),
      });
      if (res.code === 200) {
        const replyText = res.data?.reply ? `\n回复：${res.data.reply}` : '';
        showNotice('连通性测试成功', `AI 服务响应正常${replyText}`);
      } else {
        showNotice('测试异常', res.message || '连接失败');
      }
    } catch (err: unknown) {
      showNotice('测试失败', getErrorMessage(err, '无法连接到 AI 服务'));
    } finally {
      setIsTestingAI(false);
    }
  }, [aiApiKey, aiBaseUrl, aiModel]);

  const handleSaveCustomAI = useCallback(async () => {
    try {
      setIsSavingAI(true);
      const targetModelId = aiSystemModel || defaultSystemModel;
      await aiApi.updateAIConfig({
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim(),
        model: aiModel.trim(),
        systemModel: targetModelId,
      });
      setShowCustomAIModal(false);
      showNotice('保存成功', '自定义端点配置已生效');
    } catch (err: unknown) {
      showNotice('保存失败', getErrorMessage(err, '更新配置失败'));
    } finally {
      setIsSavingAI(false);
    }
  }, [aiSystemModel, defaultSystemModel, aiApiKey, aiBaseUrl, aiModel]);

  const handleResetAI = useCallback(async () => {
    const resetModelId = defaultSystemModel || activeModels[0]?.modelId || '';
    setAiApiKey('');
    setAiBaseUrl('');
    setAiModel('');
    setAiSystemModel(resetModelId);
    try {
      setIsSavingAI(true);
      await aiApi.updateAIConfig({
        apiKey: '',
        baseUrl: '',
        model: '',
        systemModel: resetModelId,
      });
      setShowCustomAIModal(false);
      const matchedName =
        activeModels.find(m => m.modelId === resetModelId)?.modelName ||
        resetModelId ||
        '系统默认模型';
      showNotice('已恢复默认', `已重置为 ${matchedName}`);
    } catch (err: unknown) {
      showNotice('重置失败', getErrorMessage(err, '网络异常'));
    } finally {
      setIsSavingAI(false);
    }
  }, [defaultSystemModel, activeModels]);

  const handleManualSync = useCallback(async () => {
    await mobileSyncManager.retryManual();
  }, []);

  const handleVaultRowPress = useCallback(() => {
    if (vaultUnlocked) {
      cryptoVault.clearSessionKey();
      setVaultUnlocked(false);
      showNotice('安全箱已锁定', '本次会话密钥已清除，查看私密笔记需重新验证');
      return;
    }
    setShowVaultModal(true);
  }, [vaultUnlocked]);

  const handleLogout = useCallback(() => {
    confirmAction(
      '退出登录',
      '确定要退出当前登录账号吗？',
      async () => {
        await logout();
        router.replace('/login');
      },
      '退出'
    );
  }, [logout, router]);

  const handleTestPing = useCallback(async (urlToTest: string) => {
    try {
      setIsTestingPing(true);
      const clean = urlToTest.trim().replace(/\/+$/, '');
      const res = await axios.get(`${clean}/api/auth/captcha?t=${Date.now()}`, { timeout: 5000 });
      if (res.status === 200) {
        showNotice('连接测试成功', `成功联通服务器：${clean}`);
      } else {
        showNotice('连接告警', `服务响应异常（HTTP ${res.status}）`);
      }
    } catch (err: unknown) {
      showNotice('连接失败', `无法连通目标服务：${getErrorMessage(err)}`);
    } finally {
      setIsTestingPing(false);
    }
  }, []);

  const handleSaveServer = useCallback(async () => {
    if (!customUrl.trim()) return;
    await updateServerUrl(customUrl.trim());
    setShowServerModal(false);
    showNotice('成功', '服务器地址已切换');
  }, [customUrl, updateServerUrl]);

  const openServerModal = useCallback(() => {
    setCustomUrl(serverUrl);
    setShowServerModal(true);
  }, [serverUrl]);

  return {
    user,
    serverUrl,
    syncState,
    vaultEnabled,
    setVaultEnabled,
    vaultUnlocked,
    setVaultUnlocked,
    showVaultModal,
    setShowVaultModal,
    showChangePinModal,
    setShowChangePinModal,
    showTrashModal,
    setShowTrashModal,
    showServerModal,
    setShowServerModal,
    customUrl,
    setCustomUrl,
    isTestingPing,
    showCustomAIModal,
    setShowCustomAIModal,
    activeModels,
    isLoadingModels,
    aiSystemModel,
    aiApiKey,
    setAiApiKey,
    aiBaseUrl,
    setAiBaseUrl,
    aiModel,
    setAiModel,
    isTestingAI,
    isSavingAI,
    openServerModal,
    handleQuickSelectModel,
    handleTestAI,
    handleSaveCustomAI,
    handleResetAI,
    handleManualSync,
    handleVaultRowPress,
    handleLogout,
    handleTestPing,
    handleSaveServer,
  };
}

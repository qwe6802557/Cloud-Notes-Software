import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';
import { useAppUpdate } from '../../context/UpdateContext';
import { Config } from '../../constants/Config';
import { Daylight, EditorialShadow, HeaderDotOverlayStyle, MonoFont } from '../../constants/theme';
import * as aiApi from '../../api/aiApi';
import type { ActiveAIModel } from '../../api/aiApi';
import * as authApi from '../../api/authApi';
import * as cryptoVault from '../../utils/cryptoVault';
import { mobileSyncManager, SyncStateSnapshot } from '../../utils/storage/mobileSyncManager';
import { MobileModelSelectorGrid } from '../../components/MobileModelSelectorGrid';
import { MobileIcpLink } from '../../components/MobileIcpLink';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import VaultChangePinModal from '../../components/VaultChangePinModal';
import TrashManageModal from '../../components/TrashManageModal';
import { showNotice } from '../../utils/noteContextActions';

const THEME_PREF_KEY = '@jiong_ren_note_theme_mode';
type ThemePreference = 'daylight' | 'system';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, serverUrl, updateServerUrl, logout, refreshUser } = useAuth();
  const {
    currentVersion,
    isChecking: isCheckingUpdate,
    hasUpdate,
    checkForUpdates,
  } = useAppUpdate();

  const [syncState, setSyncState] = useState<SyncStateSnapshot>(() =>
    mobileSyncManager.getSnapshot()
  );
  const [vaultEnabled, setVaultEnabled] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(() => cryptoVault.hasSessionKey());
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [showTrashModal, setShowTrashModal] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>('daylight');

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
    AsyncStorage.getItem(THEME_PREF_KEY)
      .then(saved => {
        if (saved === 'daylight' || saved === 'system') {
          setThemePref(saved);
        }
      })
      .catch(() => {});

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
    } catch (e: any) {
      console.warn('Failed to load settings meta:', e?.message);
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

  // 在主屏 2x2 网格中点击切换默认系统模型并立即持久化
  const handleQuickSelectModel = async (modelId: string) => {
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
    } catch (e: any) {
      setAiSystemModel(prevModelId);
      showNotice('切换模型失败', e?.message || '请稍后重试');
    } finally {
      setIsSwitchingModel(false);
    }
  };

  const handleTestAI = async () => {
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
    } catch (e: any) {
      showNotice('测试失败', e?.message || '无法连接到 AI 服务');
    } finally {
      setIsTestingAI(false);
    }
  };

  const handleSaveCustomAI = async () => {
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
    } catch (e: any) {
      showNotice('保存失败', e?.message || '更新配置失败');
    } finally {
      setIsSavingAI(false);
    }
  };

  const handleResetAI = async () => {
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
    } catch (e: any) {
      showNotice('重置失败', e?.message || '网络异常');
    } finally {
      setIsSavingAI(false);
    }
  };

  const handleManualSync = async () => {
    await mobileSyncManager.retryManual();
  };

  const handleVaultRowPress = () => {
    if (vaultUnlocked) {
      cryptoVault.clearSessionKey();
      setVaultUnlocked(false);
      showNotice('安全箱已锁定', '本次会话密钥已清除，查看私密笔记需重新验证');
      return;
    }
    setShowVaultModal(true);
  };

  const handleToggleThemePref = async () => {
    const nextPref: ThemePreference = themePref === 'daylight' ? 'system' : 'daylight';
    setThemePref(nextPref);
    await AsyncStorage.setItem(THEME_PREF_KEY, nextPref).catch(() => {});
  };

  const handleLogout = () => {
    const doLogout = async () => {
      await logout();
      router.replace('/login');
    };

    if (Platform.OS === 'web') {
      if (window.confirm('确定要退出当前登录账号吗？')) {
        void doLogout();
      }
      return;
    }

    Alert.alert('退出登录', '确定要退出当前登录账号吗？', [
      { text: '取消', style: 'cancel' },
      { text: '退出', style: 'destructive', onPress: () => void doLogout() },
    ]);
  };

  const handleTestPing = async (urlToTest: string) => {
    try {
      setIsTestingPing(true);
      const clean = urlToTest.trim().replace(/\/+$/, '');
      const res = await axios.get(`${clean}/api/auth/captcha?t=${Date.now()}`, { timeout: 5000 });
      if (res.status === 200) {
        showNotice('连接测试成功', `成功联通服务器：${clean}`);
      } else {
        showNotice('连接告警', `服务响应异常（HTTP ${res.status}）`);
      }
    } catch (e: any) {
      showNotice('连接失败', `无法连通目标服务：${e?.message}`);
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleSaveServer = async () => {
    if (!customUrl.trim()) return;
    await updateServerUrl(customUrl.trim());
    setShowServerModal(false);
    showNotice('成功', '服务器地址已切换');
  };

  const displayUser = (user as any)?.user || user;
  const username = displayUser?.username || '未登录用户';
  const avatarChar =
    username && username !== '未登录用户' ? username.slice(0, 1).toUpperCase() : '囧';
  const displayHost = serverUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  const conflictCount = syncState.conflicts.length;
  const hasConflict = conflictCount > 0;
  const syncDotColor = hasConflict
    ? Daylight.crimson
    : !syncState.isOnline || syncState.queuedCount > 0
    ? Daylight.amber
    : Daylight.emerald;
  const syncStatusText = hasConflict
    ? `检测到 ${conflictCount} 篇冲突待裁决`
    : syncState.status === 'syncing'
    ? '正在与云端增量同步...'
    : !syncState.isOnline
    ? `离线保护中 · ${syncState.queuedCount} 待同步`
    : syncState.queuedCount > 0
    ? `离线队列排队中 · ${syncState.queuedCount} 待同步`
    : '离线队列已清空 · 0 待同步';

  const vaultStatusLabel = vaultEnabled
    ? vaultUnlocked
      ? '已解锁 AES-256'
      : '已启用 AES-256'
    : '未开启安全箱';

  return (
    <View style={styles.screenRoot}>
      <View style={HeaderDotOverlayStyle} />
      <View style={[styles.opticalWash, { pointerEvents: 'none' }]} />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 8) + 8 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Stitch 08 建筑感顶栏：左标题 + 右等宽版本徽标 */}
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>我的设置</Text>
          <View style={styles.versionBadge}>
            <Text style={styles.versionBadgeText}>v{currentVersion}</Text>
          </View>
        </View>

        {/* 卡片 1：账号档案与 Local-First 同步健康条 */}
        <View style={styles.profileCard}>
          <TouchableOpacity
            style={styles.profileMainRow}
            onPress={() => {
              setCustomUrl(serverUrl);
              setShowServerModal(true);
            }}
            activeOpacity={0.78}
          >
            <View style={styles.avatarBox}>
              <Text style={styles.avatarText}>{avatarChar}</Text>
            </View>
            <View style={styles.profileMetaCol}>
              <Text style={styles.username} numberOfLines={1}>
                {username}
              </Text>
              <View style={styles.hostRow}>
                <Text style={styles.hostMono} numberOfLines={1}>
                  {displayHost}
                </Text>
                <Ionicons name="chevron-forward" size={13} color={Daylight.inkMuted} />
              </View>
            </View>
          </TouchableOpacity>

          <View style={styles.syncStripDivider} />

          <View style={styles.syncStripRow}>
            <View style={styles.syncStatusLeft}>
              <View style={[styles.syncDot, { backgroundColor: syncDotColor }]} />
              <Text style={styles.syncStatusText} numberOfLines={1}>
                {syncStatusText}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.syncNowBtn}
              onPress={() => void handleManualSync()}
              disabled={syncState.status === 'syncing'}
              activeOpacity={0.75}
            >
              {syncState.status === 'syncing' ? (
                <ActivityIndicator size="small" color={Daylight.brandCta} />
              ) : (
                <Text style={styles.syncNowText}>立即同步</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* 卡片 2：默认 AI 引擎（2x2 动态模型直选网格 + 自定义端点入口） */}
        <View style={styles.aiCenterCard}>
          <View style={styles.aiCenterHeader}>
            <View style={styles.aiCenterTitleWrap}>
              <Text style={styles.cardSectionTitle}>默认 AI 引擎</Text>
              {Boolean(aiBaseUrl) ? (
                <View style={styles.customEndpointBadge}>
                  <Text style={styles.customEndpointBadgeText}>自定义端点</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.aiCenterHeaderRight}>
              <Text style={styles.onlineModelsMono}>{activeModels.length} 个在线模型</Text>
              <TouchableOpacity
                style={styles.customConfigIconBtn}
                onPress={() => setShowCustomAIModal(true)}
                hitSlop={8}
                activeOpacity={0.7}
                accessibilityLabel="自定义 AI 端点"
              >
                <Ionicons name="options-outline" size={16} color={Daylight.inkSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <MobileModelSelectorGrid
            models={activeModels}
            selectedModelId={aiSystemModel}
            isLoading={isLoadingModels}
            onSelectModel={id => void handleQuickSelectModel(id)}
            inline
            defaultVisibleCount={4}
          />
        </View>

        {/* 卡片 3：安全箱、外观主题与 OTA 更新 */}
        <View style={styles.cardGroup}>
          <TouchableOpacity
            style={styles.settingItem}
            onPress={handleVaultRowPress}
            activeOpacity={0.75}
          >
            <View style={styles.itemLeft}>
              <Ionicons
                name={vaultUnlocked ? 'lock-open-outline' : 'lock-closed-outline'}
                size={18}
                color={Daylight.amber}
                style={styles.itemIcon}
              />
              <Text style={styles.itemTitle}>安全箱主密码</Text>
            </View>
            <View style={styles.itemRight}>
              <View style={styles.amberPill}>
                <Text style={styles.amberPillText}>{vaultStatusLabel}</Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
            </View>
          </TouchableOpacity>

          {vaultEnabled && (
            <TouchableOpacity
              style={styles.settingItem}
              onPress={() => setShowChangePinModal(true)}
              activeOpacity={0.75}
            >
              <View style={styles.itemLeft}>
                <Ionicons
                  name="key-outline"
                  size={18}
                  color={Daylight.amber}
                  style={styles.itemIcon}
                />
                <Text style={styles.itemTitle}>修改安全箱密码</Text>
              </View>
              <View style={styles.itemRight}>
                <Text style={styles.itemValueMuted}>无损重包装</Text>
                <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
              </View>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => void handleToggleThemePref()}
            activeOpacity={0.75}
          >
            <View style={styles.itemLeft}>
              <Ionicons
                name="sunny-outline"
                size={18}
                color={Daylight.inkSecondary}
                style={styles.itemIcon}
              />
              <Text style={styles.itemTitle}>外观主题</Text>
            </View>
            <View style={styles.itemRight}>
              <Text style={styles.itemValueMuted}>
                {themePref === 'daylight' ? '浅色 Daylight' : '跟随系统'}
              </Text>
              <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => setShowTrashModal(true)}
            activeOpacity={0.75}
          >
            <View style={styles.itemLeft}>
              <Ionicons
                name="trash-outline"
                size={18}
                color={Daylight.inkSecondary}
                style={styles.itemIcon}
              />
              <Text style={styles.itemTitle}>回收站</Text>
            </View>
            <View style={styles.itemRight}>
              <Text style={styles.itemValueMuted}>30 天保留</Text>
              <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.settingItem, styles.settingItemLast]}
            onPress={() => checkForUpdates(true)}
            disabled={isCheckingUpdate}
            activeOpacity={0.75}
          >
            <View style={styles.itemLeft}>
              <Ionicons
                name="cloud-download-outline"
                size={18}
                color={Daylight.brandCta}
                style={styles.itemIcon}
              />
              <Text style={styles.itemTitle}>应用更新与 OTA 热更</Text>
            </View>
            {isCheckingUpdate ? (
              <ActivityIndicator size="small" color={Daylight.brandCta} />
            ) : (
              <View style={styles.itemRight}>
                <View style={hasUpdate ? styles.cobaltPill : styles.emeraldPill}>
                  <Text style={hasUpdate ? styles.cobaltPillText : styles.emeraldPillText}>
                    {hasUpdate ? '发现新版' : `最新 v${currentVersion}`}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* 克制绯红描边退出按钮 */}
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={handleLogout}
          activeOpacity={0.8}
        >
          <Text style={styles.logoutText}>退出当前账号</Text>
        </TouchableOpacity>

        <View style={styles.icpWrap}>
          <MobileIcpLink />
        </View>
      </ScrollView>

      {/* 服务节点配置与连通性测试弹窗 */}
      <Modal
        visible={showServerModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowServerModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>后端服务节点配置</Text>
            <Text style={styles.modalDesc}>
              默认连接生产云端服务，支持切换局域网联调地址并即时探活：
            </Text>

            <TextInput
              style={styles.modalInput}
              value={customUrl}
              onChangeText={setCustomUrl}
              placeholder={Config.defaultServerUrl}
              placeholderTextColor={Daylight.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.quickSelectRow}>
              <TouchableOpacity
                style={styles.quickChip}
                onPress={() => setCustomUrl(Config.defaultServerUrl)}
              >
                <Text style={styles.quickChipText}>生产节点</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.quickChip}
                onPress={() => void handleTestPing(customUrl || serverUrl)}
                disabled={isTestingPing}
              >
                {isTestingPing ? (
                  <ActivityIndicator size="small" color={Daylight.brandCta} />
                ) : (
                  <Text style={styles.quickChipText}>测试连通性</Text>
                )}
              </TouchableOpacity>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setShowServerModal(false)}
              >
                <Text style={styles.modalCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalConfirmBtn]}
                onPress={() => void handleSaveServer()}
              >
                <Text style={styles.modalConfirmText}>保存生效</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 自定义兼容 AI 端点弹窗（彻底分离自模型网格，杜绝窄屏遮挡） */}
      <Modal
        visible={showCustomAIModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCustomAIModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>自定义 AI 兼容端点</Text>
              <TouchableOpacity onPress={() => setShowCustomAIModal(false)} hitSlop={8}>
                <Ionicons name="close" size={20} color={Daylight.inkSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.customModalScroll}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalDesc}>
                留空则默认使用主页所选系统网关模型；如需覆盖为私有 OpenAI 兼容端点，请填写以下字段：
              </Text>

              <Text style={styles.inputLabel}>接口地址 (Base URL)</Text>
              <TextInput
                style={styles.modalInput}
                value={aiBaseUrl}
                onChangeText={setAiBaseUrl}
                placeholder="留空即使用系统默认网关"
                placeholderTextColor={Daylight.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.inputLabel}>API 密钥 (API Key)</Text>
              <TextInput
                style={styles.modalInput}
                value={aiApiKey}
                onChangeText={setAiApiKey}
                placeholder="留空即使用系统默认密钥"
                placeholderTextColor={Daylight.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
              />

              <Text style={styles.inputLabel}>覆盖模型 ID (Model)</Text>
              <TextInput
                style={styles.modalInput}
                value={aiModel}
                onChangeText={setAiModel}
                placeholder="留空即使用主页选中的系统模型"
                placeholderTextColor={Daylight.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <View style={styles.modalSubActions}>
                <TouchableOpacity
                  style={styles.subActionNeutralBtn}
                  onPress={() => void handleTestAI()}
                  disabled={isTestingAI}
                >
                  {isTestingAI ? (
                    <ActivityIndicator size="small" color={Daylight.brandCta} />
                  ) : (
                    <Text style={styles.subActionNeutralText}>测试连通性</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.subActionDangerBtn}
                  onPress={() => void handleResetAI()}
                  disabled={isSavingAI}
                >
                  <Text style={styles.subActionDangerText}>恢复系统默认</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setShowCustomAIModal(false)}
              >
                <Text style={styles.modalCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalConfirmBtn]}
                onPress={() => void handleSaveCustomAI()}
                disabled={isSavingAI}
              >
                {isSavingAI ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.modalConfirmText}>保存配置</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <VaultUnlockModal
        visible={showVaultModal}
        onClose={() => setShowVaultModal(false)}
        onSuccess={() => {
          setShowVaultModal(false);
          setVaultEnabled(true);
          setVaultUnlocked(true);
        }}
      />

      <VaultChangePinModal
        visible={showChangePinModal}
        onClose={() => setShowChangePinModal(false)}
        onSuccess={() => {
          setShowChangePinModal(false);
          setVaultUnlocked(false);
          showNotice('修改成功', '安全箱主密码已更新，查看私密笔记请使用新密码解锁');
        }}
      />

      <TrashManageModal
        visible={showTrashModal}
        onClose={() => setShowTrashModal(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: Daylight.canvas,
    overflow: 'hidden',
  },
  opticalWash: {
    position: 'absolute',
    top: -100,
    right: -85,
    width: 280,
    height: 280,
    borderRadius: 140,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'radial-gradient(circle, rgba(24, 144, 255, 0.14) 0%, rgba(248, 250, 252, 0) 70%)',
          filter: 'blur(24px)',
        } as any)
      : {
          backgroundColor: 'rgba(24, 144, 255, 0.045)',
        }),
  },
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.4,
  },
  versionBadge: {
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  versionBadgeText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
  },
  profileCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 13,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
  },
  profileMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarBox: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: Daylight.brandCta,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 19,
    fontWeight: '700',
  },
  profileMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  username: {
    fontSize: 17,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    marginBottom: 2,
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  hostMono: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    flexShrink: 1,
  },
  syncStripDivider: {
    height: 1,
    backgroundColor: Daylight.subtle,
    marginVertical: 12,
  },
  syncStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  syncStatusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 7,
  },
  syncDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0,
  },
  syncStatusText: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    flexShrink: 1,
  },
  syncNowBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Daylight.border,
    backgroundColor: Daylight.canvas,
    minWidth: 68,
    alignItems: 'center',
  },
  syncNowText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.inkPrimary,
  },
  aiCenterCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    padding: 15,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
  },
  aiCenterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  aiCenterTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  customEndpointBadge: {
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  customEndpointBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  aiCenterHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  onlineModelsMono: {
    fontSize: 11.5,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
  customConfigIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: Daylight.subtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardGroup: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    overflow: 'hidden',
    ...EditorialShadow.card,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.subtle,
    gap: 8,
  },
  settingItemLast: {
    borderBottomWidth: 0,
  },
  itemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  itemIcon: {
    marginRight: 10,
  },
  itemTitle: {
    fontSize: 14.5,
    color: Daylight.inkPrimary,
    fontWeight: '500',
  },
  itemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  itemValueMuted: {
    fontSize: 12.5,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  amberPill: {
    backgroundColor: Daylight.amberTint,
    borderWidth: 1,
    borderColor: Daylight.amberBorder,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  amberPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.amberInk,
    fontFamily: MonoFont,
  },
  emeraldPill: {
    backgroundColor: Daylight.emeraldTint,
    borderWidth: 1,
    borderColor: Daylight.emeraldBorder,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  emeraldPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.emeraldInk,
    fontFamily: MonoFont,
  },
  cobaltPill: {
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  cobaltPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  logoutBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: Daylight.crimsonBorder,
  },
  logoutText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Daylight.crimson,
  },
  icpWrap: {
    marginTop: 18,
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: Daylight.border,
    maxHeight: '86%',
    ...EditorialShadow.elevated,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  customModalScroll: {
    flexShrink: 1,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    marginBottom: 6,
  },
  modalDesc: {
    fontSize: 13,
    color: Daylight.inkSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.inkBody,
    marginBottom: 5,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: Daylight.borderStrong,
    backgroundColor: Daylight.canvas,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
    color: Daylight.inkPrimary,
    marginBottom: 12,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  quickSelectRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  quickChip: {
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    minHeight: 30,
    justifyContent: 'center',
  },
  quickChipText: {
    fontSize: 12,
    color: Daylight.brandCta,
    fontWeight: '600',
  },
  modalSubActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
    marginBottom: 14,
  },
  subActionNeutralBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    backgroundColor: Daylight.subtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subActionNeutralText: {
    fontSize: 13,
    fontWeight: '600',
    color: Daylight.inkBody,
  },
  subActionDangerBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    backgroundColor: Daylight.crimsonTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subActionDangerText: {
    fontSize: 13,
    fontWeight: '600',
    color: Daylight.crimson,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Daylight.subtle,
  },
  modalBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  modalCancelBtn: {
    backgroundColor: Daylight.subtle,
  },
  modalCancelText: {
    fontSize: 14,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  modalConfirmBtn: {
    backgroundColor: Daylight.brandCta,
  },
  modalConfirmText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: '600',
  },
});

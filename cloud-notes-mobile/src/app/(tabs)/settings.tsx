import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppUpdate } from '../../context/UpdateContext';
import { Daylight, HeaderDotOverlayStyle } from '../../constants/theme';
import DaylightBackdrop from '../../components/DaylightBackdrop';
import { MobileModelSelectorGrid } from '../../components/MobileModelSelectorGrid';
import { MobileIcpLink } from '../../components/MobileIcpLink';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import VaultChangePinModal from '../../components/VaultChangePinModal';
import TrashManageModal from '../../components/TrashManageModal';
import { showNotice } from '../../utils/uiFeedback';
import { useSettingsState } from '../../features/settings/hooks/useSettingsState';
import ServerConfigModal from '../../features/settings/components/ServerConfigModal';
import CustomAIEndpointModal from '../../features/settings/components/CustomAIEndpointModal';
import { settingsStyles as styles } from '../../features/settings/settings.styles';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const {
    currentVersion,
    isChecking: isCheckingUpdate,
    hasUpdate,
    checkForUpdates,
  } = useAppUpdate();
  const s = useSettingsState();

  const nestedUser = (s.user as ({ user?: { username?: string } } & { username?: string }) | null)
    ?.user;
  const username = nestedUser?.username || s.user?.username || '未登录用户';
  const avatarChar =
    username && username !== '未登录用户' ? username.slice(0, 1).toUpperCase() : '囧';
  const displayHost = s.serverUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  const conflictCount = s.syncState.conflicts.length;
  const hasConflict = conflictCount > 0;
  const syncDotColor = hasConflict
    ? Daylight.crimson
    : !s.syncState.isOnline || s.syncState.queuedCount > 0
    ? Daylight.amber
    : Daylight.emerald;
  const syncStatusText = hasConflict
    ? `检测到 ${conflictCount} 篇冲突待裁决`
    : s.syncState.status === 'syncing'
    ? '正在与云端增量同步...'
    : !s.syncState.isOnline
    ? `离线保护中 · ${s.syncState.queuedCount} 待同步`
    : s.syncState.queuedCount > 0
    ? `离线队列排队中 · ${s.syncState.queuedCount} 待同步`
    : '离线队列已清空 · 0 待同步';

  const vaultStatusLabel = s.vaultEnabled
    ? s.vaultUnlocked
      ? '已解锁 AES-256'
      : '已启用 AES-256'
    : '未开启安全箱';

  return (
    <View style={styles.screenRoot}>
      <View style={HeaderDotOverlayStyle} />
      <DaylightBackdrop />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 8) + 8 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>我的设置</Text>
          <View style={styles.versionBadge}>
            <Text style={styles.versionBadgeText}>v{currentVersion}</Text>
          </View>
        </View>

        <View style={styles.profileCard}>
          <TouchableOpacity
            style={styles.profileMainRow}
            onPress={s.openServerModal}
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
              onPress={() => void s.handleManualSync()}
              disabled={s.syncState.status === 'syncing'}
              activeOpacity={0.75}
            >
              {s.syncState.status === 'syncing' ? (
                <ActivityIndicator size="small" color={Daylight.brandCta} />
              ) : (
                <Text style={styles.syncNowText}>立即同步</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.aiCenterCard}>
          <View style={styles.aiCenterHeader}>
            <View style={styles.aiCenterTitleWrap}>
              <Text style={styles.cardSectionTitle}>默认 AI 引擎</Text>
              {Boolean(s.aiBaseUrl) ? (
                <View style={styles.customEndpointBadge}>
                  <Text style={styles.customEndpointBadgeText}>自定义端点</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.aiCenterHeaderRight}>
              <Text style={styles.onlineModelsMono}>{s.activeModels.length} 个在线模型</Text>
              <TouchableOpacity
                style={styles.customConfigIconBtn}
                onPress={() => s.setShowCustomAIModal(true)}
                hitSlop={8}
                activeOpacity={0.7}
                accessibilityLabel="自定义 AI 端点"
              >
                <Ionicons name="options-outline" size={16} color={Daylight.inkSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <MobileModelSelectorGrid
            models={s.activeModels}
            selectedModelId={s.aiSystemModel}
            isLoading={s.isLoadingModels}
            onSelectModel={id => void s.handleQuickSelectModel(id)}
            inline
            defaultVisibleCount={4}
          />
        </View>

        <View style={styles.cardGroup}>
          <TouchableOpacity
            style={styles.settingItem}
            onPress={s.handleVaultRowPress}
            activeOpacity={0.75}
          >
            <View style={styles.itemLeft}>
              <Ionicons
                name={s.vaultUnlocked ? 'lock-open-outline' : 'lock-closed-outline'}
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

          {s.vaultEnabled && (
            <TouchableOpacity
              style={styles.settingItem}
              onPress={() => s.setShowChangePinModal(true)}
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
            onPress={() => s.setShowTrashModal(true)}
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
            onPress={() => void checkForUpdates(true)}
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

        <TouchableOpacity style={styles.logoutBtn} onPress={s.handleLogout} activeOpacity={0.8}>
          <Text style={styles.logoutText}>退出当前账号</Text>
        </TouchableOpacity>

        <View style={styles.icpWrap}>
          <MobileIcpLink />
        </View>
      </ScrollView>

      <ServerConfigModal
        visible={s.showServerModal}
        serverUrl={s.serverUrl}
        customUrl={s.customUrl}
        isTestingPing={s.isTestingPing}
        onChangeUrl={s.setCustomUrl}
        onTestPing={url => void s.handleTestPing(url)}
        onSave={() => void s.handleSaveServer()}
        onClose={() => s.setShowServerModal(false)}
      />

      <CustomAIEndpointModal
        visible={s.showCustomAIModal}
        aiBaseUrl={s.aiBaseUrl}
        aiApiKey={s.aiApiKey}
        aiModel={s.aiModel}
        isTestingAI={s.isTestingAI}
        isSavingAI={s.isSavingAI}
        onChangeBaseUrl={s.setAiBaseUrl}
        onChangeApiKey={s.setAiApiKey}
        onChangeModel={s.setAiModel}
        onTestAI={() => void s.handleTestAI()}
        onResetAI={() => void s.handleResetAI()}
        onSave={() => void s.handleSaveCustomAI()}
        onClose={() => s.setShowCustomAIModal(false)}
      />

      <VaultUnlockModal
        visible={s.showVaultModal}
        onClose={() => s.setShowVaultModal(false)}
        onSuccess={() => {
          s.setShowVaultModal(false);
          s.setVaultEnabled(true);
          s.setVaultUnlocked(true);
        }}
      />

      <VaultChangePinModal
        visible={s.showChangePinModal}
        onClose={() => s.setShowChangePinModal(false)}
        onSuccess={() => {
          s.setShowChangePinModal(false);
          s.setVaultUnlocked(false);
          showNotice('修改成功', '安全箱主密码已更新，查看私密笔记请使用新密码解锁');
        }}
      />

      <TrashManageModal visible={s.showTrashModal} onClose={() => s.setShowTrashModal(false)} />
    </View>
  );
}

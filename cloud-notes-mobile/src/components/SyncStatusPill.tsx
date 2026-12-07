import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../hooks/use-theme';
import ConflictResolveModal from './ConflictResolveModal';
import {
  mobileSyncManager,
  ConflictEntry,
  SyncStateSnapshot,
} from '../utils/storage/mobileSyncManager';

import { Daylight, EditorialShadow, MonoFont } from '../constants/theme';

const STATUS_CONFIG = {
  synced: {
    text: '已同步',
    dotColor: Daylight.emerald,
    textColor: Daylight.emeraldInk,
    bgColor: Daylight.emeraldTint,
    borderColor: Daylight.emeraldBorder,
    icon: 'checkmark-circle-outline' as const,
  },
  pending: {
    text: '待同步',
    dotColor: Daylight.amber,
    textColor: Daylight.amberInk,
    bgColor: Daylight.amberTint,
    borderColor: Daylight.amberBorder,
    icon: 'cloud-upload-outline' as const,
  },
  syncing: {
    text: '同步中',
    dotColor: Daylight.brandCta,
    textColor: Daylight.brandCta,
    bgColor: Daylight.brandTint,
    borderColor: Daylight.brandSoft,
    icon: 'sync-outline' as const,
  },
  offline: {
    text: '离线保护',
    dotColor: Daylight.inkSecondary,
    textColor: Daylight.inkSecondary,
    bgColor: Daylight.subtle,
    borderColor: Daylight.border,
    icon: 'cloud-offline-outline' as const,
  },
  conflict: {
    text: '待裁决',
    dotColor: Daylight.crimson,
    textColor: Daylight.crimson,
    bgColor: Daylight.crimsonTint,
    borderColor: Daylight.crimsonBorder,
    icon: 'git-compare-outline' as const,
  },
};

export interface SyncStatusPillProps {
  variant?: 'pill' | 'editor-status';
  savedAtLabel?: string;
  isDirty?: boolean;
}

export default function SyncStatusPill({
  variant = 'pill',
  savedAtLabel,
  isDirty = false,
}: SyncStatusPillProps = {}) {
  const theme = useTheme();
  const [syncState, setSyncState] = useState<SyncStateSnapshot>(() =>
    mobileSyncManager.getSnapshot()
  );
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedConflict, setSelectedConflict] = useState<ConflictEntry | null>(null);
  const pulseScale = useSharedValue(1);

  useEffect(() => {
    const unsubscribe = mobileSyncManager.subscribe(snapshot => {
      setSyncState(snapshot);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (syncState.status === 'pending' || syncState.status === 'syncing') {
      pulseScale.value = withRepeat(
        withSequence(
          withTiming(1.25, { duration: 750 }),
          withTiming(0.85, { duration: 750 })
        ),
        -1,
        false
      );
      return () => {
        cancelAnimation(pulseScale);
        pulseScale.value = 1;
      };
    }
    cancelAnimation(pulseScale);
    pulseScale.value = 1;
  }, [syncState.status, pulseScale]);

  const pulseAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  const currentConfig = STATUS_CONFIG[syncState.status] || STATUS_CONFIG.synced;
  const conflicts = syncState.conflicts || [];
  const hasConflicts = conflicts.length > 0;

  const formatTime = (date: Date | null) => {
    if (!date) return '尚未同步';
    const d = new Date(date);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  const handleOpenConflict = (conflict: ConflictEntry) => {
    setModalVisible(false);
    setSelectedConflict(conflict);
  };

  const handlePillPress = () => {
    setModalVisible(true);
  };

  const renderEditorLabel = () => {
    if (hasConflicts) return `待裁决 (${conflicts.length})`;
    if (syncState.status === 'syncing') return '正在同步...';
    if (syncState.status === 'offline') return '离线已落盘';
    if (syncState.status === 'pending' || isDirty) return '草稿已暂存';
    return savedAtLabel ? `已自动保存 ${savedAtLabel}` : '已自动保存';
  };

  return (
    <>
      <TouchableOpacity
        style={
          variant === 'editor-status'
            ? styles.editorStatusBtn
            : [
                styles.pillContainer,
                {
                  backgroundColor: hasConflicts ? Daylight.crimsonTint : currentConfig.bgColor,
                  borderColor: hasConflicts ? Daylight.crimsonBorder : currentConfig.borderColor,
                },
                syncState.status === 'offline' && styles.pillOffline,
              ]
        }
        onPress={handlePillPress}
        activeOpacity={0.75}
      >
        <Animated.View
          style={[
            styles.statusDot,
            { backgroundColor: hasConflicts ? Daylight.crimson : currentConfig.dotColor },
            pulseAnimatedStyle,
          ]}
        />
        <Text
          style={
            variant === 'editor-status'
              ? [
                  styles.editorStatusText,
                  hasConflicts && { color: Daylight.crimson },
                ]
              : [
                  styles.statusText,
                  { color: hasConflicts ? Daylight.crimson : currentConfig.textColor },
                ]
          }
          numberOfLines={1}
        >
          {variant === 'editor-status'
            ? renderEditorLabel()
            : hasConflicts
            ? `待裁决 (${conflicts.length})`
            : currentConfig.text}
        </Text>
        {variant !== 'editor-status' && !hasConflicts && syncState.queuedCount > 0 && (
          <View style={styles.badgeCount}>
            <Text style={styles.badgeText}>{syncState.queuedCount}</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* 状态详情半屏弹窗 */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableWithoutFeedback onPress={() => setModalVisible(false)}>
            <View style={StyleSheet.absoluteFill} />
          </TouchableWithoutFeedback>

          <View style={[styles.sheetContainer, { backgroundColor: theme.card }]}>
            <View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
              <View style={styles.sheetHeaderLeft}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={18}
                  color={theme.primary}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.sheetTitle, { color: theme.text }]}>本地优先存储引擎</Text>
              </View>
              <View style={styles.engineBadge}>
                <Text style={styles.engineBadgeText}>Local-First</Text>
              </View>
            </View>

            <View style={styles.sheetBody}>
              <View style={styles.infoRow}>
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>当前网络：</Text>
                <Text style={[styles.infoVal, syncState.isOnline ? styles.valOnline : styles.valOffline]}>
                  {syncState.isOnline ? '在线网络已就绪' : '离线保护模式 (断网队列排队中)'}
                </Text>
              </View>

              <View style={styles.infoRow}>
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>排队待传：</Text>
                <Text style={[styles.infoVal, styles.valMono, { color: theme.text }]}>
                  {syncState.queuedCount > 0 ? `${syncState.queuedCount} 条变更待同步` : '无挂起任务'}
                </Text>
              </View>

              <View style={styles.infoRow}>
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>最近同步：</Text>
                <Text style={[styles.infoVal, styles.valMono, { color: theme.text }]}>
                  {formatTime(syncState.lastSyncedAt)}
                </Text>
              </View>

              {hasConflicts && (
                <View style={styles.conflictCard}>
                  <View style={styles.conflictHeaderRow}>
                    <Ionicons name="git-compare-outline" size={15} color="#dc2626" />
                    <Text style={styles.conflictTip}>
                      检测到 {conflicts.length} 篇并发冲突，点击展开 Diff 比对裁决
                    </Text>
                  </View>
                  <ScrollView style={styles.conflictList} nestedScrollEnabled>
                    {conflicts.map(item => (
                      <TouchableOpacity
                        key={item.noteId}
                        style={styles.conflictItemBtn}
                        onPress={() => handleOpenConflict(item)}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.conflictTitle} numberOfLines={1}>
                          {item.title || '无标题笔记'}
                        </Text>
                        <View style={styles.conflictResolveBadge}>
                          <Text style={styles.conflictResolveText}>比对裁决</Text>
                          <Ionicons name="chevron-forward" size={12} color="#dc2626" />
                        </View>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}
            </View>

            <View style={styles.sheetFooter}>
              {hasConflicts ? (
                <TouchableOpacity
                  style={styles.conflictActionBtn}
                  onPress={() => handleOpenConflict(conflicts[0])}
                  activeOpacity={0.85}
                >
                  <Ionicons name="git-compare-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                  <Text style={styles.actionBtnText}>立即比对裁决</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={() => {
                    void mobileSyncManager.retryManual();
                  }}
                  disabled={syncState.status === 'syncing'}
                  activeOpacity={0.8}
                >
                  {syncState.status === 'syncing' ? (
                    <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                  ) : (
                    <Ionicons name="sync-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                  )}
                  <Text style={styles.actionBtnText}>立即同步</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[styles.closeBtn, { backgroundColor: theme.backgroundElement }]}
                onPress={() => setModalVisible(false)}
                activeOpacity={0.7}
              >
                <Text style={[styles.closeBtnText, { color: theme.textSecondary }]}>关闭</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <ConflictResolveModal
        visible={Boolean(selectedConflict)}
        conflict={selectedConflict}
        onClose={() => setSelectedConflict(null)}
        onResolved={() => setSelectedConflict(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  pillContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillOffline: {
    opacity: 0.92,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  editorStatusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: 180,
  },
  editorStatusText: {
    fontFamily: MonoFont,
    fontSize: 11.5,
    fontWeight: '500',
    color: Daylight.inkSecondary,
  },
  badgeCount: {
    backgroundColor: Daylight.amberTint,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 6,
  },
  badgeText: {
    fontFamily: MonoFont,
    fontSize: 10,
    fontWeight: '600',
    color: Daylight.amberInk,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  sheetContainer: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.elevated,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  sheetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sheetTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  engineBadge: {
    backgroundColor: Daylight.brandTint,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  engineBadgeText: {
    fontFamily: MonoFont,
    fontSize: 10,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  sheetBody: {
    gap: 8,
    marginBottom: 16,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  infoLabel: {
    fontSize: 12,
  },
  infoVal: {
    fontSize: 12,
    fontWeight: '500',
  },
  valOnline: {
    color: Daylight.emerald,
  },
  valOffline: {
    color: Daylight.inkSecondary,
  },
  valMono: {
    fontFamily: MonoFont,
  },
  conflictCard: {
    marginTop: 6,
    padding: 10,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 10,
    gap: 8,
  },
  conflictHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  conflictTip: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#dc2626',
  },
  conflictList: {
    maxHeight: 132,
  },
  conflictItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 8,
    backgroundColor: '#ffffff',
    borderRadius: 7,
    marginBottom: 4,
    gap: 8,
  },
  conflictTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1e293b',
  },
  conflictResolveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  conflictResolveText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#dc2626',
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: Daylight.brandCta,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  conflictActionBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#dc2626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#ffffff',
  },
  closeBtn: {
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 13,
    fontWeight: '500',
  },
});

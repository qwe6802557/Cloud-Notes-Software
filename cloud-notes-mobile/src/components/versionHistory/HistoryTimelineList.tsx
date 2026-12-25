import React from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NoteHistoryItem } from '../../api/types';
import { versionHistoryStyles as styles } from './versionHistory.styles';

export function formatHistoryTime(timeStr?: string): string {
  if (!timeStr) return '';
  const d = new Date(timeStr);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day} ${h}:${min}`;
}

export interface HistoryTimelineListProps {
  histories: NoteHistoryItem[];
  isLoading: boolean;
  onSelectHistory: (item: NoteHistoryItem) => void;
}

/**
 * 历史版本快照时间轴列表
 */
export default function HistoryTimelineList({
  histories,
  isLoading,
  onSelectHistory,
}: HistoryTimelineListProps) {
  return (
    <View style={styles.listContainer}>
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#1890ff" />
          <Text style={styles.loadingText}>正在获取历史版本快照...</Text>
        </View>
      ) : histories.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="document-text-outline" size={44} color="#cbd5e1" />
          <Text style={styles.emptyTitle}>暂无历史版本快照</Text>
          <Text style={styles.emptySubtitle}>
            当您编辑并保存笔记时，系统将自动记录版本历史
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.timelineScroll}
          contentContainerStyle={styles.timelineContent}
        >
          <View style={styles.listHeaderPrompt}>
            <Text style={styles.promptText}>
              共记录 {histories.length} 个历史快照，轻触任意版本即可查看对比与恢复
            </Text>
          </View>

          {histories.map((item, idx) => {
            const isLatest = idx === 0;
            const saveTypeLabel =
              item.saveType === 'auto'
                ? '自动保存'
                : item.saveType === 'rollback'
                ? '安全备份'
                : '手动保存';

            return (
              <TouchableOpacity
                key={item._id}
                style={styles.historyCard}
                onPress={() => onSelectHistory(item)}
                activeOpacity={0.7}
              >
                <View style={styles.cardHeader}>
                  <View style={styles.versionBadgeRow}>
                    <View style={[styles.versionPill, isLatest && styles.versionPillLatest]}>
                      <Text
                        style={[
                          styles.versionPillText,
                          isLatest && styles.versionPillLatestText,
                        ]}
                      >
                        v{histories.length - idx}
                      </Text>
                    </View>

                    <View style={styles.saveTypeBadge}>
                      <Text style={styles.saveTypeBadgeText}>{saveTypeLabel}</Text>
                    </View>

                    {isLatest ? (
                      <View style={styles.latestMarker}>
                        <Text style={styles.latestMarkerText}>最新</Text>
                      </View>
                    ) : null}
                  </View>

                  <Text style={styles.cardTimeText}>{formatHistoryTime(item.createdAt)}</Text>
                </View>

                <View style={styles.cardBody}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {item.title || '无标题笔记'}
                  </Text>
                  <View style={styles.cardMetaRow}>
                    {item.wordCount !== undefined ? (
                      <Text style={styles.cardMetaItem}>字数：{item.wordCount}</Text>
                    ) : null}
                    <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

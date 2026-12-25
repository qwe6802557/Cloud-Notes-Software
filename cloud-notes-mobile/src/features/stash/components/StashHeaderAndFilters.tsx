import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { QuickMemoCounts, QuickMemoQuota } from '../../../api/quickNotesApi';
import { Daylight } from '../../../constants/theme';
import { useTheme } from '../../../hooks/use-theme';
import { QuickScopeTab, formatBytes } from '../../../utils/quickNoteHelper';
import { stashStyles as styles } from '../stash.styles';

interface StashHeaderAndFiltersProps {
  topInset: number;
  accentColor: string;
  quota: QuickMemoQuota;
  counts: QuickMemoCounts;
  scopeTab: QuickScopeTab;
  viewMode: 'stream' | 'folder';
  currentPath: string;
  breadcrumbSegments: string[];
  onToggleViewMode: () => void;
  onScopeChange: (scope: QuickScopeTab) => void;
  onNavigatePath: (path: string) => void;
}

export default function StashHeaderAndFilters({
  topInset,
  accentColor,
  quota,
  counts,
  scopeTab,
  viewMode,
  currentPath,
  breadcrumbSegments,
  onToggleViewMode,
  onScopeChange,
  onNavigatePath,
}: StashHeaderAndFiltersProps) {
  const theme = useTheme();
  const scopeButtons: { key: QuickScopeTab; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: counts.all },
    { key: 'temp', label: '20 分钟临时', count: counts.temp },
    { key: 'permanent', label: '永久保存', count: counts.permanent },
  ];

  const quotaRatio = Math.min(
    1,
    quota.permanentUsedBytes / Math.max(1, quota.permanentLimitBytes)
  );
  const quotaBarColor =
    quotaRatio >= 0.95 ? Daylight.crimson : quotaRatio >= 0.8 ? Daylight.amber : accentColor;
  const quotaWidthPct = `${Math.min(
    100,
    Math.max(quota.permanentUsedBytes > 0 ? 4 : 0, Math.round(quotaRatio * 100))
  )}%` as `${number}%`;

  return (
    <>
      <View style={[styles.stashHeader, { paddingTop: Math.max(topInset, 8) + 8 }]}>
        <Text style={[styles.stashTitle, { color: theme.text }]}>随心记</Text>
        <View style={styles.headerRightGroup}>
          <View style={styles.quotaInlineBox}>
            <Text style={[styles.quotaText, { color: theme.textSecondary }]}>
              {formatBytes(quota.permanentUsedBytes)} / {formatBytes(quota.permanentLimitBytes)}
            </Text>
            <View style={[styles.quotaTrack, { backgroundColor: theme.backgroundElement }]}>
              <View
                style={[
                  styles.quotaFill,
                  {
                    backgroundColor: quotaBarColor,
                    width: quotaWidthPct,
                  },
                ]}
              />
            </View>
          </View>
          <TouchableOpacity
            style={[
              styles.headerModeIconBtn,
              {
                backgroundColor: viewMode === 'folder' ? Daylight.brandTint : theme.card,
                borderColor: viewMode === 'folder' ? Daylight.brandSoft : theme.border,
              },
            ]}
            onPress={onToggleViewMode}
            activeOpacity={0.75}
            accessibilityLabel={viewMode === 'folder' ? '切换至对话流视图' : '切换至文件夹目录'}
          >
            <Ionicons
              name={viewMode === 'folder' ? 'chatbubble-ellipses-outline' : 'folder-outline'}
              size={15}
              color={viewMode === 'folder' ? accentColor : theme.textSecondary}
            />
          </TouchableOpacity>
        </View>
      </View>

      {viewMode === 'stream' ? (
        <View style={styles.filterPillsRow}>
          {scopeButtons.map(btn => {
            const active = scopeTab === btn.key;
            return (
              <TouchableOpacity
                key={btn.key}
                style={[styles.scopeCapsule, active && styles.scopeCapsuleActive]}
                onPress={() => onScopeChange(btn.key)}
                activeOpacity={0.8}
              >
                <Text
                  style={[styles.scopeCapsuleText, active && styles.scopeCapsuleTextActive]}
                >
                  {btn.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <View style={styles.toolbarRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}
          >
            {Boolean(currentPath) && (
              <TouchableOpacity
                style={[
                  styles.filterChip,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}
                onPress={() => {
                  const parts = currentPath.split('/');
                  parts.pop();
                  onNavigatePath(parts.join('/'));
                }}
              >
                <Ionicons name="arrow-back" size={14} color={accentColor} />
                <Text style={[styles.filterChipText, { color: accentColor }]}>上一级</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.filterChip, { backgroundColor: theme.card, borderColor: theme.border }]}
              onPress={() => onNavigatePath('')}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: !currentPath ? theme.text : theme.textSecondary },
                ]}
              >
                全部目录
              </Text>
            </TouchableOpacity>
            {breadcrumbSegments.map((seg, idx) => {
              const target = breadcrumbSegments.slice(0, idx + 1).join('/');
              const isLast = idx === breadcrumbSegments.length - 1;
              return (
                <TouchableOpacity
                  key={target}
                  style={[
                    styles.filterChip,
                    { backgroundColor: theme.card, borderColor: theme.border },
                  ]}
                  onPress={() => !isLast && onNavigatePath(target)}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      { color: isLast ? theme.text : theme.textSecondary },
                    ]}
                  >
                    {seg}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}
    </>
  );
}

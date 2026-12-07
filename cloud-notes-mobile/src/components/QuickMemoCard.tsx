import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { QuickMemoItem, resolveQuickMemoUrl } from '../api/quickNotesApi';
import { EditorialShadow, MonoFont } from '../constants/theme';
import { useTheme } from '../hooks/use-theme';
import { useColorScheme } from '../hooks/use-color-scheme';
import {
  computeRemainingSeconds,
  extractSafeLinks,
  formatBytes,
  formatCountdown,
  shouldShowFullTextEntry,
} from '../utils/quickNoteHelper';

/**
 * 独立倒计时徽标：仅在页面聚焦且 App 处于前台时每 1 秒计算剩余时间
 */
export function CountdownBadge({
  expireAt,
  fallbackSeconds,
  serverOffsetMs = 0,
  isTimerActive,
}: {
  expireAt: string | null;
  fallbackSeconds?: number | null;
  serverOffsetMs?: number;
  isTimerActive: boolean;
}) {
  const isDark = useColorScheme() === 'dark';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isTimerActive || !expireAt) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isTimerActive, expireAt]);

  const remaining = expireAt
    ? computeRemainingSeconds(expireAt, serverOffsetMs, nowMs)
    : (fallbackSeconds ?? null);

  const isUrgent = remaining !== null && remaining <= 60;
  const bgColor = isUrgent
    ? isDark
      ? 'rgba(239, 68, 68, 0.2)'
      : '#fee2e2'
    : isDark
    ? 'rgba(217, 119, 6, 0.2)'
    : '#fef3c7';
  const fgColor = isUrgent ? (isDark ? '#f87171' : '#dc2626') : '#d97706';

  return (
    <View style={[styles.statusBadge, { backgroundColor: bgColor, borderColor: isUrgent ? '#fecaca' : '#fde68a' }]}>
      <Ionicons name="time-outline" size={11} color={fgColor} />
      <Text style={[styles.statusBadgeText, { color: fgColor }]}>
        {remaining !== null ? `${formatCountdown(remaining)} 后清理` : '20分钟临时'}
      </Text>
    </View>
  );
}

function getFileIconSpec(filename = '', mimetype = '') {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext) || mimetype.startsWith('image/')) {
    return { name: 'image-outline' as const, color: '#0958d9' };
  }
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'md'].includes(ext) || mimetype.includes('pdf')) {
    return { name: 'document-text-outline' as const, color: '#d97706' };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return { name: 'archive-outline' as const, color: '#059669' };
  }
  if (['mp4', 'mov', 'avi', 'mp3', 'wav'].includes(ext) || mimetype.startsWith('video/') || mimetype.startsWith('audio/')) {
    return { name: 'film-outline' as const, color: '#dc2626' };
  }
  if (['js', 'ts', 'tsx', 'py', 'json', 'html', 'css'].includes(ext)) {
    return { name: 'code-slash-outline' as const, color: '#059669' };
  }
  return { name: 'document-outline' as const, color: '#64748b' };
}

function formatMemoTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (isToday) return `${hh}:${mm}`;
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${mon}-${day} ${hh}:${mm}`;
}

export interface QuickMemoCardProps {
  item: QuickMemoItem;
  serverOffsetMs: number;
  isTimerActive: boolean;
  onPressItem: (item: QuickMemoItem) => void;
  onLongPressItem: (item: QuickMemoItem) => void;
  onCopyQuick: (item: QuickMemoItem) => void;
  onPromote?: (item: QuickMemoItem) => void;
  onConvertToNote?: (item: QuickMemoItem) => void;
  onOpenFullText?: (item: QuickMemoItem) => void;
  onOpenConvertedNote: (noteId: string) => void;
}

export default function QuickMemoCard({
  item,
  serverOffsetMs,
  isTimerActive,
  onPressItem,
  onLongPressItem,
  onCopyQuick,
  onPromote,
  onConvertToNote,
  onOpenFullText,
  onOpenConvertedNote,
}: QuickMemoCardProps) {
  const theme = useTheme();
  const isDark = useColorScheme() === 'dark';
  const accentColor = isDark ? '#38bdf8' : '#0958d9';
  const accentSoftBg = isDark ? 'rgba(56, 189, 248, 0.14)' : '#eff6ff';

  const isTemp = item.storageType === 'temp';
  const att = item.attachment;
  const resolvedAttachmentUrl = att ? resolveQuickMemoUrl(att.url) : '';
  const links = item.links?.length ? item.links : extractSafeLinks(item.content);
  const primaryLink = links[0] || null;
  const fileIcon = att ? getFileIconSpec(att.originalName, att.mimetype) : null;
  const timeLabel = formatMemoTime(item.createdAt);

  return (
    <TouchableOpacity
      style={[
        styles.card,
        !isDark && EditorialShadow.card,
        {
          backgroundColor: theme.card,
          borderColor: theme.border,
        },
      ]}
      onPress={() => onPressItem(item)}
      onLongPress={() => onLongPressItem(item)}
      delayLongPress={400}
      activeOpacity={0.76}
    >
      {/* 顶部状态胶囊与等宽时间戳（对齐 Stitch 06 顶部元数据节奏） */}
      <View style={styles.topMetaRow}>
        {isTemp ? (
          <CountdownBadge
            expireAt={item.expireAt}
            fallbackSeconds={item.remainingSeconds}
            serverOffsetMs={serverOffsetMs}
            isTimerActive={isTimerActive}
          />
        ) : (
          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor: isDark ? 'rgba(5, 150, 105, 0.2)' : '#ecfdf5',
                borderColor: isDark ? 'rgba(5, 150, 105, 0.35)' : '#a7f3d0',
              },
            ]}
          >
            <View style={[styles.statusDot, { backgroundColor: '#059669' }]} />
            <Text style={[styles.statusBadgeText, { color: '#047857' }]}>永久保存</Text>
          </View>
        )}

        <View style={styles.topRightMeta}>
          {Boolean(item.convertedNoteId) && (
            <TouchableOpacity
              style={[
                styles.convertedBadge,
                { backgroundColor: isDark ? 'rgba(5, 150, 105, 0.2)' : '#ecfdf5' },
              ]}
              onPress={() => onOpenConvertedNote(item.convertedNoteId!)}
              hitSlop={6}
              activeOpacity={0.75}
            >
              <Ionicons name="checkmark-circle-outline" size={12} color="#059669" />
              <Text style={styles.convertedText}>已转存</Text>
            </TouchableOpacity>
          )}
          <Text style={[styles.timeText, { color: theme.textSecondary }]}>{timeLabel}</Text>
        </View>
      </View>

      {/* 纯文本随手记 */}
      {item.kind === 'text' && (
        <View style={styles.textBlock}>
          <Text style={[styles.bodyText, { color: theme.text }]} numberOfLines={5} selectable>
            {item.content}
          </Text>
          {(links.length > 0 || (shouldShowFullTextEntry(item) && onOpenFullText)) && (
            <View style={styles.textActionRow}>
              {links.length > 0 && (
                <View style={[styles.inlineLinkPill, { backgroundColor: accentSoftBg }]}>
                  <Ionicons name="link-outline" size={13} color={accentColor} />
                  <Text style={[styles.inlineLinkText, { color: accentColor }]} numberOfLines={1}>
                    {links[0].host || links[0].url}
                  </Text>
                </View>
              )}
              {shouldShowFullTextEntry(item) && onOpenFullText && (
                <TouchableOpacity
                  style={[styles.fullTextBtn, { backgroundColor: accentSoftBg }]}
                  onPress={() => onOpenFullText(item)}
                  hitSlop={6}
                  activeOpacity={0.75}
                >
                  <Ionicons name="expand-outline" size={13} color={accentColor} />
                  <Text style={[styles.fullTextBtnLabel, { color: accentColor }]}>查看全文</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}

      {/* 安全外链卡片 */}
      {item.kind === 'link' && (
        <View style={styles.rowLayout}>
          <View style={[styles.iconSlot, { backgroundColor: accentSoftBg }]}>
            <Ionicons name="link-outline" size={19} color={accentColor} />
          </View>
          <View style={styles.metaCol}>
            <Text style={[styles.itemTitle, { color: theme.text }]} numberOfLines={1}>
              {primaryLink?.host || '网页链接'}
            </Text>
            <Text style={[styles.linkUrl, { color: accentColor }]} numberOfLines={2}>
              {primaryLink?.url || item.content}
            </Text>
            {Boolean(item.content && primaryLink && item.content.trim() !== primaryLink.url) && (
              <Text style={[styles.captionText, { color: theme.textSecondary }]} numberOfLines={2}>
                {item.content}
              </Text>
            )}
          </View>
        </View>
      )}

      {/* 图片卡片 */}
      {item.kind === 'image' && att && (
        <View style={styles.imageBlock}>
          <Image
            source={{ uri: resolvedAttachmentUrl }}
            style={[styles.imageThumb, { backgroundColor: theme.backgroundElement }]}
            contentFit="cover"
            transition={150}
          />
          <View style={styles.imageMetaRow}>
            <Text style={[styles.imageName, { color: theme.text }]} numberOfLines={1} ellipsizeMode="middle">
              {att.originalName}
            </Text>
            <Text style={[styles.monoSize, { color: theme.textSecondary }]}>
              {formatBytes(att.size)}
            </Text>
          </View>
        </View>
      )}

      {/* 文件卡片 */}
      {item.kind === 'file' && att && fileIcon && (
        <View style={styles.rowLayout}>
          <View style={[styles.iconSlot, { backgroundColor: theme.backgroundElement }]}>
            <Ionicons name={fileIcon.name} size={20} color={fileIcon.color} />
          </View>
          <View style={styles.metaCol}>
            <Text style={[styles.itemTitle, { color: theme.text }]} numberOfLines={1} ellipsizeMode="middle">
              {att.originalName}
            </Text>
            <Text style={[styles.monoSize, { color: theme.textSecondary }]} numberOfLines={1}>
              {[formatBytes(att.size), att.folderName || null].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.previewPillBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
            onPress={() => onPressItem(item)}
            hitSlop={6}
            activeOpacity={0.75}
          >
            <Text style={[styles.previewPillText, { color: theme.text }]}>预览</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 底部轻操作栏：保留直达转永久、转为正式笔记与快捷复制 */}
      <View style={styles.cardActionsRow}>
        <View style={styles.cardActionsLeft}>
          {isTemp && onPromote ? (
            <TouchableOpacity
              style={styles.secondaryActionBtn}
              onPress={() => onPromote(item)}
              hitSlop={6}
              activeOpacity={0.75}
            >
              <Text style={[styles.secondaryActionText, { color: theme.textSecondary }]}>转永久</Text>
            </TouchableOpacity>
          ) : null}
          {!item.convertedNoteId && onConvertToNote ? (
            <TouchableOpacity
              style={styles.primaryTextActionBtn}
              onPress={() => onConvertToNote(item)}
              hitSlop={6}
              activeOpacity={0.75}
            >
              <Text style={[styles.primaryTextActionLabel, { color: accentColor }]}>转为正式笔记</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          style={styles.copyIconInlineBtn}
          onPress={() => onCopyQuick(item)}
          hitSlop={8}
          activeOpacity={0.7}
          accessibilityLabel="复制内容或链接"
        >
          <Ionicons name="copy-outline" size={14} color={theme.textSecondary} />
          <Text style={[styles.copyInlineText, { color: theme.textSecondary }]}>复制</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 12,
    marginBottom: 11,
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
    gap: 8,
  },
  topRightMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewPillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  previewPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#f1f5f9',
  },
  cardActionsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  secondaryActionBtn: {
    paddingVertical: 2,
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '500',
  },
  primaryTextActionBtn: {
    paddingVertical: 2,
  },
  primaryTextActionLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  copyIconInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  copyInlineText: {
    fontSize: 12,
    fontWeight: '500',
  },
  textBlock: {
    gap: 8,
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 22,
  },
  textActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  inlineLinkPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    maxWidth: '100%',
  },
  inlineLinkText: {
    fontSize: 12,
    fontWeight: '500',
  },
  fullTextBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  fullTextBtnLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  rowLayout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconSlot: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaCol: {
    flex: 1,
    gap: 3,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  linkUrl: {
    fontSize: 13,
    lineHeight: 18,
  },
  captionText: {
    fontSize: 12,
    lineHeight: 17,
  },
  quickIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageBlock: {
    gap: 8,
  },
  imageThumb: {
    width: '100%',
    height: 180,
    borderRadius: 10,
  },
  imageMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  imageName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  fileSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monoSize: {
    fontSize: 12,
    fontFamily: MonoFont,
  },
  folderTag: {
    fontSize: 11,
    flexShrink: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  timeText: {
    fontSize: 11,
    fontFamily: MonoFont,
  },
  footerBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  convertedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  convertedText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#059669',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    fontFamily: MonoFont,
  },
});

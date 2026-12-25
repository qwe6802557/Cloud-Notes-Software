import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { QuickMemoItem, resolveQuickMemoUrl } from '../api/quickNotesApi';
import { Daylight, EditorialShadow, MonoFont } from '../constants/theme';
import { useTheme } from '../hooks/use-theme';
import {
  computeRemainingSeconds,
  extractSafeLinks,
  formatBytes,
  formatCountdown,
  shouldShowFullTextEntry,
} from '../utils/quickNoteHelper';

/**
 * 倒计时徽标：由页面级单一秒表驱动 nowMs，避免列表内每张卡片各自启动 setInterval
 */
export function CountdownBadge({
  expireAt,
  fallbackSeconds,
  serverOffsetMs = 0,
  nowMs,
}: {
  expireAt: string | null;
  fallbackSeconds?: number | null;
  serverOffsetMs?: number;
  nowMs?: number;
}) {
  const remaining = expireAt
    ? computeRemainingSeconds(expireAt, serverOffsetMs, nowMs)
    : (fallbackSeconds ?? null);

  const isUrgent = remaining !== null && remaining <= 60;
  const bgColor = isUrgent ? Daylight.crimsonTint : Daylight.amberTint;
  const borderColor = isUrgent ? Daylight.crimsonBorder : Daylight.amberBorder;
  const fgColor = isUrgent ? Daylight.crimson : Daylight.amber;

  return (
    <View style={[styles.statusBadge, { backgroundColor: bgColor, borderColor }]}>
      <Ionicons name="time-outline" size={11} color={fgColor} />
      <Text style={[styles.statusBadgeText, { color: fgColor }]}>
        {remaining !== null ? `${formatCountdown(remaining)} 后清理` : '20分钟临时'}
      </Text>
    </View>
  );
}

function getFileIconSpec(filename = '', mimetype = '') {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext) ||
    mimetype.startsWith('image/')
  ) {
    return { name: 'image-outline' as const, color: Daylight.brandCta };
  }
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'md'].includes(ext) || mimetype.includes('pdf')) {
    return { name: 'document-text-outline' as const, color: Daylight.amber };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return { name: 'archive-outline' as const, color: Daylight.emerald };
  }
  if (
    ['mp4', 'mov', 'avi', 'mp3', 'wav'].includes(ext) ||
    mimetype.startsWith('video/') ||
    mimetype.startsWith('audio/')
  ) {
    return { name: 'film-outline' as const, color: Daylight.crimson };
  }
  if (['js', 'ts', 'tsx', 'py', 'json', 'html', 'css'].includes(ext)) {
    return { name: 'code-slash-outline' as const, color: Daylight.emerald };
  }
  return { name: 'document-outline' as const, color: Daylight.inkSecondary };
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
  nowMs?: number;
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
  nowMs,
  onPressItem,
  onLongPressItem,
  onCopyQuick,
  onPromote,
  onConvertToNote,
  onOpenFullText,
  onOpenConvertedNote,
}: QuickMemoCardProps) {
  const theme = useTheme();
  const accentColor = theme.primary;
  const accentSoftBg = theme.primaryLight;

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
        EditorialShadow.card,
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
      <View style={styles.topMetaRow}>
        {isTemp ? (
          <CountdownBadge
            expireAt={item.expireAt}
            fallbackSeconds={item.remainingSeconds}
            serverOffsetMs={serverOffsetMs}
            nowMs={nowMs}
          />
        ) : (
          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor: Daylight.emeraldTint,
                borderColor: Daylight.emeraldBorder,
              },
            ]}
          >
            <View style={[styles.statusDot, { backgroundColor: Daylight.emerald }]} />
            <Text style={[styles.statusBadgeText, { color: Daylight.emeraldInk }]}>永久保存</Text>
          </View>
        )}

        <View style={styles.topRightMeta}>
          {Boolean(item.convertedNoteId) && (
            <TouchableOpacity
              style={[styles.convertedBadge, { backgroundColor: Daylight.emeraldTint }]}
              onPress={() => onOpenConvertedNote(item.convertedNoteId!)}
              hitSlop={6}
              activeOpacity={0.75}
            >
              <Ionicons name="checkmark-circle-outline" size={12} color={Daylight.emerald} />
              <Text style={styles.convertedText}>已转存</Text>
            </TouchableOpacity>
          )}
          <Text style={[styles.timeText, { color: theme.textSecondary }]}>{timeLabel}</Text>
        </View>
      </View>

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
    borderTopColor: Daylight.subtle,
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
  monoSize: {
    fontSize: 12,
    fontFamily: MonoFont,
  },
  timeText: {
    fontSize: 11,
    fontFamily: MonoFont,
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
    color: Daylight.emerald,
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

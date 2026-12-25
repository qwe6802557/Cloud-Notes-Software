import React from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { QuickMemoItem, QuickMemoStorageType } from '../../../api/quickNotesApi';
import QuickMemoCard, { CountdownBadge } from '../../../components/QuickMemoCard';
import { Daylight, EditorialShadow } from '../../../constants/theme';
import { useTheme } from '../../../hooks/use-theme';
import { QuickVirtualFolder, formatBytes } from '../../../utils/quickNoteHelper';
import { stashStyles as styles } from '../stash.styles';

export function StashSkeleton() {
  const theme = useTheme();
  return (
    <View style={styles.skeletonWrap}>
      {[1, 2, 3, 4].map(idx => (
        <View
          key={idx}
          style={[styles.skeletonCard, { backgroundColor: theme.card, borderColor: theme.border }]}
        >
          <View style={[styles.skeletonLineLg, { backgroundColor: theme.backgroundElement }]} />
          <View style={[styles.skeletonLineMd, { backgroundColor: theme.backgroundElement }]} />
          <View style={[styles.skeletonLineSm, { backgroundColor: theme.backgroundElement }]} />
        </View>
      ))}
    </View>
  );
}

interface StashFolderViewProps {
  accentColor: string;
  folders: QuickVirtualFolder[];
  files: QuickMemoItem[];
  serverOffsetMs: number;
  nowMs: number;
  isRefreshing: boolean;
  onRefresh: () => void;
  onEnterFolder: (fullPath: string, scope: QuickMemoStorageType) => void;
  onFolderLongPress: (folder: QuickVirtualFolder) => void;
  onPressItem: (item: QuickMemoItem) => void;
  onLongPressItem: (item: QuickMemoItem) => void;
  onCopyQuick: (item: QuickMemoItem) => void;
  onOpenFullText: (item: QuickMemoItem) => void;
  onOpenConvertedNote: (noteId: string) => void;
}

export default function StashFolderView({
  accentColor,
  folders,
  files,
  serverOffsetMs,
  nowMs,
  isRefreshing,
  onRefresh,
  onEnterFolder,
  onFolderLongPress,
  onPressItem,
  onLongPressItem,
  onCopyQuick,
  onOpenFullText,
  onOpenConvertedNote,
}: StashFolderViewProps) {
  const theme = useTheme();

  return (
    <ScrollView
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          tintColor={accentColor}
          colors={[Daylight.brandCta]}
        />
      }
    >
      {folders.map(folder => (
        <TouchableOpacity
          key={folder.key}
          style={[
            styles.folderCard,
            EditorialShadow.card,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}
          onPress={() => onEnterFolder(folder.fullPath, folder.storageType)}
          onLongPress={() => onFolderLongPress(folder)}
          delayLongPress={400}
          activeOpacity={0.75}
        >
          <View style={styles.folderIconSlot}>
            <Ionicons name="folder" size={22} color={Daylight.amber} />
          </View>
          <View style={styles.folderMeta}>
            <Text style={[styles.folderTitle, { color: theme.text }]} numberOfLines={1}>
              {folder.name}
            </Text>
            <View style={styles.folderSubRow}>
              <Text style={[styles.folderSize, { color: theme.textSecondary }]}>
                {folder.items.length} 个文件 · {formatBytes(folder.totalSize)}
              </Text>
              {folder.storageType === 'temp' ? (
                <CountdownBadge
                  expireAt={folder.minExpireAt}
                  fallbackSeconds={folder.minRemaining}
                  serverOffsetMs={serverOffsetMs}
                  nowMs={nowMs}
                />
              ) : (
                <View style={styles.permFolderBadge}>
                  <Text style={styles.permFolderText}>永久</Text>
                </View>
              )}
            </View>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
        </TouchableOpacity>
      ))}

      {files.map(item => (
        <QuickMemoCard
          key={item._id || item.id}
          item={item}
          serverOffsetMs={serverOffsetMs}
          nowMs={nowMs}
          onPressItem={onPressItem}
          onLongPressItem={onLongPressItem}
          onCopyQuick={onCopyQuick}
          onOpenFullText={onOpenFullText}
          onOpenConvertedNote={onOpenConvertedNote}
        />
      ))}

      {folders.length === 0 && files.length === 0 && (
        <View style={styles.emptyContainer}>
          <View style={[styles.emptyIconCircle, { backgroundColor: theme.backgroundElement }]}>
            <Ionicons name="folder-open-outline" size={32} color={theme.textSecondary} />
          </View>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>当前目录为空</Text>
          <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
            点击左下角附件按钮上传文件或文件夹
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

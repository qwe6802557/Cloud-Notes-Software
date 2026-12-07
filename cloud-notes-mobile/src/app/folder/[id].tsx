import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as notesApi from '../../api/notesApi';
import { Note } from '../../api/types';
import { Daylight, EditorialShadow, MonoFont } from '../../constants/theme';
import * as cryptoVault from '../../utils/cryptoVault';
import { mobileSyncManager } from '../../utils/storage/mobileSyncManager';
import ActionContextSheet, { triggerHaptic } from '../../components/ActionContextSheet';
import TextPromptModal from '../../components/TextPromptModal';
import MoveNoteBottomSheet from '../../components/MoveNoteBottomSheet';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../../constants/Config';
import {
  buildNoteFolderActionItems,
  copyNoteWikiLink,
  deleteNoteOrFolder,
  showNotice,
  toggleItemEncryption,
} from '../../utils/noteContextActions';
import {
  formatEditorialDate,
  parseDisplayTitle,
  resolveNoteExcerpt,
} from '../../utils/noteSnippet';
import {
  extractEntityId,
  markNotebookSelected,
  markNotesDataDirty,
  normalizeRouteParam,
} from '../../utils/notebookNavigationHelper';

export default function FolderDetailScreen() {
  const router = useRouter();
  const {
    id: rawFolderId,
    title: rawInitialTitle,
    notebookId: rawInitialNotebookId,
    notebookName: rawInitialNotebookName,
  } = useLocalSearchParams<{
    id: string | string[];
    title?: string | string[];
    notebookId?: string | string[];
    notebookName?: string | string[];
  }>();

  const folderId = normalizeRouteParam(rawFolderId) || '';
  const initialTitle = normalizeRouteParam(rawInitialTitle);
  const initialNotebookId = extractEntityId(normalizeRouteParam(rawInitialNotebookId)) || '';
  const notebookName = normalizeRouteParam(rawInitialNotebookName) || '笔记本';

  const [folderTitle, setFolderTitle] = useState(initialTitle || '文件夹');
  const [notebookId, setNotebookId] = useState(initialNotebookId);
  const notebookIdRef = useRef(initialNotebookId);
  const folderTitleRef = useRef(initialTitle || '文件夹');
  const fetchSeqRef = useRef(0);
  const [childItems, setChildItems] = useState<Note[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (initialNotebookId) {
        notebookIdRef.current = initialNotebookId;
        setNotebookId(initialNotebookId);
      }
      if (initialTitle) {
        folderTitleRef.current = initialTitle;
        setFolderTitle(initialTitle);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [folderId, initialNotebookId, initialTitle]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  // 长按菜单与协同弹窗状态
  const [contextItem, setContextItem] = useState<Note | null>(null);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [moveTargetNote, setMoveTargetNote] = useState<Note | null>(null);
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [pendingEncryptItem, setPendingEncryptItem] = useState<Note | null>(null);
  const [promptConfig, setPromptConfig] = useState<{
    mode: 'rename' | 'create_folder';
    item: Note;
    title: string;
    placeholder: string;
    defaultValue: string;
  } | null>(null);

  // 加载当前文件夹详情与内部笔记/子文件夹
  const loadFolderData = useCallback(async (isRefresh = false) => {
    if (!folderId) return;

    const fetchSeq = ++fetchSeqRef.current;

    try {
      if (isRefresh) setIsRefreshing(true);
      else setIsLoading(true);

      let currentNbId = notebookIdRef.current || initialNotebookId;
      const currentTitle = folderTitleRef.current;

      // 若未传入笔记本信息，补充拉取该文件夹本身的详情以获取其所属笔记本
      if (!currentNbId || !currentTitle || currentTitle === '文件夹') {
        const folderDetailRes = await notesApi.getNoteDetail(folderId).catch(() => null);
        if (fetchSeq !== fetchSeqRef.current) return;
        if (folderDetailRes && folderDetailRes.code === 200 && folderDetailRes.data) {
          if (folderDetailRes.data.title) {
            folderTitleRef.current = folderDetailRes.data.title;
            setFolderTitle(folderDetailRes.data.title);
          }
          const resolvedNbId = extractEntityId(folderDetailRes.data.notebookId);
          if (resolvedNbId) {
            currentNbId = resolvedNbId;
            notebookIdRef.current = resolvedNbId;
            setNotebookId(resolvedNbId);
          }
        }
      }

      // 拉取文件夹内的子项 (parentId = folderId)
      if (currentNbId) {
        const res = await notesApi.getNotebookNotes(currentNbId, {
          parentId: folderId,
        });
        if (fetchSeq !== fetchSeqRef.current) return;

        if (res.code === 200 && Array.isArray(res.data)) {
          setChildItems(res.data);
        }
      }
    } catch (e: any) {
      console.warn('Load folder children error:', e?.message);
    } finally {
      if (fetchSeq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [folderId, initialNotebookId]);

  useFocusEffect(
    useCallback(() => {
      void loadFolderData();
    }, [loadFolderData])
  );

  useEffect(() => {
    if (refreshTick <= 0) return;
    const timer = setTimeout(() => {
      void loadFolderData(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshTick, loadFolderData]);

  const toggleStar = async (item: Note) => {
    const newStatus = !item.isStarred;
    setChildItems(prev =>
      prev.map(n => (n._id === item._id ? { ...n, isStarred: newStatus } : n))
    );
    try {
      await notesApi.updateNoteStarred(item._id, newStatus);
    } catch (e: any) {
      if (!e?.status) {
        await mobileSyncManager.queueOfflineAction(item._id, 'star', { isStarred: newStatus });
        return;
      }
      setChildItems(prev =>
        prev.map(n => (n._id === item._id ? { ...n, isStarred: !newStatus } : n))
      );
    }
  };

  const handleToggleEncryption = async (item: Note) => {
    await toggleItemEncryption(item, {
      onRequireVaultUnlock: () => {
        setPendingEncryptItem(item);
        setShowVaultModal(true);
      },
      onSuccess: () => {
        setRefreshTick(v => v + 1);
      },
    });
  };

  const handleItemLongPress = (item: Note) => {
    triggerHaptic('light');
    setContextItem(item);
  };

  const filteredItems = childItems.filter(item => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (item.title && item.title.toLowerCase().includes(q)) ||
      (item.excerpt && item.excerpt.toLowerCase().includes(q)) ||
      (item.content && item.content.toLowerCase().includes(q))
    );
  });

  const renderItem = ({ item }: { item: Note }) => {
    const isSubFolder = item.type === 'folder';
    const { title: displayTitle } = parseDisplayTitle(item.title);
    const excerpt = resolveNoteExcerpt(item);
    const dateLabel = formatEditorialDate(item.updatedAt || item.createdAt);

    if (isSubFolder) {
      return (
        <TouchableOpacity
          style={styles.folderRowCard}
          onPress={() =>
            router.push({
              pathname: '/folder/[id]',
              params: {
                id: item._id,
                title: item.title,
                notebookId: item.notebookId || notebookId,
                notebookName,
              },
            })
          }
          onLongPress={() => handleItemLongPress(item)}
          delayLongPress={400}
          activeOpacity={0.75}
        >
          <View style={styles.folderRowLeft}>
            <View style={styles.folderRowIconWrap}>
              <Ionicons name="folder-outline" size={17} color={Daylight.brandCta} />
            </View>
            <Text style={styles.folderRowTitle} numberOfLines={1}>
              {displayTitle || '未命名文件夹'}
            </Text>
          </View>
          <View style={styles.folderRowRight}>
            <View style={styles.folderCountPill}>
              <Text style={styles.folderCountText}>{item.childCount ?? 0} 项</Text>
            </View>
            <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
          </View>
        </TouchableOpacity>
      );
    }

    const linkCount = (item.backlinkCount || 0) + (item.outlinkCount || 0);
    const metaParts = [dateLabel];
    if (item.isEncrypted) {
      metaParts.push('AES-256');
    } else if (linkCount > 0) {
      metaParts.push(`${linkCount} 双链`);
    }

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() =>
          router.push({
            pathname: '/note/[id]',
            params: { id: item._id },
          })
        }
        onLongPress={() => handleItemLongPress(item)}
        delayLongPress={400}
        activeOpacity={0.75}
      >
        {item.isEncrypted ? (
          <View style={styles.encryptedPill}>
            <Ionicons name="lock-closed" size={11} color={Daylight.amberInk} />
            <Text style={styles.encryptedPillText}>安全箱已加密</Text>
          </View>
        ) : null}

        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {displayTitle || '无标题笔记'}
          </Text>
          <TouchableOpacity
            onPress={() => toggleStar(item)}
            style={styles.starButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons
              name={item.isStarred ? 'star' : 'star-outline'}
              size={17}
              color={item.isStarred ? Daylight.amber : Daylight.borderStrong}
            />
          </TouchableOpacity>
        </View>

        {item.isEncrypted && !cryptoVault.hasSessionKey() ? (
          <Text style={styles.cardSnippet} numberOfLines={2}>
            私密内容（端到端加密保护）
          </Text>
        ) : excerpt ? (
          <Text style={styles.cardSnippet} numberOfLines={2}>
            {excerpt}
          </Text>
        ) : null}

        <View style={styles.cardFooter}>
          <Text style={styles.cardDate}>{metaParts.filter(Boolean).join(' · ')}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen
        options={{
          headerTitle: folderTitle,
          headerBackTitle: '返回',
        }}
      />

      {/* 面包屑导航条（含右侧等宽篇数胶囊） */}
      <View style={styles.breadcrumbCard}>
        <View style={styles.breadcrumbTrail}>
          <TouchableOpacity
            style={styles.breadcrumbItem}
            onPress={() => router.replace('/(tabs)')}
          >
            <Text style={styles.breadcrumbLink}>全部笔记本</Text>
          </TouchableOpacity>
          <Text style={styles.breadcrumbSlash}>/</Text>
          <TouchableOpacity
            style={styles.breadcrumbItem}
            disabled={!notebookId}
            onPress={async () => {
              if (!notebookId) return;
              await AsyncStorage.setItem(Config.storageKeys.activeNotebookId, notebookId);
              const { selectionSeq } = markNotebookSelected(notebookId);
              router.navigate({
                pathname: '/(tabs)',
                params: {
                  notebookId,
                  nbSelectSeq: String(selectionSeq),
                },
              });
            }}
          >
            <Text style={notebookId ? styles.breadcrumbLink : styles.breadcrumbText} numberOfLines={1}>
              {parseDisplayTitle(notebookName).title}
            </Text>
          </TouchableOpacity>
          <Text style={styles.breadcrumbSlash}>/</Text>
          <Text style={styles.breadcrumbCurrent} numberOfLines={1}>
            {parseDisplayTitle(folderTitle).title}
          </Text>
        </View>
        <View style={styles.statsPill}>
          <Text style={styles.statsText}>{childItems.length} 项</Text>
        </View>
      </View>

      {/* 搜索框 */}
      <View style={styles.searchBar}>
        <Ionicons name="search" size={16} color={Daylight.inkMuted} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="搜索此文件夹内的笔记..."
          placeholderTextColor={Daylight.inkMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          clearButtonMode="while-editing"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Ionicons name="close-circle" size={16} color={Daylight.inkMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* 列表 */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#1890ff" />
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={item => item._id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadFolderData(true)}
              colors={['#1890ff']}
              tintColor="#1890ff"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="folder-open-outline" size={56} color="#cbd5e1" />
              <Text style={styles.emptyTitle}>文件夹为空</Text>
              <Text style={styles.emptyDesc}>
                {searchQuery
                  ? '未找到符合条件的笔记'
                  : '点击右下角按钮在此文件夹内创建新笔记'}
              </Text>
            </View>
          }
        />
      )}

      {/* 新建笔记浮动按钮 (FAB) */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() =>
          router.push({
            pathname: '/note/edit',
            params: {
              notebookId,
              parentId: folderId,
            },
          })
        }
        activeOpacity={0.85}
      >
        <Ionicons name="add" size={28} color="#ffffff" />
      </TouchableOpacity>

      {moveTargetNote && (
        <MoveNoteBottomSheet
          visible={showMoveModal}
          noteId={moveTargetNote._id}
          noteTitle={moveTargetNote.title || ''}
          isFolder={moveTargetNote.type === 'folder'}
          currentNotebookId={moveTargetNote.notebookId || notebookId || undefined}
          currentParentId={moveTargetNote.parentId}
          onClose={() => {
            setShowMoveModal(false);
            setMoveTargetNote(null);
          }}
          onSuccess={() => {
            markNotesDataDirty();
            void loadFolderData(true);
            showNotice('成功', '已移动到新位置');
          }}
        />
      )}

      <VaultUnlockModal
        visible={showVaultModal}
        onClose={() => {
          setShowVaultModal(false);
          setPendingEncryptItem(null);
        }}
        onSuccess={() => {
          setShowVaultModal(false);
          if (pendingEncryptItem) {
            void handleToggleEncryption(pendingEncryptItem);
            setPendingEncryptItem(null);
          }
        }}
      />

      <ActionContextSheet
        visible={Boolean(contextItem)}
        title={
          contextItem?.title ||
          (contextItem?.type === 'folder' ? '未命名文件夹' : '无标题笔记')
        }
        subtitle={`${notebookName} / ${folderTitle}`}
        items={
          contextItem
            ? buildNoteFolderActionItems(contextItem, {
                onToggleStar: target => {
                  void toggleStar(target);
                },
                onCopyWikiLink: target => {
                  void copyNoteWikiLink(target.title);
                },
                onNewNoteInFolder: folder => {
                  router.push({
                    pathname: '/note/edit',
                    params: {
                      notebookId: folder.notebookId || notebookId || '',
                      parentId: folder._id,
                    },
                  });
                },
                onNewSubfolder: folder => {
                  setPromptConfig({
                    mode: 'create_folder',
                    item: folder,
                    title: '新建子文件夹',
                    placeholder: '请输入子文件夹名称',
                    defaultValue: '',
                  });
                },
                onRename: target => {
                  setPromptConfig({
                    mode: 'rename',
                    item: target,
                    title: target.type === 'folder' ? '重命名文件夹' : '重命名笔记',
                    placeholder: '请输入新名称',
                    defaultValue: target.title || '',
                  });
                },
                onMove: target => {
                  setMoveTargetNote(target);
                  setShowMoveModal(true);
                },
                onToggleEncryption: target => {
                  void handleToggleEncryption(target);
                },
                onDelete: target => {
                  void deleteNoteOrFolder(target, () => {
                    setRefreshTick(v => v + 1);
                  });
                },
              })
            : []
        }
        onClose={() => setContextItem(null)}
      />

      <TextPromptModal
        visible={Boolean(promptConfig)}
        title={promptConfig?.title || ''}
        placeholder={promptConfig?.placeholder}
        defaultValue={promptConfig?.defaultValue}
        confirmLabel="确定"
        onClose={() => setPromptConfig(null)}
        onConfirm={async value => {
          if (!promptConfig) return;
          const target = promptConfig.item;
          try {
            if (promptConfig.mode === 'rename') {
              await notesApi.updateNote(target._id, { title: value });
            } else {
              await notesApi.createNote({
                title: value,
                content: '',
                type: 'folder',
                notebookId: target.notebookId || notebookId || '',
                parentId: target._id,
              });
            }
            markNotesDataDirty();
            void loadFolderData(true);
          } catch (err: any) {
            showNotice('操作失败', err?.message || '网络异常');
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Daylight.canvas,
  },
  breadcrumbCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Daylight.border,
    gap: 8,
    ...EditorialShadow.card,
  },
  breadcrumbTrail: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  breadcrumbItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  breadcrumbLink: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  breadcrumbText: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    maxWidth: 92,
  },
  breadcrumbSlash: {
    fontSize: 12,
    color: Daylight.borderStrong,
    marginHorizontal: 5,
  },
  breadcrumbCurrent: {
    fontSize: 12,
    color: Daylight.inkPrimary,
    fontWeight: '700',
    flexShrink: 1,
  },
  statsPill: {
    backgroundColor: Daylight.subtle,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexShrink: 0,
  },
  statsText: {
    fontSize: 11,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    fontWeight: '600',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.subtle,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  searchIcon: {
    marginRight: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: Daylight.inkPrimary,
    paddingVertical: 0,
  },
  folderRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
  },
  folderRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  folderRowIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: Daylight.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  folderRowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    flex: 1,
  },
  folderRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  folderCountPill: {
    backgroundColor: Daylight.subtle,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  folderCountText: {
    fontSize: 11.5,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    fontWeight: '500',
  },
  encryptedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: Daylight.amberTint,
    borderWidth: 1,
    borderColor: Daylight.amberBorder,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 8,
  },
  encryptedPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.amberInk,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 108,
  },
  card: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    padding: 15,
    marginBottom: 11,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    flex: 1,
  },
  starButton: {
    padding: 2,
  },
  folderBadge: {
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  folderBadgeText: {
    fontSize: 11,
    color: Daylight.brandCta,
    fontWeight: '600',
  },
  cardSnippet: {
    fontSize: 13.5,
    color: Daylight.inkSecondary,
    lineHeight: 19,
    marginBottom: 10,
  },
  folderSnippet: {
    color: Daylight.inkMuted,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardDate: {
    fontSize: 11.5,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Daylight.inkSecondary,
    marginTop: 12,
    marginBottom: 6,
  },
  emptyDesc: {
    fontSize: 13,
    color: Daylight.inkMuted,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Daylight.brandCta,
    alignItems: 'center',
    justifyContent: 'center',
    ...EditorialShadow.fab,
  },
});

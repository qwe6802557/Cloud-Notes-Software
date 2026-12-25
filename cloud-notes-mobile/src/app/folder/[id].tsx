import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  SafeAreaView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../api/notesApi';
import { Note } from '../../api/types';
import { Config } from '../../constants/Config';
import { Daylight } from '../../constants/theme';
import { mobileSyncManager } from '../../utils/storage/mobileSyncManager';
import ActionContextSheet from '../../components/ActionContextSheet';
import TextPromptModal from '../../components/TextPromptModal';
import MoveNoteBottomSheet from '../../components/MoveNoteBottomSheet';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import { parseDisplayTitle } from '../../utils/noteSnippet';
import {
  extractEntityId,
  markNotebookSelected,
  normalizeRouteParam,
} from '../../utils/notebookNavigationHelper';
import { getErrorMessage, getHttpStatus } from '../../utils/uiFeedback';
import NoteListCard, { NoteListItem } from '../../features/notes/components/NoteListCard';
import { useNoteItemActions } from '../../features/notes/hooks/useNoteItemActions';
import { notesListStyles as styles } from '../../features/notes/notesList.styles';

const keyExtractor = (item: Note) => item._id;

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
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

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

  const loadFolderData = useCallback(
    async (isRefresh = false) => {
      if (!folderId) return;
      const fetchSeq = ++fetchSeqRef.current;

      try {
        if (isRefresh) setIsRefreshing(true);
        else setIsLoading(true);

        let currentNbId = notebookIdRef.current || initialNotebookId;
        const currentTitle = folderTitleRef.current;

        if (!currentNbId || !currentTitle || currentTitle === '文件夹') {
          const folderDetailRes = await notesApi.getNoteDetail(folderId).catch(() => null);
          if (fetchSeq !== fetchSeqRef.current) return;
          if (folderDetailRes?.code === 200 && folderDetailRes.data) {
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

        if (currentNbId) {
          const res = await notesApi.getNotebookNotes(currentNbId, { parentId: folderId });
          if (fetchSeq !== fetchSeqRef.current) return;
          if (res.code === 200 && Array.isArray(res.data)) {
            setChildItems(res.data);
          }
        }
      } catch (err: unknown) {
        console.warn('Load folder children error:', getErrorMessage(err));
      } finally {
        if (fetchSeq === fetchSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [folderId, initialNotebookId]
  );

  useFocusEffect(
    useCallback(() => {
      void loadFolderData();
    }, [loadFolderData])
  );

  const toggleStar = useCallback(async (item: { _id?: string; id?: string; isStarred?: boolean }) => {
    const targetId = item._id || item.id;
    if (!targetId) return;
    const newStatus = !item.isStarred;
    setChildItems(prev => prev.map(n => (n._id === targetId ? { ...n, isStarred: newStatus } : n)));
    try {
      await notesApi.updateNoteStarred(targetId, newStatus);
    } catch (err: unknown) {
      if (!getHttpStatus(err)) {
        await mobileSyncManager.queueOfflineAction(targetId, 'star', { isStarred: newStatus });
        return;
      }
      setChildItems(prev =>
        prev.map(n => (n._id === targetId ? { ...n, isStarred: !newStatus } : n))
      );
    }
  }, []);

  const reloadForce = useCallback(() => {
    void loadFolderData(true);
  }, [loadFolderData]);

  const resolveSubtitle = useCallback(
    () => `${parseDisplayTitle(notebookName).title} / ${parseDisplayTitle(folderTitle).title}`,
    [notebookName, folderTitle]
  );

  const actions = useNoteItemActions({
    fallbackNotebookId: notebookId,
    resolveSubtitle,
    onToggleStar: toggleStar,
    onReload: reloadForce,
  });

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return childItems;
    return childItems.filter(
      item =>
        item.title?.toLowerCase().includes(q) ||
        item.excerpt?.toLowerCase().includes(q) ||
        item.content?.toLowerCase().includes(q)
    );
  }, [childItems, searchQuery]);

  const handlePressFolder = useCallback(
    (item: NoteListItem) => {
      const sub = item as Note;
      router.push({
        pathname: '/folder/[id]',
        params: {
          id: sub._id,
          title: sub.title,
          notebookId: sub.notebookId || notebookId,
          notebookName,
        },
      });
    },
    [router, notebookId, notebookName]
  );

  const handlePressNote = useCallback(
    (noteId: string) => {
      router.push({ pathname: '/note/[id]', params: { id: noteId } });
    },
    [router]
  );

  const renderItem = useCallback(
    ({ item }: { item: Note }) => (
      <NoteListCard
        item={item}
        showNotebookInMeta={false}
        showEncryptedPlaceholder
        onPressFolder={handlePressFolder}
        onPressNote={handlePressNote}
        onLongPress={actions.handleItemLongPress}
        onToggleStar={target => void toggleStar(target)}
      />
    ),
    [handlePressFolder, handlePressNote, actions.handleItemLongPress, toggleStar]
  );

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ headerTitle: folderTitle, headerBackTitle: '返回' }} />

      <View style={styles.breadcrumbCard}>
        <View style={styles.breadcrumbTrail}>
          <TouchableOpacity style={styles.breadcrumbItem} onPress={() => router.replace('/(tabs)')}>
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
                params: { notebookId, nbSelectSeq: String(selectionSeq) },
              });
            }}
          >
            <Text
              style={notebookId ? styles.breadcrumbLink : styles.breadcrumbText}
              numberOfLines={1}
            >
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

      <View style={styles.folderSearchBar}>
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

      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Daylight.brandAccent} />
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={9}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={reloadForce}
              colors={[Daylight.brandAccent]}
              tintColor={Daylight.brandAccent}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="folder-open-outline" size={56} color={Daylight.borderStrong} />
              <Text style={styles.emptyTitle}>文件夹为空</Text>
              <Text style={styles.emptyDesc}>
                {searchQuery ? '未找到符合条件的笔记' : '点击右下角按钮在此文件夹内创建新笔记'}
              </Text>
            </View>
          }
        />
      )}

      <TouchableOpacity
        style={styles.fab}
        onPress={() =>
          router.push({
            pathname: '/note/edit',
            params: { notebookId, parentId: folderId },
          })
        }
        activeOpacity={0.85}
        accessibilityLabel="在此文件夹新建笔记"
      >
        <Ionicons name="add" size={28} color="#ffffff" />
      </TouchableOpacity>

      {actions.moveTargetNote && (
        <MoveNoteBottomSheet
          visible={actions.showMoveModal}
          noteId={actions.moveTargetNote._id || actions.moveTargetNote.id || ''}
          noteTitle={actions.moveTargetNote.title || ''}
          isFolder={actions.moveTargetNote.type === 'folder'}
          currentNotebookId={actions.moveTargetNote.notebookId || notebookId || undefined}
          currentParentId={actions.moveTargetNote.parentId}
          onClose={actions.closeMoveModal}
          onSuccess={actions.handleMoveSuccess}
        />
      )}

      <VaultUnlockModal
        visible={actions.showVaultModal}
        onClose={actions.closeVaultModal}
        onSuccess={actions.handleVaultUnlockSuccess}
      />

      <ActionContextSheet
        visible={Boolean(actions.contextSheet)}
        title={actions.contextSheet?.title}
        subtitle={actions.contextSheet?.subtitle}
        items={actions.contextSheet?.items || []}
        onClose={actions.closeContextSheet}
      />

      <TextPromptModal
        visible={Boolean(actions.promptConfig)}
        title={actions.promptConfig?.title || ''}
        placeholder={actions.promptConfig?.placeholder}
        defaultValue={actions.promptConfig?.defaultValue}
        confirmLabel="确定"
        onClose={actions.closePrompt}
        onConfirm={value => void actions.handlePromptConfirm(value)}
      />
    </SafeAreaView>
  );
}

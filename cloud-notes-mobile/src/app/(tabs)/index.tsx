import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Daylight, HeaderDotOverlayStyle } from '../../constants/theme';
import { MobileBrandLogo } from '../../components/MobileBrandLogo';
import DaylightBackdrop from '../../components/DaylightBackdrop';
import SyncStatusPill from '../../components/SyncStatusPill';
import RAGKnowledgeModal from '../../components/RAGKnowledgeModal';
import MoveNoteBottomSheet from '../../components/MoveNoteBottomSheet';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import ActionContextSheet from '../../components/ActionContextSheet';
import TextPromptModal from '../../components/TextPromptModal';
import { parseDisplayTitle } from '../../utils/noteSnippet';
import NoteListCard, { NoteListItem } from '../../features/notes/components/NoteListCard';
import { useNoteItemActions } from '../../features/notes/hooks/useNoteItemActions';
import {
  WORKSPACE_FILTERS,
  useNotesWorkspace,
} from '../../features/notes/hooks/useNotesWorkspace';
import { notesListStyles as styles } from '../../features/notes/notesList.styles';

const keyExtractor = (item: NoteListItem) =>
  (item as { _id?: string; id?: string })._id || (item as { id?: string }).id || '';

export default function NotesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [showRAGModal, setShowRAGModal] = useState(false);

  const ws = useNotesWorkspace();
  const reloadForce = useCallback(() => {
    void ws.loadData(true);
  }, [ws]);

  const resolveSubtitle = useCallback(
    (item: { notebookId?: string }) =>
      ws.notebookNameMap.get(item.notebookId || '') || '默认笔记本',
    [ws.notebookNameMap]
  );

  const actions = useNoteItemActions({
    fallbackNotebookId: ws.scopedNotebookId || ws.defaultNotebookId,
    resolveSubtitle,
    onToggleStar: ws.toggleStar,
    onReload: reloadForce,
  });

  const handlePressFolder = useCallback(
    (item: NoteListItem) => {
      const folder = item as { _id?: string; title?: string; notebookId?: string; notebookName?: string };
      const rawNbName =
        folder.notebookName || ws.notebookNameMap.get(folder.notebookId || '') || '默认笔记本';
      router.push({
        pathname: '/folder/[id]',
        params: {
          id: folder._id || '',
          title: folder.title || '',
          notebookId: folder.notebookId || ws.scopedNotebookId || '',
          notebookName: rawNbName,
        },
      });
    },
    [router, ws.notebookNameMap, ws.scopedNotebookId]
  );

  const handlePressNote = useCallback(
    (noteId: string) => {
      router.push({ pathname: '/note/[id]', params: { id: noteId } });
    },
    [router]
  );

  const renderNoteCard = useCallback(
    ({ item }: { item: NoteListItem }) => {
      const rec = item as { notebookId?: string; notebookName?: string };
      const nbName =
        rec.notebookName || ws.notebookNameMap.get(rec.notebookId || '') || '默认笔记本';
      return (
        <NoteListCard
          item={item}
          notebookName={parseDisplayTitle(nbName).title}
          highlightQuery={ws.isSearching ? ws.searchQuery : ''}
          onPressFolder={handlePressFolder}
          onPressNote={handlePressNote}
          onLongPress={actions.handleItemLongPress}
          onToggleStar={target => void ws.toggleStar(target)}
        />
      );
    },
    [
      ws,
      handlePressFolder,
      handlePressNote,
      actions.handleItemLongPress,
    ]
  );

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 8) }]}>
      <View style={HeaderDotOverlayStyle} />
      <DaylightBackdrop />

      <View style={styles.workspaceHeader}>
        <View style={styles.workspaceHeaderLeft}>
          <MobileBrandLogo size={26} />
          <Text style={styles.workspaceTitle}>全部笔记</Text>
        </View>
        <View style={styles.workspaceHeaderRight}>
          <SyncStatusPill />
          <TouchableOpacity
            style={styles.ragAskBtn}
            onPress={() => setShowRAGModal(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="sparkles-outline" size={13} color={Daylight.brandCta} />
            <Text style={styles.ragAskBtnText}>全库 RAG</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color={Daylight.inkMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="搜索笔记、双链或全文..."
            placeholderTextColor={Daylight.inkMuted}
            value={ws.searchQuery}
            onChangeText={ws.handleSearchChange}
            clearButtonMode="while-editing"
          />
          {ws.searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => ws.handleSearchChange('')}>
              <Ionicons name="close-circle" size={16} color={Daylight.inkMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {ws.isSearching ? (
        <View style={styles.searchMetricsBar}>
          <View style={styles.searchMetricsLeft}>
            <Ionicons name="flash-outline" size={13} color={Daylight.brandCta} />
            <Text style={styles.searchMetricsText}>
              {ws.searchMetrics.latencyMs}ms · 全库命中 {ws.searchMetrics.total} 篇
            </Text>
          </View>
          <Text style={styles.searchMetricsTag}>离线引擎</Text>
        </View>
      ) : (
        <View style={styles.filterSection}>
          <View style={styles.filterPillsRow}>
            {WORKSPACE_FILTERS.map(tab => {
              const isActive = ws.activeFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.filterChip, isActive && styles.filterChipActive]}
                  onPress={() => ws.handleSelectFilter(tab.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {ws.scopedNotebook ? (
            <View style={styles.notebookScopeBanner}>
              <View style={styles.notebookScopeLeft}>
                <Ionicons
                  name={
                    parseDisplayTitle(ws.scopedNotebook.title || ws.scopedNotebook.name).isWarning
                      ? 'warning-outline'
                      : ws.scopedNotebook.isEncrypted
                      ? 'lock-closed-outline'
                      : 'folder-outline'
                  }
                  size={13}
                  color={ws.scopedNotebook.isEncrypted ? Daylight.amber : Daylight.brandCta}
                />
                <Text style={styles.notebookScopeText} numberOfLines={1}>
                  当前筛选：{parseDisplayTitle(ws.scopedNotebook.title || ws.scopedNotebook.name).title}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.notebookScopeClearBtn}
                onPress={ws.handleClearNotebookScope}
                hitSlop={6}
              >
                <Text style={styles.notebookScopeClearText}>查看全部</Text>
                <Ionicons name="close" size={13} color={Daylight.brandCta} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      )}

      {ws.isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Daylight.brandAccent} />
        </View>
      ) : (
        <FlatList
          data={ws.displayNotes}
          keyExtractor={keyExtractor}
          renderItem={renderNoteCard}
          contentContainerStyle={styles.listContent}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={9}
          refreshControl={
            <RefreshControl
              refreshing={ws.isRefreshing}
              onRefresh={reloadForce}
              colors={[Daylight.brandAccent]}
              tintColor={Daylight.brandAccent}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="document-text-outline" size={52} color={Daylight.borderStrong} />
              <Text style={styles.emptyTitle}>暂无匹配笔记</Text>
              <Text style={styles.emptyDesc}>
                {ws.isSearching
                  ? `未找到包含 "${ws.searchQuery}" 的笔记，可尝试拼音或更短词`
                  : '点击右下角按钮立即创建第一篇笔记'}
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
            params:
              ws.scopedNotebookId || ws.defaultNotebookId
                ? { notebookId: ws.scopedNotebookId || ws.defaultNotebookId || '' }
                : {},
          })
        }
        activeOpacity={0.85}
        accessibilityLabel="新建笔记"
      >
        <Ionicons name="add" size={26} color="#ffffff" />
      </TouchableOpacity>

      {showRAGModal && (
        <RAGKnowledgeModal
          visible={showRAGModal}
          onClose={() => setShowRAGModal(false)}
          defaultScope="all"
          currentNotebookId={ws.scopedNotebookId || undefined}
          currentNotebookName={
            ws.scopedNotebook
              ? parseDisplayTitle(ws.scopedNotebook.title || ws.scopedNotebook.name).title
              : undefined
          }
        />
      )}

      {actions.moveTargetNote && (
        <MoveNoteBottomSheet
          visible={actions.showMoveModal}
          noteId={actions.moveTargetNote._id || actions.moveTargetNote.id || ''}
          noteTitle={actions.moveTargetNote.title || ''}
          isFolder={actions.moveTargetNote.type === 'folder'}
          currentNotebookId={actions.moveTargetNote.notebookId || ws.scopedNotebookId || undefined}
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
    </View>
  );
}

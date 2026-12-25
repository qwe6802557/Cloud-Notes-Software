import React, { useCallback, useEffect, useRef } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QuickMemoItem } from '../../api/quickNotesApi';
import ActionContextSheet from '../../components/ActionContextSheet';
import DaylightBackdrop from '../../components/DaylightBackdrop';
import FilePreviewModal, { PreviewableFile } from '../../components/FilePreviewModal';
import QuickMemoCard from '../../components/QuickMemoCard';
import QuickNoteConvertModal from '../../components/QuickNoteConvertModal';
import TextPromptModal from '../../components/TextPromptModal';
import { Daylight, HeaderDotOverlayStyle } from '../../constants/theme';
import { useTheme } from '../../hooks/use-theme';
import { showNotice } from '../../utils/uiFeedback';
import { useQuickMemoFeed } from '../../features/stash/hooks/useQuickMemoFeed';
import { useQuickMemoComposer } from '../../features/stash/hooks/useQuickMemoComposer';
import { useQuickMemoActions } from '../../features/stash/hooks/useQuickMemoActions';
import StashHeaderAndFilters from '../../features/stash/components/StashHeaderAndFilters';
import StashFolderView, { StashSkeleton } from '../../features/stash/components/StashFolderView';
import StashComposerDock from '../../features/stash/components/StashComposerDock';
import { stashStyles as styles } from '../../features/stash/stash.styles';

export default function QuickMemoScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const accentColor = theme.primary;

  const flatListRef = useRef<FlatList<QuickMemoItem>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollStreamToTop = useCallback((animated = true) => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated });
      scrollTimerRef.current = null;
    }, 60);
  }, []);

  useEffect(() => () => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  }, []);

  const {
    setItems,
    counts,
    quota,
    serverOffsetMs,
    serverOffsetRef,
    nowMs,
    scopeTab,
    viewMode,
    currentPath,
    setCurrentPath,
    setActiveFolderScope,
    isLoading,
    isRefreshing,
    filteredStreamItems,
    folderTree,
    breadcrumbSegments,
    shouldScrollToBottomRef,
    isNearBottomRef,
    consumeScrollToBottomFlag,
    setNearBottom,
    mergeLocalMemo,
    loadFullList,
    runDeltaSync,
    handleScopeChange,
    handleToggleViewMode,
  } = useQuickMemoFeed();

  const {
    rootContainerRef,
    composerInputRef,
    webFolderInputRef,
    isSending,
    composerText,
    pendingLongText,
    setPendingLongText,
    sendStorageType,
    setSendStorageType,
    androidKeyboardPadding,
    showAttachSheet,
    setShowAttachSheet,
    showFolderNameModal,
    setShowFolderNameModal,
    isBatchUploading,
    batchCurrentIndex,
    batchTotalCount,
    currentUploadingName,
    handleRootContainerLayout,
    handleComposerTextChange,
    handleSendText,
    handlePasteClipboard,
    handlePickFromLibrary,
    handlePickFromDocuments,
    handlePickFolder,
    handleWebFolderInputChange,
    handleNativeFolderConfirm,
  } = useQuickMemoComposer({
    currentPath,
    serverOffsetRef,
    shouldScrollToBottomRef,
    isNearBottomRef,
    setItems,
    runDeltaSync,
    scrollStreamToTop,
  });

  const {
    previewItem,
    setPreviewItem,
    convertTarget,
    setConvertTarget,
    contextSheet,
    setContextSheet,
    handleCopyItem,
    handlePromoteItem,
    handlePressItem,
    handleLongPressItem,
    handleFolderLongPress,
  } = useQuickMemoActions({
    accentColor,
    serverOffsetRef,
    setItems,
    setCurrentPath,
    setActiveFolderScope,
    loadFullList,
    runDeltaSync,
  });

  const handleOpenConvertedNote = useCallback(
    (noteId: string) => {
      router.push({ pathname: '/note/[id]', params: { id: noteId } });
    },
    [router]
  );

  const defaultFolderLabel = currentPath
    ? ''
    : `资料包_${new Date().getMonth() + 1}${new Date().getDate()}`;

  const screenBody = (
    <>
      {Platform.OS === 'web' && (
        <input
          ref={webFolderInputRef as unknown as React.RefObject<HTMLInputElement>}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={e => void handleWebFolderInputChange(e)}
        />
      )}

      <View style={HeaderDotOverlayStyle} />
      <DaylightBackdrop />

      <StashHeaderAndFilters
        topInset={insets.top}
        accentColor={accentColor}
        quota={quota}
        counts={counts}
        scopeTab={scopeTab}
        viewMode={viewMode}
        currentPath={currentPath}
        breadcrumbSegments={breadcrumbSegments}
        onToggleViewMode={handleToggleViewMode}
        onScopeChange={handleScopeChange}
        onNavigatePath={nextPath => {
          setCurrentPath(nextPath);
          if (!nextPath) setActiveFolderScope(null);
        }}
      />

      {isLoading ? (
        <StashSkeleton />
      ) : viewMode === 'stream' ? (
        <FlatList
          ref={flatListRef}
          data={filteredStreamItems}
          keyExtractor={item => item._id || item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.listContent,
            filteredStreamItems.length === 0 && styles.emptyListGrow,
          ]}
          renderItem={({ item }) => (
            <QuickMemoCard
              item={item}
              serverOffsetMs={serverOffsetMs}
              nowMs={nowMs}
              onPressItem={handlePressItem}
              onLongPressItem={handleLongPressItem}
              onCopyQuick={it => void handleCopyItem(it)}
              onPromote={it => void handlePromoteItem(it)}
              onConvertToNote={setConvertTarget}
              onOpenFullText={setPreviewItem}
              onOpenConvertedNote={handleOpenConvertedNote}
            />
          )}
          onContentSizeChange={() => {
            if (filteredStreamItems.length > 0 && consumeScrollToBottomFlag()) {
              flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
            }
          }}
          onScroll={e => {
            const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
            setNearBottom(layoutMeasurement.height + contentOffset.y >= contentSize.height - 96);
          }}
          scrollEventThrottle={120}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => void loadFullList(true)}
              tintColor={accentColor}
              colors={[Daylight.brandCta]}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={[styles.emptyIconCircle, { backgroundColor: theme.backgroundElement }]}>
                <Ionicons name="paper-plane-outline" size={32} color={theme.textSecondary} />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>暂无随心记</Text>
              <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
                输入文字、粘贴链接或选取图片文件，手机与电脑即时同步
              </Text>
            </View>
          }
        />
      ) : (
        <StashFolderView
          accentColor={accentColor}
          folders={folderTree.folders}
          files={folderTree.files}
          serverOffsetMs={serverOffsetMs}
          nowMs={nowMs}
          isRefreshing={isRefreshing}
          onRefresh={() => void loadFullList(true)}
          onEnterFolder={(fullPath, scope) => {
            setCurrentPath(fullPath);
            setActiveFolderScope(scope);
          }}
          onFolderLongPress={handleFolderLongPress}
          onPressItem={handlePressItem}
          onLongPressItem={handleLongPressItem}
          onCopyQuick={it => void handleCopyItem(it)}
          onOpenFullText={setPreviewItem}
          onOpenConvertedNote={handleOpenConvertedNote}
        />
      )}

      <StashComposerDock
        accentColor={accentColor}
        composerInputRef={composerInputRef}
        composerText={composerText}
        pendingLongText={pendingLongText}
        sendStorageType={sendStorageType}
        isSending={isSending}
        isBatchUploading={isBatchUploading}
        batchCurrentIndex={batchCurrentIndex}
        batchTotalCount={batchTotalCount}
        currentUploadingName={currentUploadingName}
        showAttachSheet={showAttachSheet}
        onToggleStorageType={() =>
          setSendStorageType(prev => (prev === 'temp' ? 'permanent' : 'temp'))
        }
        onComposerTextChange={handleComposerTextChange}
        onClearPendingLongText={() => setPendingLongText(null)}
        onSend={() => void handleSendText()}
        onPasteClipboard={() => void handlePasteClipboard()}
        onPickFromLibrary={() => void handlePickFromLibrary()}
        onPickFromDocuments={() => void handlePickFromDocuments()}
        onPickFolder={handlePickFolder}
        onOpenAttachSheet={() => setShowAttachSheet(true)}
        onCloseAttachSheet={() => setShowAttachSheet(false)}
      />

      <TextPromptModal
        visible={showFolderNameModal}
        title="新建并上传文件夹"
        subtitle="请命名目录，随后将打开系统文件选择器选取多文件归入该目录"
        placeholder="例如：会议资料、设计截图..."
        defaultValue={defaultFolderLabel}
        confirmLabel="下一步：选取文件"
        onClose={() => setShowFolderNameModal(false)}
        onConfirm={value => void handleNativeFolderConfirm(value)}
      />

      <FilePreviewModal
        visible={Boolean(previewItem)}
        file={previewItem as PreviewableFile | null}
        serverOffsetMs={serverOffsetMs}
        onClose={() => setPreviewItem(null)}
        onPromote={f => void handlePromoteItem(f as QuickMemoItem)}
        onConvertToNote={f => {
          setPreviewItem(null);
          setConvertTarget(f as QuickMemoItem);
        }}
      />

      <QuickNoteConvertModal
        visible={Boolean(convertTarget)}
        item={convertTarget}
        onClose={() => setConvertTarget(null)}
        onConverted={(updatedMemo, createdNote) => {
          mergeLocalMemo(updatedMemo);
          showNotice('已转存为笔记', `已保存至《${createdNote.title}》`);
        }}
      />

      <ActionContextSheet
        visible={Boolean(contextSheet)}
        title={contextSheet?.title}
        subtitle={contextSheet?.subtitle}
        items={contextSheet?.items || []}
        onClose={() => setContextSheet(null)}
      />
    </>
  );

  return Platform.OS === 'ios' ? (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior="padding"
      keyboardVerticalOffset={88}
    >
      {screenBody}
    </KeyboardAvoidingView>
  ) : (
    <View
      ref={rootContainerRef}
      onLayout={handleRootContainerLayout}
      style={[
        styles.container,
        { backgroundColor: theme.background, paddingBottom: androidKeyboardPadding },
      ]}
    >
      {screenBody}
    </View>
  );
}

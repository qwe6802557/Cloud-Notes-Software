import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import { useActiveAIModelLabel } from '../../hooks/useActiveAIModelLabel';
import AIAssistantModal from '../../components/AIAssistantModal';
import VersionHistoryModal from '../../components/VersionHistoryModal';
import InlineAIToolbar from '../../components/InlineAIToolbar';
import InlineAIStreamCard from '../../components/InlineAIStreamCard';
import WikiSuggestDock from '../../components/WikiSuggestDock';
import GhostLinkSuggestStrip from '../../components/GhostLinkSuggestStrip';
import SyncStatusPill from '../../components/SyncStatusPill';
import ConflictResolveModal from '../../components/ConflictResolveModal';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import {
  SelectionRange,
  convertGhostWordsToWikiLinks,
  findWikiTriggerContext,
  formatSavedAtClock,
  insertMarkdownSnippet,
} from '../../features/noteEdit/editorTextHelper';
import { useInlineAIStream } from '../../features/noteEdit/hooks/useInlineAIStream';
import { useNoteEditorSync } from '../../features/noteEdit/hooks/useNoteEditorSync';
import { noteEditStyles as styles } from '../../features/noteEdit/noteEdit.styles';

export default function NoteEditScreen() {
  const router = useRouter();
  const { id, notebookId: initialNotebookId, parentId: initialParentId } = useLocalSearchParams<{
    id?: string;
    notebookId?: string;
    parentId?: string;
  }>();

  const editor = useNoteEditorSync({ id, initialNotebookId, initialParentId });
  const { activeModelLabel } = useActiveAIModelLabel(true);

  const [cursorPosition, setCursorPosition] = useState<SelectionRange>({ start: 0, end: 0 });
  const [showAIModal, setShowAIModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [wikiSuggestVisible, setWikiSuggestVisible] = useState(false);
  const [wikiSuggestKeyword, setWikiSuggestKeyword] = useState('');
  const [wikiMatchRange, setWikiMatchRange] = useState<SelectionRange | null>(null);
  const [ghostSuggestVisible, setGhostSuggestVisible] = useState(false);
  const [ghostAutoDismissed, setGhostAutoDismissed] = useState(false);

  const contentInputRef = useRef<TextInput>(null);

  const inlineAI = useInlineAIStream({
    title: editor.title,
    content: editor.content,
    cursorPosition,
    setCursorPosition,
    onContentChange: editor.handleContentChange,
  });

  const checkWikiLinkTrigger = useCallback(
    (text: string, selection?: SelectionRange) => {
      const match = findWikiTriggerContext(text, selection || cursorPosition);
      if (!match) {
        setWikiSuggestVisible(false);
        return;
      }
      setWikiSuggestKeyword(match.keyword);
      setWikiMatchRange(match.range);
      setWikiSuggestVisible(true);
    },
    [cursorPosition]
  );

  useEffect(() => {
    if (!editor.content) return undefined;
    const timer = setTimeout(() => {
      checkWikiLinkTrigger(editor.content);
    }, 0);
    return () => clearTimeout(timer);
  }, [editor.content, checkWikiLinkTrigger]);

  const insertText = useCallback(
    (prefix: string, suffix = '') => {
      const { nextContent, nextCursor } = insertMarkdownSnippet(
        editor.content,
        cursorPosition,
        prefix,
        suffix
      );
      editor.handleContentChange(nextContent);
      setCursorPosition(nextCursor);
    },
    [editor, cursorPosition]
  );

  const handleTriggerWikiLink = useCallback(() => {
    const pos = cursorPosition.end || editor.content.length;
    const newContent = `${editor.content.slice(0, pos)}[[${editor.content.slice(pos)}`;
    editor.handleContentChange(newContent);
    const newPos = pos + 2;
    setCursorPosition({ start: newPos, end: newPos });
    setWikiSuggestKeyword('');
    setWikiMatchRange({ start: pos, end: newPos });
    setWikiSuggestVisible(true);
  }, [cursorPosition.end, editor]);

  const handleSelectWikiSuggestion = useCallback(
    (selectedTitle: string) => {
      if (!wikiMatchRange) return;
      const before = editor.content.slice(0, wikiMatchRange.start);
      const after = editor.content.slice(wikiMatchRange.end);
      const replacement = `[[${selectedTitle}]] `;
      editor.handleContentChange(`${before}${replacement}${after}`);
      const nextPos = before.length + replacement.length;
      setCursorPosition({ start: nextPos, end: nextPos });
      setWikiSuggestVisible(false);
      setWikiMatchRange(null);
    },
    [wikiMatchRange, editor]
  );

  const handleConvertGhostWords = useCallback(
    (words: string[], collapseStrip = false) => {
      const nextContent = convertGhostWordsToWikiLinks(editor.content, words);
      if (nextContent !== editor.content) {
        editor.handleContentChange(nextContent);
        if (words.length === 1) {
          Alert.alert('已织入双链', `已将命中的「${words[0]}」转换为 [[${words[0]}]]`);
        } else {
          Alert.alert('已全部织入', `已成功将 ${words.length} 处概念词条升级为 [[双链]]`);
        }
        if (collapseStrip) setGhostSuggestVisible(false);
      }
    },
    [editor]
  );

  const savedAtLabel = formatSavedAtClock(editor.baseUpdatedAt);

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.editorHeader}>
        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          activeOpacity={0.7}
        >
          <Text style={styles.cancelBtnText}>取消</Text>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <SyncStatusPill
            variant="editor-status"
            savedAtLabel={savedAtLabel}
            isDirty={editor.isDirty}
          />
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={[styles.subtleIconBtn, editor.isEncrypted && styles.subtleIconBtnAmber]}
            onPress={editor.handleToggleEncryption}
            activeOpacity={0.7}
            accessibilityLabel={editor.isEncrypted ? '已开启安全箱加密' : '开启安全箱加密'}
          >
            <Ionicons
              name={editor.isEncrypted ? 'lock-closed' : 'lock-open-outline'}
              size={17}
              color={editor.isEncrypted ? Daylight.amber : Daylight.inkSecondary}
            />
          </TouchableOpacity>
          {Boolean(id) && (
            <TouchableOpacity
              style={styles.subtleIconBtn}
              onPress={() => setShowHistoryModal(true)}
              activeOpacity={0.7}
              accessibilityLabel="版本历史"
            >
              <Ionicons name="time-outline" size={18} color={Daylight.inkSecondary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.doneHeaderBtn, editor.isSaving && styles.doneHeaderBtnDisabled]}
            onPress={() => void editor.handleSave()}
            disabled={editor.isSaving}
            activeOpacity={0.85}
          >
            {editor.isSaving ? (
              <ActivityIndicator size="small" color={Daylight.surface} />
            ) : (
              <Text style={styles.doneHeaderBtnText}>完成</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {editor.isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Daylight.brandAccent} />
        </View>
      ) : (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardContainer}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
        >
          {Boolean(editor.activeConflict) && (
            <TouchableOpacity
              style={styles.conflictBanner}
              onPress={() => editor.setConflictModalVisible(true)}
              activeOpacity={0.85}
            >
              <Ionicons name="git-compare-outline" size={16} color={Daylight.crimson} />
              <Text style={styles.conflictBannerText} numberOfLines={1}>
                检测到云端有新版本冲突，本地修改已保护，点击立即比对裁决
              </Text>
              <Ionicons name="chevron-forward" size={15} color={Daylight.crimson} />
            </TouchableOpacity>
          )}

          <ScrollView
            style={styles.editorScroll}
            contentContainerStyle={styles.editorContent}
            keyboardShouldPersistTaps="handled"
          >
            <TextInput
              style={styles.titleInput}
              placeholder="请输入标题..."
              placeholderTextColor={Daylight.inkMuted}
              value={editor.title}
              onChangeText={editor.handleTitleChange}
              maxLength={120}
            />

            <TextInput
              ref={contentInputRef}
              style={styles.contentInput}
              placeholder="开始记录您的思考 (支持 Markdown 语法)..."
              placeholderTextColor={Daylight.inkMuted}
              value={editor.content}
              onChangeText={text => {
                editor.handleContentChange(text);
                const diff = text.length - editor.content.length;
                const estimatedPos = Math.max(0, cursorPosition.start + diff);
                checkWikiLinkTrigger(text, { start: estimatedPos, end: estimatedPos });
              }}
              multiline
              scrollEnabled={Platform.OS === 'web'}
              textAlignVertical="top"
              onSelectionChange={e => {
                const sel = e.nativeEvent.selection;
                setCursorPosition(sel);
                checkWikiLinkTrigger(editor.content, sel);
              }}
            />
          </ScrollView>

          <InlineAIStreamCard
            visible={inlineAI.inlineCardVisible}
            actionTitle={inlineAI.inlineActionName}
            isStreaming={inlineAI.inlineIsStreaming}
            streamingText={inlineAI.inlineStreamingText}
            errorMessage={inlineAI.inlineErrorMessage}
            hasSelection={Boolean(
              inlineAI.inlineSelectionSnapshot &&
                inlineAI.inlineSelectionSnapshot.start !== inlineAI.inlineSelectionSnapshot.end
            )}
            onStop={inlineAI.handleStopInlineStream}
            onApplyReplace={inlineAI.handleApplyInlineReplace}
            onApplyInsert={inlineAI.handleApplyInlineInsert}
            onClose={inlineAI.handleCloseInlineCard}
            onRetry={
              inlineAI.lastInlineParams
                ? () => inlineAI.startInlineStream(inlineAI.lastInlineParams!)
                : undefined
            }
          />

          <GhostLinkSuggestStrip
            visible={ghostSuggestVisible}
            autoDisplay
            dismissed={ghostAutoDismissed}
            onClose={() => {
              setGhostSuggestVisible(false);
              setGhostAutoDismissed(true);
            }}
            content={editor.content}
            currentNoteId={editor.resolvedNoteId || id}
            currentNoteTitle={editor.title}
            onConvertWord={word => handleConvertGhostWords([word])}
            onConvertAll={words => handleConvertGhostWords(words, true)}
          />

          <WikiSuggestDock
            visible={wikiSuggestVisible}
            keyword={wikiSuggestKeyword}
            onSelectSuggestion={handleSelectWikiSuggestion}
            onClose={() => setWikiSuggestVisible(false)}
          />

          <InlineAIToolbar
            hasSelection={cursorPosition.start !== cursorPosition.end}
            selectedTextLength={Math.abs(cursorPosition.end - cursorPosition.start)}
            isGenerating={inlineAI.inlineIsStreaming}
            isUploadingImage={editor.isUploadingImage}
            activeModelName={activeModelLabel}
            onInsertMarkdown={insertText}
            onPickImage={() => void editor.handlePickImage(insertText)}
            onOpenFullAIModal={() => setShowAIModal(true)}
            onTriggerAIAction={inlineAI.handleTriggerInlineAI}
            onTriggerWikiLink={handleTriggerWikiLink}
            onTriggerGhostLink={() => {
              setGhostAutoDismissed(false);
              setGhostSuggestVisible(prev => !prev);
            }}
          />
        </KeyboardAvoidingView>
      )}

      <AIAssistantModal
        visible={showAIModal}
        onClose={() => setShowAIModal(false)}
        noteTitle={editor.title}
        noteContent={editor.content}
        selectedText={editor.content.substring(cursorPosition.start, cursorPosition.end)}
        isEditable
        onReplaceSelection={replacement => {
          const { start, end } = cursorPosition;
          if (start !== end) {
            editor.handleContentChange(
              editor.content.substring(0, start) + replacement + editor.content.substring(end)
            );
          } else {
            editor.handleContentChange(replacement);
          }
        }}
        onInsertContent={insertion => {
          const insertPos = cursorPosition.end || editor.content.length;
          editor.handleContentChange(
            editor.content.substring(0, insertPos) + insertion + editor.content.substring(insertPos)
          );
        }}
      />

      {Boolean(id) && (
        <VersionHistoryModal
          visible={showHistoryModal}
          onClose={() => setShowHistoryModal(false)}
          noteId={editor.resolvedNoteId || id!}
          currentContent={editor.content}
          onRollbackSuccess={editor.handleRollbackSuccess}
        />
      )}

      <VaultUnlockModal
        visible={editor.showVaultModal}
        onClose={() => editor.setShowVaultModal(false)}
        onSuccess={() => {
          editor.setShowVaultModal(false);
          editor.bumpVaultUnlockTick();
        }}
      />

      <ConflictResolveModal
        visible={editor.conflictModalVisible}
        conflict={editor.activeConflict}
        onClose={() => editor.setConflictModalVisible(false)}
        onResolved={strategy => void editor.handleConflictResolved(strategy)}
      />
    </SafeAreaView>
  );
}

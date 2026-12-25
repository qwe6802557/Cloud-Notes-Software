import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  SafeAreaView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Daylight } from '../constants/theme';
import DaylightBackdrop from './DaylightBackdrop';
import { ragStyles as styles } from './rag/rag.styles';
import { RAGMessage, RAGScopeType, RAGViewModeTab, useRAGChat } from './rag/useRAGChat';
import RAGGalaxyPanel from './rag/RAGGalaxyPanel';
import RAGMessageBubble from './rag/RAGMessageBubble';

export interface RAGKnowledgeModalProps {
  visible: boolean;
  onClose: () => void;
  defaultScope?: RAGScopeType;
  initialMode?: RAGViewModeTab;
  currentNoteId?: string;
  currentNoteTitle?: string;
  currentNotebookId?: string;
  currentNotebookName?: string;
  onNavigateNote?: (noteId: string) => void;
}

const QUICK_PROMPTS = [
  '总结我最近工作记录中的核心架构进展',
  '整理知识库里与离线同步相关的关键设计',
];

export default function RAGKnowledgeModal({
  visible,
  onClose,
  defaultScope,
  initialMode = 'galaxy',
  currentNoteId,
  currentNotebookId,
  onNavigateNote,
}: RAGKnowledgeModalProps) {
  const router = useRouter();
  const listRef = useRef<FlatList<RAGMessage>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const {
    activeModelLabel,
    activeTab,
    setActiveTab,
    scope,
    setScope,
    inputText,
    setInputText,
    messages,
    isStreaming,
    stats,
    isReindexing,
    galaxyLoading,
    galaxyNodes,
    galaxyLinks,
    galaxyFocusId,
    galaxyFocusTitle,
    selectedNode,
    setSelectedNode,
    loadGalaxyData,
    handleReindex,
    handleStopStream,
    handleSendMessage,
  } = useRAGChat({
    visible,
    initialMode,
    defaultScope,
    currentNoteId,
    currentNotebookId,
  });

  useEffect(() => {
    if (!visible) {
      const resetTimer = setTimeout(() => setKeyboardHeight(0), 0);
      return () => clearTimeout(resetTimer);
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, e => {
      setKeyboardHeight(e?.endCoordinates?.height || 0);
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, [visible]);

  const handleNavigateToNote = useCallback(
    (targetNoteId: string) => {
      onClose();
      if (onNavigateNote) {
        onNavigateNote(targetNoteId);
      } else {
        router.push({
          pathname: '/note/[id]',
          params: { id: targetNoteId },
        });
      }
    },
    [onClose, onNavigateNote, router]
  );

  const handleCopyContent = useCallback(async (text: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('提示', '已复制回答内容到剪贴板');
  }, []);

  const renderMessageItem = useCallback(
    ({ item }: { item: RAGMessage }) => (
      <RAGMessageBubble
        item={item}
        fallbackModelLabel={activeModelLabel}
        onCopy={text => void handleCopyContent(text)}
        onNavigateNote={handleNavigateToNote}
      />
    ),
    [activeModelLabel, handleCopyContent, handleNavigateToNote]
  );

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.pageContainer}>
        <DaylightBackdrop />

        {/* 顶栏：返回、知识问答与星系图谱切换、索引状态胶囊 */}
        <View style={styles.topHeader}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onClose}
            hitSlop={8}
            activeOpacity={0.75}
            accessibilityLabel="返回"
          >
            <Ionicons name="chevron-back" size={22} color={Daylight.inkPrimary} />
          </TouchableOpacity>

          <View style={styles.modeSegment} accessibilityRole="tablist">
            <TouchableOpacity
              style={[styles.modeTab, activeTab === 'chat' && styles.modeTabActive]}
              onPress={() => setActiveTab('chat')}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'chat' }}
            >
              <Text style={[styles.modeTabText, activeTab === 'chat' && styles.modeTabTextActive]}>
                知识问答
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeTab, activeTab === 'galaxy' && styles.modeTabActive]}
              onPress={() => setActiveTab('galaxy')}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'galaxy' }}
            >
              <Text
                style={[styles.modeTabText, activeTab === 'galaxy' && styles.modeTabTextActive]}
              >
                星系图谱
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.indexedBadge}
            onPress={() => void handleReindex()}
            disabled={isReindexing}
            activeOpacity={0.75}
          >
            {isReindexing ? (
              <ActivityIndicator size="small" color={Daylight.emerald} />
            ) : (
              <View style={styles.emeraldDot} />
            )}
            <Text style={styles.indexedBadgeText} numberOfLines={1}>
              {isReindexing
                ? '同步中'
                : stats
                ? `已索引 ${stats.indexedNotes} 篇`
                : '同步索引'}
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'chat' ? (
          <View style={styles.scopeRow}>
            <TouchableOpacity
              style={[styles.scopeChip, scope === 'all' && styles.scopeChipActive]}
              onPress={() => setScope('all')}
            >
              <Text style={[styles.scopeChipText, scope === 'all' && styles.scopeChipTextActive]}>
                全库检索
              </Text>
            </TouchableOpacity>
            {Boolean(currentNotebookId) ? (
              <TouchableOpacity
                style={[styles.scopeChip, scope === 'notebook' && styles.scopeChipActive]}
                onPress={() => setScope('notebook')}
              >
                <Text
                  style={[
                    styles.scopeChipText,
                    scope === 'notebook' && styles.scopeChipTextActive,
                  ]}
                >
                  当前笔记本
                </Text>
              </TouchableOpacity>
            ) : null}
            {Boolean(currentNoteId) ? (
              <TouchableOpacity
                style={[styles.scopeChip, scope === 'note' && styles.scopeChipActive]}
                onPress={() => setScope('note')}
              >
                <Text
                  style={[styles.scopeChipText, scope === 'note' && styles.scopeChipTextActive]}
                >
                  仅当前篇
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {activeTab === 'galaxy' ? (
          <RAGGalaxyPanel
            loading={galaxyLoading}
            nodes={galaxyNodes}
            links={galaxyLinks}
            focusId={galaxyFocusId}
            focusTitle={galaxyFocusTitle}
            selectedNode={selectedNode}
            onSelectNode={setSelectedNode}
            onFocusNode={nodeId => void loadGalaxyData(nodeId)}
            onNavigateNote={handleNavigateToNote}
          />
        ) : null}

        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={item => item.id}
          renderItem={renderMessageItem}
          style={styles.chatList}
          contentContainerStyle={styles.chatListContent}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListEmptyComponent={
            <View style={styles.emptyGuideCard}>
              <Text style={styles.emptyGuideTitle}>基于个人知识库的可溯源语义问答</Text>
              <Text style={styles.emptyGuideDesc}>
                优先检索您的笔记切片并附带 [1] [2] 原文溯源胶囊，点击可直接跳回原笔记。
              </Text>
              <View style={styles.quickPromptsWrap}>
                {QUICK_PROMPTS.map(q => (
                  <TouchableOpacity
                    key={q}
                    style={styles.quickPromptChip}
                    onPress={() => void handleSendMessage(q)}
                    activeOpacity={0.78}
                  >
                    <Ionicons name="sparkles-outline" size={13} color={Daylight.brandCta} />
                    <Text style={styles.quickPromptText} numberOfLines={1}>
                      {q}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          }
        />

        <View style={[styles.composerBar, { marginBottom: keyboardHeight }]}>
          <TextInput
            style={styles.composerInput}
            placeholder={`向 ${stats?.indexedNotes ?? '全部'} 篇知识库提问...`}
            placeholderTextColor={Daylight.inkMuted}
            value={inputText}
            onChangeText={setInputText}
            multiline
            maxLength={500}
          />
          {isStreaming ? (
            <TouchableOpacity
              style={styles.stopBtn}
              onPress={handleStopStream}
              activeOpacity={0.8}
              accessibilityLabel="停止生成"
            >
              <Ionicons name="stop" size={16} color={Daylight.crimson} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.sendBtn, !inputText.trim() && styles.sendBtnDisabled]}
              onPress={() => void handleSendMessage()}
              disabled={!inputText.trim()}
              activeOpacity={0.85}
              accessibilityLabel="发送提问"
            >
              <Ionicons name="paper-plane-outline" size={18} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Markdown from 'react-native-markdown-display';
import { Daylight } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import AIAssistantModal from '../../components/AIAssistantModal';
import VersionHistoryModal from '../../components/VersionHistoryModal';
import ImageViewerModal from '../../components/ImageViewerModal';
import NotePeekBottomSheet from '../../components/NotePeekBottomSheet';
import RAGKnowledgeModal from '../../components/RAGKnowledgeModal';
import NoteCompanionBottomSheet, { CompanionTab } from '../../components/NoteCompanionBottomSheet';
import MoveNoteBottomSheet from '../../components/MoveNoteBottomSheet';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import ConflictResolveModal from '../../components/ConflictResolveModal';
import ActionContextSheet from '../../components/ActionContextSheet';
import { ActionSheetItem } from '../../types/actionSheet';
import * as cryptoVault from '../../utils/cryptoVault';
import { mobileSearchEngine } from '../../utils/search/mobileSearchEngine';
import {
  computeReadingMetrics,
  formatReadingTimestamp,
  parseDisplayTitle,
} from '../../utils/noteSnippet';
import {
  extractMarkdownImages,
  transformWikiLinksToMarkdown,
} from '../../features/noteDetail/noteMarkdownHelper';
import {
  createMarkdownRules,
  createMarkdownStyles,
} from '../../features/noteDetail/components/MarkdownRenderers';
import BacklinksSection from '../../features/noteDetail/components/BacklinksSection';
import NotePodcastSheet from '../../features/noteDetail/components/NotePodcastSheet';
import { useNoteDetail } from '../../features/noteDetail/hooks/useNoteDetail';
import { noteDetailStyles as styles } from '../../features/noteDetail/noteDetail.styles';

export default function NoteDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { serverUrl } = useAuth();
  const { width: windowWidth } = useWindowDimensions();

  const detail = useNoteDetail(id);
  const { note, isVaultUnlocked, decryptedContent } = detail;

  const [showAIModal, setShowAIModal] = useState(false);
  const [showRAGModal, setShowRAGModal] = useState(false);
  const [showPodcastSheet, setShowPodcastSheet] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showImageViewer, setShowImageViewer] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [viewerInitialIndex, setViewerInitialIndex] = useState(0);
  const [conflictModalVisible, setConflictModalVisible] = useState(false);
  const [showCompanionSheet, setShowCompanionSheet] = useState(false);
  const [companionInitialTab, setCompanionInitialTab] = useState<CompanionTab>('backlinks');
  const [aiInitialAction, setAiInitialAction] = useState('full_summary');
  const [peekConfig, setPeekConfig] = useState<{
    visible: boolean;
    targetTitle?: string;
    targetNoteId?: string;
  }>({ visible: false });

  const rawBodyForMetrics = note?.isEncrypted
    ? isVaultUnlocked
      ? decryptedContent
      : ''
    : note?.content || '';

  const processedContent = useMemo(
    () =>
      transformWikiLinksToMarkdown(rawBodyForMetrics, title => {
        const searchRes = mobileSearchEngine.search(title, { limit: 1 });
        return searchRes.items.some(it => it.title.toLowerCase() === title.toLowerCase());
      }),
    [rawBodyForMetrics]
  );

  const docImages = useMemo(
    () => extractMarkdownImages(rawBodyForMetrics, serverUrl),
    [rawBodyForMetrics, serverUrl]
  );

  const handleOpenImage = useCallback(
    (imageUrl: string) => {
      const index = docImages.findIndex(img => img === imageUrl);
      setViewerInitialIndex(index >= 0 ? index : 0);
      setShowImageViewer(true);
    },
    [docImages]
  );

  const handleWikiLinkPress = useCallback((targetTitle: string) => {
    setPeekConfig({ visible: true, targetTitle, targetNoteId: undefined });
  }, []);

  const handleBacklinkPress = useCallback((targetNoteId: string, title: string) => {
    setPeekConfig({ visible: true, targetTitle: title, targetNoteId });
  }, []);

  const handleOpenCompanionTab = useCallback((tab: CompanionTab) => {
    setCompanionInitialTab(tab);
    setShowCompanionSheet(true);
  }, []);

  const markdownRules = useMemo(
    () =>
      createMarkdownRules({
        serverUrl,
        onOpenImage: handleOpenImage,
        onWikiLinkPress: handleWikiLinkPress,
      }),
    [serverUrl, handleOpenImage, handleWikiLinkPress]
  );

  const markdownStyles = useMemo(() => createMarkdownStyles(windowWidth), [windowWidth]);
  const readingMetrics = useMemo(() => computeReadingMetrics(rawBodyForMetrics), [rawBodyForMetrics]);
  const parsedTitle = useMemo(() => parseDisplayTitle(note?.title || '无标题笔记'), [note?.title]);

  const moreMenuItems = useMemo<ActionSheetItem[]>(() => {
    if (!note) return [];
    const items: ActionSheetItem[] = [
      {
        key: 'star',
        label: note.isStarred ? '取消收藏' : '收藏此笔记',
        icon: note.isStarred ? 'star' : 'star-outline',
        color: note.isStarred ? Daylight.amber : Daylight.inkPrimary,
        onPress: () => {
          setShowMoreSheet(false);
          void detail.handleToggleStar();
        },
      },
      {
        key: 'rag',
        label: '发起本篇 RAG 溯源问答',
        icon: 'sparkles-outline',
        color: Daylight.brandCta,
        onPress: () => {
          setShowMoreSheet(false);
          setShowRAGModal(true);
        },
      },
      {
        key: 'podcast',
        label: '听本篇语音播客 (Edge-TTS)',
        icon: 'headset-outline',
        color: Daylight.brandCta,
        onPress: () => {
          setShowMoreSheet(false);
          if (note.isEncrypted) {
            Alert.alert(
              '加密安全箱隐私确认',
              '当前笔记位于加密安全箱中，继续合成播客需将已解密正文发送至 AI 语音引擎，确认继续？',
              [
                { text: '取消', style: 'cancel' },
                { text: '确认合成', onPress: () => setShowPodcastSheet(true) },
              ]
            );
            return;
          }
          setShowPodcastSheet(true);
        },
      },
      {
        key: 'move',
        label: '移动至其他笔记本或目录',
        icon: 'folder-open-outline',
        onPress: () => {
          setShowMoreSheet(false);
          setShowMoveModal(true);
        },
      },
    ];
    if (note.isEncrypted) {
      items.push({
        key: 'vault',
        label: isVaultUnlocked ? '锁定安全箱会话' : '解锁安全箱查看密文',
        icon: isVaultUnlocked ? 'lock-closed-outline' : 'key-outline',
        color: Daylight.amber,
        onPress: () => {
          setShowMoreSheet(false);
          if (isVaultUnlocked) {
            cryptoVault.clearSessionKey();
            Alert.alert('已锁定', '已安全锁定本次会话加密箱');
          } else {
            detail.setShowVaultModal(true);
          }
        },
      });
    }
    items.push({
      key: 'delete',
      label: '移入回收站',
      icon: 'trash-outline',
      danger: true,
      dividerBefore: true,
      onPress: () => {
        setShowMoreSheet(false);
        detail.handleDeleteNote();
      },
    });
    return items;
  }, [note, isVaultUnlocked, detail]);

  const syncMetaBadge = useMemo(() => {
    if (detail.activeConflict || detail.syncStatus === 'conflict') {
      return { text: '待裁决', dot: Daylight.crimson, bg: Daylight.crimsonTint, fg: Daylight.crimson };
    }
    if (detail.syncStatus === 'pending' || detail.syncStatus === 'syncing') {
      return { text: '同步中', dot: Daylight.amber, bg: Daylight.amberTint, fg: Daylight.amberInk };
    }
    if (detail.syncStatus === 'offline') {
      return { text: '离线缓存', dot: Daylight.inkSecondary, bg: Daylight.subtle, fg: Daylight.inkSecondary };
    }
    return { text: '已同步', dot: Daylight.emerald, bg: Daylight.emeraldTint, fg: Daylight.emeraldInk };
  }, [detail.activeConflict, detail.syncStatus]);

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.detailHeader}>
        <View style={styles.headerLeftGroup}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-back" size={21} color={Daylight.inkPrimary} />
            <Text style={styles.backBtnText}>返回</Text>
          </TouchableOpacity>
          {detail.notebookName ? (
            <View style={styles.notebookPill}>
              <Ionicons name="book-outline" size={11.5} color={Daylight.brandCta} />
              <Text style={styles.notebookPillText} numberOfLines={1}>
                {detail.notebookName}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.headerRightActions}>
          <TouchableOpacity
            style={styles.headerActionBtn}
            onPress={() => router.push({ pathname: '/note/edit', params: { id: note?._id } })}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            accessibilityLabel="编辑笔记"
          >
            <Ionicons name="create-outline" size={20} color={Daylight.brandCta} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerActionBtn}
            onPress={() => setShowHistoryModal(true)}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            accessibilityLabel="版本历史"
          >
            <Ionicons name="time-outline" size={20} color={Daylight.inkSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerActionBtn}
            onPress={() => setShowMoreSheet(true)}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            accessibilityLabel="更多操作"
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={Daylight.inkSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {detail.isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Daylight.brandCta} />
        </View>
      ) : note ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {Boolean(detail.activeConflict) && (
            <TouchableOpacity
              style={styles.conflictBanner}
              onPress={() => setConflictModalVisible(true)}
              activeOpacity={0.85}
            >
              <Ionicons name="git-compare-outline" size={16} color={Daylight.crimson} />
              <Text style={styles.conflictBannerText} numberOfLines={1}>
                此笔记存在待裁决的并发版本冲突，点击查看 Diff 并选择保留方案
              </Text>
              <Ionicons name="chevron-forward" size={15} color={Daylight.crimson} />
            </TouchableOpacity>
          )}

          <View style={styles.titleBlock}>
            {parsedTitle.isWarning ? (
              <View style={styles.warningTitlePill}>
                <Ionicons name="warning-outline" size={12} color={Daylight.amberInk} />
                <Text style={styles.warningTitlePillText}>重要记录</Text>
              </View>
            ) : null}
            <Text style={styles.noteTitle} selectable>
              {parsedTitle.title}
            </Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={styles.metaText} numberOfLines={1}>
              {formatReadingTimestamp(note.updatedAt || note.createdAt)} · {readingMetrics.wordCount} 字 · 约{' '}
              {readingMetrics.readMinutes} 分钟
            </Text>
            <View style={[styles.syncInlineBadge, { backgroundColor: syncMetaBadge.bg }]}>
              <View style={[styles.syncInlineDot, { backgroundColor: syncMetaBadge.dot }]} />
              <Text style={[styles.syncInlineText, { color: syncMetaBadge.fg }]}>
                {syncMetaBadge.text}
              </Text>
            </View>
          </View>

          {note.isEncrypted && !isVaultUnlocked ? (
            <View style={styles.vaultLockedCard}>
              <View style={styles.vaultIconCircle}>
                <Ionicons name="lock-closed" size={32} color={Daylight.amber} />
              </View>
              <Text style={styles.vaultLockedTitle}>此笔记已端到端加密保护</Text>
              <Text style={styles.vaultLockedDesc}>
                正文已由零知识 AES-256-GCM 封装，请验证主密码以查看
              </Text>
              <TouchableOpacity
                style={styles.vaultUnlockBtn}
                onPress={() => detail.setShowVaultModal(true)}
                activeOpacity={0.8}
              >
                <Ionicons name="key-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                <Text style={styles.vaultUnlockBtnText}>解锁保险箱</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.markdownWrapper}>
              <Markdown style={markdownStyles} rules={markdownRules}>
                {processedContent}
              </Markdown>
            </View>
          )}

          <BacklinksSection
            backlinksData={detail.backlinksData}
            currentBodyText={rawBodyForMetrics}
            isWeaving={detail.isWeaving}
            onOpenCompanion={() => handleOpenCompanionTab('backlinks')}
            onPressBacklink={handleBacklinkPress}
            onWeaveBacklink={item => void detail.handleWeaveBacklink(item)}
          />
        </ScrollView>
      ) : (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>笔记不存在或已被删除</Text>
        </View>
      )}

      {!detail.isLoading && note && (
        <TouchableOpacity
          style={styles.floatingCompanionPill}
          onPress={() => handleOpenCompanionTab('backlinks')}
          activeOpacity={0.88}
        >
          <Ionicons name="sparkles" size={15} color={Daylight.brandCta} style={{ marginRight: 6 }} />
          <Text style={styles.floatingCompanionText}>知识伴侣</Text>
          {detail.backlinksData.totalCount > 0 && (
            <View style={styles.floatingCompanionBadge}>
              <Text style={styles.floatingCompanionBadgeText}>
                {detail.backlinksData.totalCount}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      )}

      {note && (
        <NoteCompanionBottomSheet
          visible={showCompanionSheet}
          onClose={() => setShowCompanionSheet(false)}
          noteId={note._id}
          noteTitle={parsedTitle.title}
          noteContent={rawBodyForMetrics}
          tocList={detail.tocList}
          backlinksData={detail.backlinksData}
          initialTab={companionInitialTab}
          isWeaving={detail.isWeaving}
          onSelectTocItem={() => setShowCompanionSheet(false)}
          onOpenNote={(targetId, title) => {
            setShowCompanionSheet(false);
            setPeekConfig({ visible: true, targetTitle: title, targetNoteId: targetId });
          }}
          onWeaveBacklink={item => void detail.handleWeaveBacklink(item)}
          onWeaveAllBacklinks={items => void detail.handleWeaveAllBacklinks(items)}
          onOpenAIAction={actionKey => {
            setShowCompanionSheet(false);
            setAiInitialAction(actionKey);
            setShowAIModal(true);
          }}
          onOpenRAG={() => {
            setShowCompanionSheet(false);
            setShowRAGModal(true);
          }}
        />
      )}

      <ActionContextSheet
        visible={showMoreSheet}
        title={parsedTitle.title}
        subtitle={detail.notebookName || undefined}
        items={moreMenuItems}
        onClose={() => setShowMoreSheet(false)}
      />

      {note && (
        <MoveNoteBottomSheet
          visible={showMoveModal}
          noteId={note._id}
          noteTitle={note.title || ''}
          isFolder={note.type === 'folder'}
          currentNotebookId={note.notebookId}
          currentParentId={note.parentId}
          onClose={() => setShowMoveModal(false)}
          onSuccess={detail.handleMoveSuccess}
        />
      )}

      <ImageViewerModal
        visible={showImageViewer}
        images={docImages}
        initialIndex={viewerInitialIndex}
        onClose={() => setShowImageViewer(false)}
      />

      <AIAssistantModal
        visible={showAIModal}
        onClose={() => setShowAIModal(false)}
        noteTitle={note?.title || ''}
        noteContent={rawBodyForMetrics}
        initialAction={aiInitialAction}
        isEditable={false}
      />

      <RAGKnowledgeModal
        visible={showRAGModal}
        onClose={() => setShowRAGModal(false)}
        defaultScope="note"
        initialMode="chat"
        currentNoteId={note?._id}
        currentNoteTitle={note?.title}
        currentNotebookId={note?.notebookId}
      />

      {note && (
        <VersionHistoryModal
          visible={showHistoryModal}
          onClose={() => setShowHistoryModal(false)}
          noteId={note._id}
          currentContent={rawBodyForMetrics}
          onRollbackSuccess={updated => void detail.handleRollbackSuccess(updated)}
        />
      )}

      <NotePeekBottomSheet
        visible={peekConfig.visible}
        targetTitle={peekConfig.targetTitle}
        targetNoteId={peekConfig.targetNoteId}
        onClose={() => setPeekConfig({ visible: false })}
        onOpenFullNote={targetId => router.push({ pathname: '/note/[id]', params: { id: targetId } })}
        onCreateAndEdit={title =>
          void detail.handleExecuteCreateWikiNote(title, () => setPeekConfig({ visible: false }))
        }
      />

      <VaultUnlockModal
        visible={detail.showVaultModal}
        onClose={() => detail.setShowVaultModal(false)}
        onSuccess={() => detail.setShowVaultModal(false)}
      />

      <ConflictResolveModal
        visible={conflictModalVisible}
        conflict={detail.activeConflict}
        onClose={() => setConflictModalVisible(false)}
        onResolved={() => {
          setConflictModalVisible(false);
          void detail.fetchNote();
        }}
      />

      <NotePodcastSheet
        visible={showPodcastSheet}
        onClose={() => setShowPodcastSheet(false)}
        serverUrl={serverUrl}
        noteId={note?._id}
        noteTitle={note?.title || '无标题笔记'}
        noteContent={rawBodyForMetrics}
        isEncrypted={Boolean(note?.isEncrypted)}
      />
    </SafeAreaView>
  );
}

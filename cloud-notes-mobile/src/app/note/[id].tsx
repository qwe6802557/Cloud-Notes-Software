import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Markdown from 'react-native-markdown-display';
import * as notesApi from '../../api/notesApi';
import { Note } from '../../api/types';
import { Daylight, EditorialShadow, MonoFont } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import * as Clipboard from 'expo-clipboard';
import AIAssistantModal from '../../components/AIAssistantModal';
import VersionHistoryModal from '../../components/VersionHistoryModal';
import ImageViewerModal from '../../components/ImageViewerModal';
import NotePeekBottomSheet from '../../components/NotePeekBottomSheet';
import RAGKnowledgeModal from '../../components/RAGKnowledgeModal';
import NoteCompanionBottomSheet, { CompanionTab } from '../../components/NoteCompanionBottomSheet';
import MoveNoteBottomSheet from '../../components/MoveNoteBottomSheet';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import ConflictResolveModal from '../../components/ConflictResolveModal';
import ActionContextSheet, { ActionSheetItem } from '../../components/ActionContextSheet';
import * as cryptoVault from '../../utils/cryptoVault';
import { weaveBacklinksToText, isItemWeaved } from '../../utils/weavingUtils';
import { mobileSearchEngine } from '../../utils/search/mobileSearchEngine';
import { mobileSyncManager, ConflictEntry } from '../../utils/storage/mobileSyncManager';
import {
  cleanHeadingLabel,
  computeReadingMetrics,
  formatReadingTimestamp,
  parseDisplayTitle,
} from '../../utils/noteSnippet';
import {
  getNoteCache,
  saveNoteCache,
  resolveNoteId,
  deleteNoteCache,
  hasPendingMutationsForNote,
} from '../../utils/storage/mobileNotesDB';

interface TocItem {
  level: number;
  text: string;
}

function extractTocItems(markdown: string): TocItem[] {
  if (!markdown) return [];
  const lines = markdown.split('\n');
  const items: TocItem[] = [];
  lines.forEach(line => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) {
      const cleaned = cleanHeadingLabel(match[2]);
      if (cleaned) {
        items.push({
          level: match[1].length,
          text: cleaned,
        });
      }
    }
  });
  return items;
}

function MarkdownImage({
  sourceUri,
  alt,
  style,
  onPress,
}: {
  sourceUri: string;
  alt?: string;
  style?: any;
  onPress?: () => void;
}) {
  const [aspectRatio, setAspectRatio] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!sourceUri) return;
    Image.getSize(
      sourceUri,
      (width, height) => {
        if (width > 0 && height > 0) {
          setAspectRatio(width / height);
        }
      },
      () => {}
    );
  }, [sourceUri]);

  return (
    <TouchableOpacity
      style={imageComponentStyles.container}
      onPress={onPress}
      activeOpacity={0.88}
    >
      <Image
        source={{ uri: sourceUri }}
        accessibilityLabel={alt}
        accessible={!!alt}
        resizeMode="contain"
        style={[
          imageComponentStyles.image,
          aspectRatio ? { aspectRatio } : { height: 220 },
          style,
        ]}
      />
    </TouchableOpacity>
  );
}

function CodeBlockItem({
  language,
  code,
  style,
}: {
  language?: string;
  code: string;
  style?: any;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <View style={[codeBlockStyles.container, style]}>
      <View style={codeBlockStyles.header}>
        <Text style={codeBlockStyles.langText}>
          {language ? language.toUpperCase() : 'CODE'}
        </Text>
        <TouchableOpacity
          style={codeBlockStyles.copyBtn}
          onPress={handleCopyCode}
          activeOpacity={0.7}
        >
          <Ionicons
            name={copied ? 'checkmark' : 'copy-outline'}
            size={13}
            color={copied ? '#10b981' : '#94a3b8'}
          />
          <Text style={[codeBlockStyles.copyText, copied && { color: '#10b981' }]}>
            {copied ? '已复制' : '复制代码'}
          </Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={codeBlockStyles.codeScroll}>
        <Text style={codeBlockStyles.codeText} selectable={true}>
          {code}
        </Text>
      </ScrollView>
    </View>
  );
}

const codeBlockStyles = StyleSheet.create({
  container: {
    backgroundColor: '#0f172a',
    borderRadius: 10,
    marginVertical: 10,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#1e293b',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  langText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94a3b8',
    letterSpacing: 0.5,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '500',
  },
  codeScroll: {
    padding: 12,
  },
  codeText: {
    color: '#f8fafc',
    fontSize: 13,
    lineHeight: 20,
    fontFamily: MonoFont,
  },
});

const imageComponentStyles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  image: {
    width: '100%',
    maxWidth: '100%',
    borderRadius: 8,
  },
});

export default function NoteDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { serverUrl } = useAuth();

  const [note, setNote] = useState<Note | null>(null);
  const [notebookName, setNotebookName] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [showAIModal, setShowAIModal] = useState(false);
  const [showRAGModal, setShowRAGModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showImageViewer, setShowImageViewer] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [viewerInitialIndex, setViewerInitialIndex] = useState(0);
  const [syncStatus, setSyncStatus] = useState(() => mobileSyncManager.getSnapshot().status);
  const [tocList, setTocList] = useState<TocItem[]>([]);
  const [backlinksData, setBacklinksData] = useState<{ backlinks: any[]; unresolvedMentions: any[]; totalCount: number }>({
    backlinks: [],
    unresolvedMentions: [],
    totalCount: 0,
  });
  const [peekConfig, setPeekConfig] = useState<{
    visible: boolean;
    targetTitle?: string;
    targetNoteId?: string;
  }>({ visible: false });

  // 私密保险箱状态与正文解密状态
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(cryptoVault.hasSessionKey());
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [decryptedContent, setDecryptedContent] = useState<string>('');

  const [activeConflict, setActiveConflict] = useState<ConflictEntry | null>(null);
  const [conflictModalVisible, setConflictModalVisible] = useState(false);

  const parseToc = useCallback((content: string) => {
    const items = extractTocItems(content);
    if (items.length > 0 || !content) {
      setTocList(items);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = cryptoVault.subscribeVaultLock(unlocked => {
      setIsVaultUnlocked(unlocked);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const decryptCurrent = async () => {
      if (note?.isEncrypted && note.encryptedData) {
        if (isVaultUnlocked) {
          const pin = cryptoVault.getSessionKey();
          if (pin) {
            try {
              const plain = await cryptoVault.decryptNote(note.encryptedData, pin);
              setDecryptedContent(plain);
              parseToc(plain);
            } catch (err) {
              console.warn('Failed to decrypt note:', err);
            }
          }
        } else {
          setDecryptedContent('');
        }
      }
    };
    void decryptCurrent();
  }, [note?.isEncrypted, note?.encryptedData, isVaultUnlocked, parseToc]);

  // 智能伴侣抽屉状态
  const [showCompanionSheet, setShowCompanionSheet] = useState(false);
  const [companionInitialTab, setCompanionInitialTab] = useState<CompanionTab>('backlinks');
  const [isWeaving, setIsWeaving] = useState(false);
  const [aiInitialAction, setAiInitialAction] = useState<string>('full_summary');

  // 统一执行单项或批量反向双链回织（加密笔记先解密态回织并重新封装密文，严禁写入明文覆盖）
  const executeWeaveBacklinks = async (targets: any[], emptyMsg: string, successTitle: string, successMsg: (count: number) => string) => {
    if (!id || !note || targets.length === 0) return;
    if (note.isEncrypted && (!isVaultUnlocked || !cryptoVault.hasSessionKey())) {
      setShowVaultModal(true);
      Alert.alert('需要解锁', '私密笔记需先解锁安全箱后才能回织反向双链');
      return;
    }

    try {
      setIsWeaving(true);
      const baseContent = note.isEncrypted ? decryptedContent : (note.content || '');
      const { newContent, addedCount } = weaveBacklinksToText(baseContent, targets);
      if (addedCount === 0) {
        Alert.alert('提示', emptyMsg);
        return;
      }

      if (note.isEncrypted) {
        const sessionPin = cryptoVault.getSessionKey();
        const sessionSalt = cryptoVault.getSessionSalt();
        if (!sessionPin || !sessionSalt) {
          setShowVaultModal(true);
          Alert.alert('需要解锁', '私密笔记需先解锁安全箱后才能回织反向双链');
          return;
        }
        const encryptedData = await cryptoVault.encryptNote(newContent, sessionPin, sessionSalt);
        const updateRes = await notesApi.updateNote(id, {
          content: '',
          isEncrypted: true,
          encryptedData,
        });
        setDecryptedContent(newContent);
        if (updateRes.code === 200 && updateRes.data) {
          setNote(updateRes.data);
        } else {
          setNote(prev => (prev ? { ...prev, encryptedData } : prev));
        }
        parseToc(newContent);
      } else {
        const updateRes = await notesApi.updateNote(id, { content: newContent });
        if (updateRes.code === 200 && updateRes.data) {
          setNote(updateRes.data);
          parseToc(updateRes.data.content);
        } else {
          setNote(prev => (prev ? { ...prev, content: newContent } : prev));
          parseToc(newContent);
        }
      }

      await fetchBacklinks();
      Alert.alert(successTitle, successMsg(addedCount));
    } catch (e: any) {
      Alert.alert('回织失败', e.message || '网络连接异常');
    } finally {
      setIsWeaving(false);
    }
  };

  const handleWeaveBacklink = async (item: any) => {
    await executeWeaveBacklinks(
      [item],
      '当前笔记正文已包含该反向双链',
      '回织成功',
      () => `已在文末专区成功回织《${item.title}》反向双链`
    );
  };

  const handleWeaveAllBacklinks = async (items: any[]) => {
    await executeWeaveBacklinks(
      items,
      '所有反向双链已全部存在于当前正文中',
      '全部回织完成',
      count => `已在文末成功回织 ${count} 处反向双链`
    );
  };

  const handleOpenCompanionTab = (tab: CompanionTab) => {
    setCompanionInitialTab(tab);
    setShowCompanionSheet(true);
  };

  const processedContent = useMemo(() => {
    const rawContent = note?.isEncrypted ? (isVaultUnlocked ? decryptedContent : '') : note?.content;
    if (!rawContent) return '*该笔记暂无正文内容*';
    return rawContent.replace(/\[\[([^[\]\r\n]+)\]\]/g, (match, p1) => {
      const raw = p1.trim();
      let title = raw;
      let alias = raw;
      if (raw.includes('|')) {
        const parts = raw.split('|');
        title = parts[0].trim();
        alias = parts.slice(1).join('|').trim() || title;
      }
      // 检验本地倒排索引库中是否存在该标题的实体笔记
      const searchRes = mobileSearchEngine.search(title, { limit: 1 });
      const exists = searchRes.items.some(
        it => it.title.toLowerCase() === title.toLowerCase()
      );
      const protocol = exists ? 'wikilink' : 'ghostlink';
      return `[${alias}](${protocol}://${encodeURIComponent(title)})`;
    });
  }, [note?.content, note?.isEncrypted, decryptedContent, isVaultUnlocked]);

  const handleWikiLinkPress = (targetTitle: string) => {
    setPeekConfig({
      visible: true,
      targetTitle,
      targetNoteId: undefined,
    });
  };

  const handleBacklinkPress = (targetNoteId: string, title: string) => {
    setPeekConfig({
      visible: true,
      targetTitle: title,
      targetNoteId,
    });
  };

  const handleExecuteCreateWikiNote = async (targetTitle: string) => {
    try {
      let targetNbId = note ? note.notebookId : undefined;
      if (!targetNbId) {
        const nbRes = await notesApi.getNotebooks();
        targetNbId = nbRes?.data?.[0]?._id;
      }
      if (!targetNbId) {
        Alert.alert('提示', '未找到可用的笔记本，请先创建笔记本');
        return;
      }
      const createRes = await notesApi.createNote({
        title: targetTitle,
        content: '',
        notebookId: targetNbId,
      });
      if (createRes?.code === 200 && createRes.data) {
        setPeekConfig({ visible: false });
        router.push({
          pathname: '/note/edit',
          params: { id: createRes.data._id },
        });
      } else {
        throw new Error(createRes?.message || '创建失败');
      }
    } catch (err: any) {
      Alert.alert('创建失败', err.message || '网络连接异常');
    }
  };

  // 提取正文所有图片，组成连续画廊数组
  const docImages = useMemo(() => {
    const rawContent = note?.isEncrypted ? (isVaultUnlocked ? decryptedContent : '') : note?.content;
    if (!rawContent) return [];
    const regex = /!\[.*?\]\((.*?)\)/g;
    const images: string[] = [];
    let match;
    while ((match = regex.exec(rawContent)) !== null) {
      const rawTarget = match[1]?.trim();
      if (rawTarget) {
        const urlMatch = rawTarget.match(/^(?:<([^>]+)>|([^\s\)\"']+))/);
        let url = urlMatch ? (urlMatch[1] || urlMatch[2]) : rawTarget;
        if (url.startsWith('/') && serverUrl) {
          url = `${serverUrl.replace(/\/+$/, '')}${url}`;
        }
        images.push(url);
      }
    }
    return images;
  }, [note?.content, note?.isEncrypted, decryptedContent, isVaultUnlocked, serverUrl]);

  const handleOpenImage = useCallback((imageUrl: string) => {
    const index = docImages.findIndex(img => img === imageUrl);
    setViewerInitialIndex(index >= 0 ? index : 0);
    setShowImageViewer(true);
  }, [docImages]);

  const markdownRules = useMemo(
    () => ({
      image: (
        node: any,
        children: any,
        parent: any,
        styles: any,
        allowedImageHandlers: string[] = [
          'data:image/png;base64',
          'data:image/gif;base64',
          'data:image/jpeg;base64',
          'https://',
          'http://',
        ],
        defaultImageHandler: string | null = null
      ) => {
        const { src, alt } = node.attributes;
        if (!src) return null;

        const show = (allowedImageHandlers || []).some((prefix: string) =>
          src.toLowerCase().startsWith(prefix.toLowerCase())
        );
        let resolvedUri = show ? src : defaultImageHandler ? `${defaultImageHandler}${src}` : src;
        if (resolvedUri.startsWith('/') && serverUrl) {
          resolvedUri = `${serverUrl.replace(/\/+$/, '')}${resolvedUri}`;
        }

        return (
          <MarkdownImage
            key={node.key}
            sourceUri={resolvedUri}
            alt={alt}
            style={styles._VIEW_SAFE_image || styles.image}
            onPress={() => handleOpenImage(resolvedUri)}
          />
        );
      },
      paragraph: (node: any, children: any, parent: any, styles: any) => {
        const hasBlockChild = node.children?.some(
          (c: any) => c.type === 'image' || c.type === 'fence' || c.type === 'code_block'
        );
        if (hasBlockChild) {
          return (
            <View key={node.key} style={styles._VIEW_SAFE_paragraph}>
              {children}
            </View>
          );
        }
        return (
          <Text key={node.key} style={styles.paragraph} selectable={true}>
            {children}
          </Text>
        );
      },
      text: (node: any, children: any, parent: any, styles: any, inheritedStyles: any = {}) => (
        <Text key={node.key} style={[inheritedStyles, styles.text]} selectable={true}>
          {node.content}
        </Text>
      ),
      textgroup: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.textgroup} selectable={true}>
          {children}
        </Text>
      ),
      heading1: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.heading1} selectable={true}>
          {children}
        </Text>
      ),
      heading2: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.heading2} selectable={true}>
          {children}
        </Text>
      ),
      heading3: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.heading3} selectable={true}>
          {children}
        </Text>
      ),
      heading4: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.heading4} selectable={true}>
          {children}
        </Text>
      ),
      heading5: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.heading5} selectable={true}>
          {children}
        </Text>
      ),
      heading6: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.heading6} selectable={true}>
          {children}
        </Text>
      ),
      strong: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.strong} selectable={true}>
          {children}
        </Text>
      ),
      em: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.em} selectable={true}>
          {children}
        </Text>
      ),
      s: (node: any, children: any, parent: any, styles: any) => (
        <Text key={node.key} style={styles.s} selectable={true}>
          {children}
        </Text>
      ),
      code_inline: (node: any, children: any, parent: any, styles: any, inheritedStyles: any = {}) => (
        <Text key={node.key} style={[inheritedStyles, styles.code_inline]} selectable={true}>
          {node.content}
        </Text>
      ),
      fence: (node: any, children: any, parent: any, styles: any) => {
        let content = node.content;
        if (typeof content === 'string' && content.endsWith('\n')) {
          content = content.slice(0, -1);
        }
        return (
          <CodeBlockItem
            key={node.key}
            language={node.sourceInfo}
            code={content}
          />
        );
      },
      code_block: (node: any, children: any, parent: any, styles: any) => {
        let content = node.content;
        if (typeof content === 'string' && content.endsWith('\n')) {
          content = content.slice(0, -1);
        }
        return (
          <CodeBlockItem
            key={node.key}
            language=""
            code={content}
          />
        );
      },
      link: (node: any, children: any, parent: any, styles: any) => {
        const href = node.attributes?.href || '';
        if (href.startsWith('wikilink://')) {
          const targetTitle = decodeURIComponent(href.replace('wikilink://', ''));
          return (
            <TouchableOpacity
              key={node.key}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#eff6ff',
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 4,
                marginHorizontal: 2,
                borderWidth: 1,
                borderColor: '#bfdbfe',
              }}
              onPress={() => handleWikiLinkPress(targetTitle)}
              activeOpacity={0.7}
            >
              <Ionicons name="link" size={11} color="#2563eb" style={{ marginRight: 2 }} />
              <Text style={{ color: '#1d4ed8', fontWeight: '500', fontSize: 13 }}>
                {children}
              </Text>
            </TouchableOpacity>
          );
        }
        if (href.startsWith('ghostlink://')) {
          const targetTitle = decodeURIComponent(href.replace('ghostlink://', ''));
          return (
            <TouchableOpacity
              key={node.key}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#f8fafc',
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 4,
                marginHorizontal: 2,
                borderWidth: 1,
                borderStyle: 'dashed',
                borderColor: 'rgba(148, 163, 184, 0.65)',
              }}
              onPress={() => handleWikiLinkPress(targetTitle)}
              activeOpacity={0.7}
            >
              <Ionicons name="sparkles-outline" size={10} color="#64748b" style={{ marginRight: 2 }} />
              <Text style={{ color: '#64748b', fontWeight: '500', fontSize: 13 }}>
                {children}
              </Text>
            </TouchableOpacity>
          );
        }
        return (
          <Text
            key={node.key}
            style={styles.link}
            onPress={() => {
              if (href) Linking.openURL(href).catch(() => {});
            }}
          >
            {children}
          </Text>
        );
      },
    }),
    [serverUrl, handleOpenImage]
  );

  const fetchBacklinks = useCallback(async () => {
    if (!id) return;
    const resolvedId = await resolveNoteId(id);
    if (resolvedId.startsWith('local_')) return;
    try {
      const res = await notesApi.getNoteBacklinks(resolvedId);
      const data = res?.data;
      if (data) {
        const backlinks = data.backlinks || [];
        const unresolved = data.unresolvedBacklinks || data.unresolvedMentions || [];
        setBacklinksData({
          backlinks,
          unresolvedMentions: unresolved,
          totalCount: backlinks.length + unresolved.length,
        });
      }
    } catch {
      // 忽略
    }
  }, [id]);

  const fetchNote = useCallback(async () => {
    if (!id) return;
    const resolvedId = await resolveNoteId(id);
    let hasLocalData = false;
    let hasLocalDirtyOrPending = false;

    // 本地优先瞬时上屏（保留加密状态与内容版本基准）
    try {
      const localCache = await getNoteCache(resolvedId);
      const pendingQueue = await hasPendingMutationsForNote(resolvedId);
      const hasConflict = mobileSyncManager.hasConflict(resolvedId);
      hasLocalDirtyOrPending = Boolean(localCache?.isDirty || pendingQueue || hasConflict);

      if (localCache) {
        hasLocalData = true;
        setNote({
          _id: localCache.id,
          title: localCache.title,
          content: localCache.content,
          notebookId: localCache.notebookId || '',
          parentId: localCache.parentId ?? null,
          isEncrypted: Boolean(localCache.isEncrypted),
          encryptedData: localCache.encryptedData ?? undefined,
          contentVersion: localCache.contentVersion,
          updatedAt: localCache.updatedAt,
        } as Note);
        parseToc(localCache.content);
        setIsLoading(false);
      }
    } catch {}

    // 纯离线尚未同步的本地草稿跳过远端拉取以防 404
    if (resolvedId.startsWith('local_')) {
      if (!hasLocalData) {
        setIsLoading(false);
      }
      return;
    }

    try {
      if (!hasLocalData) {
        setIsLoading(true);
      }
      const res = await notesApi.getNoteDetail(resolvedId);
      if (res.code === 200 && res.data) {
        // 本地存在未同步脏草稿、待发队列或待裁决冲突时，严禁远端结果覆盖本地快照
        if (hasLocalDirtyOrPending && hasLocalData) {
          return;
        }
        setNote(res.data);
        parseToc(res.data.content);
        mobileSyncManager.setLastKnownRemoteUpdatedAt(
          res.data._id,
          res.data.updatedAt,
          res.data.isEncrypted ? (res.data.encryptedData ?? '') : res.data.content,
          res.data.contentVersion,
          res.data.title
        );
        await saveNoteCache({
          id: res.data._id,
          title: res.data.title,
          content: res.data.isEncrypted ? '' : res.data.content,
          notebookId: res.data.notebookId,
          parentId: res.data.parentId,
          isEncrypted: Boolean(res.data.isEncrypted),
          encryptedData: res.data.encryptedData ?? null,
          contentVersion: res.data.contentVersion,
          remoteUpdatedAt: res.data.updatedAt,
          updatedAt: res.data.updatedAt,
          lastSavedContent: res.data.isEncrypted ? '' : res.data.content,
          lastSyncedAt: new Date().toISOString(),
          isDirty: false,
        });
      }
    } catch (e: any) {
      if (!hasLocalData) {
        Alert.alert('加载失败', e.message || '无法获取笔记内容');
      }
    } finally {
      setIsLoading(false);
    }
  }, [id, parseToc]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      void fetchNote();
      void fetchBacklinks();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchNote, fetchBacklinks]);

  useEffect(() => {
    if (!id) return;
    let activeResolvedId = id;
    void resolveNoteId(id).then(r => {
      activeResolvedId = r;
      const existing = mobileSyncManager.getConflict(r);
      if (existing) setActiveConflict(existing);
    });

    const unsubSync = mobileSyncManager.subscribe(snapshot => {
      setSyncStatus(snapshot.status);
      const matched =
        snapshot.conflicts?.find(c => c.noteId === activeResolvedId || c.noteId === id) || null;
      setActiveConflict(matched);
    });

    const unsubResolved = mobileSyncManager.subscribeConflictResolved(resolvedId => {
      if (resolvedId === activeResolvedId || resolvedId === id) {
        void fetchNote();
      }
    });

    return () => {
      unsubSync();
      unsubResolved();
    };
  }, [id, fetchNote]);

  const handleDeleteNote = useCallback(() => {
    const executeDelete = async () => {
      try {
        if (!id) return;
        const targetId = note?._id || (await resolveNoteId(id));
        let queuedOffline = false;
        if (targetId.startsWith('local_')) {
          await mobileSyncManager.queueOfflineAction(targetId, 'delete');
          await deleteNoteCache(targetId);
          queuedOffline = true;
        } else {
          try {
            await notesApi.deleteNote(targetId);
            await deleteNoteCache(targetId);
          } catch (err: any) {
            if (!err?.status) {
              await mobileSyncManager.queueOfflineAction(targetId, 'delete');
              await deleteNoteCache(targetId);
              queuedOffline = true;
            } else {
              throw err;
            }
          }
        }
        const doneMsg = queuedOffline ? '当前离线，删除操作已加入队列' : '笔记已成功删除';
        if (Platform.OS === 'web') {
          window.alert(doneMsg);
        } else {
          Alert.alert(queuedOffline ? '已加入离线队列' : '已删除', doneMsg);
        }
        router.back();
      } catch (e: any) {
        if (Platform.OS === 'web') {
          window.alert('删除失败: ' + e.message);
        } else {
          Alert.alert('删除失败', e.message);
        }
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm('确定要将这篇笔记移入回收站吗？')) {
        void executeDelete();
      }
      return;
    }

    Alert.alert('删除确认', '确定要将这篇笔记移入回收站吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => void executeDelete(),
      },
    ]);
  }, [id, note, router]);

  const handleToggleStar = useCallback(async () => {
    if (!note) return;
    const nextStatus = !note.isStarred;
    setNote({ ...note, isStarred: nextStatus });
    try {
      await notesApi.updateNoteStarred(note._id, nextStatus);
    } catch (e: any) {
      if (!e?.status) {
        await mobileSyncManager.queueOfflineAction(note._id, 'star', { isStarred: nextStatus });
      } else {
        setNote({ ...note, isStarred: !nextStatus });
      }
    }
  }, [note]);

  // 映射当前笔记所属笔记本名称用于顶栏归属胶囊
  useEffect(() => {
    const nbId = note?.notebookId;
    if (!nbId) return;
    let active = true;
    void notesApi
      .getNotebooks()
      .then(res => {
        if (!active || res.code !== 200) return;
        const matched = (res.data || []).find(nb => nb._id === nbId);
        if (matched?.name) {
          setNotebookName(parseDisplayTitle(matched.name).title);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [note?.notebookId]);

  const rawBodyForMetrics = note?.isEncrypted ? (isVaultUnlocked ? decryptedContent : '') : note?.content || '';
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
          void handleToggleStar();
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
            setShowVaultModal(true);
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
        handleDeleteNote();
      },
    });
    return items;
  }, [note, isVaultUnlocked, handleDeleteNote, handleToggleStar]);

  const syncMetaBadge = useMemo(() => {
    if (activeConflict || syncStatus === 'conflict') {
      return { text: '待裁决', dot: Daylight.crimson, bg: Daylight.crimsonTint, fg: Daylight.crimson };
    }
    if (syncStatus === 'pending' || syncStatus === 'syncing') {
      return { text: '同步中', dot: Daylight.amber, bg: Daylight.amberTint, fg: Daylight.amberInk };
    }
    if (syncStatus === 'offline') {
      return { text: '离线缓存', dot: Daylight.inkSecondary, bg: Daylight.subtle, fg: Daylight.inkSecondary };
    }
    return { text: '已同步', dot: Daylight.emerald, bg: Daylight.emeraldTint, fg: Daylight.emeraldInk };
  }, [activeConflict, syncStatus]);

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Stitch 04 极简阅读顶栏：左返回 + 笔记本标签 · 右侧严格 3 图标（编辑 / 历史 / 更多） */}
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
          {notebookName ? (
            <View style={styles.notebookPill}>
              <Ionicons name="book-outline" size={11.5} color={Daylight.brandCta} />
              <Text style={styles.notebookPillText} numberOfLines={1}>
                {notebookName}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.headerRightActions}>
          <TouchableOpacity
            style={styles.headerActionBtn}
            onPress={() =>
              router.push({
                pathname: '/note/edit',
                params: { id: note?._id },
              })
            }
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

      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Daylight.brandCta} />
        </View>
      ) : note ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {Boolean(activeConflict) && (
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

          {/* 笔记 H1 标题与 Stitch 04 丰满元信息行 */}
          <View style={styles.titleBlock}>
            {parsedTitle.isWarning ? (
              <View style={styles.warningTitlePill}>
                <Ionicons name="warning-outline" size={12} color={Daylight.amberInk} />
                <Text style={styles.warningTitlePillText}>重要记录</Text>
              </View>
            ) : null}
            <Text style={styles.noteTitle} selectable={true}>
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

          {/* 原生 Markdown 渲染主体 */}
          {note.isEncrypted && !isVaultUnlocked ? (
            <View style={styles.vaultLockedCard}>
              <View style={styles.vaultIconCircle}>
                <Ionicons name="lock-closed" size={32} color="#d97706" />
              </View>
              <Text style={styles.vaultLockedTitle}>此笔记已端到端加密保护</Text>
              <Text style={styles.vaultLockedDesc}>
                正文已由零知识 AES-256-GCM 封装，请验证主密码以查看
              </Text>
              <TouchableOpacity
                style={styles.vaultUnlockBtn}
                onPress={() => setShowVaultModal(true)}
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

          {/* 反向链接面板 (Backlinks) */}
          {backlinksData.totalCount > 0 && (
            <View style={styles.backlinksContainer}>
              <View style={styles.backlinksHeader}>
                <View style={styles.backlinksHeaderLeft}>
                  <Ionicons name="git-network-outline" size={16} color="#2563eb" />
                  <Text style={styles.backlinksTitle}>反向链接 (Backlinks)</Text>
                  <View style={styles.backlinksBadge}>
                    <Text style={styles.backlinksBadgeText}>{backlinksData.totalCount}</Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.openCompanionBtn}
                  onPress={() => handleOpenCompanionTab('backlinks')}
                  activeOpacity={0.7}
                >
                  <Ionicons name="sparkles" size={13} color="#0958d9" style={{ marginRight: 4 }} />
                  <Text style={styles.openCompanionBtnText}>知识伴侣</Text>
                </TouchableOpacity>
              </View>

              {backlinksData.backlinks.map((item: any) => {
                const nbName = item.notebook?.name || item.notebookId?.name;
                const nbColor = item.notebook?.color || '#3b82f6';
                const snippet = item.snippet || item.contextSnippet;
                const isWeaved = isItemWeaved(note?.content || '', item.title);

                return (
                  <View key={item._id} style={styles.backlinkCard}>
                    <TouchableOpacity
                      onPress={() => handleBacklinkPress(item._id, item.title)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.backlinkTopRow}>
                        <Ionicons name="document-text-outline" size={14} color="#3b82f6" />
                        <Text style={styles.backlinkNoteTitle} numberOfLines={1}>{item.title}</Text>
                        {nbName && (
                          <View style={[styles.backlinkNotebookTag, { borderColor: nbColor + '30', borderWidth: 1 }]}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: nbColor, marginRight: 4 }} />
                            <Text style={styles.backlinkNotebookText}>{nbName}</Text>
                          </View>
                        )}
                      </View>
                      {snippet && (
                        <Text style={styles.backlinkSnippet} numberOfLines={2}>
                          “{snippet.replace(/==/g, '')}”
                        </Text>
                      )}
                    </TouchableOpacity>

                    <View style={styles.backlinkCardActionRow}>
                      <TouchableOpacity
                        style={[styles.backlinkWeaveBtn, isWeaved && styles.backlinkWeaveBtnDisabled]}
                        disabled={isWeaved || isWeaving}
                        onPress={() => handleWeaveBacklink(item)}
                      >
                        <Ionicons
                          name={isWeaved ? 'checkmark-circle-outline' : 'link-outline'}
                          size={12}
                          color={isWeaved ? '#94a3b8' : '#1890ff'}
                          style={{ marginRight: 3 }}
                        />
                        <Text style={[styles.backlinkWeaveBtnText, isWeaved && styles.backlinkWeaveBtnDisabledText]}>
                          {isWeaved ? '已回织' : '一键回织'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {backlinksData.unresolvedMentions?.map((item: any) => {
                const nbName = item.notebook?.name || item.notebookId?.name;
                const snippet = item.snippet || item.contextSnippet;

                return (
                  <TouchableOpacity
                    key={`unresolved-${item._id}`}
                    style={[styles.backlinkCard, { borderColor: '#fed7aa', backgroundColor: '#fffaf5' }]}
                    onPress={() => handleBacklinkPress(item._id, item.title)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.backlinkTopRow}>
                      <Ionicons name="at-circle-outline" size={14} color="#ea580c" />
                      <Text style={styles.backlinkNoteTitle} numberOfLines={1}>{item.title}</Text>
                      <View style={[styles.backlinkNotebookTag, { backgroundColor: '#ffedd5' }]}>
                        <Text style={[styles.backlinkNotebookText, { color: '#c2410c' }]}>文本提及</Text>
                      </View>
                      {nbName && (
                        <View style={styles.backlinkNotebookTag}>
                          <Text style={styles.backlinkNotebookText}>{nbName}</Text>
                        </View>
                      )}
                    </View>
                    {snippet && (
                      <Text style={styles.backlinkSnippet} numberOfLines={2}>
                        “{snippet.replace(/==/g, '')}”
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>笔记不存在或已被删除</Text>
        </View>
      )}

      {/* 悬浮智能伴侣胶囊 (Floating Companion Pill) */}
      {!isLoading && note && (
        <TouchableOpacity
          style={styles.floatingCompanionPill}
          onPress={() => handleOpenCompanionTab('backlinks')}
          activeOpacity={0.88}
        >
          <Ionicons name="sparkles" size={15} color="#0958d9" style={{ marginRight: 6 }} />
          <Text style={styles.floatingCompanionText}>知识伴侣</Text>
          {backlinksData.totalCount > 0 && (
            <View style={styles.floatingCompanionBadge}>
              <Text style={styles.floatingCompanionBadgeText}>{backlinksData.totalCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      )}

      {/* 统一智能知识伴侣四合一抽屉 */}
      {note && (
        <NoteCompanionBottomSheet
          visible={showCompanionSheet}
          onClose={() => setShowCompanionSheet(false)}
          noteId={note._id}
          noteTitle={parsedTitle.title}
          noteContent={rawBodyForMetrics}
          tocList={tocList}
          backlinksData={backlinksData}
          initialTab={companionInitialTab}
          isWeaving={isWeaving}
          onSelectTocItem={() => {
            setShowCompanionSheet(false);
          }}
          onOpenNote={(targetId, title) => {
            setShowCompanionSheet(false);
            setPeekConfig({
              visible: true,
              targetTitle: title,
              targetNoteId: targetId,
            });
          }}
          onWeaveBacklink={handleWeaveBacklink}
          onWeaveAllBacklinks={handleWeaveAllBacklinks}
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

      {/* 顶栏「更多 ···」收拢动作面板 */}
      <ActionContextSheet
        visible={showMoreSheet}
        title={parsedTitle.title}
        subtitle={notebookName || undefined}
        items={moreMenuItems}
        onClose={() => setShowMoreSheet(false)}
      />

      {/* 跨笔记本与目录移动抽屉 (MoveNoteBottomSheet) */}
      {note && (
        <MoveNoteBottomSheet
          visible={showMoveModal}
          noteId={note._id}
          noteTitle={note.title || ''}
          isFolder={note.type === 'folder'}
          currentNotebookId={note.notebookId}
          currentParentId={note.parentId}
          onClose={() => setShowMoveModal(false)}
          onSuccess={(targetNotebookId, targetParentId) => {
            setNote(prev => (prev ? { ...prev, notebookId: targetNotebookId, parentId: targetParentId } : prev));
            Alert.alert('提示', '笔记已成功移动');
          }}
        />
      )}

      {/* 全屏手势图片查看器与画廊 */}
      <ImageViewerModal
        visible={showImageViewer}
        images={docImages}
        initialIndex={viewerInitialIndex}
        onClose={() => setShowImageViewer(false)}
      />

      {/* AI 创作助手 */}
      <AIAssistantModal
        visible={showAIModal}
        onClose={() => setShowAIModal(false)}
        noteTitle={note?.title || ''}
        noteContent={rawBodyForMetrics}
        initialAction={aiInitialAction}
        isEditable={false}
      />

      {/* 全库/当前篇 RAG 知识库智能问答 */}
      <RAGKnowledgeModal
        visible={showRAGModal}
        onClose={() => setShowRAGModal(false)}
        defaultScope="note"
        initialMode="chat"
        currentNoteId={note?._id}
        currentNoteTitle={note?.title}
        currentNotebookId={note?.notebookId}
      />

      {/* 历史版本快照与 Diff 对比 */}
      {note && (
        <VersionHistoryModal
          visible={showHistoryModal}
          onClose={() => setShowHistoryModal(false)}
          noteId={note._id}
          currentContent={rawBodyForMetrics}
          onRollbackSuccess={updatedNote => {
            setNote(updatedNote);
          }}
        />
      )}

      {/* 双链与反向链接轻量底抽弹窗预览 (Bottom Sheet Peek) */}
      <NotePeekBottomSheet
        visible={peekConfig.visible}
        targetTitle={peekConfig.targetTitle}
        targetNoteId={peekConfig.targetNoteId}
        onClose={() => setPeekConfig({ visible: false })}
        onOpenFullNote={targetId => {
          router.push({
            pathname: '/note/[id]',
            params: { id: targetId },
          });
        }}
        onCreateAndEdit={handleExecuteCreateWikiNote}
      />

      {/* 安全箱解锁弹窗 */}
      <VaultUnlockModal
        visible={showVaultModal}
        onClose={() => setShowVaultModal(false)}
        onSuccess={() => {
          setShowVaultModal(false);
        }}
      />

      {/* 版本冲突比对裁决弹窗 */}
      <ConflictResolveModal
        visible={conflictModalVisible}
        conflict={activeConflict}
        onClose={() => setConflictModalVisible(false)}
        onResolved={() => {
          setConflictModalVisible(false);
          void fetchNote();
        }}
      />
    </SafeAreaView>
  );
}

const markdownStyles = {
  body: {
    fontSize: 16,
    lineHeight: 28,
    color: '#1e293b',
  },
  paragraph: {
    marginTop: 0,
    marginBottom: 12,
    fontSize: 16,
    lineHeight: 28,
    color: '#1e293b',
  },
  heading1: {
    fontSize: 24,
    fontWeight: 'bold' as const,
    color: '#0f172a',
    marginTop: 24,
    marginBottom: 12,
  },
  heading2: {
    fontSize: 20,
    fontWeight: 'bold' as const,
    color: '#0f172a',
    marginTop: 20,
    marginBottom: 10,
  },
  heading3: {
    fontSize: 18,
    fontWeight: '600' as const,
    color: '#1e293b',
    marginTop: 16,
    marginBottom: 8,
  },
  code_inline: {
    backgroundColor: '#f1f5f9',
    color: '#0f172a',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 14,
    fontFamily: MonoFont,
  },
  code_block: {
    backgroundColor: '#0f172a',
    color: '#f8fafc',
    borderRadius: 8,
    padding: 12,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: MonoFont,
    marginVertical: 12,
  },
  fence: {
    backgroundColor: '#0f172a',
    color: '#f8fafc',
    borderRadius: 8,
    padding: 12,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: MonoFont,
    marginVertical: 12,
  },
  hr: {
    backgroundColor: Daylight.border,
    height: 1,
    marginVertical: 18,
  },
  blockquote: {
    backgroundColor: '#f8fafc',
    borderLeftColor: '#1890ff',
    borderLeftWidth: 4,
    paddingLeft: 12,
    paddingVertical: 4,
    marginVertical: 10,
    color: '#475569',
  },
  link: {
    color: '#1890ff',
    textDecorationLine: 'underline' as const,
  },
  image: {
    borderRadius: 8,
    marginVertical: 12,
    width: Dimensions.get('window').width - 48,
    height: 220,
  },
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Daylight.surface,
  },
  detailHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    backgroundColor: Daylight.surface,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.subtle,
  },
  headerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingRight: 4,
    flexShrink: 0,
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Daylight.inkPrimary,
  },
  notebookPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    maxWidth: 140,
  },
  notebookPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  headerActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 96,
  },
  titleBlock: {
    marginBottom: 10,
  },
  warningTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: Daylight.amberTint,
    borderWidth: 1,
    borderColor: Daylight.amberBorder,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    marginBottom: 8,
  },
  warningTitlePillText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.amberInk,
  },
  noteTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.4,
    lineHeight: 33,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.subtle,
  },
  metaText: {
    flex: 1,
    fontSize: 12,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
  },
  syncInlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    flexShrink: 0,
  },
  syncInlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  syncInlineText: {
    fontSize: 11,
    fontWeight: '600',
  },
  markdownWrapper: {
    marginTop: 4,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontSize: 15,
    color: '#94a3b8',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '60%',
    paddingBottom: 32,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  tocScroll: {
    padding: 16,
  },
  tocItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  tocBullet: {
    color: '#1890ff',
    marginRight: 8,
    fontSize: 16,
  },
  tocText: {
    fontSize: 14,
    color: '#334155',
    flex: 1,
  },
  tocH1: {
    fontWeight: '600',
    color: '#0f172a',
  },
  backlinksContainer: {
    marginTop: 24,
    marginBottom: 40,
    padding: 16,
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  backlinksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 6,
  },
  backlinksTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  backlinksBadge: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  backlinksBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0958d9',
    fontFamily: MonoFont,
  },
  backlinkCard: {
    padding: 13,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
    ...EditorialShadow.card,
  },
  backlinkTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backlinkNoteTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
    flex: 1,
  },
  backlinkNotebookTag: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  backlinkNotebookText: {
    fontSize: 10,
    color: '#64748b',
  },
  backlinkSnippet: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 18,
    color: '#64748b',
    backgroundColor: '#f8fafc',
    padding: 8,
    borderRadius: 6,
  },
  headerCompanionBtn: {
    position: 'relative',
  },
  headerCompanionBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#0958d9',
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 1,
    minWidth: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCompanionBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#ffffff',
    fontFamily: MonoFont,
  },
  backlinksHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  openCompanionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  openCompanionBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0958d9',
  },
  backlinkCardActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  backlinkWeaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  backlinkWeaveBtnDisabled: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
  },
  backlinkWeaveBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0958d9',
  },
  backlinkWeaveBtnDisabledText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#94a3b8',
  },
  floatingCompanionPill: {
    position: 'absolute',
    right: 18,
    bottom: 24,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#dbeafe',
    ...EditorialShadow.elevated,
    zIndex: 99,
  },
  floatingCompanionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#004785',
  },
  floatingCompanionBadge: {
    backgroundColor: '#0958d9',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginLeft: 6,
  },
  floatingCompanionBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ffffff',
    fontFamily: MonoFont,
  },
  vaultLockedCard: {
    marginVertical: 40,
    padding: 32,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...EditorialShadow.card,
  },
  vaultIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(217, 119, 6, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  vaultLockedTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  vaultLockedDesc: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    paddingHorizontal: 16,
  },
  vaultUnlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.amber,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 999,
    ...EditorialShadow.card,
  },
  vaultUnlockBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  conflictBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  conflictBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#dc2626',
  },
});

import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../api/notesApi';
import { Note, Notebook } from '../../api/types';
import { Config } from '../../constants/Config';
import { Daylight, EditorialShadow, HeaderDotOverlayStyle, MonoFont } from '../../constants/theme';
import { MobileBrandLogo } from '../../components/MobileBrandLogo';
import SyncStatusPill from '../../components/SyncStatusPill';
import RAGKnowledgeModal from '../../components/RAGKnowledgeModal';
import MoveNoteBottomSheet from '../../components/MoveNoteBottomSheet';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import ActionContextSheet, {
  ActionSheetItem,
  triggerHaptic,
} from '../../components/ActionContextSheet';
import TextPromptModal from '../../components/TextPromptModal';
import * as cryptoVault from '../../utils/cryptoVault';
import { mobileSearchEngine, SearchResultItem } from '../../utils/search/mobileSearchEngine';
import { mobileSyncManager } from '../../utils/storage/mobileSyncManager';
import { getAllCachedNotes } from '../../utils/storage/mobileNotesDB';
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
  parseExcerptTokens,
  resolveNoteExcerpt,
} from '../../utils/noteSnippet';
import {
  filterCachedNotesForScope,
  getNotebookSelectionState,
  getNotesDataVersion,
  markNotesDataDirty,
  normalizeRouteParam,
} from '../../utils/notebookNavigationHelper';

type WorkspaceFilter = 'all' | 'recent' | 'starred' | 'folders';

const WORKSPACE_FILTERS: { key: WorkspaceFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'recent', label: '最近' },
  { key: 'starred', label: '收藏' },
  { key: 'folders', label: '文件夹' },
];

const renderHighlightedText = (text: string, query: string, style?: any, highlightStyle?: any) => {
  if (!text) return null;
  if (!query) return <Text style={style}>{text}</Text>;

  const lowerText = text.toLowerCase();
  const lowerKey = query.toLowerCase().trim();
  if (!lowerKey) return <Text style={style}>{text}</Text>;

  const index = lowerText.indexOf(lowerKey);
  if (index === -1) {
    for (const ch of lowerKey) {
      const chIdx = lowerText.indexOf(ch);
      if (chIdx !== -1) {
        const before = text.slice(0, chIdx);
        const match = text.slice(chIdx, chIdx + 1);
        const after = text.slice(chIdx + 1);
        return (
          <Text style={style}>
            {before}
            <Text style={highlightStyle || styles.highlightMark}>{match}</Text>
            {renderHighlightedText(after, query, style, highlightStyle)}
          </Text>
        );
      }
    }
    return <Text style={style}>{text}</Text>;
  }

  const before = text.slice(0, index);
  const match = text.slice(index, index + lowerKey.length);
  const after = text.slice(index + lowerKey.length);

  return (
    <Text style={style}>
      {before}
      <Text style={highlightStyle || styles.highlightMark}>{match}</Text>
      {renderHighlightedText(after, query, style, highlightStyle)}
    </Text>
  );
};

export default function NotesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const routeParams = useLocalSearchParams<{
    notebookId?: string | string[];
    nbSelectSeq?: string | string[];
  }>();
  const routeNbId = normalizeRouteParam(routeParams.notebookId);
  const routeSelectSeq = normalizeRouteParam(routeParams.nbSelectSeq);

  const [notes, setNotes] = useState<Note[]>([]);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [activeFilter, setActiveFilter] = useState<WorkspaceFilter>('all');
  const [scopedNotebookId, setScopedNotebookId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searchMetrics, setSearchMetrics] = useState({ latencyMs: 0, total: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showRAGModal, setShowRAGModal] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [moveTargetNote, setMoveTargetNote] = useState<any>(null);
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [pendingEncryptItem, setPendingEncryptItem] = useState<any>(null);
  const [contextSheet, setContextSheet] = useState<{
    title: string;
    subtitle: string;
    items: ActionSheetItem[];
  } | null>(null);
  const [promptConfig, setPromptConfig] = useState<{
    mode: 'rename' | 'create_folder';
    item: any;
    title: string;
    placeholder: string;
    defaultValue: string;
  } | null>(null);

  const hasLoadedOnceRef = useRef(false);
  const lastFetchTimeRef = useRef(0);
  const notebooksRef = useRef<Notebook[]>([]);
  const fetchSeqRef = useRef(0);
  const consumedSelectionSeqRef = useRef(0);
  const lastHandledRouteSelectSeqRef = useRef<string | null>(null);
  const loadedDataVersionRef = useRef(-1);
  const activeFilterRef = useRef<WorkspaceFilter>('all');
  const scopedNotebookIdRef = useRef<string | null>(null);
  const latestRouteParamsRef = useRef<{ routeNbId: string | null; routeSelectSeq: string | null }>({
    routeNbId: null,
    routeSelectSeq: null,
  });

  useEffect(() => {
    latestRouteParamsRef.current = { routeNbId, routeSelectSeq };
  }, [routeNbId, routeSelectSeq]);

  useEffect(() => {
    const timer = setTimeout(() => {
      mobileSearchEngine.init();
    }, 200);
    const unsubscribeSync = mobileSyncManager.subscribeNoteSynced(() => {
      markNotesDataDirty();
    });
    return () => {
      clearTimeout(timer);
      unsubscribeSync();
    };
  }, []);

  const loadData = useCallback(
    async (
      isRefresh = false,
      options?: {
        filter?: WorkspaceFilter;
        notebookScope?: string | null;
      }
    ) => {
      const isFirstLoad = !hasLoadedOnceRef.current;
      const now = Date.now();
      const { routeNbId: currentRouteNbId, routeSelectSeq: currentRouteSelectSeq } =
        latestRouteParamsRef.current;

      const selectionState = getNotebookSelectionState();
      const hasPendingInMemorySelection =
        selectionState.selectionSeq > consumedSelectionSeqRef.current;
      const hasPendingRouteSelection = Boolean(
        currentRouteSelectSeq && currentRouteSelectSeq !== lastHandledRouteSelectSeqRef.current
      );
      const hasExplicitRouteSelection = hasPendingInMemorySelection || hasPendingRouteSelection;

      let targetFilter = options?.filter ?? activeFilterRef.current;
      let targetNotebookScope =
        options && 'notebookScope' in options
          ? options.notebookScope ?? null
          : scopedNotebookIdRef.current;

      if (hasExplicitRouteSelection && !(options && 'notebookScope' in options)) {
        const incomingNbId = hasPendingInMemorySelection
          ? selectionState.pendingNotebookId
          : currentRouteNbId;
        if (incomingNbId) {
          targetNotebookScope = incomingNbId;
          targetFilter = 'all';
        }
      }

      const currentDataVersion = getNotesDataVersion();
      const filterChanged = targetFilter !== activeFilterRef.current;
      const scopeChanged = targetNotebookScope !== scopedNotebookIdRef.current;
      const hasDataMutation = currentDataVersion !== loadedDataVersionRef.current;

      if (
        !isRefresh &&
        !isFirstLoad &&
        !filterChanged &&
        !scopeChanged &&
        !hasExplicitRouteSelection &&
        !hasDataMutation &&
        now - lastFetchTimeRef.current < 25000
      ) {
        return;
      }

      consumedSelectionSeqRef.current = selectionState.selectionSeq;
      if (currentRouteSelectSeq) {
        lastHandledRouteSelectSeqRef.current = currentRouteSelectSeq;
      }

      activeFilterRef.current = targetFilter;
      scopedNotebookIdRef.current = targetNotebookScope;
      setActiveFilter(targetFilter);
      setScopedNotebookId(targetNotebookScope);

      if (hasExplicitRouteSelection || scopeChanged) {
        setSearchQuery('');
        setSearchResults([]);
        setSearchMetrics({ latencyMs: 0, total: 0 });
      }

      const fetchSeq = ++fetchSeqRef.current;

      try {
        if (isRefresh) {
          setIsRefreshing(true);
        } else if (filterChanged || scopeChanged) {
          setIsLoading(true);
        } else if (isFirstLoad) {
          try {
            const cached = await getAllCachedNotes();
            const scopedCached = filterCachedNotesForScope(cached, targetNotebookScope, null);
            if (scopedCached.length > 0) {
              setNotes(
                scopedCached.map(c => ({
                  _id: c.id,
                  title: c.title,
                  content: c.content,
                  notebookId: c.notebookId || '',
                  parentId: c.parentId ?? null,
                  userId: '',
                  updatedAt: c.updatedAt,
                  createdAt: c.updatedAt,
                  isStarred: false,
                  tags: [],
                }))
              );
              setIsLoading(false);
            } else {
              setIsLoading(true);
            }
          } catch {
            setIsLoading(true);
          }
        }

        const nbPromise =
          notebooksRef.current.length === 0 || isRefresh || hasDataMutation
            ? notesApi.getNotebooks().catch(() => ({ code: 500, data: [] as Notebook[] }))
            : Promise.resolve({ code: 200, data: notebooksRef.current });

        let notesPromise;
        if (targetFilter === 'starred') {
          notesPromise = notesApi.getStarredNotes({ limit: 80 });
        } else if (targetFilter === 'recent') {
          notesPromise = notesApi.getRecentNotes({ limit: 60, type: 'note', sort: 'recent' });
        } else if (targetFilter === 'folders') {
          notesPromise = targetNotebookScope
            ? notesApi.getNotebookNotes(targetNotebookScope, { parentId: 'null' })
            : notesApi.getRecentNotes({ limit: 80, type: 'folder', rootOnly: true, sort: 'updated' });
        } else if (targetNotebookScope) {
          notesPromise = notesApi.getNotebookNotes(targetNotebookScope, { parentId: 'null' });
        } else {
          notesPromise = notesApi.getRecentNotes({ limit: 80, rootOnly: true, sort: 'updated' });
        }

        const [nbRes, notesRes] = await Promise.all([nbPromise, notesPromise]);
        if (fetchSeq !== fetchSeqRef.current) return;

        let loadedNotebooks = notebooksRef.current;
        if (nbRes.code === 200 && Array.isArray(nbRes.data)) {
          loadedNotebooks = [...nbRes.data].sort((a, b) => {
            const aIsDefault = Boolean(a.isDefault || (a.title || a.name) === '默认笔记本');
            const bIsDefault = Boolean(b.isDefault || (b.title || b.name) === '默认笔记本');
            if (aIsDefault && !bIsDefault) return -1;
            if (!aIsDefault && bIsDefault) return 1;
            return 0;
          });
          notebooksRef.current = loadedNotebooks;
          setNotebooks(loadedNotebooks);
        }

        if (notesRes && notesRes.code === 200 && Array.isArray(notesRes.data)) {
          let remoteNotes = notesRes.data;
          if (targetFilter === 'folders') {
            remoteNotes = remoteNotes.filter(item => item.type === 'folder');
          }

          const cached = await getAllCachedNotes();
          if (fetchSeq !== fetchSeqRef.current) return;

          const pendingOffline =
            targetFilter === 'all'
              ? filterCachedNotesForScope(
                  cached.filter(c => c.id.startsWith('local_')),
                  targetNotebookScope,
                  null
                )
              : [];

          const mergedNotes: Note[] = [
            ...pendingOffline.map(c => ({
              _id: c.id,
              title: c.title,
              content: c.content,
              notebookId: c.notebookId || targetNotebookScope || '',
              parentId: c.parentId ?? null,
              userId: '',
              updatedAt: c.updatedAt,
              createdAt: c.updatedAt,
              isStarred: false,
              tags: [],
            })),
            ...remoteNotes,
          ];

          setNotes(mergedNotes);

          const nbNameMap = new Map(
            loadedNotebooks.map(nb => [nb._id, nb.title || nb.name || '默认笔记本'])
          );
          const searchDocs = mergedNotes
            .filter(n => n.type !== 'folder')
            .map((n: Note) => ({
              id: n._id,
              title: n.title,
              snippet: n.excerpt || n.content || '',
              notebookId: n.notebookId || '',
              notebookName: nbNameMap.get(n.notebookId) || '默认笔记本',
              updatedAt: n.updatedAt,
              isStarred: n.isStarred,
            }));
          if (searchDocs.length > 0) {
            mobileSearchEngine.batchUpsertDocuments(searchDocs);
          }

          lastFetchTimeRef.current = Date.now();
          loadedDataVersionRef.current = getNotesDataVersion();
        }
      } catch (e: any) {
        if (fetchSeq !== fetchSeqRef.current) return;
        console.warn('Load notes error:', e?.message);
      } finally {
        if (fetchSeq === fetchSeqRef.current) {
          hasLoadedOnceRef.current = true;
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  useEffect(() => {
    if (routeSelectSeq && routeSelectSeq !== lastHandledRouteSelectSeqRef.current) {
      void loadData();
    }
  }, [routeSelectSeq, loadData]);

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    const trimmed = text.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchMetrics({ latencyMs: 0, total: 0 });
      return;
    }

    const res = mobileSearchEngine.search(trimmed);
    setSearchResults(res.items);
    setSearchMetrics({ latencyMs: res.latencyMs, total: res.total });
  };

  const handleSelectFilter = (nextFilter: WorkspaceFilter) => {
    const nextScope = nextFilter === 'recent' || nextFilter === 'starred' ? null : scopedNotebookId;
    void loadData(false, { filter: nextFilter, notebookScope: nextScope });
  };

  const handleClearNotebookScope = () => {
    AsyncStorage.removeItem(Config.storageKeys.activeNotebookId).catch(() => {});
    void loadData(false, { filter: 'all', notebookScope: null });
  };

  const toggleStar = async (item: Note | SearchResultItem) => {
    const targetId = (item as any)._id || (item as any).id;
    const newStatus = !item.isStarred;
    setNotes(prev =>
      prev.map(n => (n._id === targetId ? { ...n, isStarred: newStatus } : n))
    );
    setSearchResults(prev =>
      prev.map(n => (n.id === targetId ? { ...n, isStarred: newStatus } : n))
    );
    try {
      await notesApi.updateNoteStarred(targetId, newStatus);
    } catch (e: any) {
      if (!e?.status) {
        await mobileSyncManager.queueOfflineAction(targetId, 'star', { isStarred: newStatus });
        return;
      }
      setNotes(prev =>
        prev.map(n => (n._id === targetId ? { ...n, isStarred: !newStatus } : n))
      );
      setSearchResults(prev =>
        prev.map(n => (n.id === targetId ? { ...n, isStarred: !newStatus } : n))
      );
    }
  };

  const handleToggleEncryption = async (item: any) => {
    await toggleItemEncryption(item, {
      onRequireVaultUnlock: () => {
        setPendingEncryptItem(item);
        setShowVaultModal(true);
      },
      onSuccess: () => {
        void loadData(true);
      },
    });
  };

  const handleNoteLongPress = (item: any) => {
    triggerHaptic('light');
    const isFolder = item?.type === 'folder';
    const items = buildNoteFolderActionItems(item, {
      onToggleStar: target => void toggleStar(target),
      onCopyWikiLink: target => void copyNoteWikiLink(target.title),
      onNewNoteInFolder: folder => {
        const targetId = folder._id || folder.id;
        router.push({
          pathname: '/note/edit',
          params: {
            notebookId: folder.notebookId || scopedNotebookId || defaultNotebookId || '',
            parentId: targetId,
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
      onToggleEncryption: target => void handleToggleEncryption(target),
      onDelete: target => {
        void deleteNoteOrFolder(target, () => {
          void loadData(true);
        });
      },
    });

    const nbTitle = parseDisplayTitle(
      notebooks.find(n => n._id === item?.notebookId)?.title || '笔记本'
    ).title;

    setContextSheet({
      title: parseDisplayTitle(item?.title).title || (isFolder ? '未命名文件夹' : '无标题笔记'),
      subtitle: nbTitle,
      items,
    });
  };

  const isSearching = searchQuery.trim().length > 0;
  const defaultNotebookId = notebooks[0]?._id || null;
  const scopedNotebook = useMemo(
    () => (scopedNotebookId ? notebooks.find(nb => nb._id === scopedNotebookId) || null : null),
    [notebooks, scopedNotebookId]
  );

  const notebookNameMap = useMemo(() => {
    const map = new Map<string, string>();
    notebooks.forEach(nb => {
      map.set(nb._id, parseDisplayTitle(nb.title || nb.name || '默认笔记本').title);
    });
    return map;
  }, [notebooks]);

  const displayNotes = useMemo(() => {
    if (isSearching) {
      return searchResults;
    }
    if (activeFilter === 'folders') {
      return notes.filter(item => item.type === 'folder');
    }
    if (activeFilter === 'all' && !scopedNotebookId) {
      // 全库总览优先让星标置顶、其余按更新时间自然呈现
      return [...notes].sort((a, b) => {
        if (a.isStarred && !b.isStarred) return -1;
        if (!a.isStarred && b.isStarred) return 1;
        return 0;
      });
    }
    return notes;
  }, [isSearching, searchResults, notes, activeFilter, scopedNotebookId]);

  const renderExcerptWithWikilinks = (excerptText: string) => {
    const tokens = parseExcerptTokens(excerptText);
    return (
      <Text style={styles.cardSnippet} numberOfLines={2}>
        {tokens.map((tok, idx) =>
          tok.type === 'wikilink' ? (
            <Text key={idx} style={styles.inlineWikilink}>
              {tok.value}
            </Text>
          ) : (
            <Text key={idx}>{tok.value}</Text>
          )
        )}
      </Text>
    );
  };

  const renderNoteCard = ({ item }: { item: any }) => {
    const isFolder = item.type === 'folder';
    const rawNbName =
      item.notebookName || notebookNameMap.get(item.notebookId) || '默认笔记本';
    const nbName = parseDisplayTitle(rawNbName).title;
    const { title: displayTitle, isWarning } = parseDisplayTitle(item.title);

    // Stitch 02 极简单行文件夹横条（~54px，左图标+标题，右等宽项数+箭头）
    if (isFolder) {
      return (
        <TouchableOpacity
          style={styles.folderCard}
          onPress={() =>
            router.push({
              pathname: '/folder/[id]',
              params: {
                id: item._id,
                title: item.title,
                notebookId: item.notebookId || scopedNotebookId || '',
                notebookName: rawNbName,
              },
            })
          }
          onLongPress={() => handleNoteLongPress(item)}
          delayLongPress={400}
          activeOpacity={0.76}
        >
          <View style={styles.folderCardLeft}>
            <View style={styles.folderIconWrap}>
              <Ionicons name="folder-outline" size={16} color={Daylight.brandCta} />
            </View>
            <Text style={styles.folderTitle} numberOfLines={1}>
              {displayTitle || '未命名文件夹'}
            </Text>
          </View>
          <View style={styles.folderCardRight}>
            <View style={styles.folderCountPill}>
              <Text style={styles.folderCountText}>{item.childCount ?? 0} 项</Text>
            </View>
            <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
          </View>
        </TouchableOpacity>
      );
    }

    const excerpt = resolveNoteExcerpt(item);
    const dateLabel = formatEditorialDate(item.updatedAt || item.createdAt);
    const backlinkCount = Number(item.backlinkCount || 0);
    const outlinkCount = Number(item.outlinkCount || 0);
    const totalLinks = backlinkCount + outlinkCount;

    const metaSegments: string[] = [];
    if (dateLabel) metaSegments.push(dateLabel);
    if (item.isEncrypted) {
      metaSegments.push('AES-256');
    } else if (backlinkCount > 0) {
      metaSegments.push(`${backlinkCount} 反向链接`);
    } else if (totalLinks > 0) {
      metaSegments.push(`${totalLinks} 双链`);
    }
    if (nbName) metaSegments.push(nbName);

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() =>
          router.push({ pathname: '/note/[id]', params: { id: item._id || item.id } })
        }
        onLongPress={() => handleNoteLongPress(item)}
        delayLongPress={400}
        activeOpacity={0.76}
      >
        {item.isEncrypted ? (
          <View style={styles.encryptedPill}>
            <Ionicons name="lock-closed-outline" size={11} color={Daylight.amberInk} />
            <Text style={styles.encryptedPillText}>安全箱已加密</Text>
          </View>
        ) : null}

        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderTitleRow}>
            {isWarning ? (
              <Ionicons
                name="warning-outline"
                size={15}
                color={Daylight.amber}
                style={{ marginRight: 5 }}
              />
            ) : null}
            {isSearching ? (
              renderHighlightedText(
                displayTitle || '无标题笔记',
                searchQuery.trim(),
                styles.cardTitle
              )
            ) : (
              <Text style={styles.cardTitle} numberOfLines={1}>
                {displayTitle || '无标题笔记'}
              </Text>
            )}
          </View>
          <TouchableOpacity
            onPress={() => toggleStar(item)}
            style={styles.starButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons
              name={item.isStarred ? 'star' : 'star-outline'}
              size={16}
              color={item.isStarred ? Daylight.amber : Daylight.borderStrong}
            />
          </TouchableOpacity>
        </View>

        {isSearching ? (
          <Text style={styles.cardSnippet} numberOfLines={2}>
            {renderHighlightedText(
              excerpt || '无摘要预览',
              searchQuery.trim(),
              styles.cardSnippet
            )}
          </Text>
        ) : item.isEncrypted && !cryptoVault.hasSessionKey() ? null : excerpt ? (
          renderExcerptWithWikilinks(excerpt)
        ) : null}

        <Text style={styles.cardMetaMono} numberOfLines={1}>
          {metaSegments.join(' · ')}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 8) }]}>
      <View style={HeaderDotOverlayStyle} />
      <View style={[styles.opticalWash, { pointerEvents: 'none' }]} />

      {/* Stitch 02 建筑感品牌顶栏 */}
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

      {/* 全库搜索框 */}
      <View style={styles.searchRow}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color={Daylight.inkMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="搜索笔记、双链或全文..."
            placeholderTextColor={Daylight.inkMuted}
            value={searchQuery}
            onChangeText={handleSearchChange}
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => handleSearchChange('')}>
              <Ionicons name="close-circle" size={16} color={Daylight.inkMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* 搜索性能栏 或 Stitch 02 四胶囊语义筛选轨 */}
      {isSearching ? (
        <View style={styles.searchMetricsBar}>
          <View style={styles.searchMetricsLeft}>
            <Ionicons name="flash-outline" size={13} color={Daylight.brandCta} />
            <Text style={styles.searchMetricsText}>
              {searchMetrics.latencyMs}ms · 全库命中 {searchMetrics.total} 篇
            </Text>
          </View>
          <Text style={styles.searchMetricsTag}>离线引擎</Text>
        </View>
      ) : (
        <View style={styles.filterSection}>
          <View style={styles.filterPillsRow}>
            {WORKSPACE_FILTERS.map(tab => {
              const isActive = activeFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.filterChip, isActive && styles.filterChipActive]}
                  onPress={() => handleSelectFilter(tab.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {scopedNotebook ? (
            <View style={styles.notebookScopeBanner}>
              <View style={styles.notebookScopeLeft}>
                <Ionicons
                  name={
                    parseDisplayTitle(scopedNotebook.title || scopedNotebook.name).isWarning
                      ? 'warning-outline'
                      : scopedNotebook.isEncrypted
                      ? 'lock-closed-outline'
                      : 'folder-outline'
                  }
                  size={13}
                  color={scopedNotebook.isEncrypted ? Daylight.amber : Daylight.brandCta}
                />
                <Text style={styles.notebookScopeText} numberOfLines={1}>
                  当前筛选：{parseDisplayTitle(scopedNotebook.title || scopedNotebook.name).title}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.notebookScopeClearBtn}
                onPress={handleClearNotebookScope}
                hitSlop={6}
              >
                <Text style={styles.notebookScopeClearText}>查看全部</Text>
                <Ionicons name="close" size={13} color={Daylight.brandCta} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      )}

      {/* 笔记与文件夹列表 */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Daylight.brandAccent} />
        </View>
      ) : (
        <FlatList
          data={displayNotes}
          keyExtractor={item => item._id || item.id}
          renderItem={renderNoteCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadData(true)}
              colors={[Daylight.brandAccent]}
              tintColor={Daylight.brandAccent}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="document-text-outline" size={52} color={Daylight.borderStrong} />
              <Text style={styles.emptyTitle}>暂无匹配笔记</Text>
              <Text style={styles.emptyDesc}>
                {isSearching
                  ? `未找到包含 "${searchQuery}" 的笔记，可尝试拼音或更短词`
                  : '点击右下角按钮立即创建第一篇笔记'}
              </Text>
            </View>
          }
        />
      )}

      {/* Stitch 02 克制钴蓝圆形 FAB */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() =>
          router.push({
            pathname: '/note/edit',
            params:
              scopedNotebookId || defaultNotebookId
                ? { notebookId: scopedNotebookId || defaultNotebookId || '' }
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
          currentNotebookId={scopedNotebookId || undefined}
          currentNotebookName={
            scopedNotebook
              ? parseDisplayTitle(scopedNotebook.title || scopedNotebook.name).title
              : undefined
          }
        />
      )}

      {moveTargetNote && (
        <MoveNoteBottomSheet
          visible={showMoveModal}
          noteId={moveTargetNote._id || moveTargetNote.id}
          noteTitle={moveTargetNote.title || ''}
          isFolder={moveTargetNote.type === 'folder'}
          currentNotebookId={moveTargetNote.notebookId || scopedNotebookId || undefined}
          currentParentId={moveTargetNote.parentId}
          onClose={() => {
            setShowMoveModal(false);
            setMoveTargetNote(null);
          }}
          onSuccess={() => {
            markNotesDataDirty();
            void loadData(true);
            Alert.alert('成功', '已移动到新位置');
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
        visible={Boolean(contextSheet)}
        title={contextSheet?.title}
        subtitle={contextSheet?.subtitle}
        items={contextSheet?.items || []}
        onClose={() => setContextSheet(null)}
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
          const targetId = target._id || target.id;
          try {
            if (promptConfig.mode === 'rename') {
              await notesApi.updateNote(targetId, { title: value });
            } else {
              await notesApi.createNote({
                title: value,
                content: '',
                type: 'folder',
                notebookId: target.notebookId || scopedNotebookId || defaultNotebookId || '',
                parentId: targetId,
              });
            }
            markNotesDataDirty();
            void loadData(true);
          } catch (err: any) {
            showNotice('操作失败', err?.message || '网络异常');
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Daylight.canvas,
    overflow: 'hidden',
  },
  opticalWash: {
    position: 'absolute',
    top: -110,
    right: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'radial-gradient(circle, rgba(24, 144, 255, 0.14) 0%, rgba(248, 250, 252, 0) 70%)',
          filter: 'blur(24px)',
        } as any)
      : {
          backgroundColor: 'rgba(24, 144, 255, 0.045)',
        }),
  },
  workspaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  workspaceHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
  },
  workspaceTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.4,
  },
  workspaceHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ragAskBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    gap: 4,
  },
  ragAskBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 10,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.subtle,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: Daylight.inkPrimary,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  searchMetricsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: Daylight.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  searchMetricsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  searchMetricsText: {
    fontSize: 12,
    fontFamily: MonoFont,
    color: Daylight.inkBody,
    fontWeight: '600',
  },
  searchMetricsTag: {
    fontSize: 11,
    fontFamily: MonoFont,
    color: Daylight.inkSecondary,
    backgroundColor: Daylight.subtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  highlightMark: {
    backgroundColor: Daylight.brandSoft,
    color: Daylight.brandInk,
    fontWeight: '600',
  },
  filterSection: {
    marginHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  filterPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  filterChipActive: {
    backgroundColor: Daylight.brandCta,
    borderColor: Daylight.brandCta,
  },
  filterChipText: {
    fontSize: 13,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: '#ffffff',
    fontWeight: '600',
  },
  notebookScopeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 6,
    gap: 8,
  },
  notebookScopeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  notebookScopeText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.brandInk,
    flexShrink: 1,
  },
  notebookScopeClearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  notebookScopeClearText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 96,
  },
  folderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 11,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
  },
  folderCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  folderIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: Daylight.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  folderTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    flex: 1,
  },
  folderCardRight: {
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
  card: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 11,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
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
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  cardHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.2,
    flex: 1,
  },
  starButton: {
    padding: 2,
  },
  cardSnippet: {
    fontSize: 13.5,
    color: Daylight.inkSecondary,
    lineHeight: 20,
    marginBottom: 10,
  },
  inlineWikilink: {
    color: Daylight.brandCta,
    backgroundColor: Daylight.brandTint,
    fontWeight: '600',
  },
  cardMetaMono: {
    fontSize: 11.5,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Daylight.inkBody,
    marginTop: 12,
    marginBottom: 4,
  },
  emptyDesc: {
    fontSize: 13,
    color: Daylight.inkMuted,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Daylight.brandCta,
    alignItems: 'center',
    justifyContent: 'center',
    ...EditorialShadow.fab,
  },
});

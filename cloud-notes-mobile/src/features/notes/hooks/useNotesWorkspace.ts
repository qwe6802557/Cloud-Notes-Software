import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../../api/notesApi';
import { Note, Notebook } from '../../../api/types';
import { Config } from '../../../constants/Config';
import { mobileSearchEngine, SearchResultItem } from '../../../utils/search/mobileSearchEngine';
import { mobileSyncManager } from '../../../utils/storage/mobileSyncManager';
import { getAllCachedNotes } from '../../../utils/storage/mobileNotesDB';
import { parseDisplayTitle } from '../../../utils/noteSnippet';
import {
  filterCachedNotesForScope,
  getNotebookSelectionState,
  getNotesDataVersion,
  markNotesDataDirty,
  normalizeRouteParam,
  resolveTargetNotebookId,
  shouldBypassNotesThrottle,
} from '../../../utils/notebookNavigationHelper';
import { getErrorMessage, getHttpStatus } from '../../../utils/uiFeedback';
import { NoteListItem } from '../components/NoteListCard';

export type WorkspaceFilter = 'all' | 'recent' | 'starred' | 'folders';

export const WORKSPACE_FILTERS: { key: WorkspaceFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'recent', label: '最近' },
  { key: 'starred', label: '收藏' },
  { key: 'folders', label: '文件夹' },
];

/**
 * 管理首页工作台数据拉取（接入 shouldBypassNotesThrottle 与 resolveTargetNotebookId）、离线检索与收藏切换
 */
export function useNotesWorkspace() {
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
      void mobileSearchEngine.init();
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
      const hasExplicitScopeOption = Boolean(options && 'notebookScope' in options);
      let targetNotebookScope = hasExplicitScopeOption
        ? options?.notebookScope ?? null
        : scopedNotebookIdRef.current;

      if (hasExplicitRouteSelection && !hasExplicitScopeOption) {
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

      const shouldBypass =
        filterChanged ||
        scopeChanged ||
        shouldBypassNotesThrottle({
          isRefresh,
          isFirstLoad,
          overrideNbId: hasExplicitScopeOption ? targetNotebookScope : undefined,
          hasExplicitSelection: hasExplicitRouteSelection,
          targetNbId: targetNotebookScope,
          activeNbId: scopedNotebookIdRef.current,
          dataVersion: currentDataVersion,
          loadedDataVersion: loadedDataVersionRef.current,
          now,
          lastFetchTime: lastFetchTimeRef.current,
          staleMs: 25000,
        });

      if (!shouldBypass) {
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

        const hasDataMutation = currentDataVersion !== loadedDataVersionRef.current;
        const shouldFetchNotebooks =
          notebooksRef.current.length === 0 || isRefresh || hasDataMutation;
        let loadedNotebooks = notebooksRef.current;
        let notebooksFetchOk = !shouldFetchNotebooks;

        if (shouldFetchNotebooks) {
          const nbRes = await notesApi
            .getNotebooks()
            .catch(() => ({ code: 500, data: [] as Notebook[] }));
          if (fetchSeq !== fetchSeqRef.current) return;
          if (nbRes.code === 200 && Array.isArray(nbRes.data)) {
            notebooksFetchOk = true;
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
        }

        // 若当前存在笔记本范围筛选，校验该笔记本是否仍有效（已删除则自动回退）
        let effectiveNotebookScope = targetNotebookScope;
        if (effectiveNotebookScope) {
          effectiveNotebookScope = resolveTargetNotebookId({
            overrideNbId: targetNotebookScope,
            loadedNotebooks,
            notebooksFetchOk,
          });
          if (effectiveNotebookScope !== scopedNotebookIdRef.current) {
            scopedNotebookIdRef.current = effectiveNotebookScope;
            setScopedNotebookId(effectiveNotebookScope);
          }
        }

        let notesRes;
        if (targetFilter === 'starred') {
          notesRes = await notesApi.getStarredNotes({ limit: 80 });
        } else if (targetFilter === 'recent') {
          notesRes = await notesApi.getRecentNotes({ limit: 60, type: 'note', sort: 'recent' });
        } else if (targetFilter === 'folders') {
          notesRes = effectiveNotebookScope
            ? await notesApi.getNotebookNotes(effectiveNotebookScope, { parentId: 'null' })
            : await notesApi.getRecentNotes({
                limit: 80,
                type: 'folder',
                rootOnly: true,
                sort: 'updated',
              });
        } else if (effectiveNotebookScope) {
          notesRes = await notesApi.getNotebookNotes(effectiveNotebookScope, { parentId: 'null' });
        } else {
          notesRes = await notesApi.getRecentNotes({ limit: 80, rootOnly: true, sort: 'updated' });
        }

        if (fetchSeq !== fetchSeqRef.current) return;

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
                  effectiveNotebookScope,
                  null
                )
              : [];

          const mergedNotes: Note[] = [
            ...pendingOffline.map(c => ({
              _id: c.id,
              title: c.title,
              content: c.content,
              notebookId: c.notebookId || effectiveNotebookScope || '',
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
            .map(n => ({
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
      } catch (err: unknown) {
        if (fetchSeq !== fetchSeqRef.current) return;
        console.warn('Load notes error:', getErrorMessage(err));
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

  const handleSearchChange = useCallback((text: string) => {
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
  }, []);

  const handleSelectFilter = useCallback(
    (nextFilter: WorkspaceFilter) => {
      const nextScope =
        nextFilter === 'recent' || nextFilter === 'starred' ? null : scopedNotebookId;
      void loadData(false, { filter: nextFilter, notebookScope: nextScope });
    },
    [scopedNotebookId, loadData]
  );

  const handleClearNotebookScope = useCallback(() => {
    AsyncStorage.removeItem(Config.storageKeys.activeNotebookId).catch(() => {});
    void loadData(false, { filter: 'all', notebookScope: null });
  }, [loadData]);

  const toggleStar = useCallback(async (item: { _id?: string; id?: string; isStarred?: boolean }) => {
    const targetId = item._id || item.id;
    if (!targetId) return;
    const newStatus = !item.isStarred;
    setNotes(prev => prev.map(n => (n._id === targetId ? { ...n, isStarred: newStatus } : n)));
    setSearchResults(prev =>
      prev.map(n => (n.id === targetId ? { ...n, isStarred: newStatus } : n))
    );
    try {
      await notesApi.updateNoteStarred(targetId, newStatus);
    } catch (err: unknown) {
      if (!getHttpStatus(err)) {
        await mobileSyncManager.queueOfflineAction(targetId, 'star', { isStarred: newStatus });
        return;
      }
      setNotes(prev => prev.map(n => (n._id === targetId ? { ...n, isStarred: !newStatus } : n)));
      setSearchResults(prev =>
        prev.map(n => (n.id === targetId ? { ...n, isStarred: !newStatus } : n))
      );
    }
  }, []);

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

  const displayNotes = useMemo<NoteListItem[]>(() => {
    if (isSearching) return searchResults;
    if (activeFilter === 'folders') {
      return notes.filter(item => item.type === 'folder');
    }
    if (activeFilter === 'all' && !scopedNotebookId) {
      return [...notes].sort((a, b) => {
        if (a.isStarred && !b.isStarred) return -1;
        if (!a.isStarred && b.isStarred) return 1;
        return 0;
      });
    }
    return notes;
  }, [isSearching, searchResults, notes, activeFilter, scopedNotebookId]);

  return {
    notebooks,
    activeFilter,
    scopedNotebookId,
    scopedNotebook,
    defaultNotebookId,
    notebookNameMap,
    searchQuery,
    searchMetrics,
    isSearching,
    isLoading,
    isRefreshing,
    displayNotes,
    loadData,
    handleSearchChange,
    handleSelectFilter,
    handleClearNotebookScope,
    toggleStar,
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as quickNotesApi from '../../../api/quickNotesApi';
import {
  QuickMemoCounts,
  QuickMemoCursor,
  QuickMemoItem,
  QuickMemoQuota,
  QuickMemoStorageType,
} from '../../../api/quickNotesApi';
import {
  QuickScopeTab,
  buildQuickFolderTree,
  computeServerClockOffset,
  filterQuickMemos,
  mergeQuickMemoDelta,
  sortQuickMemosAscending,
} from '../../../utils/quickNoteHelper';
import { getErrorMessage } from '../../../utils/uiFeedback';

/**
 * 管理随心记数据拉取、5 秒前台增量同步、单页面统一秒表与目录树切片
 */
export function useQuickMemoFeed() {
  const [items, setItems] = useState<QuickMemoItem[]>([]);
  const [counts, setCounts] = useState<QuickMemoCounts>({ all: 0, temp: 0, permanent: 0 });
  const [quota, setQuota] = useState<QuickMemoQuota>({
    permanentUsedBytes: 0,
    permanentLimitBytes: 2 * 1024 * 1024 * 1024,
  });
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const [scopeTab, setScopeTab] = useState<QuickScopeTab>('all');
  const [viewMode, setViewMode] = useState<'stream' | 'folder'>('stream');
  const [currentPath, setCurrentPath] = useState('');
  const [activeFolderScope, setActiveFolderScope] = useState<QuickMemoStorageType | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(false);
  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasLoadedOnceRef = useRef(false);
  const cursorRef = useRef<QuickMemoCursor>(null);
  const serverOffsetRef = useRef(0);
  const isSyncingDeltaRef = useRef(false);
  const shouldScrollToBottomRef = useRef(false);
  const isNearBottomRef = useRef(false);

  const loadFullList = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setIsRefreshing(true);
      } else if (!hasLoadedOnceRef.current) {
        setIsLoading(true);
      }

      const res = await quickNotesApi.getQuickNotes({ limit: 200 });
      if (res.code === 200 && res.data) {
        const offset = computeServerClockOffset(res.data.serverTime);
        serverOffsetRef.current = offset;
        setServerOffsetMs(offset);
        setItems(sortQuickMemosAscending(res.data.items || []));
        if (res.data.counts) setCounts(res.data.counts);
        if (res.data.quota) setQuota(res.data.quota);
        cursorRef.current =
          res.data.nextCursor ||
          (res.data.serverTime ? { since: res.data.serverTime, cursorId: '' } : null);
      }
    } catch (err: unknown) {
      console.warn('Load quick notes failed:', getErrorMessage(err));
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const runDeltaSync = useCallback(async () => {
    if (isSyncingDeltaRef.current) return;
    if (!cursorRef.current?.since) {
      await loadFullList(false);
      return;
    }

    isSyncingDeltaRef.current = true;
    try {
      let currentCursor: QuickMemoCursor = cursorRef.current;
      let hasMore = true;
      let pageGuard = 0;

      while (hasMore && pageGuard < 5 && currentCursor?.since) {
        pageGuard += 1;
        const res = await quickNotesApi.deltaQuickNotes({
          since: currentCursor.since,
          cursorId: currentCursor.cursorId,
          limit: 200,
        });
        if (res.code !== 200 || !res.data) break;

        const data = res.data;
        const offset = computeServerClockOffset(data.serverTime);
        serverOffsetRef.current = offset;
        setServerOffsetMs(offset);

        const hasDeltaItems = Boolean(data.items && data.items.length > 0);
        const hasLegacyPayload = Boolean(data.legacyItems && data.legacyItems.length > 0);
        if (isNearBottomRef.current && hasDeltaItems) {
          shouldScrollToBottomRef.current = true;
        }
        setItems(prev => {
          const hadLegacyBefore = prev.some(it => it.legacySource === 'stash');
          const hasExpiredLocal = prev.some(
            it =>
              it.storageType === 'temp' &&
              it.expireAt &&
              new Date(it.expireAt).getTime() <= Date.now() + offset
          );
          if (!hasDeltaItems && !hasLegacyPayload && !hadLegacyBefore && !hasExpiredLocal) {
            return prev;
          }
          return mergeQuickMemoDelta(
            prev,
            { items: data.items, legacyItems: data.legacyItems },
            offset
          );
        });

        if (data.counts) setCounts(data.counts);
        if (data.quota) setQuota(data.quota);
        if (data.nextCursor) {
          currentCursor = data.nextCursor;
          cursorRef.current = data.nextCursor;
        }
        hasMore = Boolean(data.hasMore);
      }
    } catch (err: unknown) {
      console.warn('Delta quick notes failed:', getErrorMessage(err));
    } finally {
      isSyncingDeltaRef.current = false;
    }
  }, [loadFullList]);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      setIsAppActive(AppState.currentState === 'active');

      if (!hasLoadedOnceRef.current) {
        void loadFullList(false);
      } else {
        void runDeltaSync();
      }

      const appStateSub = AppState.addEventListener('change', nextState => {
        const active = nextState === 'active';
        setIsAppActive(active);
        if (active) {
          void runDeltaSync();
        }
      });

      const pollTimer = setInterval(() => {
        if (AppState.currentState === 'active') {
          void runDeltaSync();
        }
      }, 5000);

      return () => {
        setIsScreenFocused(false);
        clearInterval(pollTimer);
        appStateSub.remove();
      };
    }, [loadFullList, runDeltaSync])
  );

  const isTimerActive = isScreenFocused && isAppActive;
  const hasTempItems = useMemo(
    () => items.some(it => it.storageType === 'temp' && Boolean(it.expireAt)),
    [items]
  );

  // 全页仅维护一个 1 秒倒计时节拍器，向所有临时卡片与文件夹徽标广播 nowMs
  useEffect(() => {
    if (!isTimerActive || !hasTempItems) return undefined;
    const ticker = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(ticker);
  }, [isTimerActive, hasTempItems]);

  const filteredStreamItems = useMemo(
    () => [...filterQuickMemos(items, scopeTab, 'all', serverOffsetMs)].reverse(),
    [items, scopeTab, serverOffsetMs]
  );

  const folderTree = useMemo(() => {
    const scoped = filterQuickMemos(items, scopeTab, 'all', serverOffsetMs);
    return buildQuickFolderTree(
      scoped,
      currentPath,
      serverOffsetMs,
      undefined,
      currentPath ? activeFolderScope : null
    );
  }, [items, scopeTab, currentPath, serverOffsetMs, activeFolderScope]);

  const breadcrumbSegments = useMemo(
    () => (currentPath ? currentPath.split('/') : []),
    [currentPath]
  );

  const handleScopeChange = useCallback((nextScope: QuickScopeTab) => {
    setScopeTab(nextScope);
    setCurrentPath('');
    setActiveFolderScope(null);
  }, []);

  const handleToggleViewMode = useCallback(() => {
    setViewMode(prev => {
      const next = prev === 'stream' ? 'folder' : 'stream';
      setCurrentPath('');
      setActiveFolderScope(null);
      return next;
    });
  }, []);

  const consumeScrollToBottomFlag = useCallback(() => {
    if (!shouldScrollToBottomRef.current) return false;
    shouldScrollToBottomRef.current = false;
    return true;
  }, []);

  const setNearBottom = useCallback((near: boolean) => {
    isNearBottomRef.current = near;
  }, []);

  const mergeLocalMemo = useCallback((memo: QuickMemoItem) => {
    setItems(prev => mergeQuickMemoDelta(prev, { items: [memo] }, serverOffsetRef.current));
  }, []);

  return {
    items,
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
  };
}

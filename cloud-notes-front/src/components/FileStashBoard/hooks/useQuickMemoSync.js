import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import { deltaSyncQuickNotes, getQuickNotes } from '@/api/quickNotes';
import {
    computeQuickMemoCounts,
    computeServerClockOffset,
    getMemoId,
    mergeQuickMemoDelta
} from '@/utils/quickMemoHelper';

const POLL_INTERVAL_MS = 5000;

/**
 * 随心记全量加载、增量游标同步、可见态轮询与列表滚底控制 Hook
 * 延迟至面板首次激活 (active=true) 时才拉取数据，避免后台静默首刷消耗
 */
export function useQuickMemoSync({ active, setPreviewItem }) {
    const [items, setItems] = useState([]);
    const counts = useMemo(() => computeQuickMemoCounts(items), [items]);
    const [quota, setQuota] = useState({ permanentUsedBytes: 0, permanentLimitBytes: 2 * 1024 * 1024 * 1024 });
    const [clockOffsetMs, setClockOffsetMs] = useState(0);
    const [loading, setLoading] = useState(false);
    const [hasNewBelow, setHasNewBelow] = useState(false);

    const feedScrollRef = useRef(null);
    const cursorRef = useRef({ since: null, cursorId: null });
    const isSyncingRef = useRef(false);
    const initialLoadedRef = useRef(false);
    const knownItemIdsRef = useRef(new Set());

    useEffect(() => {
        knownItemIdsRef.current = new Set(items.map(getMemoId));
    }, [items]);

    const isNearBottom = useCallback(() => {
        const el = feedScrollRef.current;
        if (!el) return true;
        return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    }, []);

    const scrollToBottom = useCallback((behavior = 'smooth') => {
        requestAnimationFrame(() => {
            const el = feedScrollRef.current;
            if (!el) return;
            el.scrollTo({ top: el.scrollHeight, behavior });
            setHasNewBelow(false);
        });
    }, []);

    const fetchFullList = useCallback(async ({ silent = false, scrollBottom = false } = {}) => {
        if (isSyncingRef.current) return;
        isSyncingRef.current = true;
        if (!silent) setLoading(true);

        try {
            const res = await getQuickNotes({ limit: 500 }, { skipErrorToast: silent });
            const list = Array.isArray(res?.items) ? res.items : [];
            setItems(list);
            if (res?.quota) setQuota(res.quota);
            if (res?.serverTime) {
                setClockOffsetMs(computeServerClockOffset(res.serverTime));
            }
            if (res?.nextCursor) {
                cursorRef.current = res.nextCursor;
            } else if (res?.serverTime) {
                cursorRef.current = { since: res.serverTime, cursorId: null };
            }
            initialLoadedRef.current = true;

            if (scrollBottom) {
                scrollToBottom('auto');
            }
        } catch {
            if (!silent) {
                message.error('加载随心记列表失败');
            }
        } finally {
            isSyncingRef.current = false;
            if (!silent) setLoading(false);
        }
    }, [scrollToBottom]);

    const runDeltaSync = useCallback(async () => {
        if (!active || document.hidden || isSyncingRef.current) return;
        if (!cursorRef.current?.since) {
            await fetchFullList({ silent: true, scrollBottom: !initialLoadedRef.current });
            return;
        }

        isSyncingRef.current = true;
        const wasNearBottom = isNearBottom();
        let nextSince = cursorRef.current.since;
        let nextCursorId = cursorRef.current.cursorId;
        let hasMore = true;
        let pageCount = 0;
        const deltaPages = [];
        let latestRes = null;

        try {
            while (hasMore && pageCount < 10) {
                pageCount += 1;
                const res = await deltaSyncQuickNotes({
                    since: nextSince,
                    cursorId: nextCursorId || undefined,
                    limit: 200
                }, { skipErrorToast: true });

                latestRes = res;
                if (res?.items?.length > 0 || Array.isArray(res?.legacyItems)) {
                    deltaPages.push(res);
                }

                const cursorObj = res?.nextCursor;
                const candidateSince = cursorObj?.since || res?.serverTime || nextSince;
                const candidateId = cursorObj?.cursorId || null;
                const stuck = candidateSince === nextSince && candidateId === nextCursorId;

                nextSince = candidateSince;
                nextCursorId = candidateId;
                hasMore = Boolean(res?.hasMore && !stuck);
            }

            const addedAny = deltaPages.some(
                p =>
                    (Array.isArray(p?.items) && p.items.some(it => !it.isDeleted && !knownItemIdsRef.current.has(getMemoId(it)))) ||
                    (Array.isArray(p?.legacyItems) && p.legacyItems.some(it => !it.isDeleted && !knownItemIdsRef.current.has(getMemoId(it))))
            );

            if (deltaPages.length > 0) {
                setItems(prev => {
                    let merged = prev;
                    for (const page of deltaPages) {
                        merged = mergeQuickMemoDelta(merged, page);
                    }
                    return merged;
                });
            }

            if (latestRes?.quota) setQuota(latestRes.quota);
            if (latestRes?.serverTime) {
                setClockOffsetMs(computeServerClockOffset(latestRes.serverTime));
            }
            if (latestRes) {
                cursorRef.current = { since: nextSince, cursorId: nextCursorId };
            }

            if (deltaPages.length > 0) {
                const flatDeltaItems = deltaPages.flatMap(p => p?.items || []);
                setPreviewItem(curr => {
                    if (!curr) return null;
                    const currId = getMemoId(curr);
                    const updated = flatDeltaItems.find(it => getMemoId(it) === currId);
                    if (!updated) return curr;
                    return updated.isDeleted ? null : updated;
                });
            }

            if (addedAny) {
                if (wasNearBottom) {
                    scrollToBottom('smooth');
                } else {
                    setHasNewBelow(true);
                }
            }
        } catch {
            // 静默增量失败不打断用户当前输入
        } finally {
            isSyncingRef.current = false;
        }
    }, [active, fetchFullList, isNearBottom, scrollToBottom, setPreviewItem]);

    useEffect(() => {
        if (!active) return undefined;

        if (!initialLoadedRef.current) {
            fetchFullList({ scrollBottom: true });
        } else {
            runDeltaSync();
        }

        let pollTimer = null;
        const startPolling = () => {
            if (pollTimer) clearInterval(pollTimer);
            if (!document.hidden) {
                pollTimer = setInterval(runDeltaSync, POLL_INTERVAL_MS);
            }
        };

        const handleVisibilityOrFocus = () => {
            if (document.hidden) {
                if (pollTimer) {
                    clearInterval(pollTimer);
                    pollTimer = null;
                }
            } else {
                runDeltaSync();
                startPolling();
            }
        };

        startPolling();
        window.addEventListener('focus', handleVisibilityOrFocus);
        document.addEventListener('visibilitychange', handleVisibilityOrFocus);

        return () => {
            if (pollTimer) clearInterval(pollTimer);
            window.removeEventListener('focus', handleVisibilityOrFocus);
            document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
        };
    }, [active, fetchFullList, runDeltaSync]);

    return {
        items,
        setItems,
        counts,
        quota,
        clockOffsetMs,
        loading,
        hasNewBelow,
        setHasNewBelow,
        feedScrollRef,
        isNearBottom,
        scrollToBottom,
        fetchFullList
    };
}

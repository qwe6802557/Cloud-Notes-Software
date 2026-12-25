/**
 * syncManager.js - 离线突变队列与显式冲突裁决增量同步器门面
 * 遵循 Local-First 原则：按键即写本地，后台乐观锁增量上云，断网有序重放，409 显式挂起裁决
 */

import {
    clearMutationsForNote,
    enqueueMutation,
    getAllConflictRecords,
    saveNoteCache
} from './localNotesDB';
import { localSearchEngine } from '../search/localSearchEngine';
import { AUTH_CLEARED_EVENT, getToken } from '@/utils/auth';
import {
    buildSafePayload,
    clearPendingUpdateMutations,
    recomputeManagerStatus,
    refreshManagerQueuedCount,
    resetManagerSession,
    resolveEffectiveExpectedVersion,
    resolveMappedNoteId,
    updateLastKnownRemoteSnapshot
} from './sync/syncStateStore';
import {
    enterConflictState,
    forkConflictNote,
    getConflictNotebookId,
    resolveConflict
} from './sync/syncConflictHandler';
import { executeSyncNote } from './sync/syncNoteExecutor';
import { flushManagerQueue } from './sync/syncQueueFlusher';

class SyncManager {
    constructor() {
        this.status = 'synced'; // 'synced' | 'pending' | 'syncing' | 'offline' | 'conflict'
        this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        this.queuedCount = 0;
        this.lastSyncedAt = null;
        this.lastConflictNote = null;
        this.subscribers = new Set();
        this.noteEventSubscribers = new Set();
        this.isFlushing = false;
        this.sessionEpoch = 0;
        this.debounceTimers = new Map(); // noteId -> timer
        this.inFlightSyncs = new Map(); // noteId -> Promise (单笔记并发保存串行化链)
        this.remappedIdsMap = new Map(); // tempId -> realId
        this.lastKnownRemoteUpdatedAt = new Map(); // noteId -> string
        this.contentVersionMap = new Map(); // noteId -> number
        this.lastSavedContentMap = new Map(); // noteId -> string
        this.lastSavedTitleMap = new Map(); // noteId -> string
        this.lastSavedDigestMap = new Map(); // noteId -> string
        this.lastSavedNoteMap = new Map(); // noteId -> 最近一次服务端确认返回的 note 实体
        this.conflictsMap = new Map(); // noteId -> ConflictRecord

        this.initNetworkListeners();
        this.initAuthListener();
        this.bootstrap();
    }

    initAuthListener() {
        if (typeof window === 'undefined') return;
        window.addEventListener(AUTH_CLEARED_EVENT, () => {
            this.resetSession();
        });
    }

    initNetworkListeners() {
        if (typeof window === 'undefined') return;

        window.addEventListener('online', () => {
            this.isOnline = true;
            this.flushQueue();
        });

        window.addEventListener('offline', () => {
            this.isOnline = false;
            this.setStatus('offline');
        });
    }

    resetSession(options = {}) {
        resetManagerSession(this, options);
    }

    /**
     * 冷启动初始化：恢复未解决冲突记录，统计活跃队列并在在线时自动排空重放
     */
    async bootstrap() {
        if (typeof localStorage !== 'undefined' && !getToken()) {
            this.queuedCount = 0;
            this.recomputeStatus('synced');
            return;
        }
        const epoch = this.sessionEpoch;
        try {
            const conflicts = await getAllConflictRecords();
            if (epoch !== this.sessionEpoch) return;
            conflicts.forEach(record => {
                if (record && record.noteId) {
                    this.conflictsMap.set(record.noteId, record);
                    this.lastConflictNote = record;
                }
            });
        } catch (err) {
            console.warn('[SyncManager] Hydrate conflicts error:', err);
        }

        await this.refreshQueuedCount();
        if (epoch !== this.sessionEpoch) return;

        if (!this.isOnline) {
            this.setStatus('offline');
            return;
        }

        if (this.conflictsMap.size > 0) {
            this.setStatus('conflict');
        }

        if (this.isOnline && this.queuedCount > 0) {
            this.flushQueue();
        }
    }

    setLastKnownRemoteUpdatedAt(noteId, updatedAt, content, contentVersion, title, contentDigest, noteDoc) {
        updateLastKnownRemoteSnapshot(this, noteId, updatedAt, content, contentVersion, title, contentDigest, noteDoc);
    }

    getContentVersion(noteId) {
        const resolvedId = resolveMappedNoteId(this, noteId);
        return this.contentVersionMap.has(resolvedId) ? this.contentVersionMap.get(resolvedId) : null;
    }

    isSyncingNote(noteId) {
        if (!noteId) return false;
        const resolvedId = resolveMappedNoteId(this, noteId);
        return this.inFlightSyncs.has(noteId) || this.inFlightSyncs.has(resolvedId);
    }

    clearPendingUpdateMutations(noteId) {
        return clearPendingUpdateMutations(resolveMappedNoteId(this, noteId));
    }

    resolveEffectiveExpectedVersion(noteId, explicitExpectedVersion, options = {}) {
        return resolveEffectiveExpectedVersion(this, noteId, explicitExpectedVersion, options);
    }

    getConflict(noteId) {
        if (!noteId) return null;
        const resolvedId = resolveMappedNoteId(this, noteId);
        return this.conflictsMap.get(resolvedId) || this.conflictsMap.get(noteId) || null;
    }

    getConflicts() {
        return Array.from(this.conflictsMap.values());
    }

    subscribe(callback) {
        this.subscribers.add(callback);
        callback(this.getSnapshot());
        return () => {
            this.subscribers.delete(callback);
        };
    }

    subscribeNoteEvents(callback) {
        this.noteEventSubscribers.add(callback);
        return () => {
            this.noteEventSubscribers.delete(callback);
        };
    }

    emitNoteEvent(event) {
        this.noteEventSubscribers.forEach(cb => {
            try {
                cb(event);
            } catch (err) {
                console.error('[SyncManager] Note event callback error:', err);
            }
        });
    }

    getSnapshot() {
        const conflicts = this.getConflicts();
        return {
            status: this.status,
            isOnline: this.isOnline,
            queuedCount: this.queuedCount,
            lastSyncedAt: this.lastSyncedAt,
            lastConflictNote: this.lastConflictNote || conflicts[0] || null,
            conflicts,
            conflictCount: conflicts.length
        };
    }

    recomputeStatus(preferredStatus = null) {
        recomputeManagerStatus(this, preferredStatus);
    }

    setStatus(status) {
        if (this.status !== status) {
            this.status = status;
        }
        this.notify();
    }

    notify() {
        const snapshot = this.getSnapshot();
        this.subscribers.forEach(cb => {
            try {
                cb(snapshot);
            } catch (err) {
                console.error('[SyncManager] Subscriber callback error:', err);
            }
        });
    }

    refreshQueuedCount() {
        return refreshManagerQueuedCount(this);
    }

    async cancelNotePendingSync(noteId, options = {}) {
        if (!noteId) return;
        const rawId = String(noteId);
        const resolvedId = resolveMappedNoteId(this, rawId);
        const keys = rawId === resolvedId ? [rawId] : [rawId, resolvedId];

        keys.forEach(key => {
            if (this.debounceTimers.has(key)) {
                clearTimeout(this.debounceTimers.get(key));
                this.debounceTimers.delete(key);
            }
        });

        if (!options.keepQueue) {
            await Promise.all(keys.map(key => clearMutationsForNote(key)));
            await this.refreshQueuedCount();
        }
    }

    buildSafePayload(params) {
        return buildSafePayload(params);
    }

    /**
     * 按键实时通知本地脏数据（无防抖立即落盘 IndexedDB，绝不覆盖 remoteUpdatedAt 与 contentVersion）
     */
    async notifyLocalDirty(noteId, noteData = {}) {
        if (!noteId) return;
        const epoch = this.sessionEpoch;
        const resolvedId = resolveMappedNoteId(this, noteId);
        const {
            title,
            content,
            baseUpdatedAt,
            expectedVersion,
            isEncrypted,
            encryptedData,
            notebookId,
            source = 'primary'
        } = noteData;

        const encrypted = Boolean(isEncrypted);
        const safePayload = buildSafePayload({
            title,
            content,
            isEncrypted: encrypted,
            encryptedData,
            notebookId
        });

        await saveNoteCache({
            id: resolvedId,
            title,
            content: safePayload.content,
            isEncrypted: encrypted,
            encryptedData: encryptedData !== undefined ? encryptedData : undefined,
            updatedAt: new Date().toISOString(),
            isDirty: true
        });
        if (epoch !== this.sessionEpoch) return;

        if (!encrypted) {
            localSearchEngine.upsertDocument({
                id: resolvedId,
                title,
                snippet: content,
                updatedAt: new Date().toISOString()
            });
        }

        if (!this.isOnline) {
            const isLocalTemp = String(resolvedId).startsWith('local_');
            await enqueueMutation({
                noteId: resolvedId,
                action: isLocalTemp ? 'create' : 'update',
                payload: safePayload,
                baseUpdatedAt: baseUpdatedAt || this.lastKnownRemoteUpdatedAt.get(resolvedId) || null,
                expectedVersion: expectedVersion ?? this.getContentVersion(resolvedId),
                clientId: isLocalTemp ? resolvedId : undefined
            });
            if (epoch !== this.sessionEpoch) return;
            await this.refreshQueuedCount();
            this.setStatus('offline');
        } else {
            this.setStatus(this.conflictsMap.size > 0 ? 'conflict' : 'pending');
        }

        this.emitNoteEvent({
            type: 'dirty',
            noteId: resolvedId,
            source,
            title,
            content: safePayload.content,
            isEncrypted: encrypted,
            encryptedData: encryptedData || null
        });
    }

    scheduleAutoSync(noteId, noteData, delay = 1500) {
        if (!noteId) return;
        const rawId = String(noteId);
        const resolvedId = resolveMappedNoteId(this, rawId);
        const epoch = this.sessionEpoch;

        if (this.debounceTimers.has(rawId)) {
            clearTimeout(this.debounceTimers.get(rawId));
            this.debounceTimers.delete(rawId);
        }
        if (resolvedId !== rawId && this.debounceTimers.has(resolvedId)) {
            clearTimeout(this.debounceTimers.get(resolvedId));
            this.debounceTimers.delete(resolvedId);
        }

        const timer = setTimeout(async () => {
            this.debounceTimers.delete(rawId);
            this.debounceTimers.delete(resolvedId);
            if (epoch !== this.sessionEpoch) return;

            if (typeof noteData?.onSyncStart === 'function') {
                noteData.onSyncStart();
            }
            try {
                const res = await this.syncNote(resolvedId, noteData, { auto: true, saveType: 'auto' });
                if (epoch !== this.sessionEpoch || res?.aborted) return;
                if (res?.success && !res.conflict && typeof noteData?.onSyncSuccess === 'function') {
                    noteData.onSyncSuccess(res);
                } else if (!res?.success && typeof noteData?.onSyncError === 'function') {
                    noteData.onSyncError(res);
                }
            } finally {
                if (epoch === this.sessionEpoch && typeof noteData?.onSyncFinally === 'function') {
                    noteData.onSyncFinally();
                }
            }
        }, delay);

        this.debounceTimers.set(resolvedId, timer);
    }

    enterConflictState(params) {
        return enterConflictState(this, params);
    }

    pushNoteUpdate(noteId, noteData, options = {}) {
        return this.syncNote(noteId, noteData, options);
    }

    /**
     * 单笔记维度串行化保存调度：避免自动保存、手动保存及临时 ID 升级竞态
     */
    async syncNote(noteId, noteData = {}, options = {}) {
        if (!noteId) return { success: false, error: 'Note ID required' };

        const epoch = this.sessionEpoch;
        const rawKey = String(noteId);
        const initialKey = resolveMappedNoteId(this, rawKey);

        [rawKey, initialKey].forEach(key => {
            if (this.debounceTimers.has(key)) {
                clearTimeout(this.debounceTimers.get(key));
                this.debounceTimers.delete(key);
            }
        });

        const prevPromise = this.inFlightSyncs.get(initialKey) || (
            initialKey !== rawKey ? this.inFlightSyncs.get(rawKey) : null
        );

        let taskPromise;
        taskPromise = (async () => {
            if (prevPromise) {
                try {
                    await prevPromise;
                } catch {
                    // 前序保存异常已在其自身调用中处理，当前保存继续串行执行
                }
            }
            if (epoch !== this.sessionEpoch) {
                return { success: false, aborted: true, reason: 'session_changed' };
            }
            const resolvedAfterPrev = resolveMappedNoteId(this, rawKey);
            const trailingPromise = resolvedAfterPrev !== initialKey
                ? this.inFlightSyncs.get(resolvedAfterPrev)
                : null;
            if (trailingPromise && trailingPromise !== taskPromise) {
                try {
                    await trailingPromise;
                } catch {}
            }
            if (resolvedAfterPrev !== initialKey) {
                this.inFlightSyncs.set(resolvedAfterPrev, taskPromise);
            }
            return executeSyncNote(this, rawKey, noteData, options, { epoch, taskPromise });
        })();

        this.inFlightSyncs.set(initialKey, taskPromise);
        if (rawKey !== initialKey) {
            this.inFlightSyncs.set(rawKey, taskPromise);
        }

        try {
            return await taskPromise;
        } finally {
            const finalKey = resolveMappedNoteId(this, rawKey);
            new Set([rawKey, initialKey, finalKey]).forEach(key => {
                if (this.inFlightSyncs.get(key) === taskPromise) {
                    this.inFlightSyncs.delete(key);
                }
            });
        }
    }

    getConflictNotebookId() {
        return getConflictNotebookId();
    }

    forkConflictNote(params) {
        return forkConflictNote(params);
    }

    resolveConflict(noteId, strategy, resolvedDraft = null) {
        return resolveConflict(this, noteId, strategy, resolvedDraft);
    }

    async enqueueStructuredMutation({ noteId, action, payload = {} }) {
        if (!noteId || !action) return { success: false };
        const resolvedId = resolveMappedNoteId(this, noteId);
        await enqueueMutation({ noteId: resolvedId, action, payload });
        await this.refreshQueuedCount();
        if (this.isOnline) {
            this.flushQueue();
        } else {
            this.setStatus('offline');
        }
        return { success: true };
    }

    flushQueue() {
        return flushManagerQueue(this);
    }

    async retryManual() {
        this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        await this.flushQueue();
    }
}

export const syncManager = new SyncManager();
export default syncManager;

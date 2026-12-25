/**
 * mobileSyncManager.ts - 移动端离线突变队列与非破坏性安全分叉增量同步器 Facade
 * 遵循 Local-First 原则，按键即落盘 AsyncStorage，后台防抖增量推流，冲突安全分叉
 */

import { AppState, AppStateStatus, NativeEventSubscription, Platform } from 'react-native';
import axiosInstance, { setOnNetworkStateChange } from '../../api/client';
import { Note } from '../../api/types';
import {
  createOfflineNote,
  enqueueMutation,
  getPendingMutationCount,
  getSavedConflicts,
  OfflineMutation,
  OfflineMutationAction,
  resolveNoteId,
  saveConflicts,
  saveNoteCache,
} from './mobileNotesDB';
import { mobileSearchEngine } from '../search/mobileSearchEngine';
import { getHttpStatus } from '../uiFeedback';
import { computeInMemoryContentDigest } from './sync/syncDigest';
import {
  forkConflictNote,
  getConflictNotebookId,
  resolveNoteConflict,
} from './sync/syncConflictService';
import { executeSyncNote } from './sync/syncNoteExecutor';
import { flushPendingQueue } from './sync/syncQueueFlusher';
import {
  AutoSyncNoteData,
  ConflictEntry,
  ConflictResolvedListener,
  ConflictStrategy,
  NoteSyncedEvent,
  NoteSyncedListener,
  SyncNoteOptions,
  SyncNoteParams,
  SyncNoteResult,
  SyncRuntimeContext,
  SyncStateSnapshot,
  SyncStateSubscriber,
  SyncStatusType,
} from './sync/syncTypes';

export { computeInMemoryContentDigest };
export type {
  ConflictEntry,
  ConflictResolvedListener,
  ConflictStrategy,
  NoteSyncedEvent,
  NoteSyncedListener,
  SyncNoteOptions,
  SyncNoteParams,
  SyncNoteResult,
  SyncStateSnapshot,
  SyncStateSubscriber,
  SyncStatusType,
};

class MobileSyncManager {
  private status: SyncStatusType = 'synced';
  private isOnline = true;
  private queuedCount = 0;
  private lastSyncedAt: Date | null = null;
  private lastConflictNote: Note | ConflictEntry | null = null;
  private conflictsMap = new Map<string, ConflictEntry>();
  private subscribers = new Set<SyncStateSubscriber>();
  private conflictResolvedListeners = new Set<ConflictResolvedListener>();
  private noteSyncedListeners = new Set<NoteSyncedListener>();
  private isFlushing = false;
  private debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private inFlightSyncs = new Map<string, Promise<SyncNoteResult>>();
  private remappedIdsMap = new Map<string, string>();
  private lastKnownRemoteUpdatedAt = new Map<string, string>();
  private lastKnownVersionMap = new Map<string, number>();
  private lastSavedContentMap = new Map<string, string>();
  private lastSavedTitleMap = new Map<string, string>();
  private lastSavedDigestMap = new Map<string, string>();
  private appStateSubscription: NativeEventSubscription | null = null;
  private handleWindowOnline: (() => void) | null = null;
  private handleWindowOffline: (() => void) | null = null;

  constructor() {
    if (Platform?.OS === 'web' && typeof window === 'undefined') {
      return;
    }
    this.initAppStateListener();
    setOnNetworkStateChange((online: boolean) => {
      this.setOnline(online);
    });
    void this.initSyncState();
  }

  private getRuntimeContext(): SyncRuntimeContext {
    return {
      getIsOnline: () => this.isOnline,
      setIsOnlineFlag: online => {
        this.isOnline = online;
      },
      setLastSyncedAt: date => {
        this.lastSyncedAt = date;
      },
      getConflictsMap: () => this.conflictsMap,
      getDebounceTimers: () => this.debounceTimers,
      getRemappedIdsMap: () => this.remappedIdsMap,
      getLastKnownRemoteUpdatedAtMap: () => this.lastKnownRemoteUpdatedAt,
      getLastKnownVersionMap: () => this.lastKnownVersionMap,
      getLastSavedContentMap: () => this.lastSavedContentMap,
      getLastSavedTitleMap: () => this.lastSavedTitleMap,
      getLastSavedDigestMap: () => this.lastSavedDigestMap,
      setStatus: status => this.setStatus(status),
      refreshQueuedCount: () => this.refreshQueuedCount(),
      persistConflicts: () => this.persistConflicts(),
      setLastKnownRemoteUpdatedAt: (...args) => this.setLastKnownRemoteUpdatedAt(...args),
      resolveEffectiveExpectedVersion: (...args) => this.resolveEffectiveExpectedVersion(...args),
      emitNoteSynced: event => this.emitNoteSynced(event),
      emitConflictResolved: (noteId, strategy) => this.emitConflictResolved(noteId, strategy),
      syncNote: (noteId, params, options) => this.syncNote(noteId, params, options),
    };
  }

  private async initSyncState() {
    try {
      const saved = await getSavedConflicts();
      for (const item of saved) {
        if (item?.noteId) {
          this.conflictsMap.set(item.noteId, item);
        }
      }
      if (saved.length > 0) {
        const lastItem = saved[saved.length - 1];
        this.lastConflictNote = (lastItem.serverNote as Note | null) || lastItem;
      }
    } catch {}
    await this.refreshQueuedCount();
    await this.probeNetwork();
  }

  private initAppStateListener() {
    this.appStateSubscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        void this.probeNetwork();
      }
    });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.handleWindowOnline = () => this.setOnline(true);
      this.handleWindowOffline = () => this.setOnline(false);
      window.addEventListener('online', this.handleWindowOnline);
      window.addEventListener('offline', this.handleWindowOffline);
    }
  }

  /**
   * 释放 AppState、浏览器在线事件及防抖定时器，供登出或测试隔离调用
   */
  public destroy() {
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this.handleWindowOnline) window.removeEventListener('online', this.handleWindowOnline);
      if (this.handleWindowOffline) window.removeEventListener('offline', this.handleWindowOffline);
    }
    this.handleWindowOnline = null;
    this.handleWindowOffline = null;
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
  }

  public setOnline(online: boolean) {
    const changed = this.isOnline !== online;
    this.isOnline = online;

    if (!online) {
      if (changed || this.status !== 'offline') {
        this.setStatus('offline');
      }
      return;
    }

    if (this.queuedCount > 0 && !this.isFlushing) {
      if (this.conflictsMap.size === 0) {
        this.setStatus('pending');
      }
      void this.flushQueue();
      return;
    }

    if (this.conflictsMap.size > 0) {
      this.setStatus('conflict');
    } else if (changed || this.status === 'offline') {
      this.setStatus('synced');
    }
  }

  public async probeNetwork(): Promise<boolean> {
    try {
      await axiosInstance.get('/app/check-update', { timeout: 3000 });
      this.setOnline(true);
      return true;
    } catch (err: unknown) {
      if (getHttpStatus(err) === undefined) {
        this.setOnline(false);
        return false;
      }
      this.setOnline(true);
      return true;
    }
  }

  public setLastKnownRemoteUpdatedAt(
    noteId: string,
    updatedAt: string,
    content?: string,
    contentVersion?: number,
    title?: string,
    contentDigest?: string | null
  ) {
    if (!noteId) return;
    const resolvedId = this.remappedIdsMap.get(noteId) || noteId;
    if (updatedAt) this.lastKnownRemoteUpdatedAt.set(resolvedId, updatedAt);
    if (content !== undefined) this.lastSavedContentMap.set(resolvedId, content);
    if (typeof contentVersion === 'number') this.lastKnownVersionMap.set(resolvedId, contentVersion);
    if (title !== undefined) this.lastSavedTitleMap.set(resolvedId, String(title ?? '').trim());
    if (contentDigest === null) {
      this.lastSavedDigestMap.delete(resolvedId);
    } else if (contentDigest !== undefined) {
      this.lastSavedDigestMap.set(resolvedId, contentDigest);
    }
  }

  public setLastKnownRemoteVersion(noteId: string, contentVersion?: number) {
    if (noteId && typeof contentVersion === 'number') {
      const resolvedId = this.remappedIdsMap.get(noteId) || noteId;
      this.lastKnownVersionMap.set(resolvedId, contentVersion);
    }
  }

  public getLastKnownVersion(noteId: string): number | undefined {
    if (!noteId) return undefined;
    const resolvedId = this.remappedIdsMap.get(noteId) || noteId;
    return this.lastKnownVersionMap.get(resolvedId);
  }

  public isSyncingNote(noteId: string): boolean {
    if (!noteId) return false;
    const resolvedId = this.remappedIdsMap.get(noteId) || noteId;
    return this.inFlightSyncs.has(noteId) || this.inFlightSyncs.has(resolvedId);
  }

  private resolveEffectiveExpectedVersion(
    resolvedId: string,
    explicitExpectedVersion?: number,
    cachedVersion?: number,
    options: { fromQueue?: boolean } = {}
  ): number | undefined {
    const knownVersion = this.lastKnownVersionMap.get(resolvedId);
    if (options.fromQueue) {
      return explicitExpectedVersion ?? knownVersion ?? cachedVersion;
    }
    if (typeof knownVersion === 'number' && typeof explicitExpectedVersion === 'number') {
      return Math.max(knownVersion, explicitExpectedVersion);
    }
    return knownVersion ?? explicitExpectedVersion ?? cachedVersion;
  }

  public subscribe(callback: SyncStateSubscriber): () => void {
    this.subscribers.add(callback);
    callback(this.getSnapshot());
    return () => {
      this.subscribers.delete(callback);
    };
  }

  public subscribeConflictResolved(callback: ConflictResolvedListener): () => void {
    this.conflictResolvedListeners.add(callback);
    return () => {
      this.conflictResolvedListeners.delete(callback);
    };
  }

  public subscribeNoteSynced(callback: NoteSyncedListener): () => void {
    this.noteSyncedListeners.add(callback);
    return () => {
      this.noteSyncedListeners.delete(callback);
    };
  }

  private emitNoteSynced(event: NoteSyncedEvent) {
    this.noteSyncedListeners.forEach(cb => {
      try {
        cb(event);
      } catch (err) {
        console.warn('[MobileSyncManager] NoteSynced listener error:', err);
      }
    });
  }

  private emitConflictResolved(noteId: string, strategy: ConflictStrategy) {
    this.conflictResolvedListeners.forEach(cb => {
      try {
        cb(noteId, strategy);
      } catch (err) {
        console.warn('[MobileSyncManager] Conflict listener error:', err);
      }
    });
  }

  public hasConflict(noteId: string): boolean {
    return Boolean(noteId && this.conflictsMap.has(noteId));
  }

  public getConflict(noteId: string): ConflictEntry | undefined {
    return noteId ? this.conflictsMap.get(noteId) : undefined;
  }

  public getSnapshot(): SyncStateSnapshot {
    return {
      status: this.status,
      isOnline: this.isOnline,
      queuedCount: this.queuedCount,
      lastSyncedAt: this.lastSyncedAt,
      lastConflictNote: this.lastConflictNote,
      conflicts: Array.from(this.conflictsMap.values()),
    };
  }

  private setStatus(status: SyncStatusType) {
    if (this.status !== status) {
      this.status = status;
      this.notify();
    }
  }

  private notify() {
    const snapshot = this.getSnapshot();
    this.subscribers.forEach(cb => {
      try {
        cb(snapshot);
      } catch (err) {
        console.warn('[MobileSyncManager] Subscriber callback error:', err);
      }
    });
  }

  public async refreshQueuedCount() {
    try {
      this.queuedCount = await getPendingMutationCount();
      if (!this.isOnline) {
        this.status = 'offline';
      } else if (this.conflictsMap.size > 0) {
        this.status = 'conflict';
      } else if (!this.isFlushing) {
        this.status = this.queuedCount > 0 ? 'pending' : 'synced';
      }
      this.notify();
    } catch {
      this.queuedCount = 0;
    }
  }

  private async persistConflicts() {
    const values = Array.from(this.conflictsMap.values());
    await saveConflicts(values);
    this.lastConflictNote =
      values.length > 0 ? ((values[values.length - 1].serverNote as Note | null) ?? null) : null;
  }

  public async queueOfflineAction(
    noteId: string,
    action: OfflineMutationAction,
    payload: OfflineMutation['payload'] = {}
  ) {
    if (!noteId) return;
    await enqueueMutation({ noteId, action, payload });
    await this.refreshQueuedCount();
  }

  /**
   * 按键输入实时落盘本地 AsyncStorage（0 延迟落盘，保留 remoteUpdatedAt 基准）
   */
  public async notifyLocalDirty(
    noteId: string,
    {
      title,
      content,
      baseUpdatedAt,
      expectedVersion,
      notebookId,
      parentId,
      isEncrypted,
      encryptedData,
    }: {
      title: string;
      content: string;
      baseUpdatedAt?: string | null;
      expectedVersion?: number;
      notebookId?: string;
      parentId?: string | null;
      isEncrypted?: boolean;
      encryptedData?: string | null;
    }
  ) {
    if (!noteId) return;
    const resolvedId = await resolveNoteId(noteId);
    const safeContent = isEncrypted ? '' : content;

    await saveNoteCache({
      id: resolvedId,
      title,
      content: safeContent,
      notebookId,
      parentId,
      isEncrypted: Boolean(isEncrypted),
      encryptedData: encryptedData ?? null,
      updatedAt: new Date().toISOString(),
      isDirty: true,
    });

    if (!isEncrypted) {
      mobileSearchEngine.upsertDocument({
        id: resolvedId,
        title,
        snippet: content,
        notebookId,
        updatedAt: new Date().toISOString(),
      });
    }

    if (!this.isOnline) {
      await enqueueMutation({
        noteId: resolvedId,
        action: 'update',
        payload: {
          title,
          content: safeContent,
          notebookId,
          parentId,
          isEncrypted: Boolean(isEncrypted),
          encryptedData: encryptedData ?? null,
        },
        baseUpdatedAt,
        expectedVersion: expectedVersion ?? this.lastKnownVersionMap.get(resolvedId),
      });
      await this.refreshQueuedCount();
      this.setStatus('offline');
    } else if (this.conflictsMap.size > 0) {
      this.setStatus('conflict');
    } else {
      this.setStatus('pending');
    }
  }

  /**
   * 防抖增量上云同步（默认 1.5s 防抖）
   */
  public scheduleAutoSync(noteId: string, noteData: AutoSyncNoteData, delay = 1500) {
    if (!noteId) return;
    const resolvedKey = this.remappedIdsMap.get(noteId) || noteId;

    const existingTimer = this.debounceTimers.get(noteId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.debounceTimers.delete(noteId);
    }
    if (resolvedKey !== noteId) {
      const resolvedTimer = this.debounceTimers.get(resolvedKey);
      if (resolvedTimer) {
        clearTimeout(resolvedTimer);
        this.debounceTimers.delete(resolvedKey);
      }
    }

    const timer = setTimeout(async () => {
      this.debounceTimers.delete(noteId);
      this.debounceTimers.delete(resolvedKey);
      noteData.onSyncStart?.();
      try {
        const res = await this.syncNote(resolvedKey, noteData, { auto: true });
        if (res?.success && !res.forked && !res.conflict) {
          noteData.onSyncSuccess?.(res);
        } else if (!res?.success) {
          noteData.onSyncError?.(res);
        }
      } finally {
        noteData.onSyncFinally?.();
      }
    }, delay);

    this.debounceTimers.set(resolvedKey, timer);
  }

  /**
   * 核心保存同步逻辑（按单笔记串行化排空 + 同快照幂等合并 + expectedVersion 乐观锁）
   */
  public async syncNote(
    noteId: string,
    params: SyncNoteParams,
    options: SyncNoteOptions = {}
  ): Promise<SyncNoteResult> {
    if (!noteId) return { success: false, error: 'Note ID required' };

    const initialLockKey = this.remappedIdsMap.get(noteId) || noteId;
    [noteId, initialLockKey].forEach(key => {
      const timer = this.debounceTimers.get(key);
      if (timer) {
        clearTimeout(timer);
        this.debounceTimers.delete(key);
      }
    });

    const prevPromise =
      this.inFlightSyncs.get(initialLockKey) ||
      (noteId !== initialLockKey ? this.inFlightSyncs.get(noteId) : undefined);

    let taskPromise!: Promise<SyncNoteResult>;
    taskPromise = (async () => {
      if (prevPromise) {
        try {
          await prevPromise;
        } catch {}
      }
      const rawResolved = await resolveNoteId(noteId);
      const nextLockKey = this.remappedIdsMap.get(rawResolved) || rawResolved;
      const trailingPromise =
        nextLockKey !== initialLockKey ? this.inFlightSyncs.get(nextLockKey) : undefined;
      if (trailingPromise && trailingPromise !== taskPromise) {
        try {
          await trailingPromise;
        } catch {}
      }
      return executeSyncNote(this.getRuntimeContext(), noteId, params, options);
    })();

    this.inFlightSyncs.set(initialLockKey, taskPromise);
    if (noteId !== initialLockKey) {
      this.inFlightSyncs.set(noteId, taskPromise);
    }

    try {
      return await taskPromise;
    } finally {
      if (this.inFlightSyncs.get(initialLockKey) === taskPromise) {
        this.inFlightSyncs.delete(initialLockKey);
      }
      if (noteId !== initialLockKey && this.inFlightSyncs.get(noteId) === taskPromise) {
        this.inFlightSyncs.delete(noteId);
      }
    }
  }

  public getConflictNotebookId(): Promise<string> {
    return getConflictNotebookId();
  }

  public forkConflictNote(params: {
    originalTitle: string;
    content: string;
    notebookId: string;
    isEncrypted?: boolean;
    encryptedData?: string | null;
  }) {
    return forkConflictNote(params);
  }

  public resolveConflict(
    noteId: string,
    strategy: ConflictStrategy,
    resolvedPayload?: {
      title?: string;
      content?: string;
      isEncrypted?: boolean;
      encryptedData?: string | null;
    }
  ) {
    return resolveNoteConflict(this.getRuntimeContext(), noteId, strategy, resolvedPayload);
  }

  public async createOfflineNote({
    title,
    content,
    notebookId,
    parentId,
    isEncrypted,
    encryptedData,
  }: {
    title: string;
    content: string;
    notebookId?: string;
    parentId?: string | null;
    isEncrypted?: boolean;
    encryptedData?: string | null;
  }) {
    const noteCache = await createOfflineNote({
      title,
      content,
      notebookId,
      parentId,
      isEncrypted,
      encryptedData,
    });
    if (!isEncrypted) {
      mobileSearchEngine.upsertDocument({
        id: noteCache.id,
        title: noteCache.title,
        snippet: noteCache.content,
        notebookId,
        updatedAt: noteCache.updatedAt,
      });
    }
    await this.refreshQueuedCount();
    if (!this.isOnline) {
      this.setStatus('offline');
    } else {
      this.setStatus(this.conflictsMap.size > 0 ? 'conflict' : 'pending');
      void this.flushQueue();
    }
    return noteCache;
  }

  public async flushQueue() {
    if (this.isFlushing || !this.isOnline) return;
    this.isFlushing = true;

    try {
      await flushPendingQueue(this.getRuntimeContext());
      await this.refreshQueuedCount();
      if (this.queuedCount === 0 && this.isOnline) {
        this.lastSyncedAt = new Date();
        this.setStatus(this.conflictsMap.size > 0 ? 'conflict' : 'synced');
      } else if (!this.isOnline) {
        this.setStatus('offline');
      } else if (this.conflictsMap.size > 0) {
        this.setStatus('conflict');
      }
    } finally {
      this.isFlushing = false;
    }
  }

  public async retryManual() {
    await this.probeNetwork();
    await this.flushQueue();
  }
}

export const mobileSyncManager = new MobileSyncManager();
export default mobileSyncManager;

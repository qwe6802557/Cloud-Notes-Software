import { Note } from '../../../api/types';
import { StoredConflictItem } from '../mobileNotesDB';

export type SyncStatusType = 'synced' | 'pending' | 'syncing' | 'offline' | 'conflict';
export type ConflictStrategy = 'keep_local' | 'use_server' | 'fork_copy';

export type ConflictEntry = StoredConflictItem;

export interface SyncStateSnapshot {
  status: SyncStatusType;
  isOnline: boolean;
  queuedCount: number;
  lastSyncedAt: Date | null;
  lastConflictNote: Note | ConflictEntry | null;
  conflicts: ConflictEntry[];
}

export interface NoteSyncedEvent {
  noteId: string;
  updatedAt?: string;
  contentVersion?: number;
  title?: string;
  coalesced?: boolean;
  saveType?: 'manual' | 'auto' | 'rollback' | 'conflict';
}

export type SyncStateSubscriber = (state: SyncStateSnapshot) => void;
export type ConflictResolvedListener = (noteId: string, strategy: ConflictStrategy) => void;
export type NoteSyncedListener = (event: NoteSyncedEvent) => void;

export interface SyncNoteParams {
  title: string;
  content: string;
  baseUpdatedAt?: string | null;
  expectedVersion?: number;
  notebookId?: string;
  parentId?: string | null;
  isEncrypted?: boolean;
  encryptedData?: string | null;
  force?: boolean;
  saveType?: 'manual' | 'auto' | 'rollback' | 'conflict';
  contentDigest?: string;
}

export interface SyncNoteOptions {
  auto?: boolean;
  silent?: boolean;
  fromQueue?: boolean;
}

export interface SyncNoteResult {
  success: boolean;
  localOnly?: boolean;
  offline?: boolean;
  conflict?: boolean;
  coalesced?: boolean;
  conflictEntry?: ConflictEntry;
  forked?: boolean;
  forkedNote?: Note | null;
  updatedAt?: string;
  contentVersion?: number;
  resolvedId?: string;
  error?: unknown;
}

export interface AutoSyncNoteData {
  title: string;
  content: string;
  baseUpdatedAt?: string | null;
  expectedVersion?: number;
  notebookId?: string;
  parentId?: string | null;
  isEncrypted?: boolean;
  encryptedData?: string | null;
  contentDigest?: string;
  onSyncStart?: () => void;
  onSyncSuccess?: (res: SyncNoteResult) => void;
  onSyncError?: (res: SyncNoteResult) => void;
  onSyncFinally?: () => void;
}

export interface SyncRuntimeContext {
  getIsOnline: () => boolean;
  setIsOnlineFlag: (online: boolean) => void;
  setLastSyncedAt: (date: Date) => void;
  getConflictsMap: () => Map<string, ConflictEntry>;
  getDebounceTimers: () => Map<string, ReturnType<typeof setTimeout>>;
  getRemappedIdsMap: () => Map<string, string>;
  getLastKnownRemoteUpdatedAtMap: () => Map<string, string>;
  getLastKnownVersionMap: () => Map<string, number>;
  getLastSavedContentMap: () => Map<string, string>;
  getLastSavedTitleMap: () => Map<string, string>;
  getLastSavedDigestMap: () => Map<string, string>;
  setStatus: (status: SyncStatusType) => void;
  refreshQueuedCount: () => Promise<void>;
  persistConflicts: () => Promise<void>;
  setLastKnownRemoteUpdatedAt: (
    noteId: string,
    updatedAt: string,
    content?: string,
    contentVersion?: number,
    title?: string,
    contentDigest?: string | null
  ) => void;
  resolveEffectiveExpectedVersion: (
    resolvedId: string,
    explicitExpectedVersion?: number,
    cachedVersion?: number,
    options?: { fromQueue?: boolean }
  ) => number | undefined;
  emitNoteSynced: (event: NoteSyncedEvent) => void;
  emitConflictResolved: (noteId: string, strategy: ConflictStrategy) => void;
  syncNote: (
    noteId: string,
    params: SyncNoteParams,
    options?: SyncNoteOptions
  ) => Promise<SyncNoteResult>;
}

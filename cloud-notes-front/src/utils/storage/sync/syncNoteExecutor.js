/**
 * syncNoteExecutor.js - 单篇笔记幂等合并、本地落盘、临时 ID 升级与云端推送执行器
 */

import { createNote, getNoteDetail, updateNote } from '@/api/notes';
import {
    clearMutationsForNote,
    deleteConflictRecord,
    enqueueMutation,
    remapNoteIdInLocalDB,
    saveNoteCache
} from '../localNotesDB';
import { localSearchEngine } from '../../search/localSearchEngine';
import {
    buildSafePayload,
    clearPendingUpdateMutations,
    isConflictError,
    isPermanentClientError,
    normalizeNoteId,
    recomputeManagerStatus,
    refreshManagerQueuedCount,
    resolveEffectiveExpectedVersion,
    resolveMappedNoteId
} from './syncStateStore';
import { enterConflictState } from './syncConflictHandler';

const isStaleSession = (manager, epoch) => epoch !== manager.sessionEpoch;

const clearNoteDebounceTimers = (manager, keys) => {
    keys.forEach(key => {
        if (key && manager.debounceTimers.has(key)) {
            clearTimeout(manager.debounceTimers.get(key));
            manager.debounceTimers.delete(key);
        }
    });
};

/**
 * 串行执行单篇笔记的本地落盘、幂等合并与云端推送
 * 全程携带 sessionEpoch 守卫，避免登出或切号后旧会话的在途响应回写污染新会话
 */
export async function executeSyncNote(manager, rawNoteId, noteData = {}, options = {}, { epoch, taskPromise } = {}) {
    const activeEpoch = epoch ?? manager.sessionEpoch;
    if (isStaleSession(manager, activeEpoch)) {
        return { success: false, aborted: true, reason: 'session_changed' };
    }

    const noteId = resolveMappedNoteId(manager, rawNoteId);
    const wasRemapped = noteId !== rawNoteId;

    const {
        title,
        content,
        baseUpdatedAt,
        expectedVersion,
        isEncrypted,
        encryptedData,
        notebookId,
        parentId,
        type,
        noteType,
        clientId,
        saveType,
        contentDigest,
        source = 'primary'
    } = noteData;

    clearNoteDebounceTimers(manager, [rawNoteId, noteId]);

    const encrypted = Boolean(isEncrypted);
    const safePayload = buildSafePayload({
        title,
        content,
        isEncrypted: encrypted,
        encryptedData,
        notebookId,
        parentId,
        type,
        noteType,
        clientId
    });

    // 处于未解决冲突态且非强制覆写时，仅刷新冲突记录中的本地草稿并保持挂起态
    if (manager.conflictsMap.has(noteId) && !options.force) {
        const conflictRecord = await enterConflictState(manager, {
            noteId,
            title,
            content,
            isEncrypted: encrypted,
            encryptedData,
            expectedVersion,
            serverNote: manager.conflictsMap.get(noteId)?.serverNote,
            message: manager.conflictsMap.get(noteId)?.message,
            epoch: activeEpoch
        });
        if (!conflictRecord) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }
        return { success: false, conflict: true, conflictRecord };
    }

    const isLocalTemp = String(noteId).startsWith('local_');
    const currentSnapshot = encrypted ? (encryptedData || '') : (content ?? '');
    const knownVersion = manager.getContentVersion(noteId);
    const hasSavedTitle = manager.lastSavedTitleMap.has(noteId);
    const isSameTitle = hasSavedTitle && (manager.lastSavedTitleMap.get(noteId) ?? '') === (title ?? '');
    const isSameContent =
        (manager.lastSavedContentMap.has(noteId) && manager.lastSavedContentMap.get(noteId) === currentSnapshot) ||
        Boolean(contentDigest && manager.lastSavedDigestMap.get(noteId) === contentDigest);

    // 同内容同标题幂等合并：前序保存已推上云端时直接收口，避免重复 PUT 或假 409
    if (
        !options.force &&
        !options.fromQueue &&
        !isLocalTemp &&
        manager.isOnline &&
        knownVersion != null &&
        isSameTitle &&
        isSameContent
    ) {
        const savedUpdatedAt = manager.lastKnownRemoteUpdatedAt.get(noteId) || new Date().toISOString();
        await saveNoteCache({
            id: noteId,
            title,
            content: safePayload.content,
            isEncrypted: encrypted,
            encryptedData: encryptedData !== undefined ? encryptedData : undefined,
            contentVersion: knownVersion,
            remoteUpdatedAt: savedUpdatedAt,
            updatedAt: savedUpdatedAt,
            lastSavedContent: safePayload.content,
            lastSyncedAt: new Date().toISOString(),
            isDirty: false
        });
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        await clearPendingUpdateMutations(noteId);
        await refreshManagerQueuedCount(manager);
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        manager.lastSyncedAt = new Date();
        recomputeManagerStatus(manager);

        const cachedNote = manager.lastSavedNoteMap.get(noteId);
        manager.emitNoteEvent({
            type: 'synced',
            noteId,
            source,
            updatedAt: savedUpdatedAt,
            contentVersion: knownVersion,
            note: cachedNote,
            draft: {
                title,
                content: safePayload.content,
                isEncrypted: encrypted,
                encryptedData: encryptedData || null
            }
        });

        return {
            success: true,
            localOnly: false,
            coalesced: true,
            ...(wasRemapped ? { remapped: true, tempId: rawNoteId, realId: noteId } : {}),
            updatedAt: savedUpdatedAt,
            contentVersion: knownVersion,
            note: cachedNote
        };
    }

    // 无论在线与否，先落盘本地快照并保留既有 remoteUpdatedAt 与 contentVersion
    await saveNoteCache({
        id: noteId,
        title,
        content: safePayload.content,
        isEncrypted: encrypted,
        encryptedData: encryptedData !== undefined ? encryptedData : undefined,
        updatedAt: new Date().toISOString(),
        isDirty: true
    });
    if (isStaleSession(manager, activeEpoch)) {
        return { success: false, aborted: true, reason: 'session_changed' };
    }

    if (!encrypted) {
        localSearchEngine.upsertDocument({
            id: noteId,
            title,
            snippet: content,
            updatedAt: new Date().toISOString()
        });
    }

    const resolvedExpectedVersion = resolveEffectiveExpectedVersion(manager, noteId, expectedVersion, {
        fromQueue: Boolean(options.fromQueue)
    });

    if (!manager.isOnline) {
        await enqueueMutation({
            noteId,
            action: isLocalTemp ? 'create' : 'update',
            payload: safePayload,
            baseUpdatedAt: baseUpdatedAt || manager.lastKnownRemoteUpdatedAt.get(noteId) || null,
            expectedVersion: resolvedExpectedVersion,
            clientId: isLocalTemp ? (clientId || noteId) : undefined
        });
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }
        await refreshManagerQueuedCount(manager);
        manager.setStatus('offline');
        return { success: true, localOnly: true, offline: true };
    }

    manager.setStatus('syncing');

    try {
        // 离线创建的 local_ 临时笔记首次上云：幂等建档并原子重映射 ID
        if (isLocalTemp) {
            const createPayload = {
                ...safePayload,
                clientId: clientId || noteId
            };
            const createRes = await createNote(createPayload, { skipErrorToast: true });
            if (isStaleSession(manager, activeEpoch)) {
                return { success: false, aborted: true, reason: 'session_changed' };
            }

            const createdNote = createRes?.note || createRes;
            const realId = normalizeNoteId(createdNote);

            if (realId) {
                const savedUpdatedAt = createdNote.updatedAt || new Date().toISOString();
                const nextVersion = createdNote.contentVersion ?? 1;
                manager.remappedIdsMap.set(noteId, realId);
                // 同步绑定真实 ID 的在途链，防止后续以 realId 进入的保存请求绕过串行锁
                if (taskPromise) {
                    manager.inFlightSyncs.set(realId, taskPromise);
                }
                manager.setLastKnownRemoteUpdatedAt(
                    realId,
                    savedUpdatedAt,
                    encrypted ? (encryptedData || '') : (content ?? ''),
                    nextVersion,
                    title,
                    contentDigest,
                    createdNote
                );

                await remapNoteIdInLocalDB(noteId, realId, {
                    ...createdNote,
                    id: realId,
                    content: encrypted ? '' : (content ?? ''),
                    isEncrypted: encrypted,
                    encryptedData: encryptedData || null,
                    contentVersion: nextVersion,
                    remoteUpdatedAt: savedUpdatedAt,
                    lastSavedContent: encrypted ? '' : (content ?? ''),
                    lastSyncedAt: new Date().toISOString(),
                    isDirty: false
                });
                if (isStaleSession(manager, activeEpoch)) {
                    return { success: false, aborted: true, reason: 'session_changed' };
                }

                if (!options.fromQueue) {
                    await clearMutationsForNote(noteId);
                    await clearMutationsForNote(realId);
                }
                await refreshManagerQueuedCount(manager);
                if (isStaleSession(manager, activeEpoch)) {
                    return { success: false, aborted: true, reason: 'session_changed' };
                }

                manager.lastSyncedAt = new Date();
                recomputeManagerStatus(manager);

                manager.emitNoteEvent({
                    type: 'remapped',
                    tempId: noteId,
                    realId,
                    noteId: realId,
                    note: createdNote,
                    source
                });

                return {
                    success: true,
                    localOnly: false,
                    remapped: true,
                    tempId: noteId,
                    realId,
                    updatedAt: savedUpdatedAt,
                    contentVersion: nextVersion,
                    note: createdNote
                };
            }
        }

        // 尚未拿到服务端 contentVersion 时，采用时间+快照预检识别真实外部修改
        const lastKnown = manager.lastKnownRemoteUpdatedAt.get(noteId) || baseUpdatedAt;
        const lastSavedSnapshot = manager.lastSavedContentMap.get(noteId);

        if (resolvedExpectedVersion == null && lastKnown && !options.force) {
            try {
                const remoteRes = await getNoteDetail(noteId, { skipErrorToast: true });
                if (isStaleSession(manager, activeEpoch)) {
                    return { success: false, aborted: true, reason: 'session_changed' };
                }
                const remoteNote = remoteRes?.note;
                if (remoteNote && remoteNote.updatedAt) {
                    const remoteTime = new Date(remoteNote.updatedAt).getTime();
                    const lastKnownTime = new Date(lastKnown).getTime();
                    const remoteSnapshot = remoteNote.isEncrypted
                        ? (remoteNote.encryptedData || '')
                        : (remoteNote.content ?? '');

                    const isRealExternalConflict = (
                        lastSavedSnapshot !== undefined
                            ? remoteSnapshot !== lastSavedSnapshot && remoteSnapshot !== currentSnapshot
                            : remoteSnapshot !== currentSnapshot
                    );

                    if (remoteTime > (lastKnownTime + 1000) && isRealExternalConflict) {
                        const conflictRecord = await enterConflictState(manager, {
                            noteId,
                            title,
                            content,
                            isEncrypted: encrypted,
                            encryptedData,
                            expectedVersion: resolvedExpectedVersion,
                            serverNote: remoteNote,
                            message: '检测到云端存在外部更新，为防止覆盖已挂起等待裁决',
                            epoch: activeEpoch
                        });
                        if (!conflictRecord) {
                            return { success: false, aborted: true, reason: 'session_changed' };
                        }
                        return { success: false, conflict: true, conflictRecord };
                    }
                }
            } catch (checkErr) {
                console.warn('[SyncManager] Fallback conflict precheck warning:', checkErr);
            }
        }

        const requestBody = {
            title,
            content: safePayload.content,
            isEncrypted: encrypted,
            saveType: saveType || options.saveType || (options.auto ? 'auto' : 'manual')
        };
        if (encryptedData !== undefined) requestBody.encryptedData = encryptedData;
        if (resolvedExpectedVersion !== null && resolvedExpectedVersion !== undefined) {
            requestBody.expectedVersion = resolvedExpectedVersion;
        }
        if (options.force) {
            requestBody.force = true;
        }

        const saveRes = await updateNote(noteId, requestBody, { skipErrorToast: true });
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        const savedNote = saveRes?.note || saveRes;
        const savedUpdatedAt = savedNote?.updatedAt || new Date().toISOString();
        const nextVersion = savedNote?.contentVersion ?? (
            resolvedExpectedVersion != null ? resolvedExpectedVersion + 1 : undefined
        );

        manager.setLastKnownRemoteUpdatedAt(
            noteId,
            savedUpdatedAt,
            currentSnapshot,
            nextVersion,
            title,
            contentDigest,
            savedNote
        );

        if (manager.conflictsMap.has(noteId)) {
            manager.conflictsMap.delete(noteId);
            await deleteConflictRecord(noteId);
        }

        await saveNoteCache({
            id: noteId,
            title,
            content: safePayload.content,
            isEncrypted: encrypted,
            encryptedData: encryptedData !== undefined ? encryptedData : undefined,
            contentVersion: nextVersion,
            remoteUpdatedAt: savedUpdatedAt,
            updatedAt: savedUpdatedAt,
            lastSavedContent: safePayload.content,
            lastSyncedAt: new Date().toISOString(),
            isDirty: false
        });
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        if (!options.fromQueue) {
            await clearPendingUpdateMutations(noteId);
        }

        await refreshManagerQueuedCount(manager);
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        manager.lastSyncedAt = new Date();
        recomputeManagerStatus(manager);

        manager.emitNoteEvent({
            type: 'synced',
            noteId,
            source,
            updatedAt: savedUpdatedAt,
            contentVersion: nextVersion,
            note: savedNote,
            draft: {
                title,
                content: safePayload.content,
                isEncrypted: encrypted,
                encryptedData: encryptedData || null
            }
        });

        return {
            success: true,
            localOnly: false,
            updatedAt: savedUpdatedAt,
            contentVersion: nextVersion,
            note: savedNote
        };
    } catch (error) {
        if (isStaleSession(manager, activeEpoch)) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        if (isConflictError(error)) {
            const conflictRecord = await enterConflictState(manager, {
                noteId,
                title,
                content,
                isEncrypted: encrypted,
                encryptedData,
                expectedVersion: resolvedExpectedVersion,
                serverNote: error.conflictData?.serverNote || null,
                message: error.responseData?.message || error.message,
                epoch: activeEpoch
            });
            if (!conflictRecord) {
                return { success: false, aborted: true, reason: 'session_changed' };
            }
            return { success: false, conflict: true, conflictRecord, error };
        }

        if (isPermanentClientError(error)) {
            console.error('[SyncManager] Permanent 4xx sync error:', error);
            recomputeManagerStatus(manager);
            return { success: false, permanentError: true, error };
        }

        console.error('[SyncManager] Cloud save failed, enqueueing mutation:', error);

        if (!options.fromQueue) {
            await enqueueMutation({
                noteId,
                action: isLocalTemp ? 'create' : 'update',
                payload: safePayload,
                baseUpdatedAt: baseUpdatedAt || manager.lastKnownRemoteUpdatedAt.get(noteId) || null,
                expectedVersion: resolvedExpectedVersion,
                clientId: isLocalTemp ? (clientId || noteId) : undefined
            });
            if (isStaleSession(manager, activeEpoch)) {
                return { success: false, aborted: true, reason: 'session_changed' };
            }
            await refreshManagerQueuedCount(manager);
        }

        manager.setStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'pending');
        return { success: false, localOnly: true, error };
    }
}

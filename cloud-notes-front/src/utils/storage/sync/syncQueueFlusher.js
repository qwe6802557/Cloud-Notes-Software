/**
 * syncQueueFlusher.js - 联网后按 seq 顺序排空离线突变队列的重放执行器
 */

import { deleteNote, moveNoteNode, updateNoteStarred } from '@/api/notes';
import {
    deleteNoteCache,
    dequeueMutation,
    getPendingMutations,
    updateMutationTask
} from '../localNotesDB';
import {
    isConflictError,
    isPermanentClientError,
    MAX_TASK_RETRY,
    recomputeManagerStatus,
    refreshManagerQueuedCount,
    resolveMappedNoteId
} from './syncStateStore';
import { enterConflictState } from './syncConflictHandler';

/**
 * 按严格 seq 顺序重放离线队列：
 * - create 成功后原地传递新 ID，确保同批后续突变作用到真实笔记
 * - 单篇 409 或永久 4xx 直接出队，避免僵尸任务滞留 IndexedDB 或阻塞队头
 */
export async function flushManagerQueue(manager) {
    if (manager.isFlushing || !manager.isOnline) return;
    manager.isFlushing = true;
    const epoch = manager.sessionEpoch;

    try {
        const mutations = await getPendingMutations();
        if (epoch !== manager.sessionEpoch) return;

        const activeTasks = mutations.filter(
            t => t.status !== 'failed' && t.status !== 'blocked_409' && (t.retryCount || 0) < MAX_TASK_RETRY
        );

        if (activeTasks.length === 0) {
            await refreshManagerQueuedCount(manager);
            if (epoch === manager.sessionEpoch) {
                recomputeManagerStatus(manager);
            }
            return;
        }

        manager.setStatus('syncing');

        const idAliasMap = new Map();

        for (const task of activeTasks) {
            if (epoch !== manager.sessionEpoch) break;
            if (!manager.isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                manager.isOnline = false;
                break;
            }

            const mappedInBatch = idAliasMap.get(task.noteId) || task.noteId;
            const effectiveNoteId = resolveMappedNoteId(manager, mappedInBatch);
            const { seq, action, payload = {}, baseUpdatedAt, expectedVersion, clientId } = task;

            try {
                if (action === 'create' || (action === 'update' && String(effectiveNoteId).startsWith('local_'))) {
                    const res = await manager.syncNote(
                        effectiveNoteId,
                        { ...payload, baseUpdatedAt, expectedVersion, clientId: clientId || effectiveNoteId },
                        { auto: true, fromQueue: true, saveType: 'auto' }
                    );
                    if (epoch !== manager.sessionEpoch) break;

                    if (res.success) {
                        await dequeueMutation(seq);
                        if (res.realId && res.realId !== effectiveNoteId) {
                            idAliasMap.set(task.noteId, res.realId);
                            idAliasMap.set(effectiveNoteId, res.realId);
                        }
                        continue;
                    }
                    if (res.conflict || res.permanentError) {
                        await dequeueMutation(seq);
                        continue;
                    }
                } else if (action === 'update') {
                    const res = await manager.syncNote(
                        effectiveNoteId,
                        { ...payload, baseUpdatedAt, expectedVersion },
                        { auto: true, fromQueue: true, saveType: 'auto' }
                    );
                    if (epoch !== manager.sessionEpoch) break;

                    if (res.success || res.conflict || res.permanentError) {
                        await dequeueMutation(seq);
                        continue;
                    }
                } else if (action === 'delete') {
                    if (!String(effectiveNoteId).startsWith('local_')) {
                        await deleteNote(effectiveNoteId, { skipErrorToast: true });
                        if (epoch !== manager.sessionEpoch) break;
                        await deleteNoteCache(effectiveNoteId);
                    }
                    await dequeueMutation(seq);
                    continue;
                } else if (action === 'move') {
                    await moveNoteNode(effectiveNoteId, payload, { skipErrorToast: true });
                    if (epoch !== manager.sessionEpoch) break;
                    await dequeueMutation(seq);
                    continue;
                } else if (action === 'star') {
                    await updateNoteStarred(effectiveNoteId, Boolean(payload.isStarred), { skipErrorToast: true });
                    if (epoch !== manager.sessionEpoch) break;
                    await dequeueMutation(seq);
                    continue;
                }

                const nextRetry = (task.retryCount || 0) + 1;
                await updateMutationTask(seq, {
                    retryCount: nextRetry,
                    status: nextRetry >= MAX_TASK_RETRY ? 'failed' : 'pending',
                    lastError: 'retry_scheduled'
                });
            } catch (taskErr) {
                if (epoch !== manager.sessionEpoch) break;

                if (isConflictError(taskErr)) {
                    await enterConflictState(manager, {
                        noteId: effectiveNoteId,
                        title: payload?.title,
                        content: payload?.content,
                        isEncrypted: payload?.isEncrypted,
                        encryptedData: payload?.encryptedData,
                        expectedVersion,
                        serverNote: taskErr.conflictData?.serverNote || null,
                        message: taskErr.responseData?.message || taskErr.message,
                        epoch
                    });
                    await dequeueMutation(seq);
                    continue;
                }

                if (isPermanentClientError(taskErr)) {
                    console.warn(`[SyncManager] Dropping permanent 4xx queued mutation seq=${seq} (${action}):`, taskErr.message);
                    await dequeueMutation(seq);
                    continue;
                }

                const nextRetry = (task.retryCount || 0) + 1;
                await updateMutationTask(seq, {
                    retryCount: nextRetry,
                    status: nextRetry >= MAX_TASK_RETRY ? 'failed' : 'pending',
                    lastError: taskErr.message || 'network_error'
                });
                console.warn(`[SyncManager] Flush task seq=${seq} error (retry ${nextRetry}):`, taskErr);

                if (typeof navigator !== 'undefined' && !navigator.onLine) {
                    manager.isOnline = false;
                    break;
                }
            }
        }

        if (epoch === manager.sessionEpoch) {
            await refreshManagerQueuedCount(manager);
            recomputeManagerStatus(manager);
        }
    } finally {
        if (epoch === manager.sessionEpoch) {
            manager.isFlushing = false;
        }
    }
}

/**
 * syncStateStore.js - 同步器常量、载荷安全构造与内存状态基准维护
 */

import { dequeueMutation, getPendingMutations } from '../localNotesDB';

export const MAX_TASK_RETRY = 3;
export const CONFLICT_NOTEBOOK_NAME = '冲突归档';

export const isPermanentClientError = err => {
    const status = err?.status || err?.response?.status;
    return status === 400 || status === 403 || status === 404;
};

export const isConflictError = err => {
    const status = err?.status || err?.response?.status;
    return status === 409;
};

export const normalizeNoteId = note => note?.id || note?._id || '';

/**
 * 解析临时 ID 经重映射链后的最终笔记 ID（防止单次重映射后调用方仍持有旧 local_ ID）
 */
export function resolveMappedNoteId(manager, noteId) {
    if (!noteId) return '';
    let current = String(noteId);
    const visited = new Set();
    while (manager.remappedIdsMap.has(current) && !visited.has(current)) {
        visited.add(current);
        current = String(manager.remappedIdsMap.get(current));
    }
    return current;
}

/**
 * 构造安全持久化/传输载荷：加密笔记严禁落盘或上报明文 content
 */
export function buildSafePayload({
    title,
    content,
    isEncrypted,
    encryptedData,
    notebookId,
    parentId,
    type,
    noteType,
    clientId
}) {
    const encrypted = Boolean(isEncrypted);
    const payload = {
        title,
        content: encrypted ? '' : (content ?? ''),
        isEncrypted: encrypted
    };
    if (encryptedData !== undefined) {
        payload.encryptedData = encryptedData;
    }
    if (notebookId !== undefined) payload.notebookId = notebookId;
    if (parentId !== undefined) payload.parentId = parentId;
    if (type !== undefined || noteType !== undefined) payload.type = type || noteType;
    if (clientId !== undefined) payload.clientId = clientId;
    return payload;
}

/**
 * 重置同步会话内存态并推进 sessionEpoch，使跨账号切换前仍在途的异步响应自动失效
 */
export function resetManagerSession(manager, { rebootstrap = false } = {}) {
    manager.sessionEpoch += 1;
    for (const timer of manager.debounceTimers.values()) {
        clearTimeout(timer);
    }
    manager.debounceTimers.clear();
    manager.inFlightSyncs.clear();
    manager.remappedIdsMap.clear();
    manager.lastKnownRemoteUpdatedAt.clear();
    manager.contentVersionMap.clear();
    manager.lastSavedContentMap.clear();
    manager.lastSavedTitleMap.clear();
    manager.lastSavedDigestMap.clear();
    manager.lastSavedNoteMap.clear();
    manager.conflictsMap.clear();
    manager.lastConflictNote = null;
    manager.queuedCount = 0;
    manager.lastSyncedAt = null;
    manager.isFlushing = false;
    recomputeManagerStatus(manager, 'synced');

    if (rebootstrap) {
        manager.bootstrap();
    }
}

export function updateLastKnownRemoteSnapshot(
    manager,
    noteId,
    updatedAt,
    content,
    contentVersion,
    title,
    contentDigest,
    noteDoc
) {
    if (!noteId) return;
    const resolvedId = resolveMappedNoteId(manager, noteId);
    if (updatedAt) {
        manager.lastKnownRemoteUpdatedAt.set(resolvedId, updatedAt);
    }
    if (content !== undefined) {
        manager.lastSavedContentMap.set(resolvedId, content);
    }
    if (contentVersion !== undefined && contentVersion !== null) {
        manager.contentVersionMap.set(resolvedId, contentVersion);
    }
    if (title !== undefined) {
        manager.lastSavedTitleMap.set(resolvedId, title ?? '');
    }
    if (contentDigest === null) {
        manager.lastSavedDigestMap.delete(resolvedId);
    } else if (contentDigest !== undefined) {
        manager.lastSavedDigestMap.set(resolvedId, contentDigest);
    }
    if (noteDoc && typeof noteDoc === 'object') {
        manager.lastSavedNoteMap.set(resolvedId, noteDoc);
    }
}

/**
 * 交互保存优先取内存已知最高版本号，离线重放任务保留其离线基线版本以真实暴露多端冲突
 */
export function resolveEffectiveExpectedVersion(
    manager,
    noteId,
    explicitExpectedVersion,
    { fromQueue = false } = {}
) {
    const knownVersion = manager.getContentVersion(noteId);
    if (fromQueue) {
        return explicitExpectedVersion ?? knownVersion;
    }
    if (knownVersion != null && explicitExpectedVersion != null) {
        return Math.max(knownVersion, explicitExpectedVersion);
    }
    return knownVersion ?? explicitExpectedVersion;
}

/**
 * 仅清理单篇笔记积压的冗余 update 队列项，保留待重放的 move/star/delete 操作
 */
export async function clearPendingUpdateMutations(noteId) {
    const pending = await getPendingMutations();
    if (!Array.isArray(pending) || pending.length === 0) return;
    await Promise.all(
        pending
            .filter(t => t.noteId === noteId && t.action === 'update')
            .map(t => dequeueMutation(t.seq))
    );
}

export function recomputeManagerStatus(manager, preferredStatus = null) {
    if (!manager.isOnline) {
        manager.setStatus('offline');
        return;
    }
    if (preferredStatus === 'syncing') {
        manager.setStatus('syncing');
        return;
    }
    if (manager.conflictsMap.size > 0) {
        manager.setStatus('conflict');
        return;
    }
    if (manager.queuedCount > 0) {
        manager.setStatus('pending');
        return;
    }
    manager.setStatus(preferredStatus || 'synced');
}

export async function refreshManagerQueuedCount(manager) {
    const epoch = manager.sessionEpoch;
    try {
        const list = await getPendingMutations();
        if (epoch !== manager.sessionEpoch) return;
        const active = list.filter(
            t => t.status !== 'failed' && t.status !== 'blocked_409' && (t.retryCount || 0) < MAX_TASK_RETRY
        );
        manager.queuedCount = active.length;
        recomputeManagerStatus(manager, manager.status === 'pending' ? 'pending' : null);
    } catch {
        if (epoch !== manager.sessionEpoch) return;
        manager.queuedCount = 0;
    }
}

import { deleteNote, moveNote, updateNoteStarred } from '../../../api/notesApi';
import {
  deleteNoteCache,
  dequeueMutation,
  getPendingMutations,
  incrementMutationRetry,
  resolveNoteId,
} from '../mobileNotesDB';
import { mobileSearchEngine } from '../../search/mobileSearchEngine';
import { getHttpStatus } from '../../uiFeedback';
import { promoteLocalNoteCreate } from './syncNoteExecutor';
import { SyncRuntimeContext } from './syncTypes';

/**
 * 恢复联网后排空与重放突变队列（支持 local_ 按序重映射、单笔记冲突隔离与永久 4xx 自动退队）
 */
export async function flushPendingQueue(ctx: SyncRuntimeContext): Promise<void> {
  const mutations = await getPendingMutations();
  const conflictsMap = ctx.getConflictsMap();

  if (mutations.length === 0) {
    await ctx.refreshQueuedCount();
    ctx.setStatus(conflictsMap.size > 0 ? 'conflict' : 'synced');
    return;
  }

  ctx.setStatus('syncing');

  for (let i = 0; i < mutations.length; i += 1) {
    const task = mutations[i];
    const currentNoteId = await resolveNoteId(task.noteId);
    const { action, payload, baseUpdatedAt, seq } = task;

    try {
      if (action === 'create' || (action === 'update' && currentNoteId.startsWith('local_'))) {
        const promoted = await promoteLocalNoteCreate(
          ctx,
          currentNoteId,
          payload,
          task.clientId || currentNoteId
        );

        if (promoted.success && promoted.realId) {
          const realId = promoted.realId;
          for (let j = i + 1; j < mutations.length; j += 1) {
            if (mutations[j].noteId === task.noteId || mutations[j].noteId === currentNoteId) {
              mutations[j].noteId = realId;
            }
          }
          await dequeueMutation(seq);
        } else {
          const retries = await incrementMutationRetry(seq);
          if (retries >= 3) {
            await dequeueMutation(seq);
            continue;
          }
          break;
        }
      } else if (action === 'delete') {
        if (currentNoteId.startsWith('local_')) {
          await deleteNoteCache(currentNoteId);
          mobileSearchEngine.removeDocument(currentNoteId);
          await dequeueMutation(seq);
          continue;
        }
        await deleteNote(currentNoteId);
        await deleteNoteCache(currentNoteId);
        mobileSearchEngine.removeDocument(currentNoteId);
        await dequeueMutation(seq);
      } else if (action === 'star') {
        if (currentNoteId.startsWith('local_')) {
          const retries = await incrementMutationRetry(seq);
          if (retries >= 3) await dequeueMutation(seq);
          continue;
        }
        await updateNoteStarred(currentNoteId, Boolean(payload.isStarred));
        await dequeueMutation(seq);
      } else if (action === 'move') {
        if (currentNoteId.startsWith('local_')) {
          const retries = await incrementMutationRetry(seq);
          if (retries >= 3) await dequeueMutation(seq);
          continue;
        }
        await moveNote(currentNoteId, {
          targetParentId: payload.targetParentId,
          notebookId: payload.notebookId,
        });
        await dequeueMutation(seq);
      } else {
        if (conflictsMap.has(currentNoteId)) {
          await dequeueMutation(seq);
          continue;
        }

        const res = await ctx.syncNote(
          currentNoteId,
          {
            title: payload.title || '',
            content: payload.content || '',
            baseUpdatedAt,
            expectedVersion:
              task.expectedVersion ?? ctx.getLastKnownVersionMap().get(currentNoteId),
            notebookId: payload.notebookId,
            parentId: payload.parentId,
            isEncrypted: payload.isEncrypted,
            encryptedData: payload.encryptedData,
          },
          { auto: true, fromQueue: true }
        );

        if (res.success && !res.offline) {
          await dequeueMutation(seq);
        } else if (res.conflict) {
          await dequeueMutation(seq);
          continue;
        } else if (!res.offline) {
          const errStatus = getHttpStatus(res.error);
          const retries = await incrementMutationRetry(seq);
          if ((errStatus && errStatus >= 400 && errStatus < 500) || retries >= 3) {
            await dequeueMutation(seq);
            continue;
          }
          break;
        } else {
          await incrementMutationRetry(seq);
          break;
        }
      }
    } catch (taskErr: unknown) {
      const errStatus = getHttpStatus(taskErr);
      if (errStatus === 404) {
        await dequeueMutation(seq);
        continue;
      }
      if (errStatus && errStatus >= 400 && errStatus < 500) {
        if (errStatus === 401) break;
        const retries = await incrementMutationRetry(seq);
        if (errStatus === 400 || errStatus === 403 || errStatus === 422 || retries >= 3) {
          await dequeueMutation(seq);
          continue;
        }
      }
      if (!errStatus) {
        ctx.setIsOnlineFlag(false);
      }
      await incrementMutationRetry(seq);
      break;
    }
  }
}

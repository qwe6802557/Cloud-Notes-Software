import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import { getNoteDetail } from '@/api/notes';
import {
    clearSessionKey,
    decryptNote,
    hasSessionKey,
    subscribeVaultLock
} from '@/utils/cryptoVault';
import {
    computeInMemoryContentDigest,
    decryptNoteInMemory,
    prepareNoteSavePayload
} from '@/utils/noteCryptoHelper';
import { deleteNoteCache, getNoteCache, saveNoteCache } from '@/utils/storage/localNotesDB';
import syncManager from '@/utils/storage/syncManager';

/**
 * 笔记加载（内存 -> IndexedDB -> SWR 保稿）、双端事件同步、加密态锁解、编辑保存与回滚生命周期 Hook
 */
export function useNoteLifecycleSync({
    selectedNote,
    activeView,
    onSave,
    onDirtyChange,
    onSaveStateChange,
    onNoteTitleChange,
    editorContextRef,
    primaryTabsRef,
    updateTabTitle,
    remapTabId,
    removeDeletedTabRef,
    setConflictModalNoteId
}) {
    const [noteTitle, setNoteTitle] = useState('');
    const [content, setContent] = useState('');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [autoSaving, setAutoSaving] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [lastSavedAt, setLastSavedAt] = useState(null);
    const [saveError, setSaveError] = useState('');
    const [isVaultLocked, setIsVaultLocked] = useState(false);
    const [noteIsEncrypted, setNoteIsEncrypted] = useState(false);
    const [sessionUnlocked, setSessionUnlocked] = useState(() => hasSessionKey());
    const [syncSnapshot, setSyncSnapshot] = useState(() => syncManager.getSnapshot());

    const isDirtyRef = useRef(false);
    isDirtyRef.current = isDirty;
    const lastSavedContentRef = useRef('');
    const loadingNoteRef = useRef(false);
    const contentRef = useRef('');
    const handleSaveRef = useRef(null);
    const currentLoadedNoteIdRef = useRef(null);
    const noteContentCacheRef = useRef(new Map());
    const editDispatchSeqRef = useRef(0);
    const prevActiveViewRef = useRef(activeView);

    const activeNoteConflict = useMemo(
        () => (syncSnapshot.conflicts || []).find(c => c.noteId === selectedNote) || null,
        [syncSnapshot.conflicts, selectedNote]
    );

    useEffect(() => {
        onNoteTitleChange?.(noteTitle);
    }, [noteTitle, onNoteTitleChange]);

    useEffect(() => {
        if (onDirtyChange) onDirtyChange(isDirty);
    }, [isDirty, onDirtyChange]);

    useEffect(() => {
        if (onSaveStateChange) onSaveStateChange({ saving, autoSaving });
    }, [autoSaving, onSaveStateChange, saving]);

    useEffect(() => {
        return subscribeVaultLock(unlocked => {
            setSessionUnlocked(unlocked);
            if (!unlocked) {
                for (const [key, cached] of noteContentCacheRef.current.entries()) {
                    if (cached?.isEncrypted) {
                        noteContentCacheRef.current.delete(key);
                    }
                }
                if (noteIsEncrypted) {
                    setIsVaultLocked(true);
                    contentRef.current = '';
                    setContent('');
                    lastSavedContentRef.current = '';
                }
            }
        });
    }, [noteIsEncrypted]);

    useEffect(() => syncManager.subscribe(snapshot => setSyncSnapshot(snapshot)), []);

    // 监听 syncManager 单篇笔记事件：双栏同篇同步、冲突裁决回写与 local_ ID 重映射
    useEffect(() => {
        return syncManager.subscribeNoteEvents(async event => {
            if (event.type === 'remapped' && event.tempId && event.realId) {
                remapTabId(event.tempId, event.realId, event.note?.title);
                const oldCached = noteContentCacheRef.current.get(event.tempId);
                if (oldCached) {
                    noteContentCacheRef.current.delete(event.tempId);
                    noteContentCacheRef.current.set(event.realId, {
                        ...oldCached,
                        contentVersion: event.note?.contentVersion ?? oldCached.contentVersion,
                        isDirty: false
                    });
                }
                if (currentLoadedNoteIdRef.current === event.tempId) {
                    currentLoadedNoteIdRef.current = event.realId;
                }
                return;
            }

            if (!selectedNote || event.noteId !== selectedNote) return;

            if (event.type === 'conflict') {
                setSaveError('存在版本冲突待裁决');
                return;
            }

            if (event.type === 'resolved' || (event.type === 'synced' && event.source !== 'primary')) {
                if (event.type === 'synced' && isDirtyRef.current) return;
                const incoming = event.note || event.draft;
                if (!incoming) return;
                const dec = await decryptNoteInMemory(incoming);
                if (currentLoadedNoteIdRef.current !== selectedNote) return;

                const nextContent = dec.locked ? '' : dec.content;
                const nextTitle = incoming.title ?? noteTitle;
                setIsVaultLocked(Boolean(dec.locked));
                contentRef.current = nextContent;
                setContent(nextContent);
                lastSavedContentRef.current = nextContent;
                if (incoming.title !== undefined) {
                    setNoteTitle(nextTitle);
                    updateTabTitle(selectedNote, nextTitle);
                }
                setIsDirty(false);
                setSaveError('');
                if (event.note?.updatedAt || event.updatedAt) {
                    setLastSavedAt(new Date(event.note?.updatedAt || event.updatedAt));
                }
                noteContentCacheRef.current.set(selectedNote, {
                    content: nextContent,
                    lastSavedContent: nextContent,
                    lastSavedSnapshot: incoming.isEncrypted ? (incoming.encryptedData || '') : nextContent,
                    title: nextTitle,
                    isEncrypted: Boolean(incoming.isEncrypted),
                    contentVersion: event.note?.contentVersion ?? event.contentVersion ?? syncManager.getContentVersion(selectedNote),
                    updatedAt: event.note?.updatedAt || event.updatedAt,
                    isDirty: false
                });
            }
        });
    }, [selectedNote, noteTitle, updateTabTitle, remapTabId]);

    useEffect(() => {
        if (selectedNote && noteTitle && currentLoadedNoteIdRef.current === selectedNote) {
            updateTabTitle(selectedNote, noteTitle);
        }
    }, [selectedNote, noteTitle, updateTabTitle]);

    // 主加载流：内存缓存 / IndexedDB 极速首屏 + 服务端 SWR 安全保稿
    useEffect(() => {
        let mounted = true;

        if (selectedNote) {
            if (currentLoadedNoteIdRef.current === selectedNote) {
                loadingNoteRef.current = false;
                setLoading(false);
                return undefined;
            }
            currentLoadedNoteIdRef.current = selectedNote;
            loadingNoteRef.current = true;
            setSaveError('');

            const memCached = noteContentCacheRef.current.get(selectedNote);
            if (memCached) {
                const memEncrypted = Boolean(memCached.isEncrypted);
                setNoteIsEncrypted(memEncrypted);
                if (memEncrypted && !hasSessionKey()) {
                    setIsVaultLocked(true);
                    if (memCached.title) setNoteTitle(memCached.title);
                    setLoading(false);
                } else {
                    setIsVaultLocked(false);
                    contentRef.current = memCached.content || '';
                    setContent(memCached.content || '');
                    lastSavedContentRef.current = memCached.lastSavedContent !== undefined
                        ? memCached.lastSavedContent
                        : (memCached.content || '');
                    setNoteTitle(memCached.title || '');
                    setIsDirty(Boolean(memCached.isDirty));
                    if (memCached.contentVersion !== undefined && memCached.contentVersion !== null) {
                        syncManager.setLastKnownRemoteUpdatedAt(
                            selectedNote,
                            memCached.updatedAt,
                            memCached.lastSavedSnapshot,
                            memCached.contentVersion,
                            memCached.title,
                            memCached.isDirty ? null : computeInMemoryContentDigest(lastSavedContentRef.current)
                        );
                    }
                    setLoading(false);
                }
            } else {
                const existingTab = primaryTabsRef.current?.find(t => t.id === selectedNote);
                if (existingTab?.title) {
                    setNoteTitle(existingTab.title);
                }
                setLoading(true);

                getNoteCache(selectedNote).then(async idbCached => {
                    if (!idbCached || !mounted || currentLoadedNoteIdRef.current !== selectedNote) return;

                    if (idbCached.isEncrypted) {
                        setNoteIsEncrypted(true);
                        if (!hasSessionKey()) {
                            setIsVaultLocked(true);
                            if (idbCached.title) setNoteTitle(idbCached.title);
                            setLoading(false);
                            return;
                        }
                        setIsVaultLocked(false);
                    }

                    const dec = await decryptNoteInMemory(idbCached);
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) return;

                    const restoredContent = dec.content || '';
                    contentRef.current = restoredContent;
                    setContent(restoredContent);
                    lastSavedContentRef.current = idbCached.isDirty
                        ? (idbCached.lastSavedContent || '')
                        : restoredContent;
                    if (idbCached.title) setNoteTitle(idbCached.title);
                    if (idbCached.contentVersion !== undefined && idbCached.contentVersion !== null) {
                        syncManager.setLastKnownRemoteUpdatedAt(
                            selectedNote,
                            idbCached.remoteUpdatedAt || idbCached.updatedAt,
                            idbCached.isEncrypted ? (idbCached.encryptedData || '') : restoredContent,
                            idbCached.contentVersion,
                            idbCached.title,
                            idbCached.isDirty ? null : computeInMemoryContentDigest(restoredContent)
                        );
                    }
                    setLoading(false);
                    if (idbCached.isDirty) {
                        setIsDirty(true);
                    }
                }).catch(() => {});
            }

            getNoteDetail(selectedNote, { skipErrorToast: true })
                .then(async result => {
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) return;

                    const isEnc = Boolean(result?.note?.isEncrypted);
                    setNoteIsEncrypted(isEnc);

                    if (isEnc) {
                        if (!hasSessionKey()) {
                            setIsVaultLocked(true);
                            setLoading(false);
                            if (result?.note?.title) setNoteTitle(result.note.title);
                            return;
                        }
                        setIsVaultLocked(false);
                    } else {
                        setIsVaultLocked(false);
                    }

                    if (isDirtyRef.current || syncManager.getConflict(selectedNote)) {
                        return;
                    }

                    const dec = await decryptNoteInMemory(result?.note);
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) return;

                    const noteContent = dec.decryptError ? (result?.note?.content || '') : dec.content;
                    const loadedTitle = result?.note?.title || '';
                    const remoteSnapshot = isEnc ? (result?.note?.encryptedData || '') : noteContent;

                    contentRef.current = noteContent;
                    setContent(noteContent);
                    lastSavedContentRef.current = noteContent;
                    setNoteTitle(loadedTitle);
                    if (loadedTitle) {
                        updateTabTitle(selectedNote, loadedTitle);
                    }
                    setLastSavedAt(result?.note?.updatedAt ? new Date(result.note.updatedAt) : null);
                    if (result?.note?.updatedAt || result?.note?.contentVersion != null) {
                        syncManager.setLastKnownRemoteUpdatedAt(
                            selectedNote,
                            result.note.updatedAt,
                            remoteSnapshot,
                            result.note.contentVersion,
                            loadedTitle,
                            computeInMemoryContentDigest(noteContent)
                        );
                    }
                    setIsDirty(false);

                    noteContentCacheRef.current.set(selectedNote, {
                        content: noteContent,
                        lastSavedContent: noteContent,
                        lastSavedSnapshot: remoteSnapshot,
                        title: loadedTitle,
                        isEncrypted: isEnc,
                        contentVersion: result?.note?.contentVersion,
                        updatedAt: result?.note?.updatedAt,
                        isDirty: false
                    });

                    saveNoteCache({
                        id: selectedNote,
                        title: loadedTitle,
                        content: isEnc ? '' : noteContent,
                        isEncrypted: isEnc,
                        encryptedData: isEnc ? (result?.note?.encryptedData || null) : null,
                        contentVersion: result?.note?.contentVersion,
                        remoteUpdatedAt: result?.note?.updatedAt,
                        updatedAt: result?.note?.updatedAt,
                        lastSavedContent: isEnc ? '' : noteContent,
                        lastSyncedAt: new Date().toISOString(),
                        isDirty: false
                    });
                })
                .catch(err => {
                    if (!mounted || currentLoadedNoteIdRef.current !== selectedNote) return;
                    if (err?.status === 404) {
                        noteContentCacheRef.current.delete(selectedNote);
                        deleteNoteCache(selectedNote).catch(() => {});
                        currentLoadedNoteIdRef.current = null;
                        setNoteTitle('');
                        contentRef.current = '';
                        setContent('');
                        lastSavedContentRef.current = '';
                        setIsDirty(false);
                        setNoteIsEncrypted(false);
                        setIsVaultLocked(false);
                        setSaveError('');
                        setLastSavedAt(null);
                        removeDeletedTabRef.current?.(selectedNote);
                        message.warning('笔记不存在或已失效，已自动关闭标签');
                        return;
                    }
                    message.error(err?.message || '笔记加载失败');
                })
                .finally(() => {
                    loadingNoteRef.current = false;
                    setLoading(false);
                });
        } else {
            currentLoadedNoteIdRef.current = null;
            setNoteTitle('');
            loadingNoteRef.current = false;
            contentRef.current = '';
            setContent('');
            lastSavedContentRef.current = '';
            setIsDirty(false);
            setSaveError('');
            setLastSavedAt(null);
        }

        return () => {
            mounted = false;
            if (currentLoadedNoteIdRef.current === selectedNote && loadingNoteRef.current) {
                currentLoadedNoteIdRef.current = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedNote]);

    // 从随心记或知识图谱切回笔记工作台时静默拉取最新远端版本
    useEffect(() => {
        if (prevActiveViewRef.current !== 'notes' && activeView === 'notes' && selectedNote) {
            if (!isDirty && !syncManager.getConflict(selectedNote)) {
                getNoteDetail(selectedNote, { skipErrorToast: true }).then(async result => {
                    const note = result?.note;
                    if (!note || currentLoadedNoteIdRef.current !== selectedNote || isDirtyRef.current) return;
                    if (note.isEncrypted && !hasSessionKey()) {
                        setIsVaultLocked(true);
                        return;
                    }
                    const dec = await decryptNoteInMemory(note);
                    const newContent = dec.content || '';
                    const newTitle = note.title || '';
                    if (newContent !== contentRef.current || newTitle !== noteTitle) {
                        contentRef.current = newContent;
                        setContent(newContent);
                        lastSavedContentRef.current = newContent;
                        setNoteTitle(newTitle);
                        if (newTitle) {
                            updateTabTitle(selectedNote, newTitle);
                        }
                        setLastSavedAt(note.updatedAt ? new Date(note.updatedAt) : null);
                        const snapshot = note.isEncrypted ? (note.encryptedData || '') : newContent;
                        if (note.updatedAt || note.contentVersion != null) {
                            syncManager.setLastKnownRemoteUpdatedAt(
                                selectedNote,
                                note.updatedAt,
                                snapshot,
                                note.contentVersion,
                                newTitle,
                                computeInMemoryContentDigest(newContent)
                            );
                        }
                    }
                }).catch(() => {});
            }
        }
        prevActiveViewRef.current = activeView;
    }, [activeView, isDirty, selectedNote, noteTitle, updateTabTitle]);

    useEffect(() => {
        const handleBeforeUnload = event => {
            if (!isDirty) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isDirty]);

    const syncContentState = useCallback(nextContent => {
        contentRef.current = nextContent;
        setContent(nextContent);
        setSaveError('');
        if (!loadingNoteRef.current) {
            setIsDirty(nextContent !== lastSavedContentRef.current);
        }
    }, []);

    const syncContentFromEditor = useCallback(editorInstance => {
        if (!editorInstance?.getValue) return;
        syncContentState(editorInstance.getValue());
    }, [syncContentState]);

    const replacePlaceholderToken = useCallback((placeholder, replacement = '') => {
        const editorInstance = editorContextRef.current?.editor;
        if (editorInstance?.getValue && editorInstance?.replaceRange && editorInstance?.posFromIndex) {
            const editorValue = editorInstance.getValue();
            const startIndex = editorValue.indexOf(placeholder);
            if (startIndex !== -1) {
                const from = editorInstance.posFromIndex(startIndex);
                const to = editorInstance.posFromIndex(startIndex + placeholder.length);
                editorInstance.replaceRange(replacement, from, to);
                syncContentFromEditor(editorInstance);
                editorInstance.focus();
                return;
            }
        }
        syncContentState(contentRef.current.replace(placeholder, replacement));
    }, [editorContextRef, syncContentFromEditor, syncContentState]);

    const insertTextAtCursor = useCallback(text => {
        const editorInstance = editorContextRef.current?.editor;
        if (editorInstance?.replaceSelection) {
            editorInstance.replaceSelection(text);
            syncContentFromEditor(editorInstance);
            editorInstance.focus();
            return;
        }
        if (editorInstance?.getCursor && editorInstance?.replaceRange) {
            editorInstance.replaceRange(text, editorInstance.getCursor());
            syncContentFromEditor(editorInstance);
            editorInstance.focus();
            return;
        }
        const separator = contentRef.current && !contentRef.current.endsWith('\n') ? '\n\n' : '';
        syncContentState(`${contentRef.current}${separator}${text}`);
    }, [editorContextRef, syncContentFromEditor, syncContentState]);

    const handleChange = useCallback(value => {
        contentRef.current = value;
        setContent(value);
        setSaveError('');

        if (!loadingNoteRef.current) {
            const dirty = value !== lastSavedContentRef.current;
            setIsDirty(dirty);

            if (selectedNote) {
                const cached = noteContentCacheRef.current.get(selectedNote) || {};
                noteContentCacheRef.current.set(selectedNote, {
                    ...cached,
                    content: value,
                    isEncrypted: noteIsEncrypted,
                    contentVersion: cached.contentVersion ?? syncManager.getContentVersion(selectedNote),
                    isDirty: dirty
                });
            }

            if (selectedNote && dirty) {
                if (noteIsEncrypted && !hasSessionKey()) {
                    setIsVaultLocked(true);
                    message.warning('私密保险箱当前处于锁定状态，无法加密保存更改');
                    return;
                }

                const changeSeq = ++editDispatchSeqRef.current;
                const activeNoteId = selectedNote;
                const activeEncrypted = noteIsEncrypted;
                const activeTitle = noteTitle;
                const activeBaseUpdatedAt = lastSavedAt;
                const expectedVer = syncManager.getContentVersion(activeNoteId);

                prepareNoteSavePayload({
                    title: activeTitle,
                    content: value,
                    isEncrypted: activeEncrypted,
                    baseUpdatedAt: activeBaseUpdatedAt,
                    expectedVersion: expectedVer,
                    source: 'primary'
                }).then(prep => {
                    if (!prep.ok) return;
                    if (changeSeq !== editDispatchSeqRef.current || currentLoadedNoteIdRef.current !== activeNoteId) {
                        return;
                    }

                    syncManager.notifyLocalDirty(activeNoteId, prep.payload);
                    syncManager.scheduleAutoSync(activeNoteId, {
                        ...prep.payload,
                        onSyncStart: () => {
                            if (currentLoadedNoteIdRef.current === activeNoteId) {
                                setAutoSaving(true);
                            }
                        },
                        onSyncFinally: () => {
                            if (currentLoadedNoteIdRef.current === activeNoteId) {
                                setAutoSaving(false);
                            }
                        },
                        onSyncSuccess: syncRes => {
                            if (currentLoadedNoteIdRef.current !== activeNoteId) return;
                            if (syncRes?.updatedAt) {
                                setLastSavedAt(new Date(syncRes.updatedAt));
                            }
                            if (contentRef.current === value) {
                                lastSavedContentRef.current = value;
                                setIsDirty(false);
                                const prevMem = noteContentCacheRef.current.get(activeNoteId) || {};
                                noteContentCacheRef.current.set(activeNoteId, {
                                    ...prevMem,
                                    content: value,
                                    lastSavedContent: value,
                                    lastSavedSnapshot: activeEncrypted ? prep.payload.encryptedData : value,
                                    contentVersion: syncRes?.contentVersion ?? prevMem.contentVersion,
                                    updatedAt: syncRes?.updatedAt || prevMem.updatedAt,
                                    isDirty: false
                                });
                            }
                        }
                    }, 1500);
                }).catch(err => {
                    console.error('[Editor] Encrypt draft failed:', err);
                });
            }
        } else if (selectedNote) {
            const cached = noteContentCacheRef.current.get(selectedNote) || {};
            noteContentCacheRef.current.set(selectedNote, {
                ...cached,
                content: value
            });
        }
    }, [lastSavedAt, noteIsEncrypted, noteTitle, selectedNote]);

    const handleSave = useCallback(async (options = {}) => {
        if (!selectedNote) {
            if (!options.silent) message.warning('请先选择一个笔记');
            return;
        }

        const liveContent = contentRef.current ?? content;
        if (!isDirty && liveContent === lastSavedContentRef.current && !syncManager.getConflict(selectedNote)) {
            return;
        }

        if (noteIsEncrypted && !hasSessionKey()) {
            setIsVaultLocked(true);
            if (!options.silent) message.warning('私密保险箱未解锁，无法保存加密笔记');
            return;
        }

        if (options.auto ? (saving || autoSaving) : saving) {
            return;
        }

        if (!options.auto) {
            editDispatchSeqRef.current += 1;
        }

        if (options.auto) {
            setAutoSaving(true);
        } else {
            setSaving(true);
        }

        try {
            const prep = await prepareNoteSavePayload({
                title: noteTitle,
                content: liveContent,
                isEncrypted: noteIsEncrypted,
                baseUpdatedAt: lastSavedAt,
                expectedVersion: syncManager.getContentVersion(selectedNote),
                source: 'primary'
            });

            if (!prep.ok) {
                setSaveError('安全箱未解锁');
                return;
            }

            const syncRes = await syncManager.syncNote(selectedNote, {
                ...prep.payload,
                saveType: options.auto ? 'auto' : 'manual'
            }, options);

            if (syncRes?.conflict) {
                setIsDirty(true);
                setSaveError('存在版本冲突待裁决');
                if (!options.auto) setConflictModalNoteId(selectedNote);
                return;
            }

            if (syncRes?.permanentError) {
                setSaveError('保存被拒绝');
                if (!options.silent) message.error('保存失败：服务端拒绝本次修改');
                return;
            }

            const targetId = syncRes?.realId || selectedNote;
            if (syncRes?.remapped && syncRes?.realId) {
                remapTabId(selectedNote, syncRes.realId, noteTitle);
            }

            if (syncRes?.localOnly) {
                // 离线手动保存已安全入队落盘，同步消除脏标防止用户误以为本地未保存
                lastSavedContentRef.current = liveContent;
                const hasNewerEdits = contentRef.current !== liveContent;
                setIsDirty(hasNewerEdits);
                setSaveError('');
                noteContentCacheRef.current.set(targetId, {
                    ...(noteContentCacheRef.current.get(targetId) || {}),
                    content: contentRef.current ?? liveContent,
                    lastSavedContent: liveContent,
                    lastSavedSnapshot: noteIsEncrypted ? prep.payload.encryptedData : liveContent,
                    title: noteTitle,
                    isEncrypted: noteIsEncrypted,
                    updatedAt: new Date().toISOString(),
                    isDirty: hasNewerEdits
                });
                if (!options.silent) {
                    message.info('当前离线，修改已安全存入本地待同步');
                }
                return;
            }

            if (onSave) {
                await onSave(targetId, liveContent, {
                    title: noteTitle,
                    saveType: options.auto ? 'auto' : 'manual',
                    coalesced: Boolean(syncRes?.coalesced),
                    note: syncRes?.note
                });
            }

            lastSavedContentRef.current = liveContent;
            setLastSavedAt(syncRes?.updatedAt ? new Date(syncRes.updatedAt) : new Date());
            const hasNewerEdits = contentRef.current !== liveContent;
            setIsDirty(hasNewerEdits);
            setSaveError('');

            noteContentCacheRef.current.set(targetId, {
                content: contentRef.current ?? liveContent,
                lastSavedContent: liveContent,
                lastSavedSnapshot: noteIsEncrypted ? prep.payload.encryptedData : liveContent,
                title: noteTitle,
                isEncrypted: noteIsEncrypted,
                contentVersion: syncRes?.contentVersion ?? syncManager.getContentVersion(targetId),
                updatedAt: syncRes?.updatedAt || new Date().toISOString(),
                isDirty: hasNewerEdits
            });

            if (!options.silent) {
                message.success('保存成功');
            }
        } catch (error) {
            setSaveError('保存失败');
            if (!options.silent) {
                message.error('保存失败，内容已安全落盘至本地');
            }
            throw error;
        } finally {
            if (options.auto) {
                setAutoSaving(false);
            } else {
                setSaving(false);
            }
        }
    }, [
        autoSaving,
        content,
        isDirty,
        lastSavedAt,
        noteIsEncrypted,
        noteTitle,
        onSave,
        remapTabId,
        saving,
        selectedNote,
        setConflictModalNoteId
    ]);
    handleSaveRef.current = handleSave;

    const handleRollbackSuccess = useCallback(async rolledBackNote => {
        if (!rolledBackNote) return;
        const targetId = rolledBackNote._id || rolledBackNote.id || selectedNote;
        const dec = await decryptNoteInMemory(rolledBackNote);
        const newContent = dec.locked ? '' : (dec.content ?? rolledBackNote.content ?? '');
        const newTitle = rolledBackNote.title || '';
        const isEnc = Boolean(rolledBackNote.isEncrypted);
        const snapshot = isEnc ? (rolledBackNote.encryptedData || '') : newContent;
        const updatedAt = rolledBackNote.updatedAt || new Date().toISOString();

        setNoteTitle(newTitle);
        setContent(newContent);
        contentRef.current = newContent;
        lastSavedContentRef.current = newContent;
        setIsDirty(false);
        setSaveError('');
        setLastSavedAt(new Date(updatedAt));

        if (targetId) {
            if (newTitle) {
                updateTabTitle(targetId, newTitle);
            }
            syncManager.setLastKnownRemoteUpdatedAt(
                targetId,
                updatedAt,
                snapshot,
                rolledBackNote.contentVersion,
                newTitle,
                computeInMemoryContentDigest(newContent),
                rolledBackNote
            );
            noteContentCacheRef.current.set(targetId, {
                content: newContent,
                lastSavedContent: newContent,
                lastSavedSnapshot: snapshot,
                title: newTitle,
                isEncrypted: isEnc,
                contentVersion: rolledBackNote.contentVersion,
                updatedAt,
                isDirty: false
            });
            saveNoteCache({
                id: targetId,
                title: newTitle,
                content: isEnc ? '' : newContent,
                isEncrypted: isEnc,
                encryptedData: isEnc ? (rolledBackNote.encryptedData || null) : null,
                contentVersion: rolledBackNote.contentVersion,
                remoteUpdatedAt: updatedAt,
                updatedAt,
                lastSavedContent: isEnc ? '' : newContent,
                lastSyncedAt: new Date().toISOString(),
                isDirty: false
            });
        }

        const editorInstance = editorContextRef.current?.editor;
        if (editorInstance?.setValue) {
            editorInstance.setValue(newContent);
        }
    }, [editorContextRef, selectedNote, updateTabTitle]);

    const handleLockVault = useCallback(() => {
        clearSessionKey();
        setIsVaultLocked(true);
        message.info('安全箱已锁定，私密笔记已脱敏');
    }, []);

    const handleUnlockVaultSuccess = useCallback(async derivedKey => {
        setIsVaultLocked(false);
        setSessionUnlocked(true);
        try {
            const res = await getNoteDetail(selectedNote);
            if (res?.note?.encryptedData) {
                const dec = await decryptNote(res.note.encryptedData, derivedKey);
                contentRef.current = dec;
                setContent(dec);
                lastSavedContentRef.current = dec;
                syncManager.setLastKnownRemoteUpdatedAt(
                    selectedNote,
                    res.note.updatedAt,
                    res.note.encryptedData,
                    res.note.contentVersion,
                    res.note.title,
                    computeInMemoryContentDigest(dec)
                );
            }
        } catch {}
    }, [selectedNote]);

    return {
        noteTitle,
        content,
        loading,
        saving,
        autoSaving,
        isDirty,
        setIsDirty,
        lastSavedAt,
        saveError,
        isVaultLocked,
        sessionUnlocked,
        activeNoteConflict,
        contentRef,
        handleSaveRef,
        noteContentCacheRef,
        syncContentState,
        syncContentFromEditor,
        replacePlaceholderToken,
        insertTextAtCursor,
        handleChange,
        handleSave,
        handleRollbackSuccess,
        handleLockVault,
        handleUnlockVaultSuccess
    };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
    getDeletedNotes,
    getNotebookNotes,
    getNotebooks,
    getRecentNotes,
    getStarredNotes
} from '@/api/notes';
import {
    findParentKeys,
    formatTreeData,
    getExpandedFoldersStorageKey,
    getInitialExpandedKeys,
    updateNodeTitleInTree,
    updateTreeChildren
} from '../utils/treeUtils';

/**
 * NavTree 数据层 Hook：托管笔记本列表、目录树加载/懒加载、平铺系统视图、搜索与按本隔离的展开态持久化
 */
export function useNavTreeData({
    selectedNotebook,
    setSelectedNotebook,
    selectedNote,
    savedNote,
    syncVersion
}) {
    const [notebooks, setNotebooks] = useState([]);
    const [viewType, setViewType] = useState('all');
    const [treeData, setTreeData] = useState([]);
    const [flatListNotes, setFlatListNotes] = useState([]);
    const [expandedKeys, setExpandedKeys] = useState(() => getInitialExpandedKeys(selectedNotebook));
    const [autoExpandParent, setAutoExpandParent] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [searchLoading, setSearchLoading] = useState(false);
    const [loading, setLoading] = useState(false);

    const treeScrollContainerRef = useRef(null);
    const selectedNotebookRef = useRef(selectedNotebook);
    selectedNotebookRef.current = selectedNotebook;
    const treeDataRef = useRef(treeData);
    treeDataRef.current = treeData;
    // 记录当前 expandedKeys 归属的笔记本 ID，杜绝切本瞬间将旧本展开态覆写进新本 localStorage
    const expandedOwnerNotebookRef = useRef(selectedNotebook);
    const prevViewTypeRef = useRef(viewType);
    const prevNotebookRef = useRef(selectedNotebook);

    const cardStateMapRef = useRef({
        all: { expandedKeys: getInitialExpandedKeys(selectedNotebook), scrollTop: 0, treeData: null },
        recent: { scrollTop: 0, list: null },
        starred: { scrollTop: 0, list: null },
        trash: { scrollTop: 0, list: null }
    });

    // 私密笔记本置底排序
    const sortedNotebooks = useMemo(() => {
        return [...notebooks].sort((a, b) => {
            if (Boolean(a.isEncrypted) === Boolean(b.isEncrypted)) return 0;
            return a.isEncrypted ? 1 : -1;
        });
    }, [notebooks]);

    // 切换笔记本时立刻恢复目标本自身的持久化展开态，隔离不同笔记本
    useEffect(() => {
        if (expandedOwnerNotebookRef.current !== selectedNotebook) {
            expandedOwnerNotebookRef.current = selectedNotebook;
            const nextKeys = getInitialExpandedKeys(selectedNotebook);
            setExpandedKeys(nextKeys);
            if (cardStateMapRef.current.all) {
                cardStateMapRef.current.all.expandedKeys = nextKeys;
            }
        }
    }, [selectedNotebook]);

    // 仅在 expandedKeys 确认归属当前笔记本时才落盘持久化
    useEffect(() => {
        if (
            selectedNotebook &&
            expandedOwnerNotebookRef.current === selectedNotebook &&
            viewType === 'all' &&
            Array.isArray(expandedKeys)
        ) {
            try {
                localStorage.setItem(getExpandedFoldersStorageKey(selectedNotebook), JSON.stringify(expandedKeys));
            } catch {}
            if (cardStateMapRef.current.all) {
                cardStateMapRef.current.all.expandedKeys = expandedKeys;
            }
        }
    }, [expandedKeys, selectedNotebook, viewType]);

    const loadNotebooks = useCallback(async () => {
        try {
            const result = await getNotebooks();
            const list = result?.notebooks || [];
            setNotebooks(list);
            const currentId = selectedNotebookRef.current;
            const existsInList = Boolean(currentId && list.some(nb => (nb.id || nb._id) === currentId));
            if (!existsInList) {
                const nextId = list.length > 0 ? (list[0].id || list[0]._id) : null;
                await setSelectedNotebook(nextId);
                if (!nextId) {
                    setTreeData([]);
                }
            }
        } catch {
            message.error('笔记本加载失败');
        }
    }, [setSelectedNotebook]);

    const onLoadData = useCallback(async node => {
        const { key, children } = node;
        if (children !== undefined) return;
        try {
            const result = await getNotebookNotes(selectedNotebook, { parentId: key });
            const formattedChildren = formatTreeData(result?.notes || []);
            setTreeData(origin => updateTreeChildren(origin, key, formattedChildren));
        } catch {
            message.error('加载子目录失败');
        }
    }, [selectedNotebook]);

    const loadNotebookTree = useCallback(async (notebookId, isSilent = false) => {
        if (!notebookId) return;
        if (!isSilent) setLoading(true);
        try {
            const result = await getNotebookNotes(notebookId, { all: 'true' });
            if (selectedNotebookRef.current !== notebookId) return;
            const formatted = formatTreeData(result?.tree || result?.notes || []);
            setTreeData(formatted);
            if (cardStateMapRef.current.all) {
                cardStateMapRef.current.all.treeData = formatted;
            }
            setExpandedKeys(prev => (prev && prev.length > 0 ? prev : getInitialExpandedKeys(notebookId)));
        } catch {
            if (!isSilent) message.error('加载目录树失败');
        } finally {
            if (!isSilent) setLoading(false);
        }
    }, []);

    const refreshNotebookTree = useCallback(async (notebookId, targetParentToExpand = null) => {
        if (!notebookId) return;
        try {
            const result = await getNotebookNotes(notebookId, { all: 'true' });
            const formatted = formatTreeData(result?.tree || result?.notes || []);
            setTreeData(formatted);
            if (cardStateMapRef.current.all) {
                cardStateMapRef.current.all.treeData = formatted;
            }
            if (targetParentToExpand) {
                setExpandedKeys(prev => Array.from(new Set([...prev, targetParentToExpand])));
            }
        } catch {
            message.error('刷新目录树失败');
        }
    }, []);

    const loadSystemListView = useCallback(async (type, isSilent = false) => {
        if (!isSilent) setLoading(true);
        try {
            let result;
            if (type === 'recent') result = await getRecentNotes({ limit: 50 });
            else if (type === 'starred') result = await getStarredNotes({ limit: 50 });
            else if (type === 'trash') result = await getDeletedNotes({ limit: 50 });
            const list = result?.notes || [];
            setFlatListNotes(list);
            if (cardStateMapRef.current[type]) {
                cardStateMapRef.current[type].list = list;
            }
        } catch {
            if (!isSilent) message.error('加载列表失败');
        } finally {
            if (!isSilent) setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadNotebooks();
    }, [loadNotebooks, syncVersion]);

    // 视图与笔记本切换加载（通过 treeDataRef 读取长度，消除 treeData.length 引起的双倍重复请求）
    useEffect(() => {
        const isSwitchingBackToAll = prevViewTypeRef.current !== 'all' && viewType === 'all';
        const isSameNotebook = prevNotebookRef.current === selectedNotebook;

        if (viewType === 'all' && selectedNotebook) {
            if (isSwitchingBackToAll && isSameNotebook && treeDataRef.current.length > 0) {
                loadNotebookTree(selectedNotebook, true);
                if (cardStateMapRef.current.all?.scrollTop !== undefined && treeScrollContainerRef.current) {
                    requestAnimationFrame(() => {
                        if (treeScrollContainerRef.current) {
                            treeScrollContainerRef.current.scrollTop = cardStateMapRef.current.all.scrollTop;
                        }
                    });
                }
            } else {
                loadNotebookTree(selectedNotebook, false);
            }
        } else if (viewType !== 'all' && viewType !== 'stash' && viewType !== 'graph') {
            const hasCachedList = Array.isArray(cardStateMapRef.current[viewType]?.list);
            loadSystemListView(viewType, hasCachedList);
            if (hasCachedList && cardStateMapRef.current[viewType]?.scrollTop !== undefined && treeScrollContainerRef.current) {
                requestAnimationFrame(() => {
                    if (treeScrollContainerRef.current) {
                        treeScrollContainerRef.current.scrollTop = cardStateMapRef.current[viewType].scrollTop;
                    }
                });
            }
        }

        prevViewTypeRef.current = viewType;
        prevNotebookRef.current = selectedNotebook;
    }, [viewType, selectedNotebook, loadNotebookTree, loadSystemListView, syncVersion]);

    // 笔记本内服务端关键词搜索防抖
    useEffect(() => {
        if (!selectedNotebook || viewType !== 'all') return undefined;
        const term = searchTerm.trim();
        if (!term) {
            setSearchResults([]);
            setSearchLoading(false);
            return undefined;
        }

        const timer = setTimeout(async () => {
            setSearchLoading(true);
            try {
                const res = await getNotebookNotes(selectedNotebook, { keyword: term });
                setSearchResults(formatTreeData(res?.notes || []));
            } catch {
                message.error('搜索失败');
            } finally {
                setSearchLoading(false);
            }
        }, 300);

        return () => clearTimeout(timer);
    }, [searchTerm, selectedNotebook, viewType]);

    // 外部保存笔记后同步更新树节点标题
    useEffect(() => {
        if (!savedNote) return;
        const noteId = (savedNote.id || savedNote._id)?.toString();
        if (!noteId) return;
        setTreeData(prev => updateNodeTitleInTree(prev, noteId, savedNote.title));
    }, [savedNote]);

    // 选中笔记变化时自动展开其父目录并平滑滚动到可见区域
    useEffect(() => {
        if (!selectedNote || !treeData || treeData.length === 0) return undefined;

        const parentKeys = findParentKeys(treeData, selectedNote);
        if (parentKeys && parentKeys.length > 0) {
            setExpandedKeys(prev => Array.from(new Set([...prev, ...parentKeys])));
        }

        const timer = setTimeout(() => {
            const container = treeScrollContainerRef.current || document;
            const selectedEl = container.querySelector('.tree-node-row.is-selected') ||
                container.querySelector('.flat-item-row.is-selected');
            if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
                selectedEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        }, 120);

        return () => clearTimeout(timer);
    }, [selectedNote, treeData]);

    const displayedTreeData = useMemo(
        () => (searchTerm.trim() ? searchResults : treeData),
        [searchTerm, searchResults, treeData]
    );

    return {
        notebooks,
        sortedNotebooks,
        viewType,
        setViewType,
        treeData,
        setTreeData,
        displayedTreeData,
        flatListNotes,
        expandedKeys,
        setExpandedKeys,
        autoExpandParent,
        setAutoExpandParent,
        searchTerm,
        setSearchTerm,
        searchLoading,
        loading,
        treeScrollContainerRef,
        cardStateMapRef,
        loadNotebooks,
        onLoadData,
        loadNotebookTree,
        refreshNotebookTree,
        loadSystemListView
    };
}

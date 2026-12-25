/**
 * treeUtils.js - NavTree 目录树不可变纯操作、拖拽重排计算与目标位置树构造工具
 */

import { getScopedStorageKey } from '@/utils/auth';

export const getExpandedFoldersStorageKey = notebookId =>
    getScopedStorageKey(`cloud_notes_expanded_folders_${notebookId}`);

export const getInitialExpandedKeys = notebookId => {
    if (!notebookId) return [];
    try {
        const raw = localStorage.getItem(getExpandedFoldersStorageKey(notebookId));
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

export const formatTreeData = nodes => {
    return (nodes || []).map(item => {
        const isFolder = item.type === 'folder';
        const nodeKey = item._id ? item._id.toString() : item.id;
        const hasChildren = Array.isArray(item.children) && item.children.length > 0;

        return {
            title: item.title,
            key: nodeKey,
            isFolder,
            isLeaf: !isFolder,
            isStarred: Boolean(item.isStarred),
            isEncrypted: Boolean(item.isEncrypted),
            parentId: item.parentId ? item.parentId.toString() : null,
            notebookId: item.notebookId,
            order: item.order ?? 0,
            rawItem: item,
            children: hasChildren
                ? formatTreeData(item.children)
                : (isFolder ? (item.children === undefined ? undefined : []) : undefined)
        };
    });
};

export const updateTreeChildren = (list, key, children) => {
    return list.map(node => {
        if (node.key === key) {
            return { ...node, children };
        }
        if (node.children && Array.isArray(node.children)) {
            return { ...node, children: updateTreeChildren(node.children, key, children) };
        }
        return node;
    });
};

export const updateNodeTitleInTree = (list, key, newTitle) => {
    return list.map(node => {
        if (node.key === key) {
            return { ...node, title: newTitle };
        }
        if (node.children && Array.isArray(node.children)) {
            return { ...node, children: updateNodeTitleInTree(node.children, key, newTitle) };
        }
        return node;
    });
};

export const updateNodeStarredInTree = (list, key, isStarred) => {
    return list.map(node => {
        if (node.key === key) {
            return { ...node, isStarred };
        }
        if (node.children && Array.isArray(node.children)) {
            return { ...node, children: updateNodeStarredInTree(node.children, key, isStarred) };
        }
        return node;
    });
};

export const removeNodeFromTree = (list, key) => {
    return list
        .filter(node => node.key !== key)
        .map(node => {
            if (node.children && Array.isArray(node.children)) {
                return { ...node, children: removeNodeFromTree(node.children, key) };
            }
            return node;
        });
};

export const insertNodeToTree = (list, parentId, newNode) => {
    if (!parentId || parentId === 'root') {
        return [newNode, ...list];
    }
    return list.map(node => {
        if (node.key === parentId) {
            const currentChildren = Array.isArray(node.children) ? node.children : [];
            return { ...node, children: [newNode, ...currentChildren] };
        }
        if (node.children && Array.isArray(node.children)) {
            return { ...node, children: insertNodeToTree(node.children, parentId, newNode) };
        }
        return node;
    });
};

export const isDescendantNode = (list, dragKey, targetKey) => {
    if (!list || !Array.isArray(list)) return false;
    if (dragKey === targetKey) return true;

    const findNode = (nodes, key) => {
        for (const n of nodes) {
            if (n.key === key) return n;
            if (n.children && Array.isArray(n.children)) {
                const found = findNode(n.children, key);
                if (found) return found;
            }
        }
        return null;
    };

    const dragNode = findNode(list, dragKey);
    if (!dragNode || !dragNode.children) return false;

    const containsKey = (children, key) => {
        if (!Array.isArray(children)) return false;
        for (const child of children) {
            if (child.key === key) return true;
            if (child.children && containsKey(child.children, key)) return true;
        }
        return false;
    };

    return containsKey(dragNode.children, targetKey);
};

export const cloneTreeData = data => {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
        ...item,
        children: item.children && Array.isArray(item.children)
            ? cloneTreeData(item.children)
            : (item.isFolder ? (item.children === undefined ? undefined : []) : undefined)
    }));
};

/**
 * 从可变克隆树中查找并抽离目标节点（统一复用至拖拽重排与移至根目录）
 */
export const extractNodeFromTree = (nodes, targetKey) => {
    for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].key === targetKey) {
            const extracted = { ...nodes[i] };
            nodes.splice(i, 1);
            return extracted;
        }
        if (Array.isArray(nodes[i].children)) {
            const found = extractNodeFromTree(nodes[i].children, targetKey);
            if (found) return found;
        }
    }
    return null;
};

const insertAsFirstChild = (nodes, parentKey, childObj) => {
    for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].key === parentKey) {
            nodes[i].children = nodes[i].children || [];
            nodes[i].children.unshift(childObj);
            return true;
        }
        if (Array.isArray(nodes[i].children) && insertAsFirstChild(nodes[i].children, parentKey, childObj)) {
            return true;
        }
    }
    return false;
};

const findNodeListAndIndex = (nodes, targetKey) => {
    for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].key === targetKey) {
            return { list: nodes, index: i };
        }
        if (Array.isArray(nodes[i].children)) {
            const found = findNodeListAndIndex(nodes[i].children, targetKey);
            if (found) return found;
        }
    }
    return null;
};

export const getSiblingIds = (nodes, parentId) => {
    if (!parentId) {
        return nodes.map(n => n.key);
    }
    for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].key === parentId) {
            return (nodes[i].children || []).map(c => c.key);
        }
        if (Array.isArray(nodes[i].children)) {
            const res = getSiblingIds(nodes[i].children, parentId);
            if (res) return res;
        }
    }
    return [];
};

/**
 * 计算拖拽释放后的新树结构、目标父级 ID 与同级排序序列
 */
export const computeTreeDropResult = (treeData, { dragKey, dropNode, dropToGap, dropPosition }) => {
    const data = cloneTreeData(treeData);
    const dragObj = extractNodeFromTree(data, dragKey);
    if (!dragObj) return null;

    const dropKey = dropNode.key;
    let targetParentId = null;

    const dropIntoFolder = !dropToGap || (
        (dropNode.children || []).length > 0 &&
        dropNode.expanded &&
        dropPosition === 1
    );

    if (dropIntoFolder) {
        targetParentId = dropKey;
        dragObj.parentId = dropKey;
        insertAsFirstChild(data, dropKey, dragObj);
    } else {
        targetParentId = dropNode.parentId || null;
        dragObj.parentId = targetParentId;
        const loc = findNodeListAndIndex(data, dropKey);
        if (loc) {
            const insertAt = dropPosition === -1 ? loc.index : loc.index + 1;
            loc.list.splice(insertAt, 0, dragObj);
        }
    }

    return {
        nextTree: data,
        targetParentId,
        orderedSiblingIds: getSiblingIds(data, targetParentId)
    };
};

export const findParentKeys = (nodes, targetKey, parents = []) => {
    for (const node of nodes || []) {
        if (node.key === targetKey) {
            return parents;
        }
        if (Array.isArray(node.children) && node.children.length > 0) {
            const found = findParentKeys(node.children, targetKey, [...parents, node.key]);
            if (found) return found;
        }
    }
    return null;
};

/**
 * 构造「移动到...」目标选择器树数据，自动禁用自身、子孙目录及当前所在位置
 */
export const buildMoveDestinationTree = (destinations, node, currentNotebookId) => {
    const nodeKey = node.key;
    const isFolder = Boolean(node.isFolder);
    const currentParentId = node.parentId || null;

    const collectDescendantIds = (foldersList, targetKey) => {
        const results = [];
        const search = list => {
            for (const item of list) {
                if (item.id === targetKey) {
                    const collectAll = children => {
                        for (const child of children) {
                            results.push(child.id);
                            if (child.children) collectAll(child.children);
                        }
                    };
                    if (item.children) collectAll(item.children);
                    return true;
                }
                if (item.children && search(item.children)) return true;
            }
            return false;
        };
        search(foldersList);
        return results;
    };

    const descendantKeys = isFolder
        ? collectDescendantIds((destinations || []).flatMap(d => d.folders || []), nodeKey)
        : [];

    const buildFolderOptions = (folders, nbId) => (folders || []).map(f => {
        const isSelf = f.id === nodeKey;
        const isDescendant = descendantKeys.includes(f.id);
        const isCurrentLoc = currentParentId === f.id && currentNotebookId === nbId;
        const isDisabled = isSelf || isDescendant || isCurrentLoc;

        let title = f.title;
        if (isCurrentLoc) title += ' (当前位置)';
        else if (isSelf || isDescendant) title += ' (不可选)';

        return {
            title,
            value: `folder_${f.id}`,
            key: `folder_${f.id}`,
            disabled: isDisabled,
            notebookId: nbId,
            folderId: f.id,
            children: f.children && f.children.length > 0 ? buildFolderOptions(f.children, nbId) : []
        };
    });

    return (destinations || []).map(nb => {
        const isCurrentRoot = !currentParentId && currentNotebookId === nb.id;
        return {
            title: isCurrentRoot ? `${nb.name} (当前位置)` : nb.name,
            value: `nb_${nb.id}`,
            key: `nb_${nb.id}`,
            disabled: isCurrentRoot,
            notebookId: nb.id,
            folderId: null,
            children: buildFolderOptions(nb.folders || [], nb.id)
        };
    });
};

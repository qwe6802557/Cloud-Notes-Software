import { setUser } from '@/utils/auth';
import {
    buildMoveDestinationTree,
    computeTreeDropResult,
    findParentKeys,
    formatTreeData,
    getExpandedFoldersStorageKey,
    getInitialExpandedKeys,
    insertNodeToTree,
    isDescendantNode,
    removeNodeFromTree,
    updateNodeTitleInTree
} from '../treeUtils';

describe('NavTree treeUtils 纯树操作与按本展开态隔离测试', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    const sampleRawTree = [
        {
            _id: 'f1',
            title: '目录 A',
            type: 'folder',
            children: [
                {
                    _id: 'f2',
                    title: '子目录 A1',
                    type: 'folder',
                    parentId: 'f1',
                    children: [
                        { _id: 'n1', title: '笔记 1', type: 'note', parentId: 'f2' }
                    ]
                }
            ]
        },
        { _id: 'n2', title: '顶层笔记 2', type: 'note' }
    ];

    it('支持格式化、防环判断、祖先定位与不可变增删改', () => {
        const tree = formatTreeData(sampleRawTree);
        expect(isDescendantNode(tree, 'f1', 'n1')).toBe(true);
        expect(isDescendantNode(tree, 'f1', 'n2')).toBe(false);
        expect(findParentKeys(tree, 'n1')).toEqual(['f1', 'f2']);

        const renamed = updateNodeTitleInTree(tree, 'n1', '改名笔记');
        expect(renamed[0].children[0].children[0].title).toBe('改名笔记');
        expect(tree[0].children[0].children[0].title).toBe('笔记 1');

        const inserted = insertNodeToTree(renamed, 'f2', { key: 'n3', title: '新笔记', isFolder: false });
        expect(inserted[0].children[0].children[0].key).toBe('n3');

        const removed = removeNodeFromTree(inserted, 'n1');
        expect(removed[0].children[0].children.map(c => c.key)).toEqual(['n3']);
    });

    it('computeTreeDropResult 正确重排目录内节点与同级排序序列', () => {
        const tree = formatTreeData(sampleRawTree);
        const result = computeTreeDropResult(tree, {
            dragKey: 'n2',
            dropNode: tree[0],
            dropToGap: false,
            dropPosition: 0
        });
        expect(result.targetParentId).toBe('f1');
        expect(result.orderedSiblingIds).toEqual(['n2', 'f2']);
    });

    it('buildMoveDestinationTree 禁用自身、子孙目录及当前所在位置', () => {
        const destinations = [
            {
                id: 'nb1',
                name: '默认本',
                folders: [{ id: 'f1', title: '目录 A', children: [{ id: 'f2', title: '子目录 A1', children: [] }] }]
            },
            { id: 'nb2', name: '归档本', folders: [] }
        ];
        const options = buildMoveDestinationTree(destinations, { key: 'f1', isFolder: true, parentId: null }, 'nb1');
        expect(options[0].disabled).toBe(true);
        expect(options[0].children[0].disabled).toBe(true);
        expect(options[0].children[0].children[0].disabled).toBe(true);
        expect(options[1].disabled).toBe(false);
    });

    it('不同笔记本的展开态在 localStorage 键空间中严格隔离', () => {
        setUser({ _id: 'user_nav_1' });
        localStorage.setItem(getExpandedFoldersStorageKey('nb_a'), JSON.stringify(['f1']));
        localStorage.setItem(getExpandedFoldersStorageKey('nb_b'), JSON.stringify(['f9']));

        expect(getInitialExpandedKeys('nb_a')).toEqual(['f1']);
        expect(getInitialExpandedKeys('nb_b')).toEqual(['f9']);
    });
});

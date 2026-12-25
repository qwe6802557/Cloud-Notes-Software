const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const helperPath = path.resolve(__dirname, '..', 'src', 'utils', 'destinationTreeHelper.ts');
const {
  collectDescendantFolderIds,
  filterDestinations,
  resolveExpandedNotebookIds,
} = loadFreshTsModule(helperPath);

const SAMPLE_DESTINATIONS = [
  {
    id: 'nb-1',
    name: '架构研发',
    isDefault: true,
    folders: [
      {
        id: 'f-root',
        title: '移动端重构',
        parentId: null,
        notebookId: 'nb-1',
        children: [
          {
            id: 'f-child',
            title: '离线同步引擎',
            parentId: 'f-root',
            notebookId: 'nb-1',
            children: [
              {
                id: 'f-grand',
                title: '冲突裁决测试',
                parentId: 'f-child',
                notebookId: 'nb-1',
                children: [],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'nb-2',
    name: '读书笔记',
    isDefault: false,
    folders: [
      {
        id: 'f-book',
        title: '分布式系统',
        parentId: null,
        notebookId: 'nb-2',
        children: [],
      },
    ],
  },
];

describe('destinationTreeHelper 目录树防环与搜索自动展开测试', () => {
  it('能递归收集文件夹的全部子孙节点防止移入自身子树', () => {
    const descendants = collectDescendantFolderIds(SAMPLE_DESTINATIONS, 'f-root');
    assert.deepEqual([...descendants].sort(), ['f-child', 'f-grand']);

    const empty = collectDescendantFolderIds(SAMPLE_DESTINATIONS, 'non-existent');
    assert.equal(empty.size, 0);
  });

  it('按关键词过滤时保留命中深层目录的完整祖先链路', () => {
    const filtered = filterDestinations(SAMPLE_DESTINATIONS, '冲突裁决');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 'nb-1');
    assert.equal(filtered[0].folders[0].id, 'f-root');
    assert.equal(filtered[0].folders[0].children[0].id, 'f-child');
    assert.equal(filtered[0].folders[0].children[0].children[0].id, 'f-grand');
  });

  it('搜索关键词非空时自动展开命中目录所属的笔记本', () => {
    const filtered = filterDestinations(SAMPLE_DESTINATIONS, '分布式');
    const manualExpanded = new Set(['nb-1']);
    const expanded = resolveExpandedNotebookIds(filtered, manualExpanded, '分布式');

    assert.equal(expanded.has('nb-2'), true);
    assert.equal(expanded.has('nb-1'), true);

    const idleExpanded = resolveExpandedNotebookIds(SAMPLE_DESTINATIONS, manualExpanded, '  ');
    assert.equal(idleExpanded, manualExpanded);
  });
});

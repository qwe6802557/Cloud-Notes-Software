const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { installModuleStubs, loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const mobileRoot = path.resolve(__dirname, '..');
const searchEnginePath = path.join(mobileRoot, 'src', 'utils', 'search', 'mobileSearchEngine.ts');
const notesDbPath = path.join(mobileRoot, 'src', 'utils', 'storage', 'mobileNotesDB.ts');
const notesApiPath = path.join(mobileRoot, 'src', 'api', 'notesApi.ts');

describe('mobileSearchEngine 本地倒排分词与拼音检索测试', () => {
  let cleanupStubs;
  let searchMod;

  beforeEach(() => {
    cleanupStubs = installModuleStubs({
      'react-native': { Platform: { OS: 'android' } },
      [notesDbPath]: {
        getAllSearchIndexDocs: async () => [],
        saveSearchIndexDocs: async () => undefined,
        deleteSearchIndexDoc: async () => undefined,
      },
      [notesApiPath]: {
        syncNoteIndex: async () => ({ code: 200, data: { items: [], serverTime: '' } }),
      },
    });
    searchMod = loadFreshTsModule(searchEnginePath);
  });

  afterEach(() => {
    if (searchMod?.mobileSearchEngine?.persistTimer) {
      clearTimeout(searchMod.mobileSearchEngine.persistTimer);
    }
    cleanupStubs?.();
  });

  it('stripMarkdown 与 tokenize 正确抽取中英文词元与双字滑窗', () => {
    const clean = searchMod.stripMarkdown('# 标题\n**离线同步** [[双链|别名]] ![img](a.png)');
    assert.equal(clean, '标题 离线同步 双链');

    const tokens = searchMod.tokenize('离线同步 Sync2026');
    assert.equal(tokens.includes('离线'), true);
    assert.equal(tokens.includes('同步'), true);
    assert.equal(tokens.includes('sync2026'), true);
  });

  it('支持中文精确标题加权、拼音首字母检索及笔记本过滤', () => {
    const engine = searchMod.mobileSearchEngine;
    engine.buildIndex([
      {
        id: 'n1',
        title: '离线同步架构',
        snippet: '移动端离线突变队列与乐观锁冲突裁决',
        notebookId: 'nb-a',
        notebookName: '研发',
        notebookColor: '#1890ff',
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'n2',
        title: '架构评审记录',
        snippet: '包含离线同步设计评审要点',
        notebookId: 'nb-b',
        notebookName: '会议',
        notebookColor: '#10b981',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]);

    const exact = engine.search('离线同步架构');
    assert.equal(exact.items[0].id, 'n1');

    const byPinyin = engine.search('lxtb');
    assert.equal(byPinyin.items.some(item => item.id === 'n1'), true);

    const filtered = engine.search('离线同步', { notebookId: 'nb-b' });
    assert.equal(filtered.items.length, 1);
    assert.equal(filtered.items[0].id, 'n2');

    engine.removeDocument('n2', false);
    assert.equal(engine.getTotalDocsCount(), 1);
  });
});

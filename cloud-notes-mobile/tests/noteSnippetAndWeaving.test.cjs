const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const snippetPath = path.resolve(__dirname, '../src/utils/noteSnippet.ts');
const weavingPath = path.resolve(__dirname, '../src/utils/weavingUtils.ts');
const highlightPath = path.resolve(__dirname, '../src/features/notes/highlightHelper.ts');

describe('noteSnippet / weavingUtils / highlightHelper 核心文本工具测试', () => {
  const {
    cleanMarkdownExcerpt,
    parseExcerptTokens,
    computeReadingMetrics,
  } = loadFreshTsModule(snippetPath);
  const { isItemWeaved, weaveBacklinksToText } = loadFreshTsModule(weavingPath);
  const { splitHighlightSegments } = loadFreshTsModule(highlightPath);

  it('cleanMarkdownExcerpt 与 parseExcerptTokens 应保留 [[双链]] 词元并去除噪音语法', () => {
    const cleaned = cleanMarkdownExcerpt('# 标题\n**重要** 参考 [[项目规划]] ![img](/a.png)');
    assert.equal(cleaned.includes('[[项目规划]]'), true);
    const tokens = parseExcerptTokens(cleaned);
    assert.equal(tokens.some(t => t.type === 'wikilink' && t.value === '[[项目规划]]'), true);
    assert.ok(computeReadingMetrics('这是测试正文内容 hello world').wordCount >= 10);
  });

  it('weaveBacklinksToText 应幂等追加反向回织且不重复插入已存在双链', () => {
    const first = weaveBacklinksToText('主笔记内容', [
      { title: '关联文档A', snippet: '提及了==关键词==' },
    ]);
    assert.equal(first.addedCount, 1);
    assert.equal(isItemWeaved(first.newContent, '关联文档A'), true);

    const second = weaveBacklinksToText(first.newContent, [
      { title: '关联文档A', snippet: '重复条目' },
      { title: '关联文档B', snippet: '新条目' },
    ]);
    assert.equal(second.addedCount, 1);
    assert.equal(isItemWeaved(second.newContent, '关联文档B'), true);
  });

  it('splitHighlightSegments 按多词线性切分且不会对空格产生节点爆炸', () => {
    const segs = splitHighlightSegments('React Native 离线同步 引擎', 'React 离线');
    assert.deepEqual(
      segs.filter(s => s.highlighted).map(s => s.text),
      ['React', '离线']
    );
    assert.equal(segs.some(s => s.highlighted && s.text.trim() === ''), false);
  });
});

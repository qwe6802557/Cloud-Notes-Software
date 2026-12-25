const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const helperPath = path.resolve(__dirname, '../src/features/noteDetail/noteMarkdownHelper.ts');

describe('noteMarkdownHelper 目录提取、双链协议转换与图片抽取测试', () => {
  const {
    extractTocItems,
    transformWikiLinksToMarkdown,
    extractMarkdownImages,
  } = loadFreshTsModule(helperPath);

  it('extractTocItems 应准确解析 H1-H6 并清洗行内代码与加粗标记', () => {
    const md = '# **总览**\n正文\n## `API` 接口设计\n### [链接标题](https://a.com)\n';
    assert.deepEqual(extractTocItems(md), [
      { level: 1, text: '总览' },
      { level: 2, text: 'API 接口设计' },
      { level: 3, text: '链接标题' },
    ]);
  });

  it('transformWikiLinksToMarkdown 应区分 wikilink 与 ghostlink 并支持别名', () => {
    const out = transformWikiLinksToMarkdown(
      '关联 [[系统架构|架构图]] 与 [[未建概念]]',
      title => title === '系统架构'
    );
    assert.equal(
      out,
      `关联 [架构图](wikilink://${encodeURIComponent('系统架构')}) 与 [未建概念](ghostlink://${encodeURIComponent('未建概念')})`
    );
  });

  it('extractMarkdownImages 应正确提取相对路径并拼接 serverUrl', () => {
    const md = '![封面](/uploads/a.png)\n![外链](https://cdn.example.com/b.jpg "caption")';
    assert.deepEqual(extractMarkdownImages(md, 'https://notes.example.com/'), [
      'https://notes.example.com/uploads/a.png',
      'https://cdn.example.com/b.jpg',
    ]);
  });
});

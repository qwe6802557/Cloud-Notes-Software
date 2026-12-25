const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const helperPath = path.resolve(__dirname, '../src/features/noteEdit/editorTextHelper.ts');

describe('editorTextHelper 双链触发、Ghost Link 织入与 Markdown 插入测试', () => {
  const {
    findWikiTriggerContext,
    convertGhostWordsToWikiLinks,
    insertMarkdownSnippet,
    resolveInlineAIAction,
    formatSavedAtClock,
  } = loadFreshTsModule(helperPath);

  it('findWikiTriggerContext 正确识别未闭合 [[ 并过滤跨行/已闭合/有选区场景', () => {
    assert.deepEqual(findWikiTriggerContext('参考 [[知识图谱', { start: 9, end: 9 }), {
      keyword: '知识图谱',
      range: { start: 3, end: 9 },
    });
    assert.equal(findWikiTriggerContext('已闭合 [[知识图谱]]', { start: 12, end: 12 }), null);
    assert.equal(findWikiTriggerContext('有选区 [[词', { start: 0, end: 3 }), null);
    assert.equal(findWikiTriggerContext('跨行 [[\n内容', { start: 8, end: 8 }), null);
  });

  it('convertGhostWordsToWikiLinks 应安全跳过已有 [[双链]] 内部，避免重复嵌套', () => {
    const src = '本文介绍知识图谱与[[知识图谱]]以及 RAG 检索。';
    const next = convertGhostWordsToWikiLinks(src, ['知识图谱', 'RAG']);
    assert.equal(next, '本文介绍[[知识图谱]]与[[知识图谱]]以及 [[RAG]] 检索。');
  });

  it('insertMarkdownSnippet 应正确包裹选区并计算新光标位置', () => {
    const { nextContent, nextCursor } = insertMarkdownSnippet('hello world', { start: 6, end: 11 }, '**', '**');
    assert.equal(nextContent, 'hello **world**');
    assert.deepEqual(nextCursor, { start: 13, end: 13 });
  });

  it('resolveInlineAIAction 按正文语种自动选择翻译方向，formatSavedAtClock 正确格式化时间', () => {
    assert.equal(resolveInlineAIAction('translate', '这是一段中文技术文档'), 'translate_en');
    assert.equal(resolveInlineAIAction('translate', 'Distributed consensus systems'), 'translate_zh');
    assert.equal(resolveInlineAIAction('polish', '任意内容'), 'polish');
    assert.equal(formatSavedAtClock('invalid'), '');
    assert.match(formatSavedAtClock('2026-12-25T09:05:00Z'), /^\d{2}:\d{2}$/);
  });
});

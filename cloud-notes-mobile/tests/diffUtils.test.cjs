const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const diffUtilsPath = path.resolve(__dirname, '..', 'src', 'utils', 'diffUtils.ts');
const {
  computeDiffStats,
  computeWordTokens,
  computeUnifiedDiff,
  computeSplitDiff,
} = loadFreshTsModule(diffUtilsPath);

describe('diffUtils 版本差异统计与视图模型测试', () => {
  it('相同文本统计为 isIdentical 且增删行数为 0', () => {
    const stats = computeDiffStats('line1\nline2', 'line1\nline2');
    assert.equal(stats.isIdentical, true);
    assert.equal(stats.addedCount, 0);
    assert.equal(stats.removedCount, 0);
    assert.equal(stats.unchangedCount, 2);
  });

  it('能正确统计多行新增、删除与未变更行数', () => {
    const stats = computeDiffStats('a\nb\nc\n', 'a\nB\nc\nd\n');
    assert.equal(stats.isIdentical, false);
    assert.equal(stats.removedCount, 1);
    assert.equal(stats.addedCount, 2);
    assert.equal(stats.unchangedCount, 2);
  });

  it('词级差异标记准确拆分删除与新增片段', () => {
    const { leftTokens, rightTokens } = computeWordTokens('hello world', 'hello cloud');
    assert.equal(leftTokens.some(t => t.type === 'del' && t.text === 'world'), true);
    assert.equal(rightTokens.some(t => t.type === 'add' && t.text === 'cloud'), true);
  });

  it('Unified Diff 与 Split Diff 成对变更行均生成词级高亮 tokens', () => {
    const unified = computeUnifiedDiff('alpha\nbeta\n', 'alpha\nbeta2\ngamma\n');
    const delRow = unified.find(r => r.type === 'del');
    const firstAddRow = unified.find(r => r.type === 'add');
    assert.ok(delRow && Array.isArray(delRow.tokens) && delRow.tokens.length > 0);
    assert.ok(firstAddRow && Array.isArray(firstAddRow.tokens) && firstAddRow.tokens.length > 0);

    const split = computeSplitDiff('alpha\nbeta\n', 'alpha\nbeta2\ngamma\n');
    assert.equal(split.length, 3);
    assert.equal(split[1].left.type, 'del');
    assert.equal(split[1].right.type, 'add');
    assert.equal(split[2].left.type, 'empty');
    assert.equal(split[2].right.type, 'add');
  });
});

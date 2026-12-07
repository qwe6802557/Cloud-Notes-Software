const test = require('node:test');
const assert = require('node:assert/strict');
const { _extractNoteExcerpt } = require('../src/controllers/noteController');

test('extractNoteExcerpt 清洗 Markdown 语法并保留 [[双链]] 标记', () => {
    const raw = '# 标题\n\n围绕 **CRDT** 状态机与 [[知识图谱]] 双向索引重构。\n![图](https://a.com/1.png)\n```js\nconsole.log(1);\n```';
    const result = _extractNoteExcerpt(raw, false);
    assert.match(result, /\[\[知识图谱\]\]/);
    assert.match(result, /\[图片\]/);
    assert.doesNotMatch(result, /console\.log/);
    assert.doesNotMatch(result, /# /);
});

test('extractNoteExcerpt 清洗被截断的残缺图片 URL 与重复图片占位符', () => {
    const raw = '首屏优化 ![a](https://x.cn/1.png) ![b](https://x.cn/2.png) ![image.png](https://notes.yanggenbwebsite.site/uploads/notes/trunc';
    const result = _extractNoteExcerpt(raw, false);
    assert.doesNotMatch(result, /!\[/);
    assert.doesNotMatch(result, /https:\/\//);
    assert.equal(result, '首屏优化 [图片]');
    assert.equal(_extractNoteExcerpt('1-6 ![a](https://x.cn/1.png) !', false), '1-6 [图片]');
});

test('extractNoteExcerpt 对加密笔记与空正文返回空串', () => {
    assert.equal(_extractNoteExcerpt('机密正文', true), '');
    assert.equal(_extractNoteExcerpt('   ', false), '');
    assert.equal(_extractNoteExcerpt(null, false), '');
});

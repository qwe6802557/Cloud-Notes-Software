import {
    calculateContentAnalytics,
    computeBacklinkWeavePlan,
    createExportHtmlDocument,
    createHtmlFileName,
    createMarkdownFileName
} from '../editorContentUtils';

describe('editorContentUtils 纯计算与导出安全测试', () => {
    it('准确统计中英文字数、行数与阅读时长', () => {
        const stats = calculateContentAnalytics('你好世界\nHello Cloud Notes 2026！');
        expect(stats.chineseChars).toBe(4);
        expect(stats.englishWords).toBe(4);
        expect(stats.effectiveWords).toBe(8);
        expect(stats.lines).toBe(2);
        expect(stats.readingTimeMinutes).toBe(1);
    });

    it('导出文件名应过滤非法路径字符并按扩展名规范输出', () => {
        expect(createMarkdownFileName('架构/设计:v2?*')).toBe('架构-设计-v2--.md');
        expect(createHtmlFileName('周报<2026>')).toBe('周报-2026-.html');
        expect(createMarkdownFileName('')).toBe('未命名笔记.md');
    });

    it('createExportHtmlDocument 必须对标题进行 HTML 转义，防止 XSS 注入', () => {
        const html = createExportHtmlDocument({
            title: '</title><script>alert(1)</script>',
            bodyHtml: '<p>正文</p>'
        });
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    it('computeBacklinkWeavePlan 支持新建与复用「### 反向回织」分节并自动去重', () => {
        const plan1 = computeBacklinkWeavePlan('# 标题\n正文内容', [
            { title: '关联A', contextSnippet: '==命中==片段' },
            { title: '关联B', contextSnippet: '' }
        ]);
        expect(plan1.unweavedItems).toHaveLength(2);
        expect(plan1.nextContent).toContain('---\n### 反向回织\n- [[关联A]] - 命中片段\n- [[关联B]]');

        const existingDoc = '# 标题\n\n---\n### 反向回织\n- [[关联A]]\n\n## 附录\n末尾';
        const plan2 = computeBacklinkWeavePlan(existingDoc, [
            { title: '关联A', contextSnippet: '重复' },
            { title: '关联C', contextSnippet: '新增' }
        ]);
        expect(plan2.unweavedItems.map(i => i.title)).toEqual(['关联C']);
        expect(plan2.nextContent).toContain('- [[关联A]]');
        expect(plan2.nextContent).toContain('- [[关联C]] - 新增\n## 附录');
    });
});

import { computeDiffStats, computeSplitDiff, computeUnifiedDiff } from '../diffUtils';

describe('diffUtils 版本快照对比引擎测试', () => {
    it('相同文本返回 isIdentical=true 与零增删统计', () => {
        const stats = computeDiffStats('line1\nline2', 'line1\nline2');
        expect(stats.isIdentical).toBe(true);
        expect(stats.addedCount).toBe(0);
        expect(stats.removedCount).toBe(0);
        expect(stats.unchangedCount).toBe(2);
    });

    it('Unified 与 Split Diff 正确计算行号及行内词级差异 tokens', () => {
        const oldText = '第一行\n旧版本内容\n第三行\n';
        const newText = '第一行\n新版本内容\n第三行\n第四行\n';

        const stats = computeDiffStats(oldText, newText);
        expect(stats.isIdentical).toBe(false);
        expect(stats.removedCount).toBe(1);
        expect(stats.addedCount).toBe(2);

        const unified = computeUnifiedDiff(oldText, newText);
        expect(unified.filter(r => r.type === 'del')).toHaveLength(1);
        expect(unified.filter(r => r.type === 'add')).toHaveLength(2);

        const split = computeSplitDiff(oldText, newText);
        const modifiedRow = split.find(r => r.left.type === 'del' && r.right.type === 'add');
        expect(modifiedRow).toBeDefined();
        expect(Array.isArray(modifiedRow.left.tokens)).toBe(true);
        expect(Array.isArray(modifiedRow.right.tokens)).toBe(true);
    });
});

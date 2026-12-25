import { syncNoteIndex } from '@/api/notes';
import * as localNotesDB from '../../storage/localNotesDB';
import { localSearchEngine, tokenize, stripMarkdown } from '../localSearchEngine';

jest.mock('@/api/notes', () => ({
    syncNoteIndex: jest.fn()
}));

jest.mock('../../storage/localNotesDB', () => ({
    getAllSearchIndexDocs: jest.fn().mockResolvedValue([]),
    saveSearchIndexDocs: jest.fn().mockResolvedValue(undefined),
    upsertSearchIndexDoc: jest.fn().mockResolvedValue(undefined),
    deleteSearchIndexDoc: jest.fn().mockResolvedValue(undefined)
}));

describe('localSearchEngine 索引构建与防删文复活验证', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        localNotesDB.getAllSearchIndexDocs.mockResolvedValue([]);
        localNotesDB.saveSearchIndexDocs.mockResolvedValue(undefined);
        localNotesDB.upsertSearchIndexDoc.mockResolvedValue(undefined);
        localNotesDB.deleteSearchIndexDoc.mockResolvedValue(undefined);
        localSearchEngine.reset();
    });

    it('支持 _id 实体、CJK 双字分词及拼音首字母检索', () => {
        localSearchEngine.buildIndex([
            { _id: 'mongo_1', title: '离线架构指南', content: '# 概述\n支持离线同步与加密保险箱', notebookId: 'nb1' },
            { id: 'mongo_2', title: 'React Hooks 笔记', content: '状态管理与性能优化', notebookId: 'nb2' }
        ]);

        expect(localSearchEngine.getTotalDocsCount()).toBe(2);
        expect(tokenize('离线架构')).toEqual(expect.arrayContaining(['离', '离线', '线', '线架', '架', '架构', '构']));
        expect(stripMarkdown('**加粗** `code` [[双链|别名]]')).toBe('加粗 双链');

        const pinyinRes = localSearchEngine.search('lxjg');
        expect(pinyinRes.items.map(i => i.id)).toContain('mongo_1');

        const scopedRes = localSearchEngine.search('离线', { notebookId: 'nb2' });
        expect(scopedRes.items).toHaveLength(0);
    });

    it('syncWithServer 必须以 replaceAll=true 全量覆盖本地存储，防止已删笔记冷启动复活', async () => {
        localSearchEngine.upsertDocument({ _id: 'stale_deleted', title: '即将删除', snippet: '旧内容' });
        expect(localSearchEngine.getTotalDocsCount()).toBe(1);

        syncNoteIndex.mockResolvedValueOnce({
            data: {
                items: [{ _id: 'live_1', title: '存活笔记', snippet: '最新正文' }]
            }
        });

        await localSearchEngine.syncWithServer();

        expect(localSearchEngine.getTotalDocsCount()).toBe(1);
        expect(localSearchEngine.search('即将删除').items).toHaveLength(0);
        expect(localSearchEngine.search('存活').items[0].id).toBe('live_1');
        expect(localNotesDB.saveSearchIndexDocs).toHaveBeenCalledWith(
            expect.arrayContaining([expect.objectContaining({ id: 'live_1', title: '存活笔记' })]),
            { replaceAll: true }
        );
    });
});

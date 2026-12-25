import { applyFolderPrefix, parseDropItems } from '../dropScanner';

describe('FileStashBoard dropScanner 嵌套目录扫描与子路径前缀测试', () => {
    it('parseDropItems 递归扫描嵌套目录并保留完整相对路径与顶层文件夹名', async () => {
        const fakeFileA = { name: 'a.txt', size: 10 };
        const fakeFileB = { name: 'b.png', size: 20 };

        const createFileEntry = file => ({
            isFile: true,
            isDirectory: false,
            name: file.name,
            file: resolve => resolve(file)
        });

        const createDirEntry = (name, children) => ({
            isFile: false,
            isDirectory: true,
            name,
            createReader: () => {
                let consumed = false;
                return {
                    readEntries: resolve => {
                        if (consumed) {
                            resolve([]);
                            return;
                        }
                        consumed = true;
                        resolve(children);
                    }
                };
            }
        });

        const rootDir = createDirEntry('project', [
            createFileEntry(fakeFileA),
            createDirEntry('assets', [createFileEntry(fakeFileB)])
        ]);

        const scanned = await parseDropItems({
            items: [{ kind: 'file', webkitGetAsEntry: () => rootDir }]
        });

        expect(scanned).toEqual([
            { file: fakeFileA, relativePath: 'project/a.txt', folderName: 'project' },
            { file: fakeFileB, relativePath: 'project/assets/b.png', folderName: 'project' }
        ]);
    });

    it('applyFolderPrefix 精确前置当前钻取子路径而不重复叠加', () => {
        const entries = [
            { file: { name: 'doc.md' }, relativePath: 'doc.md', folderName: '' },
            { file: { name: 'exist.md' }, relativePath: 'alpha/beta/exist.md', folderName: 'alpha' }
        ];
        const prefixed = applyFolderPrefix(entries, 'alpha/beta');
        expect(prefixed[0]).toMatchObject({
            relativePath: 'alpha/beta/doc.md',
            folderName: 'alpha'
        });
        expect(prefixed[1]).toMatchObject({
            relativePath: 'alpha/beta/exist.md',
            folderName: 'alpha'
        });
    });
});

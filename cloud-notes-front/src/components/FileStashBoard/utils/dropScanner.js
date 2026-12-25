/**
 * dropScanner.js - 随心记拖拽目录递归扫描与路径解析纯工具
 */

const readAllDirectoryEntries = async directoryReader => {
    const entries = [];
    const readBatch = () => new Promise((resolve, reject) => {
        directoryReader.readEntries(resolve, reject);
    });
    let batch = await readBatch();
    while (batch && batch.length > 0) {
        entries.push(...batch);
        batch = await readBatch();
    }
    return entries;
};

export const traverseEntry = async (entry, pathPrefix = '') => {
    const result = [];
    if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        const relativePath = pathPrefix ? `${pathPrefix}/${file.name}` : file.name;
        result.push({
            file,
            relativePath,
            folderName: pathPrefix ? pathPrefix.split('/')[0] : ''
        });
    } else if (entry.isDirectory) {
        const dirReader = entry.createReader();
        const currentPath = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name;
        const entries = await readAllDirectoryEntries(dirReader);
        for (const child of entries) {
            const childFiles = await traverseEntry(child, currentPath);
            result.push(...childFiles);
        }
    }
    return result;
};

/**
 * 解析拖拽 DataTransfer 中的多文件与完整嵌套目录树
 */
export const parseDropItems = async dataTransfer => {
    const items = dataTransfer?.items;
    const filesToUpload = [];

    if (items && items.length > 0 && items[0].webkitGetAsEntry) {
        for (let i = 0; i < items.length; i += 1) {
            const item = items[i];
            if (item.kind === 'file') {
                const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
                if (entry) {
                    const scanned = await traverseEntry(entry, '');
                    filesToUpload.push(...scanned);
                }
            }
        }
    } else if (dataTransfer?.files && dataTransfer.files.length > 0) {
        for (let i = 0; i < dataTransfer.files.length; i += 1) {
            const f = dataTransfer.files[i];
            filesToUpload.push({
                file: f,
                relativePath: f.webkitRelativePath || f.name,
                folderName: f.webkitRelativePath && f.webkitRelativePath.includes('/')
                    ? f.webkitRelativePath.split('/')[0]
                    : ''
            });
        }
    }

    return filesToUpload;
};

/**
 * 若当前处于虚拟文件夹钻取子路径中，为新上传的文件自动前置当前子目录前缀
 */
export const applyFolderPrefix = (entries, currentPath) => {
    if (!currentPath) return entries;
    const topFolder = currentPath.split('/')[0];
    return (entries || []).map(it => {
        const rel = it.relativePath || it.file?.name || 'file';
        if (rel.startsWith(`${currentPath}/`)) return it;
        return {
            ...it,
            relativePath: `${currentPath}/${rel}`,
            folderName: topFolder
        };
    });
};

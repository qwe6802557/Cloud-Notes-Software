import {
    classifyDroppedFiles,
    getFileExtension,
    sniffImageTypeFromMagicNumber,
    validateImageFiles
} from '../imageFileUtils';

const createFakeBinaryFile = (name, type, bytes) => {
    const buffer = Uint8Array.from(bytes).buffer;
    return {
        name,
        type,
        size: bytes.length,
        lastModified: Date.now(),
        slice: (start = 0, end = bytes.length) => ({
            arrayBuffer: async () => buffer.slice(start, end)
        })
    };
};

describe('imageFileUtils 文件分流与魔数嗅探测试', () => {
    it('classifyDroppedFiles 应准确将图片、.md/.txt 文本与通用附件分流', () => {
        const files = [
            { name: 'shot.PNG', type: 'image/png' },
            { name: 'draft.md', type: '' },
            { name: 'notes.txt', type: 'text/plain' },
            { name: 'spec.markdown', type: '' },
            { name: 'archive.pdf', type: 'application/pdf' }
        ];
        const result = classifyDroppedFiles(files);
        expect(result.imageFiles.map(f => f.name)).toEqual(['shot.PNG']);
        expect(result.textFiles.map(f => f.name)).toEqual(['draft.md', 'notes.txt', 'spec.markdown']);
        expect(result.attachmentFiles.map(f => f.name)).toEqual(['archive.pdf']);
        expect(getFileExtension('README')).toBe('');
        expect(getFileExtension('README.MD')).toBe('.md');
    });

    it('sniffImageTypeFromMagicNumber 可识别无扩展名 PNG/JPEG 并拦截伪装文本文件', async () => {
        const pngFile = createFakeBinaryFile('clipboard', '', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const jpegFile = createFakeBinaryFile('photo', '', [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
        const textFile = createFakeBinaryFile('evil.bin', 'application/octet-stream', [0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74]);

        expect(await sniffImageTypeFromMagicNumber(pngFile)).toEqual({ mime: 'image/png', extension: '.png' });
        expect(await sniffImageTypeFromMagicNumber(jpegFile)).toEqual({ mime: 'image/jpeg', extension: '.jpg' });
        expect(await sniffImageTypeFromMagicNumber(textFile)).toBeNull();
        await expect(validateImageFiles([textFile])).rejects.toThrow(/仅支持 JPG、PNG、GIF、WEBP/);
    });
});

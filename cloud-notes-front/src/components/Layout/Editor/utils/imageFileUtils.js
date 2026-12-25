/**
 * imageFileUtils.js - 编辑器图片魔数嗅探、格式校验与外部拖拽文件分流工具
 */

export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
export const TEXT_IMPORT_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

export const getFileExtension = fileName => {
    if (!fileName) return '';
    const dotIndex = fileName.lastIndexOf('.');
    if (dotIndex < 0) return '';
    return fileName.slice(dotIndex).toLowerCase();
};

export const sniffImageTypeFromMagicNumber = async file => {
    const headerBuffer = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuffer);

    if (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
    ) {
        return { mime: 'image/png', extension: '.png' };
    }

    if (
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
    ) {
        return { mime: 'image/jpeg', extension: '.jpg' };
    }

    if (
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38
    ) {
        return { mime: 'image/gif', extension: '.gif' };
    }

    if (
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return { mime: 'image/webp', extension: '.webp' };
    }

    return null;
};

export const normalizeImageFileByDetectedType = (file, detectedType) => {
    const currentExtension = getFileExtension(file.name || '');
    const normalizedName = currentExtension
        ? file.name
        : `${file.name || `image-${Date.now()}`}${detectedType.extension}`;

    return new File([file], normalizedName, {
        type: detectedType.mime,
        lastModified: file.lastModified
    });
};

export const isAllowedImageFile = file => {
    if (!file) return false;
    if (file.type && ALLOWED_IMAGE_TYPES.has(file.type)) {
        return true;
    }
    return ALLOWED_IMAGE_EXTENSIONS.has(getFileExtension(file.name || ''));
};

export const validateImageFiles = async files => {
    const validFiles = [];
    const invalidTypeFiles = [];
    const invalidSizeFiles = [];

    for (const file of files || []) {
        if (!file) continue;

        let normalizedFile = file;

        if (!isAllowedImageFile(file)) {
            const detectedType = await sniffImageTypeFromMagicNumber(file);
            if (!detectedType) {
                invalidTypeFiles.push(file.name || '未命名图片');
                continue;
            }
            normalizedFile = normalizeImageFileByDetectedType(file, detectedType);
        }

        if (normalizedFile.size > MAX_IMAGE_SIZE) {
            invalidSizeFiles.push(normalizedFile.name || '未命名图片');
            continue;
        }

        validFiles.push(normalizedFile);
    }

    if (invalidTypeFiles.length > 0) {
        throw new Error(`仅支持 JPG、PNG、GIF、WEBP 图片：${invalidTypeFiles.join('、')}`);
    }

    if (invalidSizeFiles.length > 0) {
        throw new Error(`图片大小不能超过 5MB：${invalidSizeFiles.join('、')}`);
    }

    if (validFiles.length === 0) {
        throw new Error('请选择要上传的图片');
    }

    return validFiles;
};

/**
 * 将拖拽或粘贴的文件分流为图片、可直接导入的文本（.md/.markdown/.txt）与通用附件
 */
export const classifyDroppedFiles = files => {
    const imageFiles = [];
    const textFiles = [];
    const attachmentFiles = [];

    Array.from(files || []).filter(Boolean).forEach(file => {
        const ext = getFileExtension(file.name || '');
        if (ALLOWED_IMAGE_EXTENSIONS.has(ext) || (file.type && ALLOWED_IMAGE_TYPES.has(file.type))) {
            imageFiles.push(file);
        } else if (TEXT_IMPORT_EXTENSIONS.has(ext)) {
            textFiles.push(file);
        } else {
            attachmentFiles.push(file);
        }
    });

    return { imageFiles, textFiles, attachmentFiles };
};

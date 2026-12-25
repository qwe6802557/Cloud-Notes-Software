import { useCallback, useRef, useState } from 'react';
import { message } from 'antd';
import { uploadNoteImage } from '@/api/upload';
import { uploadStashFile } from '@/api/stash';
import { createImageMarkdown, createUploadPlaceholder } from '../utils/editorContentUtils';
import { classifyDroppedFiles, validateImageFiles } from '../utils/imageFileUtils';

/**
 * 编辑器图片上传占位替换与多格式外部文件拖拽/粘贴分流 Hook
 */
export function useEditorFileDropAndUpload({
    selectedNote,
    insertTextAtCursor,
    replacePlaceholderToken
}) {
    const [uploadingImage, setUploadingImage] = useState(false);
    const [isEditorDragOver, setIsEditorDragOver] = useState(false);
    const imageInputRef = useRef(null);
    const editorDragCounterRef = useRef(0);

    const uploadSingleImage = useCallback(async file => {
        const response = await uploadNoteImage(file);
        return {
            url: response.url,
            alt: response.alt || file.name,
            title: response.title || file.name
        };
    }, []);

    const handleImageFiles = useCallback(async (files, options = {}) => {
        const { showSuccess = true } = options;

        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return [];
        }

        const validFiles = await validateImageFiles(files);
        const placeholders = validFiles.map((file, index) => {
            const token = `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`;
            return {
                file,
                placeholder: createUploadPlaceholder(file.name, token)
            };
        });

        insertTextAtCursor(placeholders.map(item => item.placeholder).join('\n\n'));
        setUploadingImage(true);

        const uploadedImages = [];
        const failedFiles = [];

        try {
            for (const item of placeholders) {
                try {
                    const uploadedImage = await uploadSingleImage(item.file);
                    uploadedImages.push(uploadedImage);
                    replacePlaceholderToken(item.placeholder, createImageMarkdown(uploadedImage));
                } catch {
                    failedFiles.push(item.file.name);
                    replacePlaceholderToken(item.placeholder, '');
                }
            }

            if (failedFiles.length > 0) {
                const prefix = uploadedImages.length > 0 ? '部分图片上传失败' : '图片上传失败';
                throw new Error(`${prefix}：${failedFiles.join('、')}`);
            }

            if (showSuccess) {
                message.success(validFiles.length > 1 ? `已插入 ${validFiles.length} 张图片` : '图片上传成功');
            }

            return uploadedImages;
        } finally {
            setUploadingImage(false);
        }
    }, [insertTextAtCursor, replacePlaceholderToken, selectedNote, uploadSingleImage]);

    const handleInsertImageClick = useCallback(() => {
        if (!selectedNote || uploadingImage) return;
        imageInputRef.current?.click();
    }, [selectedNote, uploadingImage]);

    const handleInsertImageChange = useCallback(async event => {
        const fileList = Array.from(event.target.files || []);
        if (fileList.length === 0) return;

        try {
            await handleImageFiles(fileList, { showSuccess: true });
        } catch (error) {
            message.error(error.message || '图片上传失败，请稍后重试');
        } finally {
            event.target.value = '';
        }
    }, [handleImageFiles]);

    const handleSmartDroppedFiles = useCallback(async files => {
        if (!selectedNote) {
            message.warning('请先选择一个笔记');
            return;
        }

        const { imageFiles, textFiles, attachmentFiles } = classifyDroppedFiles(files);

        if (imageFiles.length > 0) {
            await handleImageFiles(imageFiles, { showSuccess: true });
        }

        if (textFiles.length > 0) {
            for (const file of textFiles) {
                try {
                    const text = await file.text();
                    if (text) {
                        insertTextAtCursor(`\n${text}\n`);
                        message.success(`已插入 "${file.name}" 文本内容`);
                    }
                } catch (err) {
                    message.error(`读取 "${file.name}" 失败: ${err.message}`);
                }
            }
        }

        if (attachmentFiles.length > 0) {
            const hideLoading = message.loading(`正在上传 ${attachmentFiles.length} 个附件...`, 0);
            try {
                for (const file of attachmentFiles) {
                    const formData = new FormData();
                    formData.append('file', file);
                    formData.append('storageType', 'permanent');
                    const res = await uploadStashFile(formData);
                    const fileData = res?.data || res;
                    const fileUrl = fileData?.url;
                    const sizeStr = file.size > 1024 * 1024
                        ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
                        : `${Math.round(file.size / 1024)} KB`;
                    if (fileUrl) {
                        insertTextAtCursor(`\n[${file.name} (${sizeStr})](${fileUrl})\n`);
                        message.success(`已插入附件: ${file.name}`);
                    }
                }
            } catch (err) {
                message.error(`附件上传失败: ${err?.message || '网络异常'}`);
            } finally {
                hideLoading();
            }
        }
    }, [handleImageFiles, insertTextAtCursor, selectedNote]);

    const handleEditorDragEnter = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            editorDragCounterRef.current += 1;
            setIsEditorDragOver(true);
        }
    }, []);

    const handleEditorDragOver = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        }
    }, []);

    const handleEditorDragLeave = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            editorDragCounterRef.current = Math.max(0, editorDragCounterRef.current - 1);
            if (editorDragCounterRef.current === 0) {
                setIsEditorDragOver(false);
            }
        }
    }, []);

    const handleEditorDrop = useCallback(async e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            editorDragCounterRef.current = 0;
            setIsEditorDragOver(false);
            const files = Array.from(e.dataTransfer?.files || []).filter(Boolean);
            if (files.length > 0) {
                await handleSmartDroppedFiles(files);
            }
        }
    }, [handleSmartDroppedFiles]);

    return {
        uploadingImage,
        isEditorDragOver,
        imageInputRef,
        handleInsertImageClick,
        handleInsertImageChange,
        handleSmartDroppedFiles,
        handleEditorDragEnter,
        handleEditorDragOver,
        handleEditorDragLeave,
        handleEditorDrop
    };
}

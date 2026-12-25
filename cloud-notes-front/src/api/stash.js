import request from '@/utils/request';

/**
 * 上传文件到暂存区 (供编辑器图片/附件上传复用)
 * @param {FormData} formData 包含 file 与 storageType ('temp' | 'permanent')
 * @param {Function} [onUploadProgress] 上传进度回调
 */
export const uploadStashFile = (formData, onUploadProgress) => {
    return request({
        url: '/stash/upload',
        method: 'post',
        data: formData,
        onUploadProgress
    });
};

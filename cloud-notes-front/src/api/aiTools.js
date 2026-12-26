import request from '@/utils/request';
import { getApiBaseUrl } from '@/utils/env';

/**
 * 提交当前笔记异步转 PPTX/HTML 演示稿任务
 */
export const submitNoteToPpt = data => {
    return request({
        url: '/ai/tools/ppt',
        method: 'post',
        data,
        timeout: 20000
    });
};

/**
 * 轮询查询 PPT 生成任务进度与签名链接
 */
export const getNotePptJobStatus = jobId => {
    return request({
        url: `/ai/tools/ppt/${encodeURIComponent(jobId)}`,
        method: 'get',
        timeout: 15000
    });
};

/**
 * 发起联网事实核查与修订建议生成
 */
export const factCheckNote = data => {
    return request({
        url: '/ai/tools/fact-check',
        method: 'post',
        data,
        timeout: 70000
    });
};

/**
 * 将当前笔记生成语音播客 MP3
 */
export const generateNotePodcast = data => {
    return request({
        url: '/ai/tools/podcast',
        method: 'post',
        data,
        timeout: 95000
    });
};

/**
 * 将后端返回的相对同源媒体/预览路径拼装为可访问 URL（兼容 Web 与 Electron）
 */
export const resolveCloudNotesAssetUrl = relativeOrAbsUrl => {
    const raw = String(relativeOrAbsUrl || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    const base = getApiBaseUrl().replace(/\/+$/, '');
    if (base.endsWith('/api') && raw.startsWith('/api/')) {
        return `${base.slice(0, -4)}${raw}`;
    }
    if (raw.startsWith('/api/')) {
        return `${base}${raw.slice(4)}`;
    }
    return `${base}${raw.startsWith('/') ? raw : `/${raw}`}`;
};

/**
 * 获取 Personal-Blog GitHub 发布配置（脱敏）
 */
export const getBlogPublishConfig = () => {
    return request({
        url: '/notes/blog-config',
        method: 'get'
    });
};

/**
 * 更新 Personal-Blog GitHub 发布配置
 */
export const updateBlogPublishConfig = data => {
    return request({
        url: '/notes/blog-config',
        method: 'put',
        data
    });
};

/**
 * 预览当前非加密笔记转换后的 Astro MDX（含规范 Frontmatter）
 */
export const previewNoteAsBlogMdx = (noteId, data = {}) => {
    return request({
        url: `/notes/${encodeURIComponent(noteId)}/blog/preview`,
        method: 'post',
        data
    });
};

/**
 * 一键直推规范 MDX 至 Personal-Blog GitHub 仓库
 */
export const publishNoteToPersonalBlog = (noteId, data = {}) => {
    return request({
        url: `/notes/${encodeURIComponent(noteId)}/blog/publish`,
        method: 'post',
        data,
        timeout: 30000
    });
};

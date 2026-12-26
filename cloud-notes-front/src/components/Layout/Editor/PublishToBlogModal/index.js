import React, { useCallback, useEffect, useState } from 'react';
import { Button, Input, Modal, Spin, Switch, Tabs, Tag, message } from 'antd';
import {
    CloudUploadOutlined,
    CopyOutlined,
    DownloadOutlined,
    FileMarkdownOutlined,
    GlobalOutlined,
    SettingOutlined
} from '@ant-design/icons';
import {
    getBlogPublishConfig,
    previewNoteAsBlogMdx,
    publishNoteToPersonalBlog,
    updateBlogPublishConfig
} from '@/api/aiTools';
import { copyTextToClipboard } from '@/utils/formatters';
import './index.less';

/**
 * Personal-Blog（Astro 5 MDX）规范导出与 GitHub 直推发布弹窗
 */
const PublishToBlogModal = ({ open, onClose, noteId, noteTitle = '' }) => {
    const [loading, setLoading] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [savingConfig, setSavingConfig] = useState(false);
    const [previewData, setPreviewData] = useState(null);
    const [publishResult, setPublishResult] = useState(null);
    const [activeTab, setActiveTab] = useState('export');

    const [form, setForm] = useState({
        title: '',
        slug: '',
        description: '',
        category: '技术专栏',
        tagsText: '工程实践',
        relatedProject: '',
        featured: false
    });

    const [blogConfig, setBlogConfig] = useState({
        repoOwner: 'qwe6802557',
        repoName: 'Personal-Blog',
        branch: 'master',
        contentDir: 'src/content/blog',
        siteUrl: 'https://blog.yanggenbwebsite.site',
        hasGithubToken: false,
        tokenPrefix: '',
        githubToken: ''
    });

    const refreshPreview = useCallback(async (overrides = {}) => {
        if (!noteId) return;
        setLoading(true);
        try {
            const res = await previewNoteAsBlogMdx(noteId, overrides);
            const data = res?.data || res;
            setPreviewData(data);
            if (data?.frontmatter) {
                setForm({
                    title: data.frontmatter.title || '',
                    slug: data.slug || '',
                    description: data.frontmatter.description || '',
                    category: data.frontmatter.category || '技术专栏',
                    tagsText: Array.isArray(data.frontmatter.tags) ? data.frontmatter.tags.join(', ') : '',
                    relatedProject: data.frontmatter.relatedProject || '',
                    featured: Boolean(data.frontmatter.featured)
                });
            }
        } catch (err) {
            message.error(err?.message || '生成博客 MDX 预览失败');
        } finally {
            setLoading(false);
        }
    }, [noteId]);

    useEffect(() => {
        if (!open || !noteId) return;
        setActiveTab('export');
        setPublishResult(null);
        refreshPreview();
        getBlogPublishConfig()
            .then(res => {
                const cfg = res?.data || res;
                if (cfg) {
                    setBlogConfig(prev => ({ ...prev, ...cfg, githubToken: '' }));
                }
            })
            .catch(() => {});
    }, [open, noteId, refreshPreview]);

    const buildPayload = () => ({
        title: form.title.trim() || noteTitle,
        slug: form.slug.trim(),
        description: form.description.trim(),
        category: form.category.trim() || '技术专栏',
        tags: form.tagsText.split(/[,，]/).map(s => s.trim()).filter(Boolean),
        relatedProject: form.relatedProject.trim(),
        featured: form.featured
    });

    const handleRegeneratePreview = () => {
        refreshPreview(buildPayload());
    };

    const handleCopyMdx = () => {
        if (!previewData?.mdx) return;
        copyTextToClipboard(previewData.mdx).then(() => {
            message.success('规范 MDX（含 Frontmatter）已复制到剪贴板');
        });
    };

    const handleDownloadMdx = () => {
        if (!previewData?.mdx) return;
        const blob = new Blob([previewData.mdx], { type: 'text/mdx;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = previewData.fileName || `${form.slug || 'post'}.mdx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        message.success(`已导出 ${previewData.fileName}`);
    };

    const handleSaveBlogConfig = async () => {
        setSavingConfig(true);
        try {
            const res = await updateBlogPublishConfig({
                repoOwner: blogConfig.repoOwner,
                repoName: blogConfig.repoName,
                branch: blogConfig.branch,
                contentDir: blogConfig.contentDir,
                siteUrl: blogConfig.siteUrl,
                ...(blogConfig.githubToken.trim() ? { githubToken: blogConfig.githubToken.trim() } : {})
            });
            const saved = res?.data || res;
            setBlogConfig(prev => ({ ...prev, ...saved, githubToken: '' }));
            message.success('Personal-Blog GitHub 推送配置已加密保存');
        } catch (err) {
            message.error(err?.message || '保存博客推送配置失败');
        } finally {
            setSavingConfig(false);
        }
    };

    const handlePublishGithub = async () => {
        if (!noteId) return;
        setPublishing(true);
        try {
            const res = await publishNoteToPersonalBlog(noteId, buildPayload());
            const data = res?.data || res;
            setPublishResult(data);
            message.success(
                data.action === 'updated'
                    ? `已更新推送至 ${data.repoFullName} (${data.targetPath})`
                    : `已发布新文章至 ${data.repoFullName} (${data.targetPath})`
            );
        } catch (err) {
            message.error(err?.message || '推送至 Personal-Blog 仓库失败');
        } finally {
            setPublishing(false);
        }
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={860}
            centered
            wrapClassName="cn-heavy-modal-wrap"
            destroyOnClose
            title={
                <div className="cn-heavy-modal-title">
                    <GlobalOutlined className="cn-heavy-title-icon" />
                    <span>发布 / 导出至个人博客（Personal-Blog）</span>
                    <span className="cn-heavy-badge">Astro 5 MDX</span>
                </div>
            }
            footer={
                <div className="cn-heavy-modal-footer">
                    <Button onClick={onClose}>关闭</Button>
                    <div className="cn-heavy-footer-right">
                        <Button icon={<CopyOutlined />} disabled={!previewData?.mdx} onClick={handleCopyMdx}>
                            复制 MDX
                        </Button>
                        <Button icon={<DownloadOutlined />} disabled={!previewData?.mdx} onClick={handleDownloadMdx}>
                            下载 .mdx
                        </Button>
                        <Button
                            type="primary"
                            icon={<CloudUploadOutlined />}
                            loading={publishing}
                            disabled={!previewData?.mdx || !blogConfig.hasGithubToken}
                            onClick={handlePublishGithub}
                            title={blogConfig.hasGithubToken ? '通过 GitHub API 直推仓库' : '请先在「GitHub 仓库配置」标签页保存 Token'}
                        >
                            直推 Personal-Blog 仓库
                        </Button>
                    </div>
                </div>
            }
        >
            <Spin spinning={loading}>
                <div className="publish-blog-body">
                    <Tabs
                        size="small"
                        activeKey={activeTab}
                        onChange={setActiveTab}
                        className="publish-blog-tabs"
                        items={[
                            {
                                key: 'export',
                                label: (
                                    <span className="blog-tab-label">
                                        <FileMarkdownOutlined />
                                        <span>文章元数据与 MDX 预览</span>
                                    </span>
                                ),
                                children: (
                                    <div className="blog-export-pane">
                                        <div className="blog-form-grid">
                                            <div className="blog-field blog-field-span2">
                                                <label>文章标题 (title)</label>
                                                <Input
                                                    size="small"
                                                    value={form.title}
                                                    onChange={e => setForm(prev => ({ ...prev, title: e.target.value }))}
                                                    onBlur={handleRegeneratePreview}
                                                />
                                            </div>
                                            <div className="blog-field">
                                                <label>英文 URL Slug（文件名）</label>
                                                <Input
                                                    size="small"
                                                    value={form.slug}
                                                    onChange={e => setForm(prev => ({ ...prev, slug: e.target.value }))}
                                                    onBlur={handleRegeneratePreview}
                                                    placeholder="e.g. cloud-notes-stage3-arch"
                                                />
                                            </div>
                                            <div className="blog-field">
                                                <label>专栏分类 (category)</label>
                                                <Input
                                                    size="small"
                                                    value={form.category}
                                                    onChange={e => setForm(prev => ({ ...prev, category: e.target.value }))}
                                                    onBlur={handleRegeneratePreview}
                                                />
                                            </div>
                                            <div className="blog-field">
                                                <label>标签（逗号分隔 tags）</label>
                                                <Input
                                                    size="small"
                                                    value={form.tagsText}
                                                    onChange={e => setForm(prev => ({ ...prev, tagsText: e.target.value }))}
                                                    onBlur={handleRegeneratePreview}
                                                />
                                            </div>
                                            <div className="blog-field">
                                                <label>关联作品标识 (relatedProject)</label>
                                                <Input
                                                    size="small"
                                                    value={form.relatedProject}
                                                    onChange={e => setForm(prev => ({ ...prev, relatedProject: e.target.value }))}
                                                    onBlur={handleRegeneratePreview}
                                                    placeholder="可选，如 cloud-notes"
                                                />
                                            </div>
                                            <div className="blog-field blog-field-span2">
                                                <label>SEO 摘要 (description)</label>
                                                <Input
                                                    size="small"
                                                    value={form.description}
                                                    onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
                                                    onBlur={handleRegeneratePreview}
                                                />
                                            </div>
                                            <div className="blog-field blog-field-switch">
                                                <label>首页精选 (featured)</label>
                                                <Switch
                                                    size="small"
                                                    checked={form.featured}
                                                    onChange={checked => {
                                                        setForm(prev => ({ ...prev, featured: checked }));
                                                        refreshPreview({ ...buildPayload(), featured: checked });
                                                    }}
                                                />
                                            </div>
                                        </div>

                                        {publishResult && (
                                            <div className="blog-publish-success-banner">
                                                <span>
                                                    已同步至 <code>{publishResult.targetPath}</code>（分支 {publishResult.branch}）
                                                </span>
                                                <div className="banner-links">
                                                    {publishResult.commitUrl && (
                                                        <a href={publishResult.commitUrl} target="_blank" rel="noopener noreferrer">
                                                            查看 Commit
                                                        </a>
                                                    )}
                                                    <a href={publishResult.blogArticleUrl} target="_blank" rel="noopener noreferrer">
                                                        文章链接
                                                    </a>
                                                </div>
                                            </div>
                                        )}

                                        <div className="blog-mdx-preview-header">
                                            <span className="blog-mdx-path-label" title={previewData?.targetPath || ''}>
                                                MDX 源码预览（目标路径：<code>{previewData?.targetPath || 'src/content/blog/...'}</code>）
                                            </span>
                                            <Button size="small" onClick={handleRegeneratePreview}>刷新预览</Button>
                                        </div>
                                        <pre className="blog-mdx-code-box">{previewData?.mdx || '正在生成规范 Astro MDX...'}</pre>
                                    </div>
                                )
                            },
                            {
                                key: 'github-config',
                                label: (
                                    <span className="blog-tab-label">
                                        <SettingOutlined />
                                        <span>GitHub 直推配置</span>
                                        {blogConfig.hasGithubToken ? (
                                            <Tag color="green">已配置 {blogConfig.tokenPrefix}</Tag>
                                        ) : (
                                            <Tag>未配置</Tag>
                                        )}
                                    </span>
                                ),
                                children: (
                                    <div className="blog-github-config-panel">
                                        <div className="blog-github-config-grid">
                                            <Input
                                                addonBefore="Owner"
                                                value={blogConfig.repoOwner}
                                                onChange={e => setBlogConfig(prev => ({ ...prev, repoOwner: e.target.value }))}
                                            />
                                            <Input
                                                addonBefore="Repo"
                                                value={blogConfig.repoName}
                                                onChange={e => setBlogConfig(prev => ({ ...prev, repoName: e.target.value }))}
                                            />
                                            <Input
                                                addonBefore="Branch"
                                                value={blogConfig.branch}
                                                onChange={e => setBlogConfig(prev => ({ ...prev, branch: e.target.value }))}
                                            />
                                            <Input
                                                addonBefore="目录"
                                                value={blogConfig.contentDir}
                                                onChange={e => setBlogConfig(prev => ({ ...prev, contentDir: e.target.value }))}
                                            />
                                            <Input
                                                className="config-span-2"
                                                addonBefore="博客域名"
                                                value={blogConfig.siteUrl}
                                                onChange={e => setBlogConfig(prev => ({ ...prev, siteUrl: e.target.value }))}
                                            />
                                            <Input.Password
                                                className="config-span-full"
                                                addonBefore="GitHub PAT"
                                                value={blogConfig.githubToken}
                                                onChange={e => setBlogConfig(prev => ({ ...prev, githubToken: e.target.value }))}
                                                placeholder={blogConfig.hasGithubToken ? '留空保留已加密令牌，填写可覆盖更新' : '仅需目标博客仓库 Contents 读写权限'}
                                            />
                                        </div>
                                        <div className="blog-github-config-actions">
                                            <span className="blog-github-security-hint">
                                                GitHub PAT 经服务端 AES-256-GCM 加密落库，永不明文回传；零知识加密安全箱笔记禁止导出。
                                            </span>
                                            <Button
                                                type="primary"
                                                loading={savingConfig}
                                                onClick={handleSaveBlogConfig}
                                            >
                                                加密保存 GitHub 配置
                                            </Button>
                                        </div>
                                    </div>
                                )
                            }
                        ]}
                    />
                </div>
            </Spin>
        </Modal>
    );
};

export default PublishToBlogModal;

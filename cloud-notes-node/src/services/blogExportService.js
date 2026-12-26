const crypto = require('crypto');
const config = require('../config');
const Note = require('../models/Note');
const User = require('../models/User');
const AppError = require('../utils/AppError');

const DEFAULT_BLOG_SITE_URL = 'https://blog.yanggenbwebsite.site';
const DEFAULT_BLOG_REPO_OWNER = 'qwe6802557';
const DEFAULT_BLOG_REPO_NAME = 'Personal-Blog';
const DEFAULT_BLOG_BRANCH = 'master';
const DEFAULT_BLOG_CONTENT_DIR = 'src/content/blog';
const ENC_PREFIX = 'enc:v1:';

function deriveTokenKey() {
    return crypto
        .createHash('sha256')
        .update(`${config.sessionKey || 'cloud_notes_blog'}:github_pat_v1`)
        .digest();
}

function encryptSecret(plain) {
    if (!plain) return '';
    if (plain.startsWith(ENC_PREFIX)) return plain;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveTokenKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${ENC_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(stored) {
    if (!stored) return '';
    if (!stored.startsWith(ENC_PREFIX)) return stored;
    const parts = stored.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 3) return '';
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        deriveTokenKey(),
        Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final()
    ]);
    return decrypted.toString('utf8');
}

function maskToken(token) {
    if (!token) return '';
    return token.length > 10
        ? `${token.slice(0, 6)}...${token.slice(-4)}`
        : '••••••••';
}

function escapeYamlString(val) {
    return JSON.stringify(String(val || '').replace(/\r?\n/g, ' ').trim());
}

function sanitizeSlug(raw, fallbackTitle = '') {
    const base = String(raw || fallbackTitle || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64);

    if (base.length >= 3) {
        return base;
    }
    const hash = crypto
        .createHash('sha1')
        .update(String(fallbackTitle || Date.now()))
        .digest('hex')
        .slice(0, 8);
    return `note-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${hash}`;
}

function estimateReadingMinutes(markdown) {
    const clean = String(markdown || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/[#*_`>\[\]()|-]/g, ' ');
    const zhChars = (clean.match(/[\u4e00-\u9fa5]/g) || []).length;
    const latinWords = (clean.match(/[a-zA-Z0-9]+/g) || []).length;
    return Math.max(1, Math.ceil((zhChars + latinWords * 1.5) / 360));
}

function deriveSummary(markdown, title) {
    const lines = String(markdown || '')
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
        .replace(/```[\s\S]*?```/g, '')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l && !l.startsWith('#') && !l.startsWith('![') && !l.startsWith('---') && !l.startsWith('|'));

    const candidate = lines
        .slice(0, 3)
        .join(' ')
        .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
        .replace(/\[\[([^\]]+)\]\]/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`>]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    return (candidate || title || '个人技术笔记归档').slice(0, 150);
}

/**
 * 将云笔记 Markdown 转换为严格兼容 Astro 5 MDX 编译器规范的正文：
 * - 保留围栏代码块与行内代码原样不动
 * - 清洗 [[双链]] 与非代码区孤立大括号，避免 Astro MDX 将其解析为非法 JSX 表达式
 * - 自动将站内相对图片路径 /uploads/... 改写为公网绝对 HTTPS 地址
 */
function transformMarkdownBodyForAstroMdx(markdown, publicOrigin) {
    const origin = (publicOrigin || config.publicBaseUrl || 'https://notes.yanggenbwebsite.site').replace(/\/+$/, '');
    const stripped = String(markdown || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    const lines = stripped.split(/\r?\n/);
    const out = [];
    let inFence = false;

    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
            inFence = !inFence;
            out.push(line);
            continue;
        }
        if (inFence) {
            out.push(line);
            continue;
        }

        // 按行内代码分段处理，仅在非代码区清洗双链、图片路径与裸大括号
        const segments = line.split(/(`[^`]*`)/g);
        const processed = segments.map((seg, idx) => {
            if (idx % 2 === 1) return seg;
            let text = seg;
            text = text.replace(/!\[([^\]]*)\]\((\/uploads\/[^)\s]+)\)/g, (_, alt, relPath) => {
                return `![${alt}](${origin}${relPath})`;
            });
            text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '**$2**');
            text = text.replace(/\[\[([^\]]+)\]\]/g, '**$1**');
            // 保护裸 autolink <https://...> 转为标准 Markdown 链接
            text = text.replace(/<(https?:\/\/[^>\s]+)>/g, '[$1]($1)');
            // 转义孤立花括号，防止 MDX 触发 JSX 表达式解析错误
            text = text.replace(/(?<!\\)([{}])/g, '\\$1');
            return text;
        }).join('');

        out.push(processed);
    }

    return out.join('\n').trim();
}

/**
 * 组装严格匹配 Personal-Blog src/content.config.ts blog Schema 的完整 MDX 文本
 */
function buildAstroBlogMdx({ note, overrides = {}, publicOrigin }) {
    const title = (overrides.title || note.title || '未命名文章').trim();
    const description = (overrides.description || deriveSummary(note.content, title)).trim();
    const today = new Date().toISOString().slice(0, 10);
    const pubDate = /^\d{4}-\d{2}-\d{2}$/.test(String(overrides.pubDate || '').trim())
        ? String(overrides.pubDate).trim()
        : today;
    const updatedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(overrides.updatedDate || '').trim())
        ? String(overrides.updatedDate).trim()
        : '';
    const category = (overrides.category || '技术专栏').trim();
    const rawTags = Array.isArray(overrides.tags)
        ? overrides.tags
        : String(overrides.tags || '').split(/[,，]/);
    const tags = Array.from(new Set(rawTags.map(t => String(t).trim()).filter(Boolean))).slice(0, 8);
    if (tags.length === 0) tags.push('工程实践');

    const body = transformMarkdownBodyForAstroMdx(note.content || '', publicOrigin);
    const readingMinutes = Number.isInteger(Number(overrides.readingMinutes)) && Number(overrides.readingMinutes) > 0
        ? Number(overrides.readingMinutes)
        : estimateReadingMinutes(body);
    const featured = Boolean(overrides.featured);
    const relatedProject = typeof overrides.relatedProject === 'string' && overrides.relatedProject.trim()
        ? overrides.relatedProject.trim()
        : '';
    const slug = sanitizeSlug(overrides.slug, title);

    const fmLines = [
        '---',
        `title: ${escapeYamlString(title)}`,
        `description: ${escapeYamlString(description)}`,
        `pubDate: ${pubDate}`
    ];
    if (updatedDate) {
        fmLines.push(`updatedDate: ${updatedDate}`);
    }
    fmLines.push(
        `category: ${escapeYamlString(category)}`,
        `tags: [${tags.map(escapeYamlString).join(', ')}]`,
        `readingMinutes: ${readingMinutes}`,
        `featured: ${featured ? 'true' : 'false'}`
    );
    if (relatedProject) {
        fmLines.push(`relatedProject: ${escapeYamlString(relatedProject)}`);
    }
    fmLines.push('---', '', body, '');

    return {
        slug,
        fileName: `${slug}.mdx`,
        frontmatter: {
            title,
            description,
            pubDate,
            ...(updatedDate ? { updatedDate } : {}),
            category,
            tags,
            readingMinutes,
            featured,
            ...(relatedProject ? { relatedProject } : {})
        },
        mdx: fmLines.join('\n')
    };
}

async function loadNonEncryptedNoteForBlog(userId, noteId) {
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false, type: 'note' })
        .populate('notebookId', 'name isEncrypted')
        .lean();
    if (!note) {
        throw new AppError('目标笔记不存在', 404);
    }
    if (note.isEncrypted || note.notebookId?.isEncrypted) {
        throw new AppError('零知识加密安全箱中的笔记严禁导出或发布至公开博客', 403);
    }
    return note;
}

exports.getBlogPublishConfig = async userId => {
    const user = await User.findById(userId).select('+blogIntegration.githubToken').lean();
    const cfg = user?.blogIntegration || {};
    return {
        repoOwner: cfg.repoOwner || DEFAULT_BLOG_REPO_OWNER,
        repoName: cfg.repoName || DEFAULT_BLOG_REPO_NAME,
        branch: cfg.branch || DEFAULT_BLOG_BRANCH,
        contentDir: cfg.contentDir || DEFAULT_BLOG_CONTENT_DIR,
        siteUrl: cfg.siteUrl || DEFAULT_BLOG_SITE_URL,
        hasGithubToken: Boolean(cfg.githubToken),
        tokenPrefix: cfg.tokenPrefix || ''
    };
};

exports.updateBlogPublishConfig = async (userId, payload = {}) => {
    const user = await User.findById(userId).select('+blogIntegration.githubToken');
    if (!user) throw new AppError('用户不存在', 404);

    const prev = user.blogIntegration || {};
    const repoOwner = String(payload.repoOwner || prev.repoOwner || DEFAULT_BLOG_REPO_OWNER).trim();
    const repoName = String(payload.repoName || prev.repoName || DEFAULT_BLOG_REPO_NAME).trim();
    const branch = String(payload.branch || prev.branch || DEFAULT_BLOG_BRANCH).trim();
    const contentDir = String(payload.contentDir || prev.contentDir || DEFAULT_BLOG_CONTENT_DIR)
        .trim()
        .replace(/^\/+|\/+$/g, '');
    const siteUrl = String(payload.siteUrl || prev.siteUrl || DEFAULT_BLOG_SITE_URL)
        .trim()
        .replace(/\/+$/, '');

    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(repoOwner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repoName)) {
        throw new AppError('GitHub 仓库拥有者或仓库名称格式不正确', 400);
    }
    if (!/^[a-zA-Z0-9/_.-]{1,80}$/.test(branch)) {
        throw new AppError('GitHub 目标分支名格式不正确', 400);
    }

    let nextToken = prev.githubToken || '';
    let nextPrefix = prev.tokenPrefix || '';
    if (payload.clearToken) {
        nextToken = '';
        nextPrefix = '';
    } else if (typeof payload.githubToken === 'string' && payload.githubToken.trim()) {
        const raw = payload.githubToken.trim();
        nextToken = encryptSecret(raw);
        nextPrefix = maskToken(raw);
    }

    user.blogIntegration = {
        repoOwner,
        repoName,
        branch,
        contentDir: contentDir || DEFAULT_BLOG_CONTENT_DIR,
        siteUrl: siteUrl || DEFAULT_BLOG_SITE_URL,
        githubToken: nextToken,
        tokenPrefix: nextPrefix
    };
    await user.save();

    return {
        repoOwner: user.blogIntegration.repoOwner,
        repoName: user.blogIntegration.repoName,
        branch: user.blogIntegration.branch,
        contentDir: user.blogIntegration.contentDir,
        siteUrl: user.blogIntegration.siteUrl,
        hasGithubToken: Boolean(user.blogIntegration.githubToken),
        tokenPrefix: user.blogIntegration.tokenPrefix
    };
};

exports.previewNoteAsBlogMdx = async (userId, noteId, overrides = {}) => {
    const note = await loadNonEncryptedNoteForBlog(userId, noteId);
    const blogCfg = await exports.getBlogPublishConfig(userId);
    const built = buildAstroBlogMdx({
        note,
        overrides,
        publicOrigin: config.publicBaseUrl
    });
    return {
        ...built,
        targetPath: `${blogCfg.contentDir}/${built.fileName}`,
        blogArticleUrl: `${blogCfg.siteUrl}/blog/${built.slug}`,
        hasGithubToken: blogCfg.hasGithubToken,
        repoFullName: `${blogCfg.repoOwner}/${blogCfg.repoName}`
    };
};

/**
 * 将规范 MDX 直推至 Personal-Blog GitHub 仓库（通过 Contents API 幂等创建或覆盖更新）
 */
exports.publishNoteToPersonalBlog = async (userId, noteId, payload = {}, fetchImpl = fetch) => {
    const note = await loadNonEncryptedNoteForBlog(userId, noteId);
    const user = await User.findById(userId).select('+blogIntegration.githubToken').lean();
    const cfg = user?.blogIntegration || {};
    const token = decryptSecret(cfg.githubToken || '');

    if (!token) {
        throw new AppError('尚未配置 Personal-Blog 的 GitHub 发布令牌，请先保存 GitHub Token 或使用本地导出 .mdx', 400);
    }

    const repoOwner = cfg.repoOwner || DEFAULT_BLOG_REPO_OWNER;
    const repoName = cfg.repoName || DEFAULT_BLOG_REPO_NAME;
    const branch = cfg.branch || DEFAULT_BLOG_BRANCH;
    const contentDir = (cfg.contentDir || DEFAULT_BLOG_CONTENT_DIR).replace(/^\/+|\/+$/g, '');
    const siteUrl = (cfg.siteUrl || DEFAULT_BLOG_SITE_URL).replace(/\/+$/, '');

    const built = buildAstroBlogMdx({
        note,
        overrides: payload,
        publicOrigin: config.publicBaseUrl
    });
    const repoFilePath = `${contentDir}/${built.fileName}`;
    const apiBase = `https://api.github.com/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/${repoFilePath.split('/').map(encodeURIComponent).join('/')}`;
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Cloud-Notes-Blog-Publisher'
    };

    // 先检查目标文件是否已存在，若存在携带 sha 实现幂等更新
    let existingSha = null;
    const headRes = await fetchImpl(`${apiBase}?ref=${encodeURIComponent(branch)}`, {
        method: 'GET',
        headers
    });
    if (headRes.status === 200) {
        const existingJson = await headRes.json();
        existingSha = existingJson?.sha || null;
    } else if (headRes.status !== 404) {
        const errBody = await headRes.text();
        throw new AppError(`读取 GitHub 仓库状态失败 (HTTP ${headRes.status}): ${errBody.slice(0, 160)}`, 502);
    }

    const commitMessage = existingSha
        ? `docs(blog): 更新文章《${built.frontmatter.title}》`
        : `feat(blog): 发布文章《${built.frontmatter.title}》`;

    const putRes = await fetchImpl(apiBase, {
        method: 'PUT',
        headers: {
            ...headers,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            message: commitMessage,
            content: Buffer.from(built.mdx, 'utf8').toString('base64'),
            branch,
            ...(existingSha ? { sha: existingSha } : {})
        })
    });

    const putText = await putRes.text();
    let putJson = null;
    try {
        putJson = putText ? JSON.parse(putText) : null;
    } catch {
        putJson = null;
    }

    if (!putRes.ok) {
        throw new AppError(
            putJson?.message
                ? `GitHub 发布被拒绝：${putJson.message}`
                : `GitHub 发布失败 (HTTP ${putRes.status})`,
            putRes.status === 401 || putRes.status === 403 ? 400 : 502
        );
    }

    return {
        action: existingSha ? 'updated' : 'created',
        slug: built.slug,
        fileName: built.fileName,
        targetPath: repoFilePath,
        branch,
        repoFullName: `${repoOwner}/${repoName}`,
        commitSha: putJson?.commit?.sha || '',
        commitUrl: putJson?.commit?.html_url || '',
        fileUrl: putJson?.content?.html_url || '',
        blogArticleUrl: `${siteUrl}/blog/${built.slug}`
    };
};

exports._internals = {
    encryptSecret,
    decryptSecret,
    sanitizeSlug,
    estimateReadingMinutes,
    transformMarkdownBodyForAstroMdx,
    buildAstroBlogMdx
};

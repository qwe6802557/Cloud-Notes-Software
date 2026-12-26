const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Note = require('../src/models/Note');
const User = require('../src/models/User');
const blogExportService = require('../src/services/blogExportService');
const aichatToolsBridgeService = require('../src/services/aichatToolsBridgeService');

const origNoteFindOne = Note.findOne;
const origUserFindById = User.findById;

describe('Stage 3: Personal-Blog MDX 转换发布与 AI-Chat 工具桥接', () => {
    afterEach(() => {
        Note.findOne = origNoteFindOne;
        User.findById = origUserFindById;
    });

    it('buildAstroBlogMdx 应生成严格兼容 Astro content.config.ts 的 Frontmatter 并转义双链、大括号与图片路径', () => {
        const built = blogExportService._internals.buildAstroBlogMdx({
            note: {
                title: 'Cloud-Notes 阶段三架构演进',
                content: `## 概览
参考 [[双链笔记|MCP 架构]] 与 [[独立双链]]，对象语法 {foo: bar} 需转义。

![架构图](/uploads/notes/arch.png)

\`\`\`js
const obj = { keepUnescaped: true };
\`\`\`

详见 <https://notes.yanggenbwebsite.site>`
            },
            overrides: {
                slug: 'stage3-architecture',
                category: '全栈架构',
                tags: ['MCP', 'Astro'],
                relatedProject: 'cloud-notes',
                pubDate: '2026-12-26'
            },
            publicOrigin: 'https://notes.yanggenbwebsite.site'
        });

        assert.equal(built.slug, 'stage3-architecture');
        assert.equal(built.fileName, 'stage3-architecture.mdx');
        assert.match(built.mdx, /^---\ntitle: "Cloud-Notes 阶段三架构演进"/);
        assert.match(built.mdx, /pubDate: 2026-12-26/);
        assert.match(built.mdx, /tags: \["MCP", "Astro"\]/);
        assert.match(built.mdx, /relatedProject: "cloud-notes"/);
        assert.match(built.mdx, /\*\*MCP 架构\*\*/);
        assert.match(built.mdx, /\\\{foo: bar\\\}/);
        assert.match(built.mdx, /const obj = \{ keepUnescaped: true \};/);
        assert.match(built.mdx, /!\[架构图\]\(https:\/\/notes\.yanggenbwebsite\.site\/uploads\/notes\/arch\.png\)/);
        assert.match(built.mdx, /\[https:\/\/notes\.yanggenbwebsite\.site\]\(https:\/\/notes\.yanggenbwebsite\.site\)/);
    });

    it('加密安全箱中的笔记严禁预览或发布至公开博客（返回 403）', async () => {
        Note.findOne = () => ({
            populate: () => ({
                lean: async () => ({
                    _id: 'n-enc-1',
                    title: '绝密记录',
                    content: 'ciphertext',
                    isEncrypted: true,
                    notebookId: { name: '安全箱', isEncrypted: true }
                })
            })
        });

        await assert.rejects(
            () => blogExportService.previewNoteAsBlogMdx('u1', 'n-enc-1', {}),
            err => err.statusCode === 403 && /加密安全箱/.test(err.message)
        );
    });

    it('publishNoteToPersonalBlog 应使用 AES-256-GCM 解密 GitHub Token 并幂等覆盖已有文章', async () => {
        const encrypted = blogExportService._internals.encryptSecret('github_pat_demo_1234567890');
        assert.ok(encrypted.startsWith('enc:v1:'));
        assert.equal(
            blogExportService._internals.decryptSecret(encrypted),
            'github_pat_demo_1234567890'
        );

        Note.findOne = () => ({
            populate: () => ({
                lean: async () => ({
                    _id: 'n-pub-1',
                    title: 'Stage 3 Notes',
                    content: '## 正文\n测试同步至 Personal-Blog 仓库。',
                    isEncrypted: false,
                    notebookId: { name: '默认笔记本', isEncrypted: false }
                })
            })
        });
        User.findById = () => ({
            select: () => ({
                lean: async () => ({
                    blogIntegration: {
                        repoOwner: 'qwe6802557',
                        repoName: 'Personal-Blog',
                        branch: 'master',
                        contentDir: 'src/content/blog',
                        siteUrl: 'https://blog.yanggenbwebsite.site',
                        githubToken: encrypted,
                        tokenPrefix: 'github...7890'
                    }
                })
            })
        });

        const calls = [];
        const mockFetch = async (url, opts) => {
            calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null });
            if (opts.method === 'GET') {
                return { status: 200, ok: true, json: async () => ({ sha: 'old_sha_999' }) };
            }
            return {
                status: 200,
                ok: true,
                text: async () => JSON.stringify({
                    commit: { sha: 'new_sha_123', html_url: 'https://github.com/qwe6802557/Personal-Blog/commit/new_sha_123' },
                    content: { html_url: 'https://github.com/qwe6802557/Personal-Blog/blob/master/src/content/blog/stage-3-notes.mdx' }
                })
            };
        };

        const published = await blogExportService.publishNoteToPersonalBlog(
            'u1',
            'n-pub-1',
            { slug: 'stage-3-notes', category: '工程实战', tags: ['Node.js'] },
            mockFetch
        );

        assert.equal(published.action, 'updated');
        assert.equal(published.commitSha, 'new_sha_123');
        assert.equal(published.blogArticleUrl, 'https://blog.yanggenbwebsite.site/blog/stage-3-notes');
        assert.equal(calls.length, 2);
        assert.equal(calls[1].body.sha, 'old_sha_999');
    });

    it('aichatToolsBridgeService 应将 PPT 签名链接包装为云笔记同源代理路径并校验音频文件名格式', () => {
        const enriched = aichatToolsBridgeService._internals.enrichPptJobUrls({
            jobId: 'gwppt_0123456789abcdef',
            status: 'completed',
            result: {
                presentationId: 'ppt_abc12345',
                previewPath: '/files/generated/ppt_abc12345/preview?expires=9999&signature=sig1',
                downloadPath: '/files/generated/ppt_abc12345/download?expires=9999&signature=sig2'
            }
        });

        assert.equal(
            enriched.result.localPreviewUrl,
            '/api/ai/tools/ppt-asset/ppt_abc12345/preview?expires=9999&signature=sig1'
        );
        assert.equal(
            enriched.result.localDownloadUrl,
            '/api/ai/tools/ppt-asset/ppt_abc12345/download?expires=9999&signature=sig2'
        );
        assert.equal(aichatToolsBridgeService._internals.SAFE_AUDIO_FILENAME_RE.test('tts_gw_0123456789abcdef.mp3'), true);
        assert.equal(aichatToolsBridgeService._internals.SAFE_AUDIO_FILENAME_RE.test('../secret.mp3'), false);
    });
});

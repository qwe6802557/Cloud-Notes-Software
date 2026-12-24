let cachedHljs = null;

/**
 * 轻量按需代码高亮插件：仅在正文包含非 Mermaid 代码块时动态加载 highlight.js/lib/common（36 种主力语言）
 */
export default function selectiveHighlightPlugin() {
    return {
        viewerEffect({ markdownBody }) {
            const codeNodes = markdownBody.querySelectorAll('pre > code:not(.language-mermaid)');
            if (codeNodes.length === 0) {
                return;
            }
            (async () => {
                if (!cachedHljs) {
                    const mod = await import('highlight.js/lib/common');
                    cachedHljs = mod.default || mod;
                }
                codeNodes.forEach(el => {
                    if (el.dataset.highlighted === 'yes') {
                        return;
                    }
                    cachedHljs.highlightElement(el);
                });
            })();
        }
    };
}

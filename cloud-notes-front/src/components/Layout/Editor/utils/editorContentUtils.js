/**
 * editorContentUtils.js - 编辑器纯内容计算、导出 HTML 拼装与反向回织插入计算工具
 */

import { sanitizeDownloadFileName } from '@/utils/formatters';

export const calculateContentAnalytics = text => {
    if (!text) {
        return {
            chineseChars: 0,
            englishWords: 0,
            punctuationChars: 0,
            totalChars: 0,
            lines: 0,
            readingTimeMinutes: 0,
            effectiveWords: 0
        };
    }

    const lines = text.split('\n').length;
    const totalChars = text.length;
    const chineseMatch = text.match(/[\u4e00-\u9fa5]/g);
    const chineseChars = chineseMatch ? chineseMatch.length : 0;

    const textWithoutChinese = text.replace(/[\u4e00-\u9fa5]/g, ' ');
    const wordsMatch = textWithoutChinese.trim().split(/\s+/).filter(Boolean);
    const englishWords = wordsMatch.length;

    const punctuationMatch = text.match(/[，。！？、；：“”‘’（）《》【】…—.,!?;:'"()[\]{}]/g);
    const punctuationChars = punctuationMatch ? punctuationMatch.length : 0;

    const effectiveWords = chineseChars + englishWords;
    const readingTimeMinutes = Math.max(1, Math.ceil(effectiveWords / 300));

    return {
        chineseChars,
        englishWords,
        punctuationChars,
        totalChars,
        lines,
        readingTimeMinutes,
        effectiveWords
    };
};

export const createImageMarkdown = ({ url, alt, title }) => {
    const safeAlt = alt || 'image';
    const safeTitle = title ? ` "${title}"` : '';
    return `![${safeAlt}](${url}${safeTitle})`;
};

export const createUploadPlaceholder = (fileName, token) => {
    return `[[图片上传中:${fileName}:${token}]]`;
};

export const createMarkdownFileName = title => {
    return `${sanitizeDownloadFileName(title, '未命名笔记')}.md`;
};

export const createHtmlFileName = title => {
    return createMarkdownFileName(title).replace(/\.md$/i, '.html');
};

export const escapeHtmlText = text => String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const createExportHtmlDocument = ({ title, bodyHtml }) => {
    const documentTitle = escapeHtmlText(title || '未命名笔记');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${documentTitle}</title>
  <style>
    body {
      margin: 0;
      padding: 40px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #1f1f1f;
      background: #ffffff;
      line-height: 1.75;
    }
    .markdown-body {
      max-width: 900px;
      margin: 0 auto;
      font-size: 16px;
    }
    .markdown-body img {
      max-width: 100%;
      height: auto;
    }
    .markdown-body pre {
      overflow: auto;
      padding: 16px;
      background: #f6f8fa;
      border-radius: 8px;
    }
    .markdown-body code {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
    }
    .markdown-body table {
      border-collapse: collapse;
      width: 100%;
    }
    .markdown-body th,
    .markdown-body td {
      border: 1px solid #d0d7de;
      padding: 8px 12px;
    }
    .markdown-body blockquote {
      margin: 0;
      padding-left: 16px;
      color: #57606a;
      border-left: 4px solid #d0d7de;
    }
  </style>
</head>
<body>
  <article class="markdown-body">
    ${bodyHtml}
  </article>
</body>
</html>`;
};

/**
 * 计算反向链接回织插入点与增量文本，供 CodeMirror 精准插入与纯文本回写共用
 */
export const computeBacklinkWeavePlan = (currentDoc = '', items = []) => {
    const doc = String(currentDoc || '');
    const unweavedItems = (items || []).filter(item => {
        if (!item?.title) return false;
        return !doc.includes(`[[${item.title}]]`);
    });

    if (unweavedItems.length === 0) {
        return { unweavedItems: [], insertIndex: doc.length, textToInsert: '', nextContent: doc };
    }

    const linesToInsert = unweavedItems
        .map(item => {
            const cleanSnippet = (item.contextSnippet || '')
                .replace(/==([^=]+)==/g, '$1')
                .replace(/[\r\n]+/g, ' ')
                .trim();
            const snippetText = cleanSnippet ? ` - ${cleanSnippet}` : '';
            return `- [[${item.title}]]${snippetText}`;
        })
        .join('\n');

    const sectionHeader = '### 反向回织';
    const sectionIndex = doc.indexOf(sectionHeader);

    let insertIndex;
    let textToInsert;

    if (sectionIndex !== -1) {
        const afterSection = doc.slice(sectionIndex + sectionHeader.length);
        const nextSectionMatch = afterSection.search(/\n(?=#{1,3}\s|---\s*$)/);

        if (nextSectionMatch !== -1) {
            insertIndex = sectionIndex + sectionHeader.length + nextSectionMatch;
            textToInsert = `\n${linesToInsert}`;
        } else {
            insertIndex = doc.length;
            const needsLeadingNewline = !doc.endsWith('\n');
            textToInsert = `${needsLeadingNewline ? '\n' : ''}${linesToInsert}\n`;
        }
    } else {
        insertIndex = doc.length;
        const padding = doc.endsWith('\n\n') ? '' : doc.endsWith('\n') ? '\n' : '\n\n';
        textToInsert = `${padding}---\n${sectionHeader}\n${linesToInsert}\n`;
    }

    const nextContent = doc.slice(0, insertIndex) + textToInsert + doc.slice(insertIndex);
    return { unweavedItems, insertIndex, textToInsert, nextContent };
};

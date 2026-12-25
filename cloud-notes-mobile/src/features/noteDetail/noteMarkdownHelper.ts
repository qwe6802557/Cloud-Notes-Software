import { cleanHeadingLabel } from '../../utils/noteSnippet';

export interface TocItem {
  level: number;
  text: string;
}

export interface BacklinkEntry {
  _id: string;
  title: string;
  snippet?: string;
  contextSnippet?: string;
  notebook?: { name?: string; color?: string };
  notebookId?: { name?: string; color?: string } | string;
}

export interface BacklinksState {
  backlinks: BacklinkEntry[];
  unresolvedMentions: BacklinkEntry[];
  totalCount: number;
}

/**
 * 提取 Markdown 正文中的 H1-H6 标题目录项
 */
export function extractTocItems(markdown: string): TocItem[] {
  if (!markdown) return [];
  const lines = markdown.split('\n');
  const items: TocItem[] = [];
  lines.forEach(line => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) {
      const cleaned = cleanHeadingLabel(match[2]);
      if (cleaned) {
        items.push({
          level: match[1].length,
          text: cleaned,
        });
      }
    }
  });
  return items;
}

/**
 * 将正文中 [[标题]] 或 [[标题|别名]] 转换为 wikilink:// 或 ghostlink:// 协议链接
 */
export function transformWikiLinksToMarkdown(
  rawContent: string,
  titleExists: (title: string) => boolean
): string {
  if (!rawContent) return '*该笔记暂无正文内容*';
  return rawContent.replace(/\[\[([^[\]\r\n]+)\]\]/g, (_match, p1: string) => {
    const raw = p1.trim();
    let title = raw;
    let alias = raw;
    if (raw.includes('|')) {
      const parts = raw.split('|');
      title = parts[0].trim();
      alias = parts.slice(1).join('|').trim() || title;
    }
    const protocol = titleExists(title) ? 'wikilink' : 'ghostlink';
    return `[${alias}](${protocol}://${encodeURIComponent(title)})`;
  });
}

/**
 * 提取 Markdown 正文内全部图片地址并拼接相对服务端域名
 */
export function extractMarkdownImages(rawContent: string, serverUrl?: string): string[] {
  if (!rawContent) return [];
  const regex = /!\[.*?\]\((.*?)\)/g;
  const images: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawContent)) !== null) {
    const rawTarget = match[1]?.trim();
    if (rawTarget) {
      const urlMatch = rawTarget.match(/^(?:<([^>]+)>|([^\s)"']+))/);
      let url = urlMatch ? urlMatch[1] || urlMatch[2] : rawTarget;
      if (url.startsWith('/') && serverUrl) {
        url = `${serverUrl.replace(/\/+$/, '')}${url}`;
      }
      images.push(url);
    }
  }
  return images;
}

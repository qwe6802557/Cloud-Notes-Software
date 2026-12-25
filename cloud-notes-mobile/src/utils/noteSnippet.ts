/**
 * 移动端笔记摘要、双链词元、时间格式化与标题 Emoji 清洗共享工具
 */

export interface ExcerptToken {
  type: 'text' | 'wikilink';
  value: string;
}

/** 从原始 Markdown 中清洗生成卡片摘要（保留 [[双链]] 标记） */
export function cleanMarkdownExcerpt(content?: string): string {
  if (!content || !content.trim()) return '';
  return content
    .slice(0, 420)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/!\[[^\]]*\]\([^)]*$/g, '[图片]')
    .replace(/!\[[^\]]*$/g, '[图片]')
    .replace(/(?:\[图片\]\s*){2,}/g, '[图片] ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/** 优先消费后端投影 excerpt，其次清洗正文内容 */
export function resolveNoteExcerpt(item: {
  excerpt?: string;
  snippet?: string;
  content?: string;
  isEncrypted?: boolean;
}): string {
  if (item.isEncrypted) return '';
  if (typeof item.excerpt === 'string' && item.excerpt.trim()) {
    return item.excerpt.trim();
  }
  if (typeof item.snippet === 'string' && item.snippet.trim()) {
    return cleanMarkdownExcerpt(item.snippet);
  }
  return cleanMarkdownExcerpt(item.content);
}

/** 将摘要按 [[双链]] 拆分为普通文本与钴蓝徽标词元 */
export function parseExcerptTokens(text: string): ExcerptToken[] {
  if (!text) return [];
  const tokens: ExcerptToken[] = [];
  const regex = /(\[\[[^\]\n]+\]\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    tokens.push({ type: 'wikilink', value: match[1] });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

/** 清洗真实数据标题开头的系统警告 Emoji，映射为语义标识供矢量图标渲染 */
export function parseDisplayTitle(rawTitle?: string): {
  title: string;
  isWarning: boolean;
} {
  const safe = (rawTitle || '').trim();
  const warningPrefix = /^(?:\u26A0\uFE0F?|\uD83D\uDEA8|\u2757)\s*/u;
  if (warningPrefix.test(safe)) {
    return {
      title: safe.replace(warningPrefix, '').trim() || safe,
      isWarning: true,
    };
  }
  return { title: safe, isWarning: false };
}

/** 对齐 Stitch 规范的等宽时间格式：当日 HH:mm，昨日「昨天」，其余 MM-DD */
export function formatEditorialDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86400000);

  if (diffDays === 0) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  if (diffDays === 1) {
    return '昨天';
  }
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 对齐 Stitch 04 规范的阅读页时间格式：MM-DD HH:mm */
export function formatReadingTimestamp(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${min}`;
}

/** 估算中英混合正文字符数与预计阅读分钟数 */
export function computeReadingMetrics(content?: string): {
  wordCount: number;
  readMinutes: number;
} {
  if (!content) return { wordCount: 0, readMinutes: 1 };
  const stripped = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/[#>*_`~\[\]()-]/g, ' ');
  const cjkChars = (stripped.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latinWords = (stripped.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  const wordCount = cjkChars + latinWords;
  const readMinutes = Math.max(1, Math.ceil(wordCount / 380));
  return { wordCount, readMinutes };
}

/** 清洗目录大纲标题中的行内反引号与加粗语法符号 */
export function cleanHeadingLabel(raw: string): string {
  return (raw || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim();
}

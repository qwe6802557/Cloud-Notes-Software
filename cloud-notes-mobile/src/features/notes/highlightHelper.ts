export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 线性切分搜索高亮片段（按空格分词，杜绝递归组件树与空格全量标亮导致的 DOM/节点爆炸）
 */
export function splitHighlightSegments(text: string, query: string): HighlightSegment[] {
  if (!text) return [];
  const trimmed = (query || '').trim();
  if (!trimmed) return [{ text, highlighted: false }];

  const tokens = Array.from(new Set(trimmed.split(/\s+/).filter(Boolean)));
  if (tokens.length === 0) return [{ text, highlighted: false }];

  const pattern = new RegExp(`(${tokens.map(escapeRegex).join('|')})`, 'gi');
  const parts = text.split(pattern);
  if (parts.length <= 1) {
    return [{ text, highlighted: false }];
  }

  const segments: HighlightSegment[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    segments.push({ text: part, highlighted: i % 2 === 1 });
  }
  return segments;
}

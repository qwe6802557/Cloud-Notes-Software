export interface SelectionRange {
  start: number;
  end: number;
}

export interface WikiTriggerMatch {
  keyword: string;
  range: SelectionRange;
}

export const INLINE_AI_ACTION_NAMES: Record<string, string> = {
  polish: '智能润色',
  expand: '丰富扩写',
  summarize_text: '提炼要点',
  grammar: '纠错校对',
  continue: '承接续写',
  translate_en: '中译英',
  translate_zh: '英译中',
  full_summary: '全文摘要',
  extract_todos: '提取待办',
};

/**
 * 检测光标前是否存在未闭合的 [[ 双链触发上下文（兼容输入法拼音上屏偏移）
 */
export function findWikiTriggerContext(
  text: string,
  selection: SelectionRange
): WikiTriggerMatch | null {
  if (!text || selection.start !== selection.end) return null;

  let pos = selection.start;
  if (typeof pos !== 'number' || pos < 0 || pos > text.length) {
    pos = text.length;
  }

  let textBefore = text.slice(0, pos);
  let lastOpen = textBefore.lastIndexOf('[[');

  if (lastOpen === -1) {
    const globalLastOpen = text.lastIndexOf('[[');
    if (globalLastOpen !== -1) {
      const textAfter = text.slice(globalLastOpen + 2);
      if (!textAfter.includes('\n') && !textAfter.includes(']]')) {
        lastOpen = globalLastOpen;
        pos = text.length;
        textBefore = text;
      }
    }
  }

  if (lastOpen === -1) return null;

  const textAfterOpen = textBefore.slice(lastOpen + 2);
  if (textAfterOpen.includes('\n') || textAfterOpen.includes(']]')) {
    return null;
  }

  return {
    keyword: textAfterOpen,
    range: { start: lastOpen, end: pos },
  };
}

/**
 * 将正文中的单个或多个候选概念词安全升级为 [[双链]]，自动跳过已闭合双链内部
 */
export function convertGhostWordsToWikiLinks(content: string, words: string[]): string {
  if (!content || !Array.isArray(words) || words.length === 0) return content;

  let current = content;
  for (const rawWord of words) {
    const word = (rawWord || '').trim();
    if (!word) continue;

    const placeholders: string[] = [];
    let protectedText = current.replace(/\[\[[^\]\r\n]+\]\]/g, match => {
      placeholders.push(match);
      return `__WIKI_PLACEHOLDER_${placeholders.length - 1}__`;
    });

    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    protectedText = protectedText.replace(new RegExp(escaped, 'g'), `[[${word}]]`);
    current = protectedText.replace(
      /__WIKI_PLACEHOLDER_(\d+)__/g,
      (_, idx: string) => placeholders[Number(idx)] || ''
    );
  }
  return current;
}

/**
 * 在当前选区插入 Markdown 标记前缀与后缀，返回新正文与更新后光标位置
 */
export function insertMarkdownSnippet(
  content: string,
  selection: SelectionRange,
  prefix: string,
  suffix = ''
): { nextContent: string; nextCursor: SelectionRange } {
  const safeStart = Math.max(0, Math.min(selection.start, content.length));
  const safeEnd = Math.max(safeStart, Math.min(selection.end, content.length));
  const before = content.substring(0, safeStart);
  const selected = content.substring(safeStart, safeEnd);
  const after = content.substring(safeEnd);

  const nextContent = `${before}${prefix}${selected}${suffix}${after}`;
  const nextPos = safeStart + prefix.length + selected.length;
  return {
    nextContent,
    nextCursor: { start: nextPos, end: nextPos },
  };
}

/**
 * 解析翻译等自适应 AI 动作键（依据正文中文占比自动判定中译英或英译中）
 */
export function resolveInlineAIAction(actionKey: string, targetText: string): string {
  if (actionKey !== 'translate') return actionKey;
  const cjkCount = (targetText.match(/[\u4e00-\u9fa5]/g) || []).length;
  return cjkCount >= Math.max(2, targetText.length * 0.15) ? 'translate_en' : 'translate_zh';
}

export function formatSavedAtClock(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

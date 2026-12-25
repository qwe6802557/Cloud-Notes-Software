import React from 'react';
import { Ionicons } from '@expo/vector-icons';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export interface AIAssistantActionOption {
  key: string;
  icon: IoniconName;
  label: string;
  promptName: string;
}

export const DOC_ACTIONS: readonly AIAssistantActionOption[] = [
  { key: 'full_summary', icon: 'document-text-outline', label: '核心摘要', promptName: '全文核心摘要提炼' },
  { key: 'extract_todos', icon: 'checkbox-outline', label: '待办清单', promptName: '提取行动清单与待办事项' },
  { key: 'mindmap_outline', icon: 'git-network-outline', label: '导图大纲', promptName: '生成思维导图结构大纲' },
  { key: 'continue', icon: 'pencil-outline', label: '承接续写', promptName: '承接全文智能续写' },
  { key: 'custom', icon: 'chatbubble-ellipses-outline', label: '针对笔记提问', promptName: '针对全篇笔记对话提问' },
];

export const SELECTION_ACTIONS: readonly AIAssistantActionOption[] = [
  { key: 'polish', icon: 'sparkles-outline', label: '智能润色', promptName: '智能润色文笔' },
  { key: 'continue', icon: 'arrow-forward-circle-outline', label: '承接续写', promptName: '承接选区内容续写' },
  { key: 'expand', icon: 'expand-outline', label: '丰富扩写', promptName: '丰富细节与扩写' },
  { key: 'summarize_text', icon: 'contract-outline', label: '精简提炼', promptName: '精简提炼核心观点' },
  { key: 'grammar', icon: 'checkmark-circle-outline', label: '纠错校对', promptName: '修正错别字与语法' },
  { key: 'translate_en', icon: 'globe-outline', label: '翻译英文', promptName: '翻译为地道英文' },
  { key: 'translate_zh', icon: 'language-outline', label: '翻译中文', promptName: '翻译为规范中文' },
  { key: 'custom', icon: 'chatbubbles-outline', label: '自定义指令', promptName: '自定义修改指令' },
];

export function formatDocInsertionHeading(actionKey: string): string {
  if (actionKey === 'full_summary') return '\n\n## AI 核心摘要\n';
  if (actionKey === 'extract_todos') return '\n\n## 待办事项清单\n';
  if (actionKey === 'mindmap_outline') return '\n\n## 思维导图大纲\n';
  return '\n\n';
}

import React from 'react';
import {
    CheckSquareOutlined,
    CodeOutlined,
    CompressOutlined,
    FastForwardOutlined,
    FontSizeOutlined,
    InfoCircleOutlined,
    LinkOutlined,
    TableOutlined,
    ThunderboltOutlined
} from '@ant-design/icons';

/**
 * 行内斜杠指令清单：包含 AI 流式起草与常用 Markdown 结构模板
 */
export const SLASH_COMMANDS = [
    {
        id: 'ai',
        category: 'ai',
        title: '自由起草',
        desc: '输入自定义指令或主题，原地打字生成内容',
        icon: <ThunderboltOutlined />,
        shortcut: 'Enter',
        keywords: ['ai', 'qicao', '起草', 'prompt', 'ask', '生成'],
        actionType: 'prompt_input'
    },
    {
        id: 'continue',
        category: 'ai',
        title: '承接续写',
        desc: '分析上文语境与论点，向下自然延续正文',
        icon: <FastForwardOutlined />,
        shortcut: 'Enter',
        keywords: ['continue', 'xuxie', '续写', '承接'],
        actionType: 'direct_stream',
        aiAction: 'continue'
    },
    {
        id: 'summary',
        category: 'ai',
        title: '要点提炼',
        desc: '精炼上文核心论点，生成要点结论清单',
        icon: <CompressOutlined />,
        shortcut: 'Enter',
        keywords: ['summary', 'tilan', '总结', '提炼', '要点'],
        actionType: 'direct_stream',
        aiAction: 'summarize_text'
    },
    {
        id: 'todo',
        category: 'ai',
        title: '提取待办',
        desc: '识别并提炼上文中的任务项，生成任务清单',
        icon: <CheckSquareOutlined />,
        shortcut: 'Enter',
        keywords: ['todo', 'daiban', '待办', '清单', '任务'],
        actionType: 'direct_stream',
        aiAction: 'extract_todos'
    },
    {
        id: 'h2',
        category: 'markdown',
        title: '二级标题',
        desc: '插入 ## 模块主标题',
        icon: <FontSizeOutlined style={{ fontSize: 13 }} />,
        keywords: ['h2', 'biaoti', '标题', 'erji'],
        actionType: 'insert_template',
        template: '## '
    },
    {
        id: 'h3',
        category: 'markdown',
        title: '三级标题',
        desc: '插入 ### 子章节小标题',
        icon: <FontSizeOutlined style={{ fontSize: 12 }} />,
        keywords: ['h3', 'biaoti', '小标题', 'sanji'],
        actionType: 'insert_template',
        template: '### '
    },
    {
        id: 'table',
        category: 'markdown',
        title: '对比表格',
        desc: '插入标准 3×3 Markdown 结构化表格',
        icon: <TableOutlined />,
        keywords: ['table', 'biaoge', '表格', 'duibi'],
        actionType: 'insert_template',
        template: '| 维度 | 方案 A | 方案 B |\n| :--- | :--- | :--- |\n| 特性 | 说明 1 | 说明 2 |\n| 优势 | 优势 1 | 优势 2 |\n'
    },
    {
        id: 'code',
        category: 'markdown',
        title: '代码块',
        desc: '插入多行代码容器并置入光标',
        icon: <CodeOutlined />,
        keywords: ['code', 'daima', '代码', 'block'],
        actionType: 'insert_template',
        template: '```javascript\n\n```',
        cursorOffset: -4
    },
    {
        id: 'callout',
        category: 'markdown',
        title: '提示高亮块',
        desc: '插入引用提示块 (> [!NOTE])',
        icon: <InfoCircleOutlined />,
        keywords: ['callout', 'note', 'tishi', '提示', '引用'],
        actionType: 'insert_template',
        template: '> [!NOTE]\n> '
    },
    {
        id: 'link',
        category: 'markdown',
        title: '双向链接',
        desc: '插入 [[ 唤醒笔记知识网联想',
        icon: <LinkOutlined />,
        keywords: ['link', 'wiki', 'shuanglian', '双链', 'yinyong'],
        actionType: 'insert_template',
        template: '[['
    }
];

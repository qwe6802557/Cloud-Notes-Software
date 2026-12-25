import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Drawer, Empty } from 'antd';
import { CloseOutlined, CompassOutlined } from '@ant-design/icons';
import './TOCDrawer.less';

const extractHeadingsFromMarkdown = content => {
    if (!content) return [];

    const lines = content.split('\n');
    const headings = [];
    let inCodeBlock = false;

    lines.forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            return;
        }
        if (inCodeBlock) return;

        const match = line.match(/^(#{1,6})\s+(.+)$/);
        if (match) {
            const level = match[1].length;
            const rawText = match[2].trim();
            const cleanText = rawText
                .replace(/\*\*(.*?)\*\*/g, '$1')
                .replace(/\*(.*?)\*/g, '$1')
                .replace(/`(.*?)`/g, '$1')
                .replace(/\[(.*?)\]\(.*?\)/g, '$1')
                .trim();

            headings.push({
                id: `toc-heading-${headings.length}`,
                level,
                text: cleanText || rawText,
                lineIndex: index,
                raw: line
            });
        }
    });

    return headings;
};

const TOCDrawer = ({ visible, onClose, content, editorContextRef, embedded = false }) => {
    const headings = useMemo(() => extractHeadingsFromMarkdown(content), [content]);
    const [activeHeadingIndex, setActiveHeadingIndex] = useState(0);

    // 捕获主编辑滚动区内的滚动事件，兼容阅读/写作/分屏动态切换后的容器替换
    useEffect(() => {
        if ((!visible && !embedded) || headings.length === 0) {
            return undefined;
        }

        const handleScroll = () => {
            const scopeRoot = document.querySelector('.primary-editor-scroll-area') || document;
            const previewContainer = scopeRoot.querySelector('.preview-only .markdown-body, .bytemd-preview .markdown-body');
            const headingElements = previewContainer
                ? Array.from(previewContainer.querySelectorAll('h1, h2, h3, h4, h5, h6'))
                : [];

            if (headingElements.length > 0 && previewContainer.offsetParent !== null) {
                const scrollOffset = 120;
                let activeIdx = 0;

                headingElements.forEach((el, idx) => {
                    const rect = el.getBoundingClientRect();
                    if (rect.top <= scrollOffset) {
                        activeIdx = idx;
                    }
                });

                setActiveHeadingIndex(activeIdx);
                return;
            }

            const editorInstance = editorContextRef?.current?.editor;
            if (editorInstance?.getScrollInfo && editorInstance?.lineAtHeight) {
                const scrollInfo = editorInstance.getScrollInfo();
                const currentLine = editorInstance.lineAtHeight(scrollInfo.top, 'local');

                let activeIdx = 0;
                headings.forEach((h, idx) => {
                    if (h.lineIndex <= currentLine) {
                        activeIdx = idx;
                    }
                });
                setActiveHeadingIndex(activeIdx);
            }
        };

        const captureTarget = document.querySelector('.primary-editor-scroll-area') || document;
        captureTarget.addEventListener('scroll', handleScroll, { capture: true, passive: true });
        window.addEventListener('editor-context-changed', handleScroll);
        handleScroll();

        return () => {
            captureTarget.removeEventListener('scroll', handleScroll, { capture: true });
            window.removeEventListener('editor-context-changed', handleScroll);
        };
    }, [visible, embedded, headings, editorContextRef]);

    const handleHeadingClick = useCallback((heading, index) => {
        setActiveHeadingIndex(index);

        const scopeRoot = document.querySelector('.primary-editor-scroll-area') || document;
        const previewContainer = scopeRoot.querySelector('.preview-only .markdown-body, .bytemd-preview .markdown-body');
        if (previewContainer) {
            const headingElements = Array.from(previewContainer.querySelectorAll('h1, h2, h3, h4, h5, h6'));
            const targetEl = headingElements[index];
            if (targetEl) {
                targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }

        const editorInstance = editorContextRef?.current?.editor;
        if (editorInstance?.setCursor && editorInstance?.scrollIntoView) {
            const line = heading.lineIndex;
            editorInstance.setCursor({ line, ch: 0 });
            editorInstance.scrollIntoView({ line, ch: 0 }, 100);
            editorInstance.focus();
        }
    }, [editorContextRef]);

    const tocContent = headings.length === 0 ? (
        <div className="toc-empty-box">
            <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                    <div className="toc-empty-desc">
                        <div>当前文档暂无标题</div>
                        <div className="toc-empty-hint">在正文使用 # 一级标题、## 二级标题 即可自动生成目录</div>
                    </div>
                }
            />
        </div>
    ) : (
        <div className="toc-list-wrapper">
            {headings.map((heading, index) => {
                const isActive = activeHeadingIndex === index;
                const indentClass = `toc-level-${heading.level}`;

                return (
                    <div
                        key={heading.id}
                        className={`toc-item ${indentClass} ${isActive ? 'is-active' : ''}`}
                        onClick={() => handleHeadingClick(heading, index)}
                        title={heading.text}
                    >
                        <span className="toc-item-indicator" />
                        <span className="toc-item-text">{heading.text}</span>
                    </div>
                );
            })}
        </div>
    );

    if (embedded) {
        return (
            <div className="toc-embedded-panel">
                <div className="toc-embedded-meta">
                    <span>目录结构</span>
                    <span className="toc-embedded-count">{headings.length} 个节点</span>
                </div>
                {tocContent}
            </div>
        );
    }

    return (
        <Drawer
            title={
                <div className="toc-drawer-header">
                    <CompassOutlined className="toc-header-icon" />
                    <span className="toc-header-title">文章大纲</span>
                    <span className="toc-header-count">{headings.length} 个节点</span>
                </div>
            }
            placement="right"
            width={280}
            open={visible}
            onClose={onClose}
            mask={false}
            zIndex={1010}
            className="cloud-notes-toc-drawer"
            closeIcon={<CloseOutlined className="toc-close-btn" />}
        >
            {tocContent}
        </Drawer>
    );
};

export default TOCDrawer;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { suggestNoteLinks } from '@/api/notes';
import {
    BookOutlined,
    FileTextOutlined,
    LoadingOutlined,
    PlusCircleOutlined
} from '@ant-design/icons';
import './LinkSuggestPopup.less';

const LinkSuggestPopup = ({ editorContextRef, containerRef }) => {
    const [visible, setVisible] = useState(false);
    const [position, setPosition] = useState({ top: 0, left: 0 });
    const [keyword, setKeyword] = useState('');
    const [suggestions, setSuggestions] = useState([]);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [loading, setLoading] = useState(false);
    const [cmEpoch, setCmEpoch] = useState(0);

    const matchRangeRef = useRef(null);
    const debounceTimerRef = useRef(null);
    const requestSeqRef = useRef(0);
    const listRef = useRef(null);

    useEffect(() => {
        const handleEditorChanged = () => setCmEpoch(n => n + 1);
        const handleDismiss = () => setVisible(false);
        window.addEventListener('editor-context-changed', handleEditorChanged);
        window.addEventListener('dismiss-floating-cards', handleDismiss);
        return () => {
            window.removeEventListener('editor-context-changed', handleEditorChanged);
            window.removeEventListener('dismiss-floating-cards', handleDismiss);
        };
    }, []);

    // 根据输入词拉取候选项（带请求序号防快速键入乱序覆盖）
    useEffect(() => {
        if (!visible) return undefined;

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        const seq = ++requestSeqRef.current;
        debounceTimerRef.current = setTimeout(async () => {
            setLoading(true);
            try {
                const res = await suggestNoteLinks(keyword);
                if (seq !== requestSeqRef.current) return;
                const list = res?.data?.suggestions || res?.suggestions || [];
                setSuggestions(list);
                setSelectedIndex(0);
            } catch {
                if (seq === requestSeqRef.current) {
                    setSuggestions([]);
                }
            } finally {
                if (seq === requestSeqRef.current) {
                    setLoading(false);
                }
            }
        }, 150);

        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }
        };
    }, [visible, keyword]);

    const handleInsert = useCallback(title => {
        const cm = editorContextRef?.current?.editor;
        if (!cm || !matchRangeRef.current) return;

        const safeTitle = (title || '新双链').trim();
        const replacement = `[[${safeTitle}]] `;

        cm.replaceRange(replacement, matchRangeRef.current.from, matchRangeRef.current.to);
        cm.setCursor({
            line: matchRangeRef.current.from.line,
            ch: matchRangeRef.current.from.ch + replacement.length
        });
        cm.focus();
        setVisible(false);
    }, [editorContextRef]);

    // 通过 ref 承载易变交互态，避免上下键移动时反复拆装 CodeMirror 监听器
    const liveStateRef = useRef({});
    liveStateRef.current = {
        visible,
        suggestions,
        selectedIndex,
        keyword,
        handleInsert
    };

    useEffect(() => {
        const cm = editorContextRef?.current?.editor;
        if (!cm) return undefined;

        const handleCursorActivity = () => {
            const cursor = cm.getCursor();
            const lineText = cm.getLine(cursor.line);
            const textBeforeCursor = lineText.slice(0, cursor.ch);
            const lastOpenIdx = textBeforeCursor.lastIndexOf('[[');

            if (lastOpenIdx === -1) {
                setVisible(false);
                return;
            }

            const textAfterOpen = textBeforeCursor.slice(lastOpenIdx + 2);
            if (textAfterOpen.includes(']]')) {
                setVisible(false);
                return;
            }

            setKeyword(textAfterOpen.trim());

            const coords = cm.cursorCoords(cursor, 'window');
            const containerRect = containerRef?.current?.getBoundingClientRect();
            let top = coords.bottom + 6;
            let left = coords.left;

            if (containerRect) {
                if (left + 320 > window.innerWidth - 20) {
                    left = Math.max(20, window.innerWidth - 340);
                }
                if (top + 280 > window.innerHeight) {
                    top = Math.max(20, coords.top - 280);
                }
            }

            setPosition({ top, left });
            matchRangeRef.current = {
                from: { line: cursor.line, ch: lastOpenIdx },
                to: { line: cursor.line, ch: cursor.ch }
            };
            setVisible(true);
        };

        const handleKeyDown = (_instance, event) => {
            const state = liveStateRef.current;
            if (!state.visible) return;

            const exactMatched = state.suggestions.some(
                item => item.title.toLowerCase() === state.keyword.toLowerCase()
            );
            const showCustomItem = state.keyword.length > 0 && !exactMatched;
            const totalCount = state.suggestions.length + (showCustomItem ? 1 : 0);

            if (event.key === 'ArrowDown') {
                event.preventDefault();
                setSelectedIndex(prev => (prev + 1) % Math.max(1, totalCount));
            } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setSelectedIndex(prev => (prev - 1 + totalCount) % Math.max(1, totalCount));
            } else if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                if (state.suggestions.length === 0 && showCustomItem) {
                    state.handleInsert(state.keyword);
                } else if (state.selectedIndex < state.suggestions.length) {
                    state.handleInsert(state.suggestions[state.selectedIndex].title);
                } else if (showCustomItem) {
                    state.handleInsert(state.keyword);
                }
            } else if (event.key === 'Escape') {
                event.preventDefault();
                setVisible(false);
            }
        };

        cm.on('keydown', handleKeyDown);
        cm.on('cursorActivity', handleCursorActivity);
        cm.on('change', handleCursorActivity);

        return () => {
            if (typeof cm.off === 'function') {
                cm.off('keydown', handleKeyDown);
                cm.off('cursorActivity', handleCursorActivity);
                cm.off('change', handleCursorActivity);
            }
        };
    }, [containerRef, editorContextRef, cmEpoch]);

    if (!visible) return null;

    const exactMatched = suggestions.some(
        item => item.title.toLowerCase() === keyword.toLowerCase()
    );
    const showCustomItem = keyword.length > 0 && !exactMatched;

    return (
        <div
            className="link-suggest-popup"
            style={{ top: position.top, left: position.left }}
            onMouseDown={e => e.preventDefault()}
        >
            <div className="suggest-header">
                <span className="suggest-title">插入双向链接 [[...]]</span>
                {loading && <LoadingOutlined spin style={{ fontSize: 12, color: '#1890ff' }} />}
            </div>

            <div className="suggest-list" ref={listRef}>
                {suggestions.map((item, idx) => {
                    const isSelected = idx === selectedIndex;
                    return (
                        <div
                            key={item._id || item.title}
                            className={`suggest-item ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => handleInsert(item.title)}
                            onMouseEnter={() => setSelectedIndex(idx)}
                        >
                            <div className="item-icon-wrap">
                                <FileTextOutlined className="note-icon" />
                            </div>
                            <div className="item-main">
                                <div className="item-title">{item.title}</div>
                                {item.notebookName && (
                                    <div className="item-meta">
                                        <BookOutlined style={{ marginRight: 4 }} />
                                        <span>{item.notebookName}</span>
                                    </div>
                                )}
                            </div>
                            {item.backlinkCount > 0 && (
                                <span className="item-badge" title="被引用频次">
                                    {item.backlinkCount} 引用
                                </span>
                            )}
                        </div>
                    );
                })}

                {showCustomItem && (
                    <div
                        className={`suggest-item create-placeholder-item ${
                            selectedIndex === suggestions.length ? 'is-selected' : ''
                        }`}
                        onClick={() => handleInsert(keyword)}
                        onMouseEnter={() => setSelectedIndex(suggestions.length)}
                    >
                        <div className="item-icon-wrap">
                            <PlusCircleOutlined style={{ color: '#10b981' }} />
                        </div>
                        <div className="item-main">
                            <div className="item-title">
                                建立新占位双链: <span className="highlight-tag">[[{keyword}]]</span>
                            </div>
                            <div className="item-meta">未来点击可一键自动创建此笔记</div>
                        </div>
                    </div>
                )}

                {suggestions.length === 0 && !showCustomItem && (
                    <div className="suggest-empty">
                        <span>输入标题关键词以快速关联笔记...</span>
                    </div>
                )}
            </div>

            <div className="suggest-footer">
                <span>↑↓ 选择</span>
                <span>Enter 插入</span>
                <span>Esc 取消</span>
            </div>
        </div>
    );
};

export default LinkSuggestPopup;

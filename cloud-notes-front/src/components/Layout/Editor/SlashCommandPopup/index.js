import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import { streamAICall } from '@/api/ai';
import { SLASH_COMMANDS } from './slashCommands';
import SlashOverlays from './SlashOverlays';
import './index.less';

const SlashCommandPopup = ({
    containerRef,
    editorContextRef,
    noteTitle = '',
    onTriggerHeavyTool
}) => {
    const [visible, setVisible] = useState(false);
    const [position, setPosition] = useState({ top: 0, left: 0 });
    const [keyword, setKeyword] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [promptMode, setPromptMode] = useState(false);
    const [customPrompt, setCustomPrompt] = useState('');
    const [streaming, setStreaming] = useState(false);
    const [streamDone, setStreamDone] = useState(false);
    const [streamCapsulePos, setStreamCapsulePos] = useState({ top: 0, left: 0 });
    const [cmEpoch, setCmEpoch] = useState(0);

    const matchRangeRef = useRef(null);
    const abortControllerRef = useRef(null);
    const listRef = useRef(null);
    const promptInputRef = useRef(null);
    const streamRangeRef = useRef(null);
    const streamMarkerRef = useRef(null);
    const lastActionConfigRef = useRef(null);

    useEffect(() => {
        const handleEditorChanged = () => setCmEpoch(n => n + 1);
        const handleDismiss = () => {
            setVisible(false);
            setPromptMode(false);
        };
        window.addEventListener('editor-context-changed', handleEditorChanged);
        window.addEventListener('dismiss-floating-cards', handleDismiss);
        return () => {
            window.removeEventListener('editor-context-changed', handleEditorChanged);
            window.removeEventListener('dismiss-floating-cards', handleDismiss);
        };
    }, []);

    const filteredCommands = useMemo(() => {
        if (!keyword.trim()) return SLASH_COMMANDS;
        const q = keyword.trim().toLowerCase();
        return SLASH_COMMANDS.filter(cmd =>
            cmd.title.toLowerCase().includes(q) ||
            cmd.desc.toLowerCase().includes(q) ||
            cmd.keywords.some(k => k.toLowerCase().includes(q))
        );
    }, [keyword]);

    useEffect(() => {
        setSelectedIndex(0);
    }, [filteredCommands]);

    // 浮层使用 position: fixed，必须取 CodeMirror 的 'window' 视口坐标而非 'page'
    const computeCoordinates = useCallback(cm => {
        const cursor = cm.getCursor();
        const coords = cm.cursorCoords(cursor, 'window');
        const containerRect = containerRef?.current?.getBoundingClientRect();

        let top = coords.bottom + 6;
        let left = coords.left;

        if (containerRect) {
            if (left + 330 > window.innerWidth - 20) {
                left = Math.max(20, window.innerWidth - 350);
            }
            if (top + 340 > window.innerHeight) {
                top = Math.max(20, coords.top - 340);
            }
        }
        return { top, left };
    }, [containerRef]);

    const clearStreamMarker = useCallback(() => {
        if (streamMarkerRef.current && typeof streamMarkerRef.current.clear === 'function') {
            streamMarkerRef.current.clear();
            streamMarkerRef.current = null;
        }
    }, []);

    const handleAcceptStream = useCallback(() => {
        clearStreamMarker();
        setStreaming(false);
        setStreamDone(false);
        streamRangeRef.current = null;
        editorContextRef?.current?.editor?.focus();
        message.success('已采纳 AI 生成内容');
    }, [editorContextRef, clearStreamMarker]);

    const handleDiscardStream = useCallback(() => {
        abortControllerRef.current?.abort();
        clearStreamMarker();

        const cm = editorContextRef?.current?.editor;
        const range = streamRangeRef.current;
        if (cm && range) {
            cm.replaceRange('', range.from, range.to);
            cm.setCursor(range.from);
            cm.focus();
        }

        setStreaming(false);
        setStreamDone(false);
        streamRangeRef.current = null;
        message.info('已撤销生成内容');
    }, [editorContextRef, clearStreamMarker]);

    const startStreamingFlow = useCallback(async (actionKey, customText = '') => {
        const cm = editorContextRef?.current?.editor;
        if (!cm) return;

        if (matchRangeRef.current) {
            cm.replaceRange('', matchRangeRef.current.from, matchRangeRef.current.to);
            matchRangeRef.current = null;
        }

        setVisible(false);
        setPromptMode(false);
        setStreaming(true);
        setStreamDone(false);

        const startCursor = cm.getCursor();
        const prevContext = cm.getRange(
            { line: Math.max(0, startCursor.line - 30), ch: 0 },
            startCursor
        );

        lastActionConfigRef.current = { actionKey, customText };
        streamRangeRef.current = {
            from: { ...startCursor },
            to: { ...startCursor }
        };

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            await streamAICall(
                {
                    action: actionKey,
                    text: prevContext || '用户正文空白起草',
                    noteTitle,
                    customPrompt: customText
                },
                {
                    signal: controller.signal,
                    onDelta: delta => {
                        const currentTo = streamRangeRef.current?.to || startCursor;
                        cm.replaceRange(delta, currentTo);

                        const lines = delta.split('\n');
                        const newTo = {
                            line: currentTo.line + lines.length - 1,
                            ch: lines.length === 1 ? currentTo.ch + delta.length : lines[lines.length - 1].length
                        };
                        streamRangeRef.current.to = newTo;

                        clearStreamMarker();
                        streamMarkerRef.current = cm.markText(
                            streamRangeRef.current.from,
                            streamRangeRef.current.to,
                            { className: 'inline-stream-ghost' }
                        );

                        const coords = cm.cursorCoords(newTo, 'window');
                        setStreamCapsulePos({
                            top: Math.min(window.innerHeight - 56, coords.bottom + 8),
                            left: Math.max(20, Math.min(window.innerWidth - 300, coords.left))
                        });
                    },
                    onFinish: () => {
                        setStreaming(false);
                        setStreamDone(true);
                    },
                    onError: err => {
                        clearStreamMarker();
                        streamRangeRef.current = null;
                        setStreaming(false);
                        setStreamDone(false);
                        message.error(err.message || 'AI 实时起草异常');
                    }
                }
            );
        } catch {
            clearStreamMarker();
            streamRangeRef.current = null;
            setStreaming(false);
            setStreamDone(false);
        }
    }, [editorContextRef, noteTitle, clearStreamMarker]);

    const handleRetryStream = useCallback(() => {
        if (!lastActionConfigRef.current) return;
        const cm = editorContextRef?.current?.editor;
        const range = streamRangeRef.current;
        if (cm && range) {
            cm.replaceRange('', range.from, range.to);
            cm.setCursor(range.from);
        }
        clearStreamMarker();
        const { actionKey, customText } = lastActionConfigRef.current;
        startStreamingFlow(actionKey, customText);
    }, [editorContextRef, startStreamingFlow, clearStreamMarker]);

    const executeCommand = useCallback(cmd => {
        const cm = editorContextRef?.current?.editor;
        if (!cm) return;

        if (cmd.actionType === 'prompt_input') {
            setPromptMode(true);
            setVisible(false);
            setPosition(computeCoordinates(cm));
            return;
        }

        if (cmd.actionType === 'direct_stream') {
            startStreamingFlow(cmd.aiAction, '');
            return;
        }

        if (cmd.actionType === 'heavy_tool') {
            if (matchRangeRef.current) {
                cm.replaceRange('', matchRangeRef.current.from, matchRangeRef.current.to);
                matchRangeRef.current = null;
            }
            setVisible(false);
            onTriggerHeavyTool?.(cmd.toolId);
            return;
        }

        if (cmd.actionType === 'insert_template') {
            if (!matchRangeRef.current) return;
            cm.replaceRange(cmd.template, matchRangeRef.current.from, matchRangeRef.current.to);

            const offset = cmd.cursorOffset || 0;
            const lines = cmd.template.split('\n');
            const endLine = matchRangeRef.current.from.line + lines.length - 1;
            const endCh = lines.length === 1
                ? matchRangeRef.current.from.ch + cmd.template.length
                : lines[lines.length - 1].length;

            cm.setCursor({ line: endLine, ch: Math.max(0, endCh + offset) });
            cm.focus();
            setVisible(false);
        }
    }, [editorContextRef, startStreamingFlow, computeCoordinates, onTriggerHeavyTool]);

    // 将易变状态集中同步到 ref，避免上下键导航或输入时高频反复解绑/重绑 CodeMirror 事件
    const liveStateRef = useRef({});
    liveStateRef.current = {
        visible,
        promptMode,
        streaming,
        streamDone,
        filteredCommands,
        selectedIndex,
        computeCoordinates,
        executeCommand,
        handleAcceptStream,
        handleDiscardStream,
        handleRetryStream
    };

    useEffect(() => {
        const cm = editorContextRef?.current?.editor;
        if (!cm) return undefined;

        const handleCursorActivity = () => {
            const state = liveStateRef.current;
            if (state.promptMode || state.streaming) return;

            const cursor = cm.getCursor();
            const lineText = cm.getLine(cursor.line);
            const textBeforeCursor = lineText.slice(0, cursor.ch);
            const match = textBeforeCursor.match(/^\s*\/([a-zA-Z0-9_\u4e00-\u9fa5]*)$/);

            if (!match) {
                setVisible(false);
                return;
            }

            const slashIndex = textBeforeCursor.lastIndexOf('/');
            setKeyword(match[1] || '');
            setPosition(state.computeCoordinates(cm));
            matchRangeRef.current = {
                from: { line: cursor.line, ch: slashIndex },
                to: { line: cursor.line, ch: cursor.ch }
            };
            setVisible(true);
        };

        const handleKeyDown = (_instance, event) => {
            const state = liveStateRef.current;

            if (state.streamDone && streamRangeRef.current) {
                if (event.key === 'Tab') {
                    event.preventDefault();
                    state.handleAcceptStream();
                    return;
                }
                if (event.key === 'Escape') {
                    event.preventDefault();
                    state.handleDiscardStream();
                    return;
                }
                if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r') {
                    event.preventDefault();
                    state.handleRetryStream();
                    return;
                }
            }

            if (state.visible) {
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setSelectedIndex(prev => (prev + 1) % Math.max(1, state.filteredCommands.length));
                } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setSelectedIndex(prev => (prev - 1 + state.filteredCommands.length) % Math.max(1, state.filteredCommands.length));
                } else if (event.key === 'Enter' || event.key === 'Tab') {
                    event.preventDefault();
                    const targetCmd = state.filteredCommands[state.selectedIndex];
                    if (targetCmd) state.executeCommand(targetCmd);
                } else if (event.key === 'Escape') {
                    event.preventDefault();
                    setVisible(false);
                }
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
    }, [editorContextRef, cmEpoch]);

    useEffect(() => {
        if (promptMode && promptInputRef.current) {
            promptInputRef.current.focus();
        }
    }, [promptMode]);

    useEffect(() => () => {
        abortControllerRef.current?.abort();
        clearStreamMarker();
    }, [clearStreamMarker]);

    return (
        <SlashOverlays
            visible={visible}
            position={position}
            filteredCommands={filteredCommands}
            selectedIndex={selectedIndex}
            listRef={listRef}
            onSelectIndex={setSelectedIndex}
            onExecuteCommand={executeCommand}
            promptMode={promptMode}
            promptInputRef={promptInputRef}
            customPrompt={customPrompt}
            onChangeCustomPrompt={setCustomPrompt}
            onSubmitCustomPrompt={() => {
                if (customPrompt.trim()) {
                    startStreamingFlow('custom', customPrompt.trim());
                }
            }}
            onClosePromptMode={() => {
                setPromptMode(false);
                setCustomPrompt('');
                editorContextRef?.current?.editor?.focus();
            }}
            streaming={streaming}
            streamDone={streamDone}
            streamCapsulePos={streamCapsulePos}
            onAcceptStream={handleAcceptStream}
            onRetryStream={handleRetryStream}
            onDiscardStream={handleDiscardStream}
        />
    );
};

export default SlashCommandPopup;

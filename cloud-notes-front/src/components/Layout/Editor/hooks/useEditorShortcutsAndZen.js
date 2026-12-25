import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';

/**
 * 编辑器快捷键（含主屏 Ctrl+S）、沉浸专注全屏联动、偏好同步与分屏拖拽清理 Hook
 */
export function useEditorShortcutsAndZen({
    selectedNote,
    mode,
    setMode,
    setFontFamily,
    setFontSize,
    zenMode,
    onToggleZenMode,
    companionTab,
    setCompanionTab,
    setCompanionOpen,
    setTypographyOpen,
    setAiModalAction,
    setAiModalVisible,
    activePane,
    primaryActiveId,
    secondaryActiveId,
    primaryTabs,
    secondaryTabs,
    openTab,
    handleTabCloseRequest,
    setSplitActive,
    setSplitPaneRatio,
    editorContextRef,
    contentRef,
    handleSaveRef
}) {
    const previousModeRef = useRef(mode);
    const splitWrapperRef = useRef(null);
    const isDraggingSplitterRef = useRef(false);
    const cleanupSplitterListenersRef = useRef(null);
    const [isDraggingSplitter, setIsDraggingSplitter] = useState(false);
    const [isNarrowViewport, setIsNarrowViewport] = useState(
        () => (typeof window !== 'undefined' ? window.innerWidth < 1280 : false)
    );

    useEffect(() => {
        const dismissTypography = () => setTypographyOpen(false);
        window.addEventListener('dismiss-floating-cards', dismissTypography);
        return () => window.removeEventListener('dismiss-floating-cards', dismissTypography);
    }, [setTypographyOpen]);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const handleResize = () => {
            setIsNarrowViewport(window.innerWidth < 1280);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        const handleOpenAI = e => {
            if (!selectedNote) {
                message.warning('请先选择或新建一篇笔记再使用 AI 创作助手');
                return;
            }
            if (!contentRef.current || !contentRef.current.trim()) {
                message.warning('笔记内容为空，无法进行 AI 分析');
                return;
            }
            setAiModalAction(e.detail?.action || 'full_summary');
            setAiModalVisible(true);
        };
        window.addEventListener('open-ai-modal', handleOpenAI);
        return () => window.removeEventListener('open-ai-modal', handleOpenAI);
    }, [contentRef, selectedNote, setAiModalAction, setAiModalVisible]);

    // 主编辑器 Ctrl+S 保存、标签页与分屏切换、Zen 退出及大纲快捷键
    useEffect(() => {
        const handleKeyDown = e => {
            const keyLower = e.key.toLowerCase();

            // 主屏 Ctrl+S / Cmd+S 手动保存（焦点在副屏内时交由 SecondaryNotePane 独立处理）
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && keyLower === 's') {
                const insideSecondary = Boolean(
                    e.target?.closest?.('.secondary-split-pane') ||
                    document.activeElement?.closest?.('.secondary-split-pane')
                );
                if (!insideSecondary && selectedNote) {
                    e.preventDefault();
                    handleSaveRef.current?.();
                    return;
                }
            }

            if (e.altKey && keyLower === 'w') {
                e.preventDefault();
                const currentActive = activePane === 'primary' ? (primaryActiveId || selectedNote) : secondaryActiveId;
                if (currentActive) {
                    handleTabCloseRequest(currentActive, activePane);
                }
                return;
            }

            if (e.ctrlKey && e.key === 'Tab') {
                e.preventDefault();
                const tabs = activePane === 'primary' ? primaryTabs : secondaryTabs;
                const activeId = activePane === 'primary' ? (primaryActiveId || selectedNote) : secondaryActiveId;
                if (tabs.length > 1) {
                    const currIdx = tabs.findIndex(t => t.id === activeId);
                    const nextIdx = e.shiftKey
                        ? (currIdx - 1 + tabs.length) % tabs.length
                        : (currIdx + 1) % tabs.length;
                    const nextTab = tabs[nextIdx];
                    if (nextTab) {
                        openTab(nextTab.id, { pane: activePane });
                    }
                }
                return;
            }

            if ((e.ctrlKey || e.metaKey) && (e.key === '\\' || e.code === 'Backslash')) {
                e.preventDefault();
                setSplitActive(prev => !prev);
                return;
            }

            if (e.key === 'Escape' || e.code === 'Escape') {
                if (zenMode && onToggleZenMode) {
                    onToggleZenMode(false);
                }
            }

            if ((e.ctrlKey || e.metaKey) && e.shiftKey && keyLower === 'o') {
                e.preventDefault();
                setCompanionOpen(prev => {
                    if (prev && companionTab === 'toc') {
                        return false;
                    }
                    setCompanionTab('toc');
                    return true;
                });
            }

            if ((e.ctrlKey || e.metaKey) && e.shiftKey && keyLower === 'f') {
                e.preventDefault();
                onToggleZenMode?.(prev => !prev);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
        activePane,
        companionTab,
        handleSaveRef,
        handleTabCloseRequest,
        onToggleZenMode,
        openTab,
        primaryActiveId,
        primaryTabs,
        secondaryActiveId,
        secondaryTabs,
        selectedNote,
        setCompanionOpen,
        setCompanionTab,
        setSplitActive,
        zenMode
    ]);

    useEffect(() => {
        if (zenMode) {
            setMode(currentMode => {
                previousModeRef.current = currentMode;
                return 'preview';
            });
            if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(() => {});
            }
        } else {
            if (previousModeRef.current) {
                setMode(previousModeRef.current);
            }
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
        }
    }, [setMode, zenMode]);

    useEffect(() => {
        const timer = setTimeout(() => {
            const editorInstance = editorContextRef.current?.editor;
            if (editorInstance?.refresh) {
                editorInstance.refresh();
            }
        }, 50);
        return () => clearTimeout(timer);
    }, [editorContextRef, mode, zenMode]);

    useEffect(() => {
        const handleFullscreenChange = () => {
            if (!document.fullscreenElement && zenMode && onToggleZenMode) {
                onToggleZenMode(false);
            }
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, [zenMode, onToggleZenMode]);

    useEffect(() => {
        const handlePreferencesChange = event => {
            if (event?.detail?.defaultMode) setMode(event.detail.defaultMode);
            if (event?.detail?.fontFamily) setFontFamily(event.detail.fontFamily);
            if (event?.detail?.fontSize) setFontSize(event.detail.fontSize);
        };
        window.addEventListener('editor-preferences-changed', handlePreferencesChange);
        return () => window.removeEventListener('editor-preferences-changed', handlePreferencesChange);
    }, [setFontFamily, setFontSize, setMode]);

    // 卸载时强制回收未结束的拖拽监听器，避免脱离组件树后残留 window 事件
    useEffect(() => () => {
        cleanupSplitterListenersRef.current?.();
    }, []);

    const handleSplitterMouseDown = useCallback(e => {
        e.preventDefault();
        cleanupSplitterListenersRef.current?.();

        setIsDraggingSplitter(true);
        isDraggingSplitterRef.current = true;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        const handleMouseMove = moveEvent => {
            if (!isDraggingSplitterRef.current || !splitWrapperRef.current) return;
            const rect = splitWrapperRef.current.getBoundingClientRect();
            if (!rect.width) return;
            const offset = moveEvent.clientX - rect.left;
            const clamped = Math.max(25, Math.min(75, (offset / rect.width) * 100));
            setSplitPaneRatio(clamped);
        };

        const cleanup = () => {
            isDraggingSplitterRef.current = false;
            setIsDraggingSplitter(false);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', cleanup);
            cleanupSplitterListenersRef.current = null;
        };

        cleanupSplitterListenersRef.current = cleanup;
        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', cleanup);
    }, [setSplitPaneRatio]);

    const handleSplitterDoubleClick = useCallback(() => {
        setSplitPaneRatio(50);
        message.info('分屏比例已复位至 50:50');
    }, [setSplitPaneRatio]);

    return {
        isNarrowViewport,
        isDraggingSplitter,
        splitWrapperRef,
        handleSplitterMouseDown,
        handleSplitterDoubleClick
    };
}

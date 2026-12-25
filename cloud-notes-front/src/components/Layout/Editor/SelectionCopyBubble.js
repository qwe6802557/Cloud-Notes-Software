import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    CheckCircleOutlined,
    CheckOutlined,
    CompressOutlined,
    CopyOutlined,
    EditOutlined,
    FastForwardOutlined,
    FileAddOutlined,
    GlobalOutlined,
    SendOutlined,
    ThunderboltOutlined,
    TranslationOutlined
} from '@ant-design/icons';
import { Input, Popover, message } from 'antd';
import { getAIConfig, streamAICall } from '@/api/ai';
import { getAIModelDisplayTag, setCachedAIConfig } from '@/utils/preferences';
import { copyTextToClipboard } from '@/utils/formatters';
import { measureSelectionInContainer } from './SelectionCopyBubble/measureSelectionRect';
import SelectionAIResultCard from './SelectionCopyBubble/SelectionAIResultCard';

const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);

const AI_ACTIONS = [
    { key: 'polish', icon: <EditOutlined style={{ color: '#d97706' }} />, label: '智能润色', desc: '改进文笔与修辞，使表达更专业地道' },
    { key: 'continue', icon: <FastForwardOutlined style={{ color: '#2563eb' }} />, label: '承接续写', desc: '根据选中内容向下延伸创作' },
    { key: 'expand', icon: <FileAddOutlined style={{ color: '#0958d9' }} />, label: '丰富扩写', desc: '补充论据与细节，充实内容篇幅' },
    { key: 'summarize_text', icon: <CompressOutlined style={{ color: '#059669' }} />, label: '精简提炼', desc: '保留核心观点，剔除冗余修饰' },
    { key: 'grammar', icon: <CheckCircleOutlined style={{ color: '#10b981' }} />, label: '纠错校对', desc: '修正错别字、标点与语法病句' },
    { key: 'translate_en', icon: <TranslationOutlined style={{ color: '#0284c7' }} />, label: '翻译为英文', desc: '转换为自然流畅的现代英文' },
    { key: 'translate_zh', icon: <GlobalOutlined style={{ color: '#ea580c' }} />, label: '翻译为中文', desc: '转换为规范通顺的标准中文' }
];

const SelectionCopyBubble = ({ containerRef, editorContextRef }) => {
    const [visible, setVisible] = useState(false);
    const [copied, setCopied] = useState(false);
    const [position, setPosition] = useState({ top: 0, left: 0 });
    const [aiMenuOpen, setAiMenuOpen] = useState(false);
    const [aiCardOpen, setAiCardOpen] = useState(false);
    const [aiStreaming, setAiStreaming] = useState(false);
    const [aiResult, setAiResult] = useState('');
    const [aiAction, setAiAction] = useState('polish');
    const [customPrompt, setCustomPrompt] = useState('');
    const [resultCopied, setResultCopied] = useState(false);
    const [modelTag, setModelTag] = useState(() => getAIModelDisplayTag());

    const bubbleRef = useRef(null);
    const aiCardRef = useRef(null);
    const aiResultBoxRef = useRef(null);
    const hideTimerRef = useRef(null);
    const copyResetTimerRef = useRef(null);
    const activeSelectionRef = useRef(null);
    const visibleRef = useRef(false);
    const isAIActiveRef = useRef(false);
    const aiCardOpenRef = useRef(false);
    const aiMenuOpenRef = useRef(false);
    const aiStreamingRef = useRef(false);
    const abortControllerRef = useRef(null);

    useEffect(() => {
        visibleRef.current = visible;
    }, [visible]);

    useEffect(() => {
        aiCardOpenRef.current = aiCardOpen;
        aiMenuOpenRef.current = aiMenuOpen;
        aiStreamingRef.current = aiStreaming;
        isAIActiveRef.current = aiMenuOpen || aiCardOpen || aiStreaming;
    }, [aiMenuOpen, aiCardOpen, aiStreaming]);

    useEffect(() => {
        const refreshFromServer = () => {
            getAIConfig().then(res => {
                if (res) {
                    setCachedAIConfig(res);
                    setModelTag(getAIModelDisplayTag(res));
                }
            }).catch(() => {});
        };

        const handleConfigChange = e => setModelTag(getAIModelDisplayTag(e?.detail));
        const handleDismiss = () => {
            if (!aiStreamingRef.current) {
                setAiMenuOpen(false);
                setAiCardOpen(false);
                setVisible(false);
            }
        };

        window.addEventListener('ai-config-changed', handleConfigChange);
        window.addEventListener('ai-models-updated', refreshFromServer);
        window.addEventListener('dismiss-floating-cards', handleDismiss);
        refreshFromServer();

        return () => {
            window.removeEventListener('ai-config-changed', handleConfigChange);
            window.removeEventListener('ai-models-updated', refreshFromServer);
            window.removeEventListener('dismiss-floating-cards', handleDismiss);
        };
    }, []);

    useEffect(() => {
        if (aiMenuOpen) setModelTag(getAIModelDisplayTag());
    }, [aiMenuOpen]);

    useEffect(() => () => {
        abortControllerRef.current?.abort();
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
    }, []);

    const showCopiedFeedback = useCallback(() => {
        setCopied(true);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => {
            if (!isAIActiveRef.current) setVisible(false);
            setCopied(false);
        }, 800);
    }, []);

    const handleCopy = useCallback(async e => {
        e?.preventDefault();
        e?.stopPropagation();

        const selData = activeSelectionRef.current;
        const selectedText = selData?.text || window.getSelection()?.toString() || '';
        if (!selectedText) return;

        try {
            if (selData?.isPreview && selData?.range && navigator.clipboard && window.ClipboardItem) {
                const tempDiv = document.createElement('div');
                tempDiv.appendChild(selData.range.cloneContents());
                const htmlContent = tempDiv.innerHTML;
                if (htmlContent) {
                    await navigator.clipboard.write([
                        new ClipboardItem({
                            'text/html': new Blob([htmlContent], { type: 'text/html' }),
                            'text/plain': new Blob([selectedText], { type: 'text/plain' })
                        })
                    ]);
                } else {
                    await copyTextToClipboard(selectedText);
                }
            } else {
                await copyTextToClipboard(selectedText);
            }
            showCopiedFeedback();
        } catch {
            setCopied(false);
        }
    }, [showCopiedFeedback]);

    const updateBubblePosition = useCallback(() => {
        if (isAIActiveRef.current) return true;

        const measured = measureSelectionInContainer(containerRef?.current);
        if (measured) {
            activeSelectionRef.current = measured.selectionData;
            setPosition(measured.position);
            setVisible(true);
            setCopied(false);
            return true;
        }

        setVisible(false);
        setCopied(false);
        return false;
    }, [containerRef]);

    const handleTriggerAI = useCallback(async (actionKey, customText = '') => {
        const selectedText = activeSelectionRef.current?.text || '';
        if (!selectedText.trim()) {
            message.warning('请先选择要处理的文字');
            return;
        }

        setAiMenuOpen(false);
        setAiCardOpen(true);
        setAiStreaming(true);
        setAiResult('');
        setAiAction(actionKey);

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            await streamAICall(
                { action: actionKey, text: selectedText, customPrompt: customText },
                {
                    signal: controller.signal,
                    onDelta: (_delta, full) => {
                        setAiResult(full);
                        if (aiResultBoxRef.current) {
                            aiResultBoxRef.current.scrollTop = aiResultBoxRef.current.scrollHeight;
                        }
                    },
                    onFinish: () => setAiStreaming(false),
                    onError: err => {
                        setAiStreaming(false);
                        message.error(err.message || 'AI 生成异常');
                    }
                }
            );
        } catch {
            setAiStreaming(false);
        }
    }, []);

    const handleReplaceSelection = useCallback(() => {
        if (!aiResult) return;
        const selData = activeSelectionRef.current;
        const cm = editorContextRef?.current?.editor;

        if (cm && selData?.from && selData?.to) {
            cm.replaceRange(aiResult, selData.from, selData.to);
            cm.focus();
            message.success('已替换原文');
            setAiCardOpen(false);
            setVisible(false);
            return;
        }

        if (selData?.isPreview) {
            copyTextToClipboard(aiResult).then(() => {
                message.info('当前在只读预览区，已将生成内容复制至剪贴板');
            });
            setAiCardOpen(false);
            setVisible(false);
            return;
        }

        message.error('未找到对应编辑器光标选区');
    }, [aiResult, editorContextRef]);

    const handleInsertBelow = useCallback(() => {
        if (!aiResult) return;
        const selData = activeSelectionRef.current;
        const cm = editorContextRef?.current?.editor;

        if (cm && selData?.to) {
            cm.replaceRange('\n\n' + aiResult, selData.to, selData.to);
            cm.focus();
            message.success('已在下方插入生成内容');
            setAiCardOpen(false);
            setVisible(false);
            return;
        }

        copyTextToClipboard(aiResult).then(() => {
            message.info('已复制生成内容至剪贴板');
        });
        setAiCardOpen(false);
        setVisible(false);
    }, [aiResult, editorContextRef]);

    const handleCopyResult = useCallback(() => {
        if (!aiResult) return;
        copyTextToClipboard(aiResult).then(() => {
            setResultCopied(true);
            message.success('已复制 AI 内容');
            if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current);
            copyResetTimerRef.current = setTimeout(() => setResultCopied(false), 2000);
        });
    }, [aiResult]);

    const handleCloseAICard = useCallback(() => {
        abortControllerRef.current?.abort();
        setAiStreaming(false);
        setAiCardOpen(false);
        setAiMenuOpen(false);
        setVisible(false);
    }, []);

    useEffect(() => {
        const handleMouseUp = e => {
            if (bubbleRef.current?.contains(e.target) || aiCardRef.current?.contains(e.target) || isAIActiveRef.current) {
                return;
            }
            setTimeout(updateBubblePosition, 20);
        };

        const handleMouseDown = e => {
            if (bubbleRef.current?.contains(e.target) || aiCardRef.current?.contains(e.target)) {
                return;
            }
            if (e.target?.closest?.('.selection-ai-popover-overlay, .ant-popover')) {
                return;
            }
            if (aiCardOpenRef.current || aiMenuOpenRef.current) {
                if (!aiStreamingRef.current) {
                    setAiCardOpen(false);
                    setAiMenuOpen(false);
                    setVisible(false);
                }
                return;
            }
            setVisible(false);
            setCopied(false);
        };

        const handleKeyUp = e => {
            if (isAIActiveRef.current) return;
            if (e.shiftKey || ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                setTimeout(updateBubblePosition, 20);
            }
        };

        const handleScrollOrResize = () => {
            if (!isAIActiveRef.current) {
                setVisible(false);
                setCopied(false);
            }
        };

        const handleKeyDown = e => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
                if (visibleRef.current && activeSelectionRef.current?.text) {
                    showCopiedFeedback();
                }
            }
        };

        document.addEventListener('mouseup', handleMouseUp);
        document.addEventListener('mousedown', handleMouseDown);
        document.addEventListener('keyup', handleKeyUp);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('scroll', handleScrollOrResize, true);
        window.addEventListener('resize', handleScrollOrResize);

        return () => {
            document.removeEventListener('mouseup', handleMouseUp);
            document.removeEventListener('mousedown', handleMouseDown);
            document.removeEventListener('keyup', handleKeyUp);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('scroll', handleScrollOrResize, true);
            window.removeEventListener('resize', handleScrollOrResize);
        };
    }, [updateBubblePosition, showCopiedFeedback]);

    if (!visible) return null;

    const cardWidth = 460;
    let cardLeft = position.left;
    if (cardLeft - cardWidth / 2 < 16) {
        cardLeft = cardWidth / 2 + 16;
    } else if (cardLeft + cardWidth / 2 > window.innerWidth - 16) {
        cardLeft = window.innerWidth - cardWidth / 2 - 16;
    }

    let cardTop = position.top + 38;
    if (cardTop + 360 > window.innerHeight) {
        cardTop = Math.max(16, position.top - 380);
    }

    const aiMenuContent = (
        <div className="selection-ai-menu-popover" onMouseDown={e => e.stopPropagation()}>
            <div className="menu-header">
                <span className="menu-title">
                    <ThunderboltOutlined style={{ color: '#0958d9', marginRight: 6 }} />
                    AI 选区快捷创作
                </span>
                <span className="menu-model-tag" title={modelTag}>{modelTag}</span>
            </div>
            <div className="menu-grid">
                {AI_ACTIONS.map(action => (
                    <div key={action.key} className="menu-item" onClick={() => handleTriggerAI(action.key, '')}>
                        <span className="item-icon">{action.icon}</span>
                        <div className="item-info">
                            <div className="item-label">{action.label}</div>
                            <div className="item-desc">{action.desc}</div>
                        </div>
                    </div>
                ))}
            </div>
            <div className="menu-custom-input">
                <Input
                    size="small"
                    placeholder="自定义指令（如：转换为更加幽默的口吻）..."
                    value={customPrompt}
                    onChange={e => setCustomPrompt(e.target.value)}
                    onPressEnter={() => {
                        if (customPrompt.trim()) handleTriggerAI('custom', customPrompt);
                    }}
                    suffix={(
                        <SendOutlined
                            style={{
                                cursor: customPrompt.trim() ? 'pointer' : 'not-allowed',
                                color: customPrompt.trim() ? '#0958d9' : '#cbd5e1'
                            }}
                            onClick={() => {
                                if (customPrompt.trim()) handleTriggerAI('custom', customPrompt);
                            }}
                        />
                    )}
                />
            </div>
        </div>
    );

    return (
        <>
            <div
                ref={bubbleRef}
                className={`selection-copy-bubble ${copied ? 'is-copied' : ''}`}
                style={{ top: position.top, left: position.left }}
                onMouseDown={e => e.stopPropagation()}
            >
                <Popover
                    content={aiMenuContent}
                    trigger="click"
                    open={aiMenuOpen}
                    onOpenChange={setAiMenuOpen}
                    placement="bottom"
                    overlayClassName="selection-ai-popover-overlay"
                >
                    <div className="bubble-btn ai-action-btn" title="AI 智能创作助手">
                        <ThunderboltOutlined className="bubble-icon ai-sparkle-icon" />
                        <span className="bubble-text">AI 创作</span>
                    </div>
                </Popover>

                <div className="bubble-split-divider" />

                <div className="bubble-btn copy-action-btn" onClick={handleCopy} title={copied ? '已复制' : '复制选中文字'}>
                    {copied ? (
                        <>
                            <CheckOutlined className="bubble-icon copied-icon" />
                            <span className="bubble-text">已复制</span>
                        </>
                    ) : (
                        <>
                            <CopyOutlined className="bubble-icon" />
                            <span className="bubble-text">复制</span>
                            <kbd className="bubble-kbd">{isMac ? '⌘C' : 'Ctrl+C'}</kbd>
                        </>
                    )}
                </div>
            </div>

            {aiCardOpen && (
                <SelectionAIResultCard
                    cardRef={aiCardRef}
                    resultBoxRef={aiResultBoxRef}
                    top={cardTop}
                    left={cardLeft}
                    aiResult={aiResult}
                    aiStreaming={aiStreaming}
                    resultCopied={resultCopied}
                    onClose={handleCloseAICard}
                    onRetry={() => handleTriggerAI(aiAction, customPrompt)}
                    onCopy={handleCopyResult}
                    onInsertBelow={handleInsertBelow}
                    onReplace={handleReplaceSelection}
                />
            )}
        </>
    );
};

export default SelectionCopyBubble;

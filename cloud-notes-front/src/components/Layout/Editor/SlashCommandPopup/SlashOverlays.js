import React from 'react';
import {
    CheckOutlined,
    CloseOutlined,
    LoadingOutlined,
    ReloadOutlined,
    ThunderboltOutlined
} from '@ant-design/icons';

/**
 * 斜杠指令选择弹出层、自由起草行内 Prompt 条与流式生成状态胶囊集合
 */
const SlashOverlays = ({
    visible,
    position,
    filteredCommands,
    selectedIndex,
    listRef,
    onSelectIndex,
    onExecuteCommand,
    promptMode,
    promptInputRef,
    customPrompt,
    onChangeCustomPrompt,
    onSubmitCustomPrompt,
    onClosePromptMode,
    streaming,
    streamDone,
    streamCapsulePos,
    onAcceptStream,
    onRetryStream,
    onDiscardStream
}) => (
    <>
        {visible && (
            <div
                className="slash-command-popup"
                style={{ top: position.top, left: position.left }}
                onMouseDown={e => e.preventDefault()}
            >
                <div className="command-header">
                    <span className="header-title">
                        <ThunderboltOutlined style={{ color: 'var(--brand-cta)', marginRight: 6 }} />
                        行内指令中心
                    </span>
                    <span className="header-hint">按上下键选择，Enter 确认</span>
                </div>

                <div className="command-list" ref={listRef}>
                    {filteredCommands.length === 0 ? (
                        <div className="empty-command-hint">未找到匹配指令</div>
                    ) : (
                        filteredCommands.map((cmd, idx) => {
                            const isSelected = idx === selectedIndex;
                            return (
                                <div
                                    key={cmd.id}
                                    className={`command-item ${isSelected ? 'is-selected' : ''}`}
                                    onClick={() => onExecuteCommand(cmd)}
                                    onMouseEnter={() => onSelectIndex(idx)}
                                >
                                    <div className="item-icon-box">{cmd.icon}</div>
                                    <div className="item-info">
                                        <div className="item-title-row">
                                            <span className="item-title">{cmd.title}</span>
                                            <span className={`item-badge ${cmd.category}`}>
                                                {cmd.category === 'ai' ? 'AI' : (cmd.category === 'tools' ? '生态' : 'MD')}
                                            </span>
                                        </div>
                                        <div className="item-desc">{cmd.desc}</div>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        )}

        {promptMode && (
            <div
                className="slash-inline-prompt-pill"
                style={{ top: position.top, left: position.left }}
                onMouseDown={e => e.stopPropagation()}
            >
                <div className="pill-prefix">
                    <ThunderboltOutlined className="pulse-sparkle-icon" />
                    <span className="pill-tag">自由起草</span>
                </div>
                <input
                    ref={promptInputRef}
                    type="text"
                    className="pill-input"
                    placeholder="输入起草主题或要求，按 Enter 开始起草..."
                    value={customPrompt}
                    onChange={e => onChangeCustomPrompt(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === 'Enter' && customPrompt.trim()) {
                            e.preventDefault();
                            onSubmitCustomPrompt();
                        } else if (e.key === 'Escape') {
                            e.preventDefault();
                            onClosePromptMode();
                        }
                    }}
                />
                <div className="pill-actions">
                    <button
                        type="button"
                        className="pill-submit-btn"
                        disabled={!customPrompt.trim()}
                        onClick={onSubmitCustomPrompt}
                    >
                        起草
                    </button>
                    <button type="button" className="pill-close-btn" onClick={onClosePromptMode}>
                        <CloseOutlined />
                    </button>
                </div>
            </div>
        )}

        {(streaming || streamDone) && (
            <div
                className="slash-stream-action-capsule"
                style={{ top: streamCapsulePos.top, left: streamCapsulePos.left }}
                onMouseDown={e => e.preventDefault()}
            >
                <div className="capsule-status">
                    {streaming ? (
                        <>
                            <LoadingOutlined spin className="status-spin" />
                            <span className="status-text">AI 正在流式起草中...</span>
                        </>
                    ) : (
                        <>
                            <CheckOutlined className="status-done-icon" />
                            <span className="status-text">起草完成</span>
                        </>
                    )}
                </div>

                <div className="capsule-divider" />

                <div className="capsule-btns">
                    <button
                        type="button"
                        className="action-pill-btn accept-btn"
                        disabled={streaming}
                        onClick={onAcceptStream}
                        title="采纳并合入正文 (Tab)"
                    >
                        <CheckOutlined /> 采纳 <kbd>Tab</kbd>
                    </button>
                    <button
                        type="button"
                        className="action-pill-btn retry-btn"
                        disabled={streaming}
                        onClick={onRetryStream}
                        title="重新起草 (Ctrl+R)"
                    >
                        <ReloadOutlined /> 重试 <kbd>Ctrl+R</kbd>
                    </button>
                    <button
                        type="button"
                        className="action-pill-btn discard-btn"
                        onClick={onDiscardStream}
                        title="丢弃并撤销 (Esc)"
                    >
                        <CloseOutlined /> 丢弃 <kbd>Esc</kbd>
                    </button>
                </div>
            </div>
        )}
    </>
);

export default SlashOverlays;

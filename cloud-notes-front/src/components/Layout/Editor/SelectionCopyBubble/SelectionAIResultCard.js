import React from 'react';
import { Button, Spin } from 'antd';
import {
    CloseOutlined,
    CopyOutlined,
    ReloadOutlined,
    SwapOutlined,
    ThunderboltOutlined,
    VerticalAlignBottomOutlined
} from '@ant-design/icons';

/**
 * 选区 AI 流式生成结果悬浮卡片
 */
const SelectionAIResultCard = ({
    cardRef,
    resultBoxRef,
    top,
    left,
    aiResult,
    aiStreaming,
    resultCopied,
    onClose,
    onRetry,
    onCopy,
    onInsertBelow,
    onReplace
}) => (
    <div
        ref={cardRef}
        className="selection-ai-result-card"
        style={{ top, left }}
        onMouseDown={e => e.stopPropagation()}
    >
        <div className="card-header">
            <div className="card-header-left">
                <ThunderboltOutlined style={{ color: '#0958d9', fontSize: 15 }} />
                <span className="card-title">AI 创作</span>
            </div>
            <div className="card-header-right">
                <CloseOutlined className="close-btn" onClick={onClose} title="关闭" />
            </div>
        </div>

        <div ref={resultBoxRef} className="card-body">
            {aiResult ? (
                <>
                    <span className="result-text">{aiResult}</span>
                    {aiStreaming && <span className="typing-cursor" />}
                </>
            ) : (
                <div className="loading-placeholder">
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '24px 0' }}>
                        <Spin size="default" />
                        <span style={{ fontSize: 13, color: '#0958d9', fontWeight: 500 }}>正在实时推流生成中...</span>
                    </div>
                </div>
            )}
        </div>

        <div className="card-footer">
            <div className="footer-left">
                <Button size="small" icon={<ReloadOutlined />} disabled={aiStreaming} onClick={onRetry}>
                    重新生成
                </Button>
            </div>
            <div className="footer-right">
                <Button size="small" icon={<CopyOutlined />} onClick={onCopy} disabled={!aiResult}>
                    {resultCopied ? '已复制' : '复制'}
                </Button>
                <Button size="small" icon={<VerticalAlignBottomOutlined />} onClick={onInsertBelow} disabled={!aiResult || aiStreaming}>
                    下方插入
                </Button>
                <Button
                    size="small"
                    type="primary"
                    icon={<SwapOutlined />}
                    onClick={onReplace}
                    disabled={!aiResult || aiStreaming}
                    style={{ background: '#0958d9', borderColor: '#0958d9' }}
                >
                    替换原文
                </Button>
            </div>
        </div>
    </div>
);

export default SelectionAIResultCard;

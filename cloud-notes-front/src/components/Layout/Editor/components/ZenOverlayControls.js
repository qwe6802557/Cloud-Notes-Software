import React from 'react';
import {
    ColumnWidthOutlined,
    EditOutlined,
    EyeOutlined,
    FullscreenExitOutlined
} from '@ant-design/icons';

/**
 * 沉浸专注模式顶部悬浮切换与退出胶囊
 */
const ZenOverlayControls = ({ mode, onChangeMode, onExitZen }) => (
    <div className="zen-top-actions">
        <div className="zen-mode-switch-pill" role="group" aria-label="视图模式切换">
            <button
                type="button"
                className={`zen-switch-btn ${mode === 'preview' ? 'is-active' : ''}`}
                onClick={() => onChangeMode('preview')}
                title="阅读模式 (只看排版与图文)"
            >
                <EyeOutlined className="btn-icon" />
                <span>阅读</span>
            </button>
            <button
                type="button"
                className={`zen-switch-btn ${mode === 'edit' ? 'is-active' : ''}`}
                onClick={() => onChangeMode('edit')}
                title="写作模式 (专注纯源码编辑)"
            >
                <EditOutlined className="btn-icon" />
                <span>写作</span>
            </button>
            <button
                type="button"
                className={`zen-switch-btn ${mode === 'split' ? 'is-active' : ''}`}
                onClick={() => onChangeMode('split')}
                title="分屏模式 (左编辑右预览)"
            >
                <ColumnWidthOutlined className="btn-icon" />
                <span>分屏</span>
            </button>
        </div>

        <div
            className="zen-exit-pill"
            onClick={onExitZen}
            title="退出沉浸专注 (Esc)"
        >
            <FullscreenExitOutlined className="btn-icon" />
            <span>退出专注</span>
            <kbd className="zen-shortcut-key">Esc</kbd>
        </div>
    </div>
);

export default ZenOverlayControls;

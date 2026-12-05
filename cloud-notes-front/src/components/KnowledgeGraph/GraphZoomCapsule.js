import React from 'react';
import { Tooltip } from 'antd';
import {
    AimOutlined,
    FullscreenOutlined,
    FullscreenExitOutlined
} from '@ant-design/icons';

/**
 * 知识网络图谱右下角悬浮缩放控制胶囊
 * 对齐 Stitch 设计：- | 100% | + | 居中视图 | 全屏显示
 */
const GraphZoomCapsule = ({
    zoomPercent = 100,
    onZoomOut,
    onZoomIn,
    onResetView,
    isFullscreen = false,
    onToggleFullscreen,
    showFullscreen = true
}) => (
    <div className="graph-zoom-capsule" role="group" aria-label="图谱缩放控制">
        <Tooltip title="缩小">
            <button
                type="button"
                className="zoom-btn zoom-sign"
                aria-label="缩小"
                onClick={onZoomOut}
            >
                -
            </button>
        </Tooltip>

        <span className="zoom-percent-readout" title="当前缩放比例">
            {zoomPercent}%
        </span>

        <Tooltip title="放大">
            <button
                type="button"
                className="zoom-btn zoom-sign"
                aria-label="放大"
                onClick={onZoomIn}
            >
                +
            </button>
        </Tooltip>

        <span className="zoom-divider" />

        <Tooltip title="居中视图">
            <button
                type="button"
                className="zoom-btn"
                aria-label="居中视图"
                onClick={onResetView}
            >
                <AimOutlined />
            </button>
        </Tooltip>

        {showFullscreen && (
            <Tooltip title={isFullscreen ? '退出全屏' : '全屏显示'}>
                <button
                    type="button"
                    className="zoom-btn"
                    aria-label={isFullscreen ? '退出全屏' : '全屏显示'}
                    onClick={onToggleFullscreen}
                >
                    {isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                </button>
            </Tooltip>
        )}
    </div>
);

export default GraphZoomCapsule;

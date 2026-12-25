import React, { useId } from 'react';
import './index.less';

/**
 * 囧人云笔记（Cloud Notes）商业级品牌徽标组件
 * 采用瑞士建筑极简几何抽象：圆角方窗 + 上方对称折角 + 中心知识节点（呼应「囧」字结构与云端知识窗格）
 *
 * @param {object} props
 * @param {number} [props.size=32] 图标边长（px）
 * @param {'cobalt'|'dark'|'mono'} [props.variant='cobalt'] 视觉变体
 * @param {boolean} [props.withText=false] 是否展示横版品牌组合文案
 * @param {boolean} [props.showEnglish=true] 横版组合时是否展示 Cloud Notes 英文副标
 * @param {string} [props.className] 自定义外层类名
 */
const BrandLogo = ({
    size = 32,
    variant = 'cobalt',
    withText = false,
    showEnglish = true,
    className = ''
}) => {
    const rawId = useId();
    const gradientId = `cn-brand-cobalt-${rawId.replace(/:/g, '')}`;
    const isMono = variant === 'mono';
    const isDark = variant === 'dark';

    const mark = (
        <svg
            width={size}
            height={size}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={`brand-logo-svg is-${variant}`}
            aria-hidden="true"
        >
            <defs>
                <linearGradient id={gradientId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#1677FF" />
                    <stop offset="100%" stopColor="#0958D9" />
                </linearGradient>
            </defs>

            {/* 外层圆角容器 */}
            {!isMono ? (
                <>
                    <rect
                        x="2"
                        y="2"
                        width="60"
                        height="60"
                        rx="15"
                        fill={isDark ? '#0F172A' : `url(#${gradientId})`}
                    />
                    <rect
                        x="2.75"
                        y="2.75"
                        width="58.5"
                        height="58.5"
                        rx="14.25"
                        stroke={isDark ? 'rgba(248,250,252,0.16)' : 'rgba(255,255,255,0.22)'}
                        strokeWidth="1.5"
                    />
                </>
            ) : (
                <rect
                    x="3"
                    y="3"
                    width="58"
                    height="58"
                    rx="14"
                    stroke="currentColor"
                    strokeWidth="2.5"
                />
            )}

            {/* 建筑窗格外框（呼应「囧」外框与笔记页） */}
            <rect
                x="15"
                y="14"
                width="34"
                height="36"
                rx="6.5"
                stroke={isMono ? 'currentColor' : '#FFFFFF'}
                strokeWidth="3.8"
                strokeLinejoin="round"
            />

            {/* 上方对称折角斜梁（呼应「囧」上八与云端屋脊） */}
            <path
                d="M28.5 16L16.5 29.5M35.5 16L47.5 29.5"
                stroke={isMono ? 'currentColor' : '#FFFFFF'}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeLinejoin="round"
            />

            {/* 下方居中知识节点方块（呼应「囧」内口与知识卡片） */}
            <rect
                x="26.5"
                y="33.5"
                width="11"
                height="10.5"
                rx="2.6"
                fill={isMono ? 'currentColor' : '#FFFFFF'}
            />
        </svg>
    );

    if (!withText) {
        return (
            <span className={`brand-logo-wrap ${className}`} aria-label="囧人云笔记">
                {mark}
            </span>
        );
    }

    return (
        <span className={`brand-logo-lockup ${className}`}>
            {mark}
            <span className="brand-logo-text-group">
                <span className="brand-logo-cn">囧人云笔记</span>
                {showEnglish && (
                    <>
                        <span className="brand-logo-dot" aria-hidden="true">·</span>
                        <span className="brand-logo-en">Cloud Notes</span>
                    </>
                )}
            </span>
        </span>
    );
};

export default BrandLogo;

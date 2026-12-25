import React, { useEffect } from 'react';
import { Image, Space, Tooltip } from 'antd';
import { ExportOutlined, OneToOneOutlined } from '@ant-design/icons';

/**
 * 构建预览区 Markdown 图片画廊数据（长图或超高截图启用点对点纵向自然滚动模式）
 */
export function buildPreviewGalleryFromTarget(target) {
    if (!target || target.tagName !== 'IMG' || !target.closest('.markdown-body')) {
        return null;
    }

    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const container = target.closest('.markdown-body');
    const imgElements = Array.from(container.querySelectorAll('img'));
    const images = imgElements.map(img => {
        const naturalWidth = img.naturalWidth || img.width || 1;
        const naturalHeight = img.naturalHeight || img.height || 1;
        const realSrc = img.dataset.src || img.getAttribute('src') || img.src;
        const isTall = (naturalHeight / naturalWidth > 1.25) || (naturalHeight > vh * 0.85);
        return {
            src: realSrc,
            alt: img.getAttribute('alt') || '笔记图片',
            isTall,
            naturalWidth,
            naturalHeight
        };
    });

    const clickedIndex = imgElements.indexOf(target);
    const targetSrc = target.dataset?.src || target.getAttribute('src') || target.src;
    const targetNatW = target.naturalWidth || target.width || 1;
    const targetNatH = target.naturalHeight || target.height || 1;
    const targetIsTall = (targetNatH / targetNatW > 1.25) || (targetNatH > vh * 0.85);

    return {
        visible: true,
        current: clickedIndex >= 0 ? clickedIndex : 0,
        images: images.length > 0 ? images : [{
            src: targetSrc,
            alt: target.getAttribute('alt') || '笔记图片',
            isTall: targetIsTall,
            naturalWidth: targetNatW,
            naturalHeight: targetNatH
        }]
    };
}

/**
 * 笔记图片全功能画廊预览器（支持长图锁定 X 轴纵向平滑拖拽与滚轮阅读）
 */
const ImageGalleryPreview = ({ imagePreview, setImagePreview }) => {
    const { visible, current, images } = imagePreview;
    const isCurrentPreviewTall = Boolean(images[current]?.isTall);

    useEffect(() => {
        if (!visible || !isCurrentPreviewTall) {
            return undefined;
        }

        let isDown = false;
        let startY = 0;
        let startScrollTop = 0;
        let activeWrap = null;

        const handleMouseDown = e => {
            if (e.button !== 0 || !activeWrap) return;
            if (e.target.closest('.ant-image-preview-operations, .cloud-note-preview-custom-toolbar, .ant-image-preview-switch-left, .ant-image-preview-switch-right, .ant-image-preview-close')) {
                return;
            }
            isDown = true;
            startY = e.clientY;
            startScrollTop = activeWrap.scrollTop;
            activeWrap.classList.add('is-dragging');
            activeWrap.style.scrollBehavior = 'auto';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        };

        const handleMouseMove = e => {
            if (!isDown || !activeWrap) return;
            const deltaY = e.clientY - startY;
            activeWrap.scrollTop = startScrollTop - deltaY;
        };

        const handleMouseUp = () => {
            if (!isDown) return;
            isDown = false;
            if (activeWrap) {
                activeWrap.classList.remove('is-dragging');
                activeWrap.style.scrollBehavior = 'smooth';
            }
            document.body.style.userSelect = '';
        };

        const timer = setTimeout(() => {
            activeWrap = document.querySelector('.cloud-note-image-preview.is-tall-image .ant-image-preview-wrap');
            if (activeWrap) {
                activeWrap.scrollTo({ top: 0, behavior: 'instant' });
                activeWrap.addEventListener('mousedown', handleMouseDown);
            }
        }, 30);

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        return () => {
            clearTimeout(timer);
            if (activeWrap) {
                activeWrap.removeEventListener('mousedown', handleMouseDown);
                activeWrap.classList.remove('is-dragging');
            }
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            document.body.style.userSelect = '';
        };
    }, [visible, current, isCurrentPreviewTall]);

    return (
        <div style={{ display: 'none' }}>
            <Image.PreviewGroup
                preview={{
                    visible,
                    onVisibleChange: nextVisible => {
                        setImagePreview(prev => ({ ...prev, visible: nextVisible }));
                    },
                    current,
                    onChange: nextCurrent => {
                        setImagePreview(prev => ({ ...prev, current: nextCurrent }));
                    },
                    rootClassName: `cloud-note-image-preview ${isCurrentPreviewTall ? 'is-tall-image' : ''}`,
                    minScale: 1,
                    maxScale: 5,
                    scaleStep: 0.5,
                    movable: !isCurrentPreviewTall,
                    imageRender: (originalNode, info) => {
                        const scale = info?.transform?.scale || 1;
                        const activeIndex = typeof info?.current === 'number' ? info.current : current;
                        const isTall = Boolean(images[activeIndex]?.isTall);
                        let nodeStyle = originalNode.props.style || {};

                        if (isTall) {
                            const currentTransform = nodeStyle.transform || '';
                            const cleanTransform = currentTransform.replace(/translate3d\([^)]+\)/, 'translate3d(0px, 0px, 0px)');
                            nodeStyle = {
                                ...nodeStyle,
                                transform: cleanTransform,
                                transformOrigin: 'top center'
                            };
                        }

                        return React.cloneElement(originalNode, {
                            className: `${originalNode.props.className || ''} ${scale > 1 ? 'is-zoomed' : ''}`.trim(),
                            style: {
                                ...nodeStyle,
                                cursor: isTall ? 'grab' : scale > 1 ? 'grab' : originalNode.props.style?.cursor
                            },
                            draggable: false,
                            onWheel: e => {
                                if (isTall && scale <= 1 && !e.ctrlKey) {
                                    e.stopPropagation();
                                    const wrap = document.querySelector('.cloud-note-image-preview.is-tall-image .ant-image-preview-wrap');
                                    if (wrap) {
                                        wrap.scrollBy({ top: e.deltaY, behavior: 'auto' });
                                    }
                                }
                            }
                        });
                    },
                    toolbarRender: (originalNode, info) => {
                        const scale = info?.transform?.scale || 1;
                        const isTall = Boolean(images[current]?.isTall);
                        return (
                            <Space size={12} className="cloud-note-preview-custom-toolbar">
                                {originalNode}
                                <Tooltip title={scale > 1 ? '复位至自适应最佳尺寸' : '当前已是自适应最佳尺寸'}>
                                    <OneToOneOutlined
                                        className={`cloud-note-preview-toolbar-btn ${scale <= 1 ? 'is-disabled' : ''}`}
                                        onClick={() => {
                                            if (scale > 1) {
                                                info?.actions?.onReset?.();
                                                if (isTall) {
                                                    const wrap = document.querySelector('.cloud-note-image-preview.is-tall-image .ant-image-preview-wrap');
                                                    if (wrap) wrap.scrollTo({ top: 0, behavior: 'smooth' });
                                                }
                                            }
                                        }}
                                        style={scale <= 1 ? { opacity: 0.45, cursor: 'not-allowed' } : {}}
                                    />
                                </Tooltip>
                                <Tooltip title="在新标签页查看原图">
                                    <ExportOutlined
                                        className="cloud-note-preview-toolbar-btn"
                                        onClick={() => {
                                            const activeImg = images[current]?.src;
                                            if (activeImg) {
                                                window.open(activeImg, '_blank');
                                            }
                                        }}
                                    />
                                </Tooltip>
                            </Space>
                        );
                    }
                }}
            >
                {images.map((item, index) => (
                    <Image key={`${item.src}-${index}`} src={item.src} alt={item.alt} />
                ))}
            </Image.PreviewGroup>
        </div>
    );
};

export default ImageGalleryPreview;

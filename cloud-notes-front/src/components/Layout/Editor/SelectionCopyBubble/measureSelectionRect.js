/**
 * measureSelectionRect.js - 测算预览区原生 DOM 与 CodeMirror 编辑区选区的安全浮窗坐标
 */

const clampBubbleCoords = rect => {
    const bubbleWidth = 180;
    const bubbleHeight = 34;

    let top = rect.top - bubbleHeight - 8;
    let left = rect.left + rect.width / 2;

    if (top < 64) {
        top = rect.bottom + 8;
    }

    const minLeft = bubbleWidth / 2 + 12;
    const maxLeft = window.innerWidth - bubbleWidth / 2 - 12;
    left = Math.max(minLeft, Math.min(maxLeft, left));

    return { top, left };
};

/**
 * 探测容器内当前激活选区（优先预览区原生 Selection，其次 CodeMirror 选区）
 * @returns {{ position: { top: number, left: number }, selectionData: object } | null}
 */
export function measureSelectionInContainer(container) {
    if (!container) return null;

    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
        const text = selection.toString().trim();
        if (text) {
            const range = selection.getRangeAt(0);
            const ancestor = range.commonAncestorContainer;
            const ancestorEl = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor : ancestor.parentElement;

            if (ancestorEl && container.contains(ancestorEl)) {
                const isPreview = Boolean(ancestorEl.closest('.bytemd-preview, .preview-only, .markdown-body'));
                const rect = range.getBoundingClientRect();

                if (rect.width > 0 && rect.height > 0) {
                    return {
                        position: clampBubbleCoords(rect),
                        selectionData: {
                            text: selection.toString(),
                            isPreview,
                            range: isPreview ? range.cloneRange() : null,
                            from: null,
                            to: null
                        }
                    };
                }
            }
        }
    }

    const cmEl = container.querySelector('.CodeMirror');
    const cm = cmEl?.CodeMirror;
    if (cm && typeof cm.somethingSelected === 'function' && cm.somethingSelected()) {
        const cmText = cm.getSelection();
        if (cmText && cmText.trim()) {
            const selectedEls = cmEl.querySelectorAll('.CodeMirror-selected');
            let rect = null;

            if (selectedEls.length > 0) {
                let top = Infinity;
                let bottom = -Infinity;
                let left = Infinity;
                let right = -Infinity;

                selectedEls.forEach(el => {
                    const r = el.getBoundingClientRect();
                    if (r.width > 0 && r.height > 0) {
                        top = Math.min(top, r.top);
                        bottom = Math.max(bottom, r.bottom);
                        left = Math.min(left, r.left);
                        right = Math.max(right, r.right);
                    }
                });

                if (top !== Infinity) {
                    rect = { top, bottom, left, right, width: right - left, height: bottom - top };
                }
            }

            if (!rect && typeof cm.cursorCoords === 'function') {
                const fromCoords = cm.cursorCoords(true, 'window');
                const toCoords = cm.cursorCoords(false, 'window');
                rect = {
                    top: Math.min(fromCoords.top, toCoords.top),
                    bottom: Math.max(fromCoords.bottom, toCoords.bottom),
                    left: Math.min(fromCoords.left, toCoords.left),
                    right: Math.max(fromCoords.right, toCoords.right),
                    width: Math.abs(toCoords.left - fromCoords.left) || 10,
                    height: Math.abs(toCoords.bottom - fromCoords.top) || 20
                };
            }

            if (rect && rect.top > 0) {
                return {
                    position: clampBubbleCoords(rect),
                    selectionData: {
                        text: cmText,
                        isPreview: false,
                        range: null,
                        from: cm.getCursor('from'),
                        to: cm.getCursor('to')
                    }
                };
            }
        }
    }

    return null;
}

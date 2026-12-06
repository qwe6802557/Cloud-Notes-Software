/**
 * 主动清理当前聚焦元素与背景残留的 Ant Design Tooltip 状态
 * 在打开顶层 Modal（个人设置、AI 模型控制台、命令面板、更新弹窗）或切换主视图前调用，
 * 避免背景按钮（例如随心记“关闭预览”）残留的高 z-index Tooltip 穿透遮挡上层弹窗文字。
 */
export function dismissActiveTooltips() {
    if (typeof document === 'undefined') return;

    // 1. 主动失焦当前触发元素，清理 focus 态悬浮提示
    const activeEl = document.activeElement;
    if (activeEl && activeEl !== document.body && typeof activeEl.blur === 'function') {
        activeEl.blur();
    }

    // 2. 驱动所有处于展开态（.ant-tooltip-open）的 rc-tooltip 触发源立即走原生关闭逻辑
    const openTriggers = document.querySelectorAll('.ant-tooltip-open');
    openTriggers.forEach(trigger => {
        trigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true }));
        trigger.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: true }));
        if (typeof PointerEvent === 'function') {
            trigger.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, cancelable: true }));
        }
    });
}

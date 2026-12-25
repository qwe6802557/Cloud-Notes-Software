import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useNoteTabs } from '../useNoteTabs';

global.IS_REACT_ACT_ENVIRONMENT = true;

function mountUseNoteTabs(props = {}) {
    const result = { current: null };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    function Harness({ hookProps }) {
        result.current = useNoteTabs(hookProps);
        return null;
    }

    const mountHarness = () => {
        root.render(<Harness hookProps={props} />);
    };
    act(mountHarness);

    return {
        result,
        unmount: () => {
            act(() => root.unmount());
            container.remove();
        }
    };
}

describe('useNoteTabs 多标签双栏状态、重映射与事件同步测试', () => {
    beforeEach(() => {
        localStorage.clear();
        jest.clearAllMocks();
    });

    it('支持主副双栏开合、固定置前、跨栏投送与双栏对调', () => {
        const onActiveNoteChange = jest.fn();
        const { result, unmount } = mountUseNoteTabs({ onActiveNoteChange });

        act(() => {
            result.current.openTab('n1', { title: '笔记1', pane: 'primary' });
            result.current.openTab('n2', { title: '笔记2', pane: 'primary' });
        });
        expect(result.current.primaryTabs.map(t => t.id)).toEqual(['n1', 'n2']);
        expect(result.current.primaryActiveId).toBe('n2');

        act(() => {
            result.current.togglePinTab('n2', 'primary');
        });
        expect(result.current.primaryTabs.map(t => t.id)).toEqual(['n2', 'n1']);
        expect(result.current.primaryTabs[0].isPinned).toBe(true);

        act(() => {
            result.current.moveTabCrossPane({
                id: 'n1',
                title: '笔记1',
                sourcePane: 'primary',
                targetPane: 'secondary'
            });
        });
        expect(result.current.isSplitViewOpen).toBe(true);
        expect(result.current.primaryTabs.map(t => t.id)).toEqual(['n2']);
        expect(result.current.secondaryTabs.map(t => t.id)).toEqual(['n1']);

        act(() => {
            result.current.swapPanes();
        });
        expect(result.current.primaryTabs.map(t => t.id)).toEqual(['n1']);
        expect(result.current.secondaryTabs.map(t => t.id)).toEqual(['n2']);

        unmount();
    });

    it('支持 local_ 临时 ID 重映射与全局重命名/删除事件同步', () => {
        const { result, unmount } = mountUseNoteTabs({});

        act(() => {
            result.current.openTab('local_temp_1', { title: '离线草稿', pane: 'primary' });
            result.current.setTabDirty('local_temp_1', true, 'primary');
        });

        act(() => {
            result.current.remapTabId('local_temp_1', 'real_999', '已上云标题');
        });
        expect(result.current.primaryActiveId).toBe('real_999');
        expect(result.current.primaryTabs[0]).toMatchObject({
            id: 'real_999',
            title: '已上云标题',
            isDirty: false
        });

        act(() => {
            window.dispatchEvent(new CustomEvent('note-title-updated', { detail: { id: 'real_999', title: '改名后标题' } }));
        });
        expect(result.current.primaryTabs[0].title).toBe('改名后标题');

        act(() => {
            window.dispatchEvent(new CustomEvent('note-deleted', { detail: { id: 'real_999' } }));
        });
        expect(result.current.primaryTabs).toHaveLength(0);
        expect(result.current.primaryActiveId).toBeNull();

        unmount();
    });
});

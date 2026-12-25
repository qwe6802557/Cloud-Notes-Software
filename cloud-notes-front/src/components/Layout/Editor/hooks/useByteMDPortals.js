import { useEffect, useState } from 'react';

/**
 * 锚定 ByteMD 原生状态栏与预览区 Portal 容器，并将 MutationObserver 观测域收敛至主编辑滚动区
 */
export function useByteMDPortals({ editorContainerRef, mode, selectedNote, loading }) {
    const [statusAnchorEl, setStatusAnchorEl] = useState(null);
    const [readingTimeAnchorEl, setReadingTimeAnchorEl] = useState(null);
    const [backlinksAnchorEl, setBacklinksAnchorEl] = useState(null);

    useEffect(() => {
        if (mode === 'preview') {
            setStatusAnchorEl(null);
            setReadingTimeAnchorEl(null);
            setBacklinksAnchorEl(null);
            return undefined;
        }

        const container = editorContainerRef.current;
        if (!container) return undefined;

        const scopeRoot = container.querySelector('.primary-editor-scroll-area') || container;

        const attachAnchors = () => {
            const statusLeft = scopeRoot.querySelector('.bytemd-status-left');
            if (statusLeft) {
                let readingAnchor = statusLeft.querySelector('.bytemd-status-reading-anchor');
                if (!readingAnchor) {
                    readingAnchor = document.createElement('span');
                    readingAnchor.className = 'bytemd-status-reading-anchor';
                    if (statusLeft.children.length > 1) {
                        statusLeft.insertBefore(readingAnchor, statusLeft.children[1]);
                    } else {
                        statusLeft.appendChild(readingAnchor);
                    }
                }
                setReadingTimeAnchorEl(prev => (prev === readingAnchor ? prev : readingAnchor));
            }

            const statusRight = scopeRoot.querySelector('.bytemd-status-right');
            if (statusRight) {
                let anchor = statusRight.querySelector('.bytemd-status-save-anchor');
                if (!anchor) {
                    anchor = document.createElement('div');
                    anchor.className = 'bytemd-status-save-anchor';
                    statusRight.insertBefore(anchor, statusRight.firstChild);
                }
                setStatusAnchorEl(prev => (prev === anchor ? prev : anchor));
            }

            const previewEl = scopeRoot.querySelector('.bytemd-preview');
            if (previewEl) {
                let backlinkAnchor = previewEl.querySelector('.bytemd-backlinks-anchor');
                if (!backlinkAnchor) {
                    backlinkAnchor = document.createElement('div');
                    backlinkAnchor.className = 'bytemd-backlinks-anchor';
                    previewEl.appendChild(backlinkAnchor);
                }
                setBacklinksAnchorEl(prev => (prev === backlinkAnchor ? prev : backlinkAnchor));
            }
        };

        attachAnchors();
        const timer = setTimeout(attachAnchors, 80);

        const observer = new MutationObserver(() => {
            attachAnchors();
        });

        observer.observe(scopeRoot, { childList: true, subtree: true });

        return () => {
            clearTimeout(timer);
            observer.disconnect();
        };
    }, [editorContainerRef, mode, selectedNote, loading]);

    return {
        statusAnchorEl,
        readingTimeAnchorEl,
        backlinksAnchorEl
    };
}

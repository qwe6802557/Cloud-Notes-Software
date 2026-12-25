/**
 * editorContextPlugin.js - ByteMD 基础插件集与编辑上下文/粘贴拖拽桥接插件
 */

import gfm from '@bytemd/plugin-gfm';
import gemoji from '@bytemd/plugin-gemoji';
import math from '@bytemd/plugin-math';
import mermaid from '@bytemd/plugin-mermaid';
import breaks from '@bytemd/plugin-breaks';
import zhHans from 'bytemd/locales/zh_Hans.json';
import zhHansMermaid from '@bytemd/plugin-mermaid/locales/zh_Hans.json';
import zhHansGfm from '@bytemd/plugin-gfm/locales/zh_Hans.json';
import zhHansMath from '@bytemd/plugin-math/locales/zh_Hans.json';
import selectiveHighlightPlugin from './selectiveHighlightPlugin';
import lazyImagePlugin from './lazyImagePlugin';
import wikiLinkPlugin from './wikiLinkPlugin';

export const editorLocale = {
    ...zhHans
};

export const basePlugins = [
    gfm({ locale: zhHansGfm }),
    selectiveHighlightPlugin(),
    gemoji(),
    math({ locale: zhHansMath }),
    mermaid({ locale: zhHansMermaid }),
    breaks(),
    lazyImagePlugin(),
    wikiLinkPlugin()
];

export const createEditorContextPlugin = (editorContextRef, onHandleDroppedFiles) => ({
    editorEffect(ctx) {
        editorContextRef.current = ctx;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('editor-context-changed'));
        }

        const handlePaste = async (_, event) => {
            const items = Array.from(event?.clipboardData?.items || []);
            const files = items
                .filter(item => item.kind === 'file')
                .map(item => item.getAsFile())
                .filter(Boolean);

            if (files.length === 0) {
                return;
            }

            event.preventDefault();
            await onHandleDroppedFiles(files);
        };

        const handleDrop = async (_, event) => {
            const files = Array.from(event?.dataTransfer?.files || []).filter(Boolean);

            if (files.length === 0) {
                return;
            }

            event.preventDefault();
            await onHandleDroppedFiles(files);
        };

        ctx.editor.on('paste', handlePaste);
        ctx.editor.on('drop', handleDrop);

        return () => {
            if (typeof ctx.editor.off === 'function') {
                ctx.editor.off('paste', handlePaste);
                ctx.editor.off('drop', handleDrop);
            }

            if (editorContextRef.current === ctx) {
                editorContextRef.current = null;
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('editor-context-changed'));
                }
            }
        };
    }
});

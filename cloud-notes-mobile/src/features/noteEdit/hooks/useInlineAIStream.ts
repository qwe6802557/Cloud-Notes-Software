import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { streamAICall, StreamAIParams } from '../../../api/aiApi';
import { getErrorMessage } from '../../../utils/uiFeedback';
import {
  INLINE_AI_ACTION_NAMES,
  SelectionRange,
  resolveInlineAIAction,
} from '../editorTextHelper';

/**
 * 管理笔记编辑页行内 AI 划词/续写流式预览卡片、中止控制与选区替换/插入
 */
export function useInlineAIStream({
  title,
  content,
  cursorPosition,
  setCursorPosition,
  onContentChange,
}: {
  title: string;
  content: string;
  cursorPosition: SelectionRange;
  setCursorPosition: (pos: SelectionRange) => void;
  onContentChange: (nextContent: string) => void;
}) {
  const [inlineCardVisible, setInlineCardVisible] = useState(false);
  const [inlineActionName, setInlineActionName] = useState('');
  const [inlineIsStreaming, setInlineIsStreaming] = useState(false);
  const [inlineStreamingText, setInlineStreamingText] = useState('');
  const [inlineErrorMessage, setInlineErrorMessage] = useState('');
  const [inlineSelectionSnapshot, setInlineSelectionSnapshot] = useState<SelectionRange | null>(null);
  const [lastInlineParams, setLastInlineParams] = useState<StreamAIParams | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  const handleStopInlineStream = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setInlineIsStreaming(false);
  }, []);

  const startInlineStream = useCallback((params: StreamAIParams) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setInlineCardVisible(true);
    setInlineIsStreaming(true);
    setInlineStreamingText('');
    setInlineErrorMessage('');

    streamAICall(params, {
      signal: controller.signal,
      onDelta: (_, fullText) => setInlineStreamingText(fullText),
      onFinish: fullText => {
        setInlineStreamingText(fullText);
        setInlineIsStreaming(false);
      },
      onError: err => {
        if (err.name === 'AbortError') {
          setInlineIsStreaming(false);
          return;
        }
        setInlineErrorMessage(err.message || '生成失败，请检查网络服务');
        setInlineIsStreaming(false);
      },
    }).catch((err: unknown) => {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setInlineErrorMessage(getErrorMessage(err, '网络连接异常'));
      }
      setInlineIsStreaming(false);
    });
  }, []);

  const handleTriggerInlineAI = useCallback(
    (actionKey: string, customPrompt?: string) => {
      const range = { ...cursorPosition };
      const hasSelection = range.start !== range.end;
      setInlineSelectionSnapshot(range);

      let targetText = '';
      if (hasSelection) {
        targetText = content.substring(range.start, range.end);
      } else if (actionKey === 'continue') {
        targetText = range.end > 0 ? content.substring(0, range.end) : content;
      } else {
        targetText = content;
      }

      if (!targetText.trim() && actionKey !== 'custom') {
        Alert.alert('提示', '当前选区或正文内容为空，无法执行该操作');
        return;
      }

      const resolvedAction = resolveInlineAIAction(actionKey, targetText);
      const displayLabel =
        resolvedAction === 'custom'
          ? customPrompt
            ? `指令: ${customPrompt.slice(0, 10)}`
            : '自定义指令'
          : INLINE_AI_ACTION_NAMES[resolvedAction] || 'AI 润色';
      setInlineActionName(displayLabel);

      const params: StreamAIParams = {
        action: resolvedAction,
        text: targetText,
        noteTitle: title,
        customPrompt,
      };
      setLastInlineParams(params);
      startInlineStream(params);
    },
    [cursorPosition, content, title, startInlineStream]
  );

  const handleApplyInlineReplace = useCallback(
    (replacementText: string) => {
      handleStopInlineStream();
      const range = inlineSelectionSnapshot || cursorPosition;
      if (range.start !== range.end) {
        const before = content.substring(0, range.start);
        const after = content.substring(range.end);
        onContentChange(before + replacementText + after);
        const newPos = range.start + replacementText.length;
        setCursorPosition({ start: newPos, end: newPos });
      } else {
        onContentChange(replacementText);
      }
      setInlineCardVisible(false);
      setInlineSelectionSnapshot(null);
    },
    [handleStopInlineStream, inlineSelectionSnapshot, cursorPosition, content, onContentChange, setCursorPosition]
  );

  const handleApplyInlineInsert = useCallback(
    (insertionText: string) => {
      handleStopInlineStream();
      const range = inlineSelectionSnapshot || cursorPosition;
      const insertPos = range.end || content.length;
      const before = content.substring(0, insertPos);
      const after = content.substring(insertPos);
      const prefix = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      onContentChange(before + prefix + insertionText + after);
      const newPos = insertPos + prefix.length + insertionText.length;
      setCursorPosition({ start: newPos, end: newPos });
      setInlineCardVisible(false);
      setInlineSelectionSnapshot(null);
    },
    [handleStopInlineStream, inlineSelectionSnapshot, cursorPosition, content, onContentChange, setCursorPosition]
  );

  const handleCloseInlineCard = useCallback(() => {
    handleStopInlineStream();
    setInlineCardVisible(false);
    setInlineSelectionSnapshot(null);
  }, [handleStopInlineStream]);

  return {
    inlineCardVisible,
    inlineActionName,
    inlineIsStreaming,
    inlineStreamingText,
    inlineErrorMessage,
    inlineSelectionSnapshot,
    lastInlineParams,
    startInlineStream,
    handleTriggerInlineAI,
    handleStopInlineStream,
    handleApplyInlineReplace,
    handleApplyInlineInsert,
    handleCloseInlineCard,
  };
}

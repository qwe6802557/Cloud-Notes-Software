import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import {
  CitationItem,
  getRAGStats,
  getSemanticGraph,
  RAGStats,
  streamRAGChat,
  triggerRAGReindex,
} from '../../api/ragApi';
import * as notesApi from '../../api/notesApi';
import { useActiveAIModelLabel } from '../../hooks/useActiveAIModelLabel';
import { getErrorMessage } from '../../utils/uiFeedback';
import { GraphLink, GraphNode } from '../KnowledgeGalaxyView';
import { buildGalaxySubgraph } from './ragGraphHelper';

export type RAGScopeType = 'all' | 'notebook' | 'note';
export type RAGViewModeTab = 'chat' | 'galaxy';

export interface RAGMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  isStreaming?: boolean;
  modelName?: string;
  latencyMs?: number;
}

/**
 * 知识库 RAG 流式问答、索引统计与局部星系图谱数据管理
 */
export function useRAGChat({
  visible,
  initialMode,
  defaultScope,
  currentNoteId,
  currentNotebookId,
}: {
  visible: boolean;
  initialMode: RAGViewModeTab;
  defaultScope?: RAGScopeType;
  currentNoteId?: string;
  currentNotebookId?: string;
}) {
  const { activeModelLabel: resolvedModelLabel, refresh: refreshModelLabel } =
    useActiveAIModelLabel(visible);
  const activeModelLabel = resolvedModelLabel || '系统引擎';

  const [activeTab, setActiveTab] = useState<RAGViewModeTab>(initialMode);
  const [scope, setScope] = useState<RAGScopeType>('all');
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<RAGMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [stats, setStats] = useState<RAGStats | null>(null);
  const [isReindexing, setIsReindexing] = useState(false);

  const [galaxyLoading, setGalaxyLoading] = useState(false);
  const [galaxyNodes, setGalaxyNodes] = useState<GraphNode[]>([]);
  const [galaxyLinks, setGalaxyLinks] = useState<GraphLink[]>([]);
  const [galaxyFocusId, setGalaxyFocusId] = useState('');
  const [galaxyFocusTitle, setGalaxyFocusTitle] = useState('');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const galaxySeqRef = useRef(0);

  const loadStats = useCallback(async () => {
    try {
      const statsRes = await getRAGStats().catch(() => null);
      if (statsRes?.code === 200 && statsRes.data) {
        setStats(statsRes.data);
      }
    } catch {
      // 统计卡片失败不阻断问答主流程
    }
  }, []);

  const loadGalaxyData = useCallback(
    async (overrideFocusId?: string) => {
      const seq = ++galaxySeqRef.current;
      setGalaxyLoading(true);
      try {
        const targetFocus = overrideFocusId || currentNoteId;
        const [graphRes, semanticRes] = await Promise.all([
          notesApi
            .getKnowledgeGraph(targetFocus ? { focusNoteId: targetFocus, depth: 1 } : undefined)
            .catch(() => null),
          getSemanticGraph(0.68).catch(() => null),
        ]);
        if (seq !== galaxySeqRef.current) return;

        const rawNodes: GraphNode[] = graphRes?.code === 200 ? graphRes.data?.nodes || [] : [];
        const explicitRawLinks = graphRes?.code === 200 ? graphRes.data?.links || [] : [];
        const semanticRawLinks =
          semanticRes?.code === 200 && Array.isArray(semanticRes.data) ? semanticRes.data : [];

        const subgraph = buildGalaxySubgraph({
          rawNodes,
          explicitRawLinks,
          semanticRawLinks,
          overrideFocusId,
          currentNoteId,
        });

        setGalaxyFocusId(subgraph.focusId);
        setGalaxyFocusTitle(subgraph.focusTitle);
        setGalaxyNodes(subgraph.nodes);
        setGalaxyLinks(subgraph.links);
        setSelectedNode(null);
      } catch (err: unknown) {
        if (seq === galaxySeqRef.current) {
          console.warn('Load galaxy graph error:', getErrorMessage(err, '网络异常'));
        }
      } finally {
        if (seq === galaxySeqRef.current) {
          setGalaxyLoading(false);
        }
      }
    },
    [currentNoteId]
  );

  useEffect(() => {
    if (!visible) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      const timer = setTimeout(() => {
        setIsStreaming(false);
      }, 0);
      return () => clearTimeout(timer);
    }

    const timer = setTimeout(() => {
      setActiveTab(initialMode);
      if (defaultScope) {
        setScope(defaultScope);
      } else if (currentNoteId) {
        setScope('note');
      } else {
        setScope('all');
      }
      void loadStats();
      void loadGalaxyData();
    }, 0);

    return () => clearTimeout(timer);
  }, [visible, initialMode, defaultScope, currentNoteId, loadStats, loadGalaxyData]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const handleReindex = useCallback(async () => {
    if (isReindexing) return;
    setIsReindexing(true);
    try {
      const res = await triggerRAGReindex();
      if (res.code === 200) {
        await Promise.all([loadStats(), refreshModelLabel()]);
      }
    } catch (err: unknown) {
      Alert.alert('重建失败', getErrorMessage(err, '网络连接超时'));
    } finally {
      setIsReindexing(false);
    }
  }, [isReindexing, loadStats, refreshModelLabel]);

  const handleStopStream = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  const handleSendMessage = useCallback(
    async (overrideQuestion?: string) => {
      const question = (overrideQuestion ?? inputText).trim();
      if (!question || isStreaming) return;

      setInputText('');

      const now = Date.now();
      const userMsgId = `user-${now}`;
      const assistantMsgId = `assistant-${now}`;
      const startedAt = now;

      const userMsg: RAGMessage = {
        id: userMsgId,
        role: 'user',
        content: question,
      };

      const assistantMsg: RAGMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        citations: [],
        isStreaming: true,
        modelName: activeModelLabel,
      };

      const nextHistory = [...messages, userMsg];
      setMessages([...nextHistory, assistantMsg]);
      setIsStreaming(true);

      const abortCtrl = new AbortController();
      abortControllerRef.current = abortCtrl;

      const scopePayload = {
        type: scope,
        notebookId: scope === 'notebook' ? currentNotebookId : undefined,
        noteId: scope === 'note' ? currentNoteId : undefined,
      };

      const historyPayload = nextHistory.slice(-6).map(m => ({
        role: m.role,
        content: m.content,
      }));

      try {
        await streamRAGChat(
          {
            question,
            scope: scopePayload,
            history: historyPayload,
          },
          {
            signal: abortCtrl.signal,
            onMeta: meta => {
              setMessages(prev =>
                prev.map(m =>
                  m.id === assistantMsgId ? { ...m, citations: meta.citations || [] } : m
                )
              );
            },
            onDelta: (_delta, fullText) => {
              setMessages(prev =>
                prev.map(m =>
                  m.id === assistantMsgId ? { ...m, content: fullText } : m
                )
              );
            },
            onFinish: fullText => {
              const elapsed = Date.now() - startedAt;
              setMessages(prev =>
                prev.map(m =>
                  m.id === assistantMsgId
                    ? { ...m, content: fullText, isStreaming: false, latencyMs: elapsed }
                    : m
                )
              );
              setIsStreaming(false);
              abortControllerRef.current = null;
            },
            onError: err => {
              setMessages(prev =>
                prev.map(m =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: m.content || `问答请求失败: ${err.message}`,
                        isStreaming: false,
                      }
                    : m
                )
              );
              setIsStreaming(false);
              abortControllerRef.current = null;
            },
          }
        );
      } catch (err: unknown) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        if (!isAbort) {
          setMessages(prev =>
            prev.map(m =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: m.content || `请求发生异常: ${getErrorMessage(err, '网络异常')}`,
                    isStreaming: false,
                  }
                : m
            )
          );
        }
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    },
    [activeModelLabel, currentNoteId, currentNotebookId, inputText, isStreaming, messages, scope]
  );

  return {
    activeModelLabel,
    activeTab,
    setActiveTab,
    scope,
    setScope,
    inputText,
    setInputText,
    messages,
    isStreaming,
    stats,
    isReindexing,
    galaxyLoading,
    galaxyNodes,
    galaxyLinks,
    galaxyFocusId,
    galaxyFocusTitle,
    selectedNode,
    setSelectedNode,
    loadGalaxyData,
    handleReindex,
    handleStopStream,
    handleSendMessage,
  };
}

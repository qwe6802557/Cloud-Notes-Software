import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import Markdown from 'react-native-markdown-display';
import {
  CitationItem,
  getRAGStats,
  getSemanticGraph,
  RAGStats,
  streamRAGChat,
  triggerRAGReindex,
} from '../api/ragApi';
import * as notesApi from '../api/notesApi';
import * as aiApi from '../api/aiApi';
import { Daylight, EditorialShadow, MonoFont } from '../constants/theme';
import KnowledgeGalaxyView, { GraphLink, GraphNode } from './KnowledgeGalaxyView';

export interface RAGKnowledgeModalProps {
  visible: boolean;
  onClose: () => void;
  defaultScope?: ScopeType;
  initialMode?: 'chat' | 'galaxy';
  currentNoteId?: string;
  currentNoteTitle?: string;
  currentNotebookId?: string;
  currentNotebookName?: string;
  onNavigateNote?: (noteId: string) => void;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  isStreaming?: boolean;
  modelName?: string;
  latencyMs?: number;
}

type ScopeType = 'all' | 'notebook' | 'note';
type ViewModeTab = 'chat' | 'galaxy';

const QUICK_PROMPTS = [
  '总结我最近工作记录中的核心架构进展',
  '整理知识库里与离线同步相关的关键设计',
];

export default function RAGKnowledgeModal({
  visible,
  onClose,
  defaultScope,
  initialMode = 'galaxy',
  currentNoteId,
  currentNotebookId,
  onNavigateNote,
}: RAGKnowledgeModalProps) {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<ViewModeTab>(initialMode);
  const [scope, setScope] = useState<ScopeType>('all');
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [stats, setStats] = useState<RAGStats | null>(null);
  const [isReindexing, setIsReindexing] = useState(false);
  const [activeModelLabel, setActiveModelLabel] = useState('系统引擎');

  // 局部知识星系图谱数据
  const [galaxyLoading, setGalaxyLoading] = useState(false);
  const [galaxyNodes, setGalaxyNodes] = useState<GraphNode[]>([]);
  const [galaxyLinks, setGalaxyLinks] = useState<GraphLink[]>([]);
  const [galaxyFocusId, setGalaxyFocusId] = useState('');
  const [galaxyFocusTitle, setGalaxyFocusTitle] = useState('');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const listRef = useRef<FlatList>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, e => {
      setKeyboardHeight(e?.endCoordinates?.height || 0);
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const loadStatsAndModel = useCallback(async () => {
    try {
      const [statsRes, cfgRes, modelsRes] = await Promise.all([
        getRAGStats().catch(() => null),
        aiApi.getAIConfig().catch(() => null),
        aiApi.getActiveAIModels().catch(() => null),
      ]);
      if (statsRes?.code === 200 && statsRes.data) {
        setStats(statsRes.data);
      }
      const models = modelsRes?.code === 200 ? modelsRes.data?.models || [] : [];
      const chosenId = cfgRes?.data?.systemModel || modelsRes?.data?.defaultModelId || '';
      const matched = models.find(m => m.modelId === chosenId);
      setActiveModelLabel(cfgRes?.data?.model || matched?.modelName || chosenId || '系统引擎');
    } catch {}
  }, []);

  // 拉取知识图谱枢纽节点 + 显式双链 + AI 语义引力边，构造 Stitch 07 局部星系图
  const loadGalaxyData = useCallback(
    async (overrideFocusId?: string) => {
      setGalaxyLoading(true);
      try {
        const [graphRes, semanticRes] = await Promise.all([
          notesApi
            .getKnowledgeGraph(
              overrideFocusId
                ? { focusNoteId: overrideFocusId, depth: 1 }
                : currentNoteId
                ? { focusNoteId: currentNoteId, depth: 1 }
                : undefined
            )
            .catch(() => null),
          getSemanticGraph(0.68).catch(() => null),
        ]);

        const rawNodes: GraphNode[] = graphRes?.code === 200 ? graphRes.data?.nodes || [] : [];
        const explicitRawLinks = graphRes?.code === 200 ? graphRes.data?.links || [] : [];
        const semanticRawLinks =
          semanticRes?.code === 200 && Array.isArray(semanticRes.data) ? semanticRes.data : [];

        if (rawNodes.length === 0) {
          setGalaxyNodes([]);
          setGalaxyLinks([]);
          return;
        }

        const nodeMap = new Map(rawNodes.map(n => [String(n.id), n]));
        const degreeMap = new Map<string, number>();

        explicitRawLinks.forEach(l => {
          const s = String(l.source);
          const t = String(l.target);
          degreeMap.set(s, (degreeMap.get(s) || 0) + 2);
          degreeMap.set(t, (degreeMap.get(t) || 0) + 2);
        });
        semanticRawLinks.forEach(l => {
          const s = String(l.source);
          const t = String(l.target);
          if (nodeMap.has(s) && nodeMap.has(t)) {
            degreeMap.set(s, (degreeMap.get(s) || 0) + 1);
            degreeMap.set(t, (degreeMap.get(t) || 0) + 1);
          }
        });

        // 选取指定节点或连接度最高的核心枢纽节点作为星系中心
        let focusNode =
          (overrideFocusId && nodeMap.get(overrideFocusId)) ||
          (currentNoteId && nodeMap.get(currentNoteId)) ||
          null;

        if (!focusNode) {
          let best = rawNodes[0];
          let bestScore = -1;
          rawNodes.forEach(n => {
            const score = (degreeMap.get(String(n.id)) || 0) + (n.totalDegree || 0);
            if (score > bestScore) {
              bestScore = score;
              best = n;
            }
          });
          focusNode = best;
        }

        const focusId = String(focusNode.id);
        const pickedLinks: GraphLink[] = [];
        const neighborIds = new Set<string>();

        explicitRawLinks.forEach(l => {
          const s = String(l.source);
          const t = String(l.target);
          if (s === focusId && nodeMap.has(t) && neighborIds.size < 4) {
            neighborIds.add(t);
            pickedLinks.push({ source: s, target: t, kind: 'explicit' });
          } else if (t === focusId && nodeMap.has(s) && neighborIds.size < 4) {
            neighborIds.add(s);
            pickedLinks.push({ source: s, target: t, kind: 'explicit' });
          }
        });

        semanticRawLinks
          .filter(l => String(l.source) === focusId || String(l.target) === focusId)
          .sort((a, b) => (b.similarity || 0) - (a.similarity || 0))
          .forEach(l => {
            const s = String(l.source);
            const t = String(l.target);
            const other = s === focusId ? t : s;
            if (nodeMap.has(other) && !neighborIds.has(other) && neighborIds.size < 6) {
              neighborIds.add(other);
              pickedLinks.push({
                source: s,
                target: t,
                kind: 'semantic',
                similarity: l.similarity,
              });
            }
          });

        // 若当前枢纽暂无显式或语义边，选取连接度最高的高价值节点作为语义星图展示
        if (neighborIds.size === 0) {
          rawNodes
            .filter(n => String(n.id) !== focusId)
            .slice(0, 5)
            .forEach(n => {
              neighborIds.add(String(n.id));
              pickedLinks.push({ source: focusId, target: String(n.id), kind: 'semantic' });
            });
        }

        const subNodes: GraphNode[] = [
          focusNode,
          ...Array.from(neighborIds)
            .map(id => nodeMap.get(id))
            .filter((n): n is GraphNode => Boolean(n)),
        ];

        setGalaxyFocusId(focusId);
        setGalaxyFocusTitle(focusNode.title);
        setGalaxyNodes(subNodes);
        setGalaxyLinks(pickedLinks);
        setSelectedNode(null);
      } catch (err: any) {
        console.warn('Load galaxy graph error:', err?.message);
      } finally {
        setGalaxyLoading(false);
      }
    },
    [currentNoteId]
  );

  useEffect(() => {
    if (visible) {
      setActiveTab(initialMode);
      void loadStatsAndModel();
      void loadGalaxyData();
      if (defaultScope) {
        setScope(defaultScope);
      } else if (currentNoteId) {
        setScope('note');
      } else {
        setScope('all');
      }
    } else {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      setIsStreaming(false);
      setKeyboardHeight(0);
    }
  }, [visible, initialMode, defaultScope, currentNoteId, loadStatsAndModel, loadGalaxyData]);

  const handleReindex = async () => {
    if (isReindexing) return;
    setIsReindexing(true);
    try {
      const res = await triggerRAGReindex();
      if (res.code === 200) {
        await loadStatsAndModel();
      }
    } catch (e: any) {
      Alert.alert('重建失败', e?.message || '网络连接超时');
    } finally {
      setIsReindexing(false);
    }
  };

  const handleStopStream = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  };

  const handleSendMessage = async (overrideQuestion?: string) => {
    const question = (overrideQuestion ?? inputText).trim();
    if (!question || isStreaming) return;

    setInputText('');

    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `assistant-${Date.now()}`;
    const startedAt = Date.now();

    const userMsg: Message = {
      id: userMsgId,
      role: 'user',
      content: question,
    };

    const assistantMsg: Message = {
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
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        setMessages(prev =>
          prev.map(m =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: m.content || `请求发生异常: ${e?.message}`,
                  isStreaming: false,
                }
              : m
          )
        );
      }
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleNavigateToNote = (targetNoteId: string) => {
    onClose();
    if (onNavigateNote) {
      onNavigateNote(targetNoteId);
    } else {
      router.push({
        pathname: '/note/[id]',
        params: { id: targetNoteId },
      });
    }
  };

  const handleCopyContent = async (text: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('提示', '已复制回答内容到剪贴板');
  };

  const renderMessageItem = ({ item }: { item: Message }) => {
    if (item.role === 'user') {
      return (
        <View style={styles.userRow}>
          <View style={styles.userBubble}>
            <Text style={styles.userText}>{item.content}</Text>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.answerCard}>
        <View style={styles.answerTopMeta}>
          <View style={styles.modelTagPill}>
            <Text style={styles.modelTagText} numberOfLines={1}>
              {item.modelName || activeModelLabel}
            </Text>
          </View>
          {typeof item.latencyMs === 'number' ? (
            <View style={styles.latencyPill}>
              <View style={styles.emeraldDot} />
              <Text style={styles.latencyText}>{item.latencyMs} ms</Text>
            </View>
          ) : item.isStreaming ? (
            <View style={styles.latencyPill}>
              <ActivityIndicator size="small" color={Daylight.brandCta} />
              <Text style={styles.streamingMetaText}>检索推理中...</Text>
            </View>
          ) : null}
          {Boolean(item.content) && !item.isStreaming ? (
            <TouchableOpacity
              style={styles.copyIconBtn}
              onPress={() => void handleCopyContent(item.content)}
              hitSlop={8}
            >
              <Ionicons name="copy-outline" size={14} color={Daylight.inkMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {item.content ? (
          <Markdown
            style={{
              body: { color: Daylight.inkBody, fontSize: 14, lineHeight: 22 },
              heading1: { fontSize: 16, fontWeight: '700', marginVertical: 5, color: Daylight.inkPrimary },
              heading2: { fontSize: 15, fontWeight: '600', marginVertical: 4, color: Daylight.inkPrimary },
              bullet_list: { marginVertical: 4 },
              code_inline: {
                backgroundColor: Daylight.subtle,
                color: Daylight.inkPrimary,
                fontFamily: MonoFont,
                fontSize: 12.5,
                paddingHorizontal: 4,
                borderRadius: 4,
              },
              code_block: {
                backgroundColor: Daylight.subtle,
                padding: 10,
                borderRadius: 8,
                fontSize: 12,
                fontFamily: MonoFont,
              },
              link: { color: Daylight.brandCta, textDecorationLine: 'none' },
            }}
          >
            {item.content}
          </Markdown>
        ) : null}

        {item.citations && item.citations.length > 0 ? (
          <View style={styles.sourcePillsWrap}>
            {item.citations.map(c => (
              <TouchableOpacity
                key={`${c.noteId}-${c.citationIndex}`}
                style={styles.sourcePill}
                onPress={() => handleNavigateToNote(c.noteId)}
                activeOpacity={0.75}
              >
                <Text style={styles.sourcePillIndex}>[{c.citationIndex}]</Text>
                <Text style={styles.sourcePillTitle} numberOfLines={1}>
                  {c.noteTitle}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.pageContainer}>
        <View style={[styles.opticalWash, { pointerEvents: 'none' }]} />

        {/* Stitch 07 顶栏：左返回 + 居中「知识问答 | 星系图谱」+ 右翡翠绿已索引胶囊 */}
        <View style={styles.topHeader}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onClose}
            hitSlop={8}
            activeOpacity={0.75}
            accessibilityLabel="返回"
          >
            <Ionicons name="chevron-back" size={22} color={Daylight.inkPrimary} />
          </TouchableOpacity>

          <View style={styles.modeSegment} accessibilityRole="tablist">
            <TouchableOpacity
              style={[styles.modeTab, activeTab === 'chat' && styles.modeTabActive]}
              onPress={() => setActiveTab('chat')}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'chat' }}
            >
              <Text style={[styles.modeTabText, activeTab === 'chat' && styles.modeTabTextActive]}>
                知识问答
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeTab, activeTab === 'galaxy' && styles.modeTabActive]}
              onPress={() => setActiveTab('galaxy')}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'galaxy' }}
            >
              <Text
                style={[styles.modeTabText, activeTab === 'galaxy' && styles.modeTabTextActive]}
              >
                星系图谱
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.indexedBadge}
            onPress={() => void handleReindex()}
            disabled={isReindexing}
            activeOpacity={0.75}
          >
            {isReindexing ? (
              <ActivityIndicator size="small" color={Daylight.emerald} />
            ) : (
              <View style={styles.emeraldDot} />
            )}
            <Text style={styles.indexedBadgeText} numberOfLines={1}>
              {isReindexing
                ? '同步中'
                : stats
                ? `已索引 ${stats.indexedNotes} 篇`
                : '同步索引'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 检索范围紧凑胶囊条（仅在知识问答模式展示，默认全库） */}
        {activeTab === 'chat' ? (
          <View style={styles.scopeRow}>
            <TouchableOpacity
              style={[styles.scopeChip, scope === 'all' && styles.scopeChipActive]}
              onPress={() => setScope('all')}
            >
              <Text style={[styles.scopeChipText, scope === 'all' && styles.scopeChipTextActive]}>
                全库检索
              </Text>
            </TouchableOpacity>
            {Boolean(currentNotebookId) ? (
              <TouchableOpacity
                style={[styles.scopeChip, scope === 'notebook' && styles.scopeChipActive]}
                onPress={() => setScope('notebook')}
              >
                <Text
                  style={[
                    styles.scopeChipText,
                    scope === 'notebook' && styles.scopeChipTextActive,
                  ]}
                >
                  当前笔记本
                </Text>
              </TouchableOpacity>
            ) : null}
            {Boolean(currentNoteId) ? (
              <TouchableOpacity
                style={[styles.scopeChip, scope === 'note' && styles.scopeChipActive]}
                onPress={() => setScope('note')}
              >
                <Text
                  style={[styles.scopeChipText, scope === 'note' && styles.scopeChipTextActive]}
                >
                  仅当前篇
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {/* 上半区：星系图谱模式展示 Stitch 07 点阵画布局部知识星系 */}
        {activeTab === 'galaxy' ? (
          <View style={styles.galaxySection}>
            {galaxyLoading ? (
              <View style={styles.galaxyPlaceholder}>
                <ActivityIndicator size="small" color={Daylight.brandCta} />
                <Text style={styles.galaxyLoadingText}>正在加载知识星系与语义引力边...</Text>
              </View>
            ) : galaxyNodes.length > 0 ? (
              <View>
                <KnowledgeGalaxyView
                  nodes={galaxyNodes}
                  links={galaxyLinks}
                  focusNodeId={galaxyFocusId}
                  focusNodeTitle={galaxyFocusTitle}
                  height={252}
                  showLegend
                  selectedNodeId={selectedNode?.id}
                  onSelectNode={setSelectedNode}
                  onSelectCenter={() => setSelectedNode(null)}
                />
                {selectedNode ? (
                  <View style={styles.selectedNodeBar}>
                    <View style={styles.selectedNodeLeft}>
                      <View style={styles.selectedNodeDot} />
                      <Text style={styles.selectedNodeTitle} numberOfLines={1}>
                        {selectedNode.title}
                      </Text>
                    </View>
                    <View style={styles.selectedNodeActions}>
                      <TouchableOpacity
                        style={styles.nodeActionGhost}
                        onPress={() => void loadGalaxyData(selectedNode.id)}
                      >
                        <Text style={styles.nodeActionGhostText}>聚焦中心</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.nodeActionPrimary}
                        onPress={() => handleNavigateToNote(selectedNode.id)}
                      >
                        <Text style={styles.nodeActionPrimaryText}>打开笔记</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.galaxyPlaceholder}>
                <Ionicons name="git-network-outline" size={28} color={Daylight.borderStrong} />
                <Text style={styles.galaxyLoadingText}>暂无图谱节点，使用 [[双链]] 建立关联</Text>
              </View>
            )}
          </View>
        ) : null}

        {/* 下半区：RAG 可溯源知识问答流 */}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={item => item.id}
          renderItem={renderMessageItem}
          style={styles.chatList}
          contentContainerStyle={styles.chatListContent}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListEmptyComponent={
            <View style={styles.emptyGuideCard}>
              <Text style={styles.emptyGuideTitle}>基于个人知识库的可溯源语义问答</Text>
              <Text style={styles.emptyGuideDesc}>
                优先检索您的笔记切片并附带 [1] [2] 原文溯源胶囊，点击可直接跳回原笔记。
              </Text>
              <View style={styles.quickPromptsWrap}>
                {QUICK_PROMPTS.map(q => (
                  <TouchableOpacity
                    key={q}
                    style={styles.quickPromptChip}
                    onPress={() => void handleSendMessage(q)}
                    activeOpacity={0.78}
                  >
                    <Ionicons name="sparkles-outline" size={13} color={Daylight.brandCta} />
                    <Text style={styles.quickPromptText} numberOfLines={1}>
                      {q}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          }
        />

        {/* 底部 Stitch 07 提问输入栏 */}
        <View style={[styles.composerBar, { marginBottom: keyboardHeight }]}>
          <TextInput
            style={styles.composerInput}
            placeholder={`向 ${stats?.indexedNotes ?? '全部'} 篇知识库提问...`}
            placeholderTextColor={Daylight.inkMuted}
            value={inputText}
            onChangeText={setInputText}
            multiline
            maxLength={500}
          />
          {isStreaming ? (
            <TouchableOpacity
              style={styles.stopBtn}
              onPress={handleStopStream}
              activeOpacity={0.8}
              accessibilityLabel="停止生成"
            >
              <Ionicons name="stop" size={16} color={Daylight.crimson} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.sendBtn, !inputText.trim() && styles.sendBtnDisabled]}
              onPress={() => void handleSendMessage()}
              disabled={!inputText.trim()}
              activeOpacity={0.85}
              accessibilityLabel="发送提问"
            >
              <Ionicons name="paper-plane-outline" size={18} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pageContainer: {
    flex: 1,
    backgroundColor: Daylight.canvas,
    overflow: 'hidden',
  },
  opticalWash: {
    position: 'absolute',
    top: -100,
    right: -85,
    width: 260,
    height: 260,
    borderRadius: 130,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'radial-gradient(circle, rgba(24, 144, 255, 0.13) 0%, rgba(248, 250, 252, 0) 70%)',
          filter: 'blur(22px)',
        } as any)
      : {
          backgroundColor: 'rgba(24, 144, 255, 0.045)',
        }),
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSegment: {
    flexDirection: 'row',
    backgroundColor: Daylight.subtle,
    borderRadius: 999,
    padding: 3,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  modeTab: {
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modeTabActive: {
    backgroundColor: Daylight.surface,
    ...EditorialShadow.card,
  },
  modeTabText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: Daylight.inkSecondary,
  },
  modeTabTextActive: {
    color: Daylight.inkPrimary,
    fontWeight: '700',
  },
  indexedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Daylight.emeraldTint,
    borderWidth: 1,
    borderColor: Daylight.emeraldBorder,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
    maxWidth: 126,
  },
  emeraldDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Daylight.emerald,
    flexShrink: 0,
  },
  indexedBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.emeraldInk,
    fontFamily: MonoFont,
  },
  scopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 8,
  },
  scopeChip: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  scopeChipActive: {
    backgroundColor: Daylight.brandCta,
    borderColor: Daylight.brandCta,
  },
  scopeChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: Daylight.inkSecondary,
  },
  scopeChipTextActive: {
    color: '#ffffff',
    fontWeight: '600',
  },
  galaxySection: {
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  galaxyPlaceholder: {
    height: 220,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Daylight.border,
    backgroundColor: Daylight.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  galaxyLoadingText: {
    fontSize: 12.5,
    color: Daylight.inkSecondary,
  },
  selectedNodeBar: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    ...EditorialShadow.card,
  },
  selectedNodeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  selectedNodeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Daylight.brandCta,
  },
  selectedNodeTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    flexShrink: 1,
  },
  selectedNodeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nodeActionGhost: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: Daylight.subtle,
  },
  nodeActionGhostText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  nodeActionPrimary: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: Daylight.brandCta,
  },
  nodeActionPrimaryText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#ffffff',
  },
  chatList: {
    flex: 1,
  },
  chatListContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 16,
    gap: 12,
  },
  userRow: {
    alignItems: 'flex-end',
  },
  userBubble: {
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    borderRadius: 14,
    borderBottomRightRadius: 4,
    paddingHorizontal: 13,
    paddingVertical: 9,
    maxWidth: '86%',
  },
  userText: {
    fontSize: 14,
    color: Daylight.inkPrimary,
    lineHeight: 20,
    fontWeight: '500',
  },
  answerCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    padding: 14,
    ...EditorialShadow.card,
  },
  answerTopMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  modelTagPill: {
    backgroundColor: Daylight.subtle,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: 150,
  },
  modelTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.inkBody,
    fontFamily: MonoFont,
  },
  latencyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Daylight.emeraldTint,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  latencyText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.emeraldInk,
    fontFamily: MonoFont,
  },
  streamingMetaText: {
    fontSize: 11,
    fontWeight: '500',
    color: Daylight.brandCta,
  },
  copyIconBtn: {
    marginLeft: 'auto',
    padding: 4,
  },
  sourcePillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Daylight.subtle,
  },
  sourcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  sourcePillIndex: {
    fontSize: 11,
    fontWeight: '700',
    color: Daylight.brandCta,
    fontFamily: MonoFont,
  },
  sourcePillTitle: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandInk,
    flexShrink: 1,
  },
  emptyGuideCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    padding: 16,
    ...EditorialShadow.card,
  },
  emptyGuideTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    marginBottom: 5,
  },
  emptyGuideDesc: {
    fontSize: 12.5,
    color: Daylight.inkSecondary,
    lineHeight: 19,
    marginBottom: 12,
  },
  quickPromptsWrap: {
    gap: 8,
  },
  quickPromptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Daylight.canvas,
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  quickPromptText: {
    fontSize: 12.5,
    color: Daylight.inkBody,
    fontWeight: '500',
    flex: 1,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Daylight.surface,
    borderTopWidth: 1,
    borderTopColor: Daylight.border,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 96,
    backgroundColor: Daylight.subtle,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === 'ios' ? 10 : 9,
    paddingBottom: Platform.OS === 'ios' ? 10 : 9,
    fontSize: 14,
    color: Daylight.inkPrimary,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Daylight.brandCta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  stopBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Daylight.crimsonTint,
    borderWidth: 1,
    borderColor: Daylight.crimsonBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

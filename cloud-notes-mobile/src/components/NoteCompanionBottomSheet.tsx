import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight, EditorialShadow, MonoFont } from '../constants/theme';
import { isItemWeaved } from '../utils/weavingUtils';
import { getKnowledgeGraph } from '../api/notesApi';
import { getRelatedNotes } from '../api/ragApi';
import KnowledgeGalaxyView, { GraphLink, GraphNode } from './KnowledgeGalaxyView';
import GalaxyPeekCard from './GalaxyPeekCard';

export type CompanionTab = 'ai' | 'backlinks' | 'toc' | 'radar';

export interface TocItem {
  level: number;
  text: string;
}

export interface NoteCompanionBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  noteId: string;
  noteTitle: string;
  noteContent: string;
  tocList: TocItem[];
  backlinksData: {
    backlinks: any[];
    unresolvedMentions: any[];
    totalCount: number;
  };
  initialTab?: CompanionTab;
  onSelectTocItem: (item: TocItem) => void;
  onOpenNote: (targetNoteId: string, title?: string) => void;
  onWeaveBacklink: (item: any) => Promise<void> | void;
  onWeaveAllBacklinks: (items: any[]) => Promise<void> | void;
  onOpenAIAction: (actionKey: string) => void;
  onOpenRAG?: () => void;
  isWeaving?: boolean;
}

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const AI_QUICK_ACTIONS = [
  { key: 'full_summary', icon: 'document-text-outline', title: '核心摘要提炼', desc: '提炼全文关键论点与核心结论' },
  { key: 'extract_todos', icon: 'checkbox-outline', title: '行动待办提取', desc: '结构化梳理正文所有任务待办清单' },
  { key: 'mindmap_outline', icon: 'git-network-outline', title: '思维导图大纲', desc: '生成层次分明的概念思维框架' },
  { key: 'continue', icon: 'pencil-outline', title: '承接脉络续写', desc: '依循上下文深度拓展下文思考' },
];

/**
 * 阅读页四合一知识伴侣抽屉（RAG 问答 / 反向双链 / 大纲 / 局部图谱）
 */
export default function NoteCompanionBottomSheet({
  visible,
  onClose,
  noteId,
  noteTitle,
  noteContent,
  tocList,
  backlinksData,
  initialTab = 'backlinks',
  onSelectTocItem,
  onOpenNote,
  onWeaveBacklink,
  onWeaveAllBacklinks,
  onOpenAIAction,
  onOpenRAG,
  isWeaving = false,
}: NoteCompanionBottomSheetProps) {
  const [activeTab, setActiveTab] = useState<CompanionTab>(initialTab);

  // 局部知识图谱状态（融合显式双链与 AI 语义关联）
  const [radarFocusId, setRadarFocusId] = useState<string>(noteId);
  const [radarFocusTitle, setRadarFocusTitle] = useState<string>(noteTitle);
  const [isDepth2, setIsDepth2] = useState<boolean>(false);
  const [radarLoading, setRadarLoading] = useState<boolean>(false);
  const [radarNodes, setRadarNodes] = useState<GraphNode[]>([]);
  const [radarLinks, setRadarLinks] = useState<GraphLink[]>([]);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [isFullScreenGalaxy, setIsFullScreenGalaxy] = useState<boolean>(false);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      setActiveTab(initialTab);
      setRadarFocusId(noteId);
      setRadarFocusTitle(noteTitle);
      setSelectedNode(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, initialTab, noteId, noteTitle]);

  // 并行加载显式双链图谱与 AI 语义相似推荐，保证零显式双链时也能呈现真实局部星系
  const loadRadarData = useCallback(
    async (targetFocusId: string, targetFocusTitle: string, depth: number) => {
      if (!targetFocusId) return;
      setRadarLoading(true);
      try {
        const [graphRes, relatedRes] = await Promise.all([
          getKnowledgeGraph({ focusNoteId: targetFocusId, depth }).catch(() => null),
          getRelatedNotes(targetFocusId, 6).catch(() => null),
        ]);

        const nodeMap = new Map<string, GraphNode>();
        const mergedLinks: GraphLink[] = [];
        const edgeKeys = new Set<string>();

        if (graphRes?.code === 200 && graphRes.data) {
          (graphRes.data.nodes || []).forEach(n => {
            nodeMap.set(n.id, n);
          });
          (graphRes.data.links || []).forEach(l => {
            const src = typeof l.source === 'object' ? (l.source as any).id : l.source;
            const tgt = typeof l.target === 'object' ? (l.target as any).id : l.target;
            const key = `${src}->${tgt}`;
            if (src && tgt && !edgeKeys.has(key)) {
              edgeKeys.add(key);
              mergedLinks.push({ source: src, target: tgt, kind: 'explicit' });
            }
          });
        }

        if (!nodeMap.has(targetFocusId)) {
          nodeMap.set(targetFocusId, {
            id: targetFocusId,
            title: targetFocusTitle || '当前笔记',
          });
        }

        const relatedList =
          relatedRes?.code === 200 && Array.isArray(relatedRes.data) ? relatedRes.data : [];
        relatedList.forEach(item => {
          if (!item.noteId || item.noteId === targetFocusId) return;
          if (!nodeMap.has(item.noteId)) {
            nodeMap.set(item.noteId, {
              id: item.noteId,
              title: item.title || '关联笔记',
              notebookName: item.notebookName,
              notebookColor: Daylight.teal,
            });
          }
          const forwardKey = `${targetFocusId}->${item.noteId}`;
          const reverseKey = `${item.noteId}->${targetFocusId}`;
          if (!edgeKeys.has(forwardKey) && !edgeKeys.has(reverseKey)) {
            edgeKeys.add(forwardKey);
            mergedLinks.push({
              source: targetFocusId,
              target: item.noteId,
              kind: 'semantic',
              similarity: item.similarity,
            });
          }
        });

        setRadarNodes(Array.from(nodeMap.values()));
        setRadarLinks(mergedLinks);
      } catch {
        setRadarNodes([]);
        setRadarLinks([]);
      } finally {
        setRadarLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!visible || activeTab !== 'radar' || !radarFocusId) return;
    const timer = setTimeout(() => {
      void loadRadarData(radarFocusId, radarFocusTitle, isDepth2 ? 2 : 1);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, activeTab, radarFocusId, radarFocusTitle, isDepth2, loadRadarData]);

  const selectedNodeRelation = useMemo(() => {
    if (!selectedNode) return 'out';
    const sId = radarFocusId;
    const tId = selectedNode.id;
    let hasOut = false;
    let hasIn = false;
    radarLinks.forEach(l => {
      const src = typeof l.source === 'object' ? (l.source as any).id : l.source;
      const tgt = typeof l.target === 'object' ? (l.target as any).id : l.target;
      if (src === sId && tgt === tId) hasOut = true;
      if (src === tId && tgt === sId) hasIn = true;
    });
    if (hasOut && hasIn) return 'bidirectional';
    if (hasOut) return 'out';
    if (hasIn) return 'in';
    return 'indirect';
  }, [selectedNode, radarFocusId, radarLinks]);

  const handleFocusAsCenter = useCallback((targetId: string, title: string) => {
    setRadarFocusId(targetId);
    setRadarFocusTitle(title);
    setSelectedNode(null);
  }, []);

  const handleResetFocus = useCallback(() => {
    setRadarFocusId(noteId);
    setRadarFocusTitle(noteTitle);
    setSelectedNode(null);
  }, [noteId, noteTitle]);

  const neighborNodes = useMemo(
    () => radarNodes.filter(n => n.id !== radarFocusId),
    [radarNodes, radarFocusId]
  );

  const unweavedBacklinks = useMemo(
    () => (backlinksData.backlinks || []).filter(item => !isItemWeaved(noteContent, item.title)),
    [backlinksData.backlinks, noteContent]
  );

  const totalBacklinksCount = backlinksData.totalCount || 0;

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={onClose}
      >
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback onPress={onClose}>
            <View style={styles.backdropDismissArea} />
          </TouchableWithoutFeedback>

          <View style={styles.sheetContainer}>
            {/* 极简拖拽把手 + 右侧轻关闭入口 */}
            <View style={styles.handleBarRow}>
              <View style={styles.handleSpacer} />
              <View style={styles.dragHandle} />
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={onClose}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel="收起伴读抽屉"
              >
                <Ionicons name="close" size={18} color={Daylight.inkSecondary} />
              </TouchableOpacity>
            </View>

            {/* Stitch 04 四段式药丸分段器：RAG 问答 | 反向双链 | 大纲 | 局部图谱 */}
            <View style={styles.tabsBar} accessibilityRole="tablist">
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'ai' && styles.tabBtnActive]}
                onPress={() => setActiveTab('ai')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'ai' }}
              >
                <Text numberOfLines={1} style={[styles.tabText, activeTab === 'ai' && styles.tabTextActive]}>
                  RAG 问答
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'backlinks' && styles.tabBtnActive]}
                onPress={() => setActiveTab('backlinks')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'backlinks' }}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.tabText, activeTab === 'backlinks' && styles.tabTextActive]}
                >
                  {totalBacklinksCount > 0 ? `反向双链 ${totalBacklinksCount}` : '反向双链'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'toc' && styles.tabBtnActive]}
                onPress={() => setActiveTab('toc')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'toc' }}
              >
                <Text numberOfLines={1} style={[styles.tabText, activeTab === 'toc' && styles.tabTextActive]}>
                  {tocList.length > 0 ? `大纲 ${tocList.length}` : '大纲'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'radar' && styles.tabBtnActive]}
                onPress={() => setActiveTab('radar')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'radar' }}
              >
                <Text numberOfLines={1} style={[styles.tabText, activeTab === 'radar' && styles.tabTextActive]}>
                  局部图谱
                </Text>
              </TouchableOpacity>
            </View>

            {/* 抽屉主内容区 */}
            <View style={styles.bodyContainer}>
              {activeTab === 'ai' ? (
                <ScrollView
                  style={styles.scrollArea}
                  contentContainerStyle={styles.scrollContent}
                  showsVerticalScrollIndicator={true}
                >
                  {onOpenRAG ? (
                    <TouchableOpacity
                      style={styles.ragEntryCard}
                      onPress={() => {
                        onClose();
                        onOpenRAG();
                      }}
                      activeOpacity={0.82}
                    >
                      <View style={styles.ragEntryIcon}>
                        <Ionicons name="sparkles" size={18} color={Daylight.surface} />
                      </View>
                      <View style={styles.ragEntryInfo}>
                        <Text style={styles.ragEntryTitle}>针对本篇发起 RAG 溯源问答</Text>
                        <Text style={styles.ragEntryDesc}>
                          结合全文与知识库向量切片进行可溯源深度推理
                        </Text>
                      </View>
                      <Ionicons name="arrow-forward" size={16} color={Daylight.brandCta} />
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.aiActionList}>
                    {AI_QUICK_ACTIONS.map(action => (
                      <TouchableOpacity
                        key={action.key}
                        style={styles.aiActionCard}
                        onPress={() => {
                          onClose();
                          onOpenAIAction(action.key);
                        }}
                        activeOpacity={0.75}
                      >
                        <View style={styles.aiActionIconWrap}>
                          <Ionicons name={action.icon as any} size={18} color={Daylight.brandCta} />
                        </View>
                        <View style={styles.aiActionInfo}>
                          <Text style={styles.aiActionTitle}>{action.title}</Text>
                          <Text style={styles.aiActionDesc}>{action.desc}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              ) : null}

              {activeTab === 'backlinks' ? (
                <ScrollView
                  style={styles.scrollArea}
                  contentContainerStyle={styles.scrollContent}
                  showsVerticalScrollIndicator={true}
                >
                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.sectionTitleWrap}>
                      <Text style={styles.sectionTitle}>反向双链引用</Text>
                      <Text style={styles.sectionSubTitle}>
                        {backlinksData.backlinks.length} 篇显式引用
                      </Text>
                    </View>

                    {backlinksData.backlinks.length > 0 ? (
                      <TouchableOpacity
                        style={[
                          styles.weaveAllBtn,
                          unweavedBacklinks.length === 0 && styles.weaveAllBtnDisabled,
                        ]}
                        disabled={unweavedBacklinks.length === 0 || isWeaving}
                        onPress={() => onWeaveAllBacklinks(unweavedBacklinks)}
                        activeOpacity={0.8}
                      >
                        {isWeaving ? (
                          <ActivityIndicator size="small" color={Daylight.brandCta} />
                        ) : unweavedBacklinks.length > 0 ? (
                          <>
                            <Ionicons name="link" size={12} color={Daylight.surface} style={{ marginRight: 4 }} />
                            <Text style={styles.weaveAllBtnText}>
                              全部回织 ({unweavedBacklinks.length})
                            </Text>
                          </>
                        ) : (
                          <>
                            <Ionicons name="checkmark" size={12} color={Daylight.inkMuted} style={{ marginRight: 3 }} />
                            <Text style={styles.weaveAllBtnDisabledText}>已全部回织</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {backlinksData.backlinks.length === 0 ? (
                    <View style={styles.emptyContainer}>
                      <Ionicons name="git-network-outline" size={32} color={Daylight.borderStrong} />
                      <Text style={styles.emptyTitle}>暂无显式反向链接</Text>
                      <Text style={styles.emptyDesc}>
                        在其他笔记中输入 [[{noteTitle || '当前笔记'}]] 即可建立双向引用，或前往局部图谱查看 AI 语义关联
                      </Text>
                    </View>
                  ) : (
                    backlinksData.backlinks.map((item: any) => {
                      const isWeaved = isItemWeaved(noteContent, item.title);
                      const nbName = item.notebook?.name || item.notebookId?.name;
                      const snippet = (item.snippet || item.contextSnippet || '').replace(/==([^=]+)==/g, '$1');

                      return (
                        <View
                          key={item._id}
                          style={[styles.backlinkCard, isWeaved && styles.backlinkCardWeaved]}
                        >
                          <TouchableOpacity
                            style={styles.cardHeader}
                            onPress={() => {
                              onClose();
                              onOpenNote(item._id, item.title);
                            }}
                            activeOpacity={0.75}
                          >
                            <View style={styles.cardTitleWrap}>
                              <Ionicons
                                name="document-text-outline"
                                size={15}
                                color={Daylight.brandCta}
                                style={{ marginRight: 6 }}
                              />
                              <Text style={styles.cardNoteTitle} numberOfLines={1}>
                                {item.title}
                              </Text>
                            </View>
                            {nbName ? (
                              <View style={styles.notebookTag}>
                                <Text style={styles.notebookTagText} numberOfLines={1}>
                                  {nbName}
                                </Text>
                              </View>
                            ) : null}
                          </TouchableOpacity>

                          {snippet ? (
                            <Text style={styles.cardSnippet} numberOfLines={2}>
                              “{snippet}”
                            </Text>
                          ) : null}

                          <View style={styles.cardFooter}>
                            <TouchableOpacity
                              style={styles.previewLinkBtn}
                              onPress={() => {
                                onClose();
                                onOpenNote(item._id, item.title);
                              }}
                            >
                              <Ionicons
                                name="open-outline"
                                size={13}
                                color={Daylight.inkSecondary}
                                style={{ marginRight: 3 }}
                              />
                              <Text style={styles.previewLinkText}>打开原笔记</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.weaveSingleBtn, isWeaved && styles.weaveSingleBtnDisabled]}
                              disabled={isWeaved || isWeaving}
                              onPress={() => onWeaveBacklink(item)}
                              activeOpacity={0.8}
                            >
                              <Ionicons
                                name={isWeaved ? 'checkmark-circle-outline' : 'link-outline'}
                                size={13}
                                color={isWeaved ? Daylight.inkMuted : Daylight.brandCta}
                                style={{ marginRight: 3 }}
                              />
                              <Text
                                style={
                                  isWeaved ? styles.weaveSingleBtnDisabledText : styles.weaveSingleBtnText
                                }
                              >
                                {isWeaved ? '已回织' : '一键回织'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })
                  )}

                  {backlinksData.unresolvedMentions && backlinksData.unresolvedMentions.length > 0 ? (
                    <View style={styles.mentionsBlock}>
                      <Text style={styles.mentionsTitle}>
                        未建链接提及 ({backlinksData.unresolvedMentions.length})
                      </Text>
                      {backlinksData.unresolvedMentions.map((item: any) => {
                        const snippet = (item.snippet || item.contextSnippet || '').replace(/==([^=]+)==/g, '$1');
                        return (
                          <TouchableOpacity
                            key={`mention-${item._id}`}
                            style={[styles.backlinkCard, styles.mentionCard]}
                            onPress={() => {
                              onClose();
                              onOpenNote(item._id, item.title);
                            }}
                            activeOpacity={0.75}
                          >
                            <View style={styles.cardTitleWrap}>
                              <Ionicons
                                name="at-circle-outline"
                                size={15}
                                color={Daylight.amber}
                                style={{ marginRight: 6 }}
                              />
                              <Text style={styles.cardNoteTitle} numberOfLines={1}>
                                {item.title}
                              </Text>
                            </View>
                            {snippet ? (
                              <Text style={[styles.cardSnippet, { marginTop: 6, marginBottom: 0 }]} numberOfLines={2}>
                                “{snippet}”
                              </Text>
                            ) : null}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}

                  {/* Stitch 04 底部钴蓝引导行：跳转至局部星系图谱 */}
                  <TouchableOpacity
                    style={styles.galaxyCtaRow}
                    onPress={() => setActiveTab('radar')}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="git-network-outline" size={15} color={Daylight.brandCta} />
                    <Text style={styles.galaxyCtaText}>在局部星系图谱中查看全部关联 →</Text>
                  </TouchableOpacity>
                </ScrollView>
              ) : null}

              {activeTab === 'toc' ? (
                <ScrollView
                  style={styles.scrollArea}
                  contentContainerStyle={styles.scrollContent}
                  showsVerticalScrollIndicator={true}
                >
                  {tocList.length === 0 ? (
                    <View style={styles.emptyContainer}>
                      <Ionicons name="list-outline" size={32} color={Daylight.borderStrong} />
                      <Text style={styles.emptyTitle}>暂无大纲目录</Text>
                      <Text style={styles.emptyDesc}>
                        在正文中输入 # 标题 即可自动生成层级目录树
                      </Text>
                    </View>
                  ) : (
                    tocList.map((item, idx) => {
                      const indent = Math.min((item.level - 1) * 14, 42);
                      return (
                        <TouchableOpacity
                          key={`${idx}-${item.text}`}
                          style={[styles.tocItemRow, { paddingLeft: 12 + indent }]}
                          onPress={() => {
                            onClose();
                            onSelectTocItem(item);
                          }}
                          activeOpacity={0.75}
                        >
                          <View style={[styles.tocDot, item.level <= 2 && styles.tocDotPrimary]} />
                          <Text
                            style={[
                              styles.tocItemText,
                              item.level === 1 && styles.tocItemTextH1,
                              item.level === 2 && styles.tocItemTextH2,
                            ]}
                            numberOfLines={1}
                          >
                            {item.text}
                          </Text>
                          <Text style={styles.tocLevelBadge}>H{item.level}</Text>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              ) : null}

              {activeTab === 'radar' ? (
                <ScrollView
                  style={styles.scrollArea}
                  contentContainerStyle={styles.scrollContent}
                  showsVerticalScrollIndicator={true}
                >
                  <View style={styles.radarControlBar}>
                    <View style={styles.radarControlLeft}>
                      {radarFocusId !== noteId ? (
                        <TouchableOpacity
                          style={styles.resetFocusBtn}
                          onPress={handleResetFocus}
                          activeOpacity={0.75}
                        >
                          <Ionicons
                            name="arrow-undo-outline"
                            size={12}
                            color={Daylight.brandCta}
                            style={{ marginRight: 4 }}
                          />
                          <Text style={styles.resetFocusText} numberOfLines={1}>
                            返回原笔记
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.radarTitleGroup}>
                          <Text style={styles.radarBarTitle}>局部星系图谱</Text>
                          <View style={styles.radarBadge}>
                            <Text style={styles.radarBadgeText}>{neighborNodes.length} 关联</Text>
                          </View>
                        </View>
                      )}
                    </View>

                    <View style={styles.radarControlRight}>
                      <Text style={styles.radarSwitchLabel}>2度</Text>
                      <Switch
                        value={isDepth2}
                        onValueChange={setIsDepth2}
                        trackColor={{ false: Daylight.border, true: '#93c5fd' }}
                        thumbColor={isDepth2 ? Daylight.brandCta : Daylight.canvas}
                        style={{ transform: [{ scaleX: 0.72 }, { scaleY: 0.72 }] }}
                      />
                      <TouchableOpacity
                        style={styles.expandFullscreenBtn}
                        onPress={() => setIsFullScreenGalaxy(true)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="expand-outline" size={16} color={Daylight.inkSecondary} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {radarLoading ? (
                    <View style={styles.centerBox}>
                      <ActivityIndicator size="small" color={Daylight.brandCta} />
                      <Text style={styles.loadingText}>正在加载双链与 AI 语义关联图谱...</Text>
                    </View>
                  ) : neighborNodes.length === 0 ? (
                    <View style={styles.emptyContainer}>
                      <Ionicons name="compass-outline" size={32} color={Daylight.borderStrong} />
                      <Text style={styles.emptyTitle}>暂无关联笔记节点</Text>
                      <Text style={styles.emptyDesc}>
                        添加 [[双链]] 或建立知识库向量索引即可点亮局部知识星系
                      </Text>
                    </View>
                  ) : (
                    <View>
                      <KnowledgeGalaxyView
                        nodes={radarNodes}
                        links={radarLinks}
                        focusNodeId={radarFocusId}
                        focusNodeTitle={radarFocusTitle}
                        mode="compact"
                        height={224}
                        showLegend
                        isDepth2={isDepth2}
                        selectedNodeId={selectedNode?.id}
                        onSelectNode={setSelectedNode}
                        onSelectCenter={handleResetFocus}
                      />

                      {selectedNode ? (
                        <GalaxyPeekCard
                          node={selectedNode}
                          focusNodeTitle={radarFocusTitle}
                          linkRelation={selectedNodeRelation}
                          onClose={() => setSelectedNode(null)}
                          onNavigate={(targetId, title) => {
                            onClose();
                            onOpenNote(targetId, title);
                          }}
                          onFocusAsCenter={handleFocusAsCenter}
                        />
                      ) : null}

                      <View style={styles.radarListHeader}>
                        <Text style={styles.radarListTitle}>
                          {radarFocusId !== noteId ? `《${radarFocusTitle}》的关联` : '关联笔记列表'} ({neighborNodes.length})
                        </Text>
                      </View>

                      <View style={{ gap: 8 }}>
                        {neighborNodes.map(node => {
                          const isSelected = selectedNode?.id === node.id;
                          return (
                            <TouchableOpacity
                              key={`radar-node-${node.id}`}
                              style={[styles.radarNodeCard, isSelected && styles.radarNodeCardActive]}
                              onPress={() => setSelectedNode(node)}
                              activeOpacity={0.75}
                            >
                              <View style={styles.radarNodeLeft}>
                                <View
                                  style={[
                                    styles.radarDot,
                                    { backgroundColor: node.notebookColor || Daylight.brandCta },
                                  ]}
                                />
                                <Text
                                  style={[
                                    styles.radarNodeTitle,
                                    isSelected && styles.radarNodeTitleActive,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {node.title}
                                </Text>
                              </View>
                              <View style={styles.radarNodeRight}>
                                <Text style={styles.radarNodeNbText} numberOfLines={1}>
                                  {node.notebookName || '关联笔记'}
                                </Text>
                                <Ionicons
                                  name="chevron-forward"
                                  size={14}
                                  color={isSelected ? Daylight.brandCta : Daylight.inkMuted}
                                />
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </ScrollView>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      {/* 全屏知识星系探索 Modal */}
      <Modal
        visible={isFullScreenGalaxy}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setIsFullScreenGalaxy(false)}
      >
        <View style={styles.fullScreenGalaxyContainer}>
          <View style={styles.fullScreenHeader}>
            <TouchableOpacity
              style={styles.fullScreenBackBtn}
              onPress={() => setIsFullScreenGalaxy(false)}
              activeOpacity={0.75}
            >
              <Ionicons name="chevron-back" size={20} color={Daylight.inkPrimary} />
              <Text style={styles.fullScreenBackText}>返回</Text>
            </TouchableOpacity>

            <View style={styles.fullScreenTitleWrap}>
              <Text style={styles.fullScreenTitle} numberOfLines={1}>
                《{radarFocusTitle}》局部星系
              </Text>
            </View>

            <View style={styles.fullScreenHeaderRight}>
              <Text style={styles.radarSwitchLabel}>2度</Text>
              <Switch
                value={isDepth2}
                onValueChange={setIsDepth2}
                trackColor={{ false: Daylight.border, true: '#93c5fd' }}
                thumbColor={isDepth2 ? Daylight.brandCta : Daylight.canvas}
                style={{ transform: [{ scaleX: 0.72 }, { scaleY: 0.72 }] }}
              />
            </View>
          </View>

          <View style={styles.fullScreenCanvasWrap}>
            <KnowledgeGalaxyView
              nodes={radarNodes}
              links={radarLinks}
              focusNodeId={radarFocusId}
              focusNodeTitle={radarFocusTitle}
              mode="fullscreen"
              height={360}
              showLegend
              isDepth2={isDepth2}
              selectedNodeId={selectedNode?.id}
              onSelectNode={setSelectedNode}
              onSelectCenter={handleResetFocus}
            />
          </View>

          <View style={styles.fullScreenFooterWrap}>
            {selectedNode ? (
              <GalaxyPeekCard
                node={selectedNode}
                focusNodeTitle={radarFocusTitle}
                linkRelation={selectedNodeRelation}
                onClose={() => setSelectedNode(null)}
                onNavigate={(targetId, title) => {
                  setIsFullScreenGalaxy(false);
                  onClose();
                  onOpenNote(targetId, title);
                }}
                onFocusAsCenter={handleFocusAsCenter}
              />
            ) : (
              <View style={styles.fullScreenTipBox}>
                <Ionicons name="finger-print-outline" size={17} color={Daylight.inkMuted} />
                <Text style={styles.fullScreenTipText}>
                  轻触周边卫星节点可预览关联，或将其重新设为聚焦中心
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.08)',
    justifyContent: 'flex-end',
  },
  backdropDismissArea: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: Daylight.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: SCREEN_HEIGHT * 0.76,
    minHeight: SCREEN_HEIGHT * 0.48,
    paddingBottom: Platform.OS === 'ios' ? 28 : 16,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.sheet,
  },
  handleBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
  },
  handleSpacer: {
    width: 28,
  },
  dragHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: Daylight.borderStrong,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Daylight.canvas,
  },
  tabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 14,
    marginTop: 2,
    marginBottom: 8,
    padding: 3,
    backgroundColor: Daylight.subtle,
    borderRadius: 12,
    gap: 2,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
    borderRadius: 9,
    paddingHorizontal: 4,
    gap: 3,
  },
  tabBtnActive: {
    backgroundColor: Daylight.brandCta,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  tabTextActive: {
    color: Daylight.surface,
    fontWeight: '700',
  },
  tabCountInline: {
    fontFamily: MonoFont,
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.inkMuted,
  },
  tabCountInlineActive: {
    color: 'rgba(255, 255, 255, 0.9)',
  },
  bodyContainer: {
    flex: 1,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 20,
  },
  ragEntryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  ragEntryIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Daylight.brandCta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ragEntryInfo: {
    flex: 1,
  },
  ragEntryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Daylight.brandInk,
    marginBottom: 2,
  },
  ragEntryDesc: {
    fontSize: 12,
    color: Daylight.inkSecondary,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitleWrap: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  sectionSubTitle: {
    fontSize: 11.5,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    marginTop: 2,
  },
  weaveAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandCta,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  weaveAllBtnDisabled: {
    backgroundColor: Daylight.subtle,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  weaveAllBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.surface,
  },
  weaveAllBtnDisabledText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: Daylight.inkMuted,
  },
  backlinkCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.card,
  },
  backlinkCardWeaved: {
    backgroundColor: Daylight.canvas,
    opacity: 0.9,
  },
  mentionCard: {
    borderColor: Daylight.amberBorder,
    backgroundColor: Daylight.amberTint,
  },
  mentionsBlock: {
    marginTop: 12,
  },
  mentionsTitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
    marginBottom: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  cardTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  cardNoteTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    flex: 1,
  },
  notebookTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: Daylight.subtle,
    maxWidth: 96,
  },
  notebookTagText: {
    fontSize: 11,
    fontWeight: '500',
    color: Daylight.inkSecondary,
  },
  cardSnippet: {
    fontSize: 12.5,
    color: Daylight.inkSecondary,
    lineHeight: 18,
    marginBottom: 8,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Daylight.subtle,
  },
  previewLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
  },
  previewLinkText: {
    fontSize: 12,
    color: Daylight.inkSecondary,
  },
  weaveSingleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    borderColor: '#bfdbfe',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  weaveSingleBtnDisabled: {
    backgroundColor: Daylight.subtle,
    borderColor: Daylight.border,
  },
  weaveSingleBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  weaveSingleBtnDisabledText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: Daylight.inkMuted,
  },
  galaxyCtaRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
  },
  galaxyCtaText: {
    fontSize: 13,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.inkBody,
    marginTop: 10,
    marginBottom: 4,
  },
  emptyDesc: {
    fontSize: 12.5,
    color: Daylight.inkMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  tocItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingRight: 10,
    borderRadius: 8,
    marginBottom: 2,
  },
  tocDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: Daylight.inkMuted,
    marginRight: 8,
  },
  tocDotPrimary: {
    backgroundColor: Daylight.brandCta,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tocItemText: {
    fontSize: 13.5,
    color: Daylight.inkBody,
    flex: 1,
  },
  tocItemTextH1: {
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  tocItemTextH2: {
    fontWeight: '600',
    color: Daylight.inkPrimary,
  },
  tocLevelBadge: {
    fontFamily: MonoFont,
    fontSize: 10,
    fontWeight: '600',
    color: Daylight.inkMuted,
    backgroundColor: Daylight.subtle,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  radarControlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  radarControlLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  radarTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  radarBarTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  radarBadge: {
    backgroundColor: Daylight.brandTint,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
  },
  radarBadgeText: {
    fontFamily: MonoFont,
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  resetFocusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
  },
  resetFocusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  radarControlRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  radarSwitchLabel: {
    fontSize: 11,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  expandFullscreenBtn: {
    padding: 5,
    borderRadius: 8,
    backgroundColor: Daylight.subtle,
  },
  radarListHeader: {
    marginTop: 12,
    marginBottom: 6,
  },
  radarListTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  radarNodeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  radarNodeCardActive: {
    borderColor: Daylight.brandCta,
    backgroundColor: Daylight.brandTint,
  },
  radarNodeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  radarDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 8,
  },
  radarNodeTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    flex: 1,
  },
  radarNodeTitleActive: {
    color: Daylight.brandCta,
  },
  radarNodeRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  radarNodeNbText: {
    fontSize: 11.5,
    color: Daylight.inkSecondary,
    maxWidth: 88,
  },
  fullScreenGalaxyContainer: {
    flex: 1,
    backgroundColor: Daylight.canvas,
    paddingTop: Platform.OS === 'ios' ? 44 : 16,
  },
  fullScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Daylight.surface,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.border,
  },
  fullScreenBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  fullScreenBackText: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    marginLeft: 2,
  },
  fullScreenTitleWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  fullScreenTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  fullScreenHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  fullScreenCanvasWrap: {
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  fullScreenFooterWrap: {
    paddingHorizontal: 14,
    paddingBottom: 24,
  },
  fullScreenTipBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: Daylight.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  fullScreenTipText: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    flex: 1,
    lineHeight: 18,
  },
  aiActionList: {
    gap: 8,
  },
  aiActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 14,
    padding: 12,
    ...EditorialShadow.card,
  },
  aiActionIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Daylight.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  aiActionInfo: {
    flex: 1,
    marginRight: 8,
  },
  aiActionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    marginBottom: 2,
  },
  aiActionDesc: {
    fontSize: 12,
    color: Daylight.inkSecondary,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    gap: 8,
  },
  loadingText: {
    fontSize: 12.5,
    color: Daylight.inkSecondary,
  },
});

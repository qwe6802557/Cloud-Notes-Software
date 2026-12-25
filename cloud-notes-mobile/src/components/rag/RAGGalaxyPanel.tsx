import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import KnowledgeGalaxyView, { GraphLink, GraphNode } from '../KnowledgeGalaxyView';
import { ragStyles as styles } from './rag.styles';

export interface RAGGalaxyPanelProps {
  loading: boolean;
  nodes: GraphNode[];
  links: GraphLink[];
  focusId: string;
  focusTitle: string;
  selectedNode: GraphNode | null;
  onSelectNode: (node: GraphNode | null) => void;
  onFocusNode: (nodeId: string) => void;
  onNavigateNote: (noteId: string) => void;
}

/**
 * 知识库 RAG 抽屉上方的局部星系图谱面板
 */
export default function RAGGalaxyPanel({
  loading,
  nodes,
  links,
  focusId,
  focusTitle,
  selectedNode,
  onSelectNode,
  onFocusNode,
  onNavigateNote,
}: RAGGalaxyPanelProps) {
  return (
    <View style={styles.galaxySection}>
      {loading ? (
        <View style={styles.galaxyPlaceholder}>
          <ActivityIndicator size="small" color={Daylight.brandCta} />
          <Text style={styles.galaxyLoadingText}>正在加载知识星系与语义引力边...</Text>
        </View>
      ) : nodes.length > 0 ? (
        <View>
          <KnowledgeGalaxyView
            nodes={nodes}
            links={links}
            focusNodeId={focusId}
            focusNodeTitle={focusTitle}
            height={252}
            showLegend
            selectedNodeId={selectedNode?.id}
            onSelectNode={onSelectNode}
            onSelectCenter={() => onSelectNode(null)}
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
                  onPress={() => onFocusNode(selectedNode.id)}
                >
                  <Text style={styles.nodeActionGhostText}>聚焦中心</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.nodeActionPrimary}
                  onPress={() => onNavigateNote(selectedNode.id)}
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
  );
}

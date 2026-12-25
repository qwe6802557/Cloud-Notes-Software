import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import KnowledgeGalaxyView, { GraphLink, GraphNode } from '../KnowledgeGalaxyView';
import GalaxyPeekCard from '../GalaxyPeekCard';
import { NodeRelationKind } from './useCompanionRadar';
import { companionStyles as styles } from './companion.styles';

export interface CompanionRadarTabProps {
  noteId: string;
  radarFocusId: string;
  radarFocusTitle: string;
  isDepth2: boolean;
  onChangeDepth2: (value: boolean) => void;
  radarLoading: boolean;
  radarNodes: GraphNode[];
  radarLinks: GraphLink[];
  neighborNodes: GraphNode[];
  selectedNode: GraphNode | null;
  selectedNodeRelation: NodeRelationKind;
  onSelectNode: (node: GraphNode | null) => void;
  onResetFocus: () => void;
  onFocusAsCenter: (targetId: string, title: string) => void;
  onOpenFullscreen: () => void;
  onNavigateNote: (targetId: string, title?: string) => void;
}

export default function CompanionRadarTab({
  noteId,
  radarFocusId,
  radarFocusTitle,
  isDepth2,
  onChangeDepth2,
  radarLoading,
  radarNodes,
  radarLinks,
  neighborNodes,
  selectedNode,
  selectedNodeRelation,
  onSelectNode,
  onResetFocus,
  onFocusAsCenter,
  onOpenFullscreen,
  onNavigateNote,
}: CompanionRadarTabProps) {
  return (
    <ScrollView
      style={styles.scrollArea}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator
    >
      <View style={styles.radarControlBar}>
        <View style={styles.radarControlLeft}>
          {radarFocusId !== noteId ? (
            <TouchableOpacity
              style={styles.resetFocusBtn}
              onPress={onResetFocus}
              activeOpacity={0.75}
            >
              <Ionicons
                name="arrow-undo-outline"
                size={12}
                color={Daylight.brandCta}
                style={styles.inlineIconRight4}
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
            onValueChange={onChangeDepth2}
            trackColor={{ false: Daylight.border, true: '#93c5fd' }}
            thumbColor={isDepth2 ? Daylight.brandCta : Daylight.canvas}
            style={styles.depthSwitch}
          />
          <TouchableOpacity
            style={styles.expandFullscreenBtn}
            onPress={onOpenFullscreen}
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
            onSelectNode={onSelectNode}
            onSelectCenter={onResetFocus}
          />

          {selectedNode ? (
            <GalaxyPeekCard
              node={selectedNode}
              focusNodeTitle={radarFocusTitle}
              linkRelation={selectedNodeRelation}
              onClose={() => onSelectNode(null)}
              onNavigate={onNavigateNote}
              onFocusAsCenter={onFocusAsCenter}
            />
          ) : null}

          <View style={styles.radarListHeader}>
            <Text style={styles.radarListTitle}>
              {radarFocusId !== noteId ? `《${radarFocusTitle}》的关联` : '关联笔记列表'} ({neighborNodes.length})
            </Text>
          </View>

          <View style={styles.radarNodeList}>
            {neighborNodes.map(node => {
              const isSelected = selectedNode?.id === node.id;
              return (
                <TouchableOpacity
                  key={`radar-node-${node.id}`}
                  style={[styles.radarNodeCard, isSelected && styles.radarNodeCardActive]}
                  onPress={() => onSelectNode(node)}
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
  );
}

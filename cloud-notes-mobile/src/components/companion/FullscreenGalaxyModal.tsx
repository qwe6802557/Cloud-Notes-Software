import React from 'react';
import { Modal, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import KnowledgeGalaxyView, { GraphLink, GraphNode } from '../KnowledgeGalaxyView';
import GalaxyPeekCard from '../GalaxyPeekCard';
import { NodeRelationKind } from './useCompanionRadar';
import { companionStyles as styles } from './companion.styles';

export interface FullscreenGalaxyModalProps {
  visible: boolean;
  radarFocusId: string;
  radarFocusTitle: string;
  isDepth2: boolean;
  onChangeDepth2: (value: boolean) => void;
  radarNodes: GraphNode[];
  radarLinks: GraphLink[];
  selectedNode: GraphNode | null;
  selectedNodeRelation: NodeRelationKind;
  onSelectNode: (node: GraphNode | null) => void;
  onResetFocus: () => void;
  onFocusAsCenter: (targetId: string, title: string) => void;
  onClose: () => void;
  onNavigateNote: (targetId: string, title?: string) => void;
}

/**
 * 全屏局部知识星系探索弹窗
 */
export default function FullscreenGalaxyModal({
  visible,
  radarFocusId,
  radarFocusTitle,
  isDepth2,
  onChangeDepth2,
  radarNodes,
  radarLinks,
  selectedNode,
  selectedNodeRelation,
  onSelectNode,
  onResetFocus,
  onFocusAsCenter,
  onClose,
  onNavigateNote,
}: FullscreenGalaxyModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={false}
      onRequestClose={onClose}
    >
      <View style={styles.fullScreenGalaxyContainer}>
        <View style={styles.fullScreenHeader}>
          <TouchableOpacity
            style={styles.fullScreenBackBtn}
            onPress={onClose}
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
              onValueChange={onChangeDepth2}
              trackColor={{ false: Daylight.border, true: '#93c5fd' }}
              thumbColor={isDepth2 ? Daylight.brandCta : Daylight.canvas}
              style={styles.depthSwitch}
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
            onSelectNode={onSelectNode}
            onSelectCenter={onResetFocus}
          />
        </View>

        <View style={styles.fullScreenFooterWrap}>
          {selectedNode ? (
            <GalaxyPeekCard
              node={selectedNode}
              focusNodeTitle={radarFocusTitle}
              linkRelation={selectedNodeRelation}
              onClose={() => onSelectNode(null)}
              onNavigate={onNavigateNote}
              onFocusAsCenter={onFocusAsCenter}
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
  );
}

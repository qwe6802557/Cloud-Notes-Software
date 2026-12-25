import React, { useMemo, useEffect, useState } from 'react';
import {
  Animated,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight, EditorialShadow } from '../constants/theme';

export interface GraphNode {
  id: string;
  title: string;
  notebookId?: string;
  notebookName?: string;
  notebookColor?: string;
  backlinkCount?: number;
  outlinkCount?: number;
  totalDegree?: number;
  updatedAt?: string;
}

export interface GraphLink {
  source: string;
  target: string;
  kind?: 'explicit' | 'semantic';
  similarity?: number;
}

export interface KnowledgeGalaxyViewProps {
  nodes: GraphNode[];
  links: GraphLink[];
  focusNodeId: string;
  focusNodeTitle: string;
  mode?: 'compact' | 'fullscreen';
  width?: number;
  height?: number;
  isDepth2?: boolean;
  showLegend?: boolean;
  selectedNodeId?: string | null;
  onSelectNode: (node: GraphNode) => void;
  onSelectCenter?: () => void;
}

type RawLinkEnd = string | { id?: string };

function resolveEndpointId(endpoint: RawLinkEnd): string {
  return typeof endpoint === 'object' && endpoint !== null ? endpoint.id || '' : endpoint;
}

export default function KnowledgeGalaxyView({
  nodes,
  links,
  focusNodeId,
  focusNodeTitle,
  mode = 'compact',
  width: customWidth,
  height: customHeight,
  isDepth2 = false,
  showLegend = true,
  selectedNodeId,
  onSelectNode,
  onSelectCenter,
}: KnowledgeGalaxyViewProps) {
  const { width: windowWidth } = useWindowDimensions();
  const canvasWidth = customWidth || Math.max(240, windowWidth - 32);
  const canvasHeight = customHeight || (mode === 'fullscreen' ? 360 : 250);
  const centerX = canvasWidth / 2;
  const centerY = canvasHeight / 2 + (showLegend ? 10 : 0);

  const [pulseAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.2,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();
    return () => pulseLoop.stop();
  }, [pulseAnim]);

  const { nodePositions, lineElements } = useMemo(() => {
    const positions = new Map<
      string,
      { x: number; y: number; isFocus: boolean; isFirstDegree: boolean }
    >();

    positions.set(focusNodeId, {
      x: centerX,
      y: centerY,
      isFocus: true,
      isFirstDegree: false,
    });

    const firstDegreeIdSet = new Set<string>();
    links.forEach(l => {
      const s = resolveEndpointId(l.source as RawLinkEnd);
      const t = resolveEndpointId(l.target as RawLinkEnd);
      if (s === focusNodeId) firstDegreeIdSet.add(t);
      if (t === focusNodeId) firstDegreeIdSet.add(s);
    });

    const otherNodes = nodes.filter(n => n.id !== focusNodeId);
    const first = otherNodes.filter(n => firstDegreeIdSet.has(n.id)).slice(0, 8);
    const second = isDepth2 ? otherNodes.filter(n => !firstDegreeIdSet.has(n.id)).slice(0, 6) : [];

    const rx1 = Math.min(canvasWidth * 0.34, 122);
    const ry1 = Math.min((canvasHeight - (showLegend ? 40 : 16)) * 0.35, 84);
    const rx2 = Math.min(canvasWidth * 0.43, 148);
    const ry2 = Math.min((canvasHeight - (showLegend ? 40 : 16)) * 0.44, 108);

    first.forEach((n, idx) => {
      const angle = (idx / Math.max(1, first.length)) * Math.PI * 2 - Math.PI / 2.4;
      positions.set(n.id, {
        x: centerX + Math.cos(angle) * rx1,
        y: centerY + Math.sin(angle) * ry1,
        isFocus: false,
        isFirstDegree: true,
      });
    });

    second.forEach((n, idx) => {
      const angle = (idx / Math.max(1, second.length)) * Math.PI * 2 - Math.PI / 4;
      positions.set(n.id, {
        x: centerX + Math.cos(angle) * rx2,
        y: centerY + Math.sin(angle) * ry2,
        isFocus: false,
        isFirstDegree: false,
      });
    });

    const lines = links
      .map((l, index) => {
        const sId = resolveEndpointId(l.source as RawLinkEnd);
        const tId = resolveEndpointId(l.target as RawLinkEnd);
        const p1 = positions.get(sId);
        const p2 = positions.get(tId);
        if (!p1 || !p2) return null;

        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);

        const isSemantic = l.kind === 'semantic';
        const isHighlight = Boolean(
          selectedNodeId && (sId === selectedNodeId || tId === selectedNodeId)
        );
        const strokeColor = isSemantic
          ? Daylight.teal
          : isHighlight
          ? Daylight.brandCta
          : Daylight.brandAccent;

        return (
          <View
            key={`line-${index}-${sId}-${tId}`}
            style={{
              position: 'absolute',
              left: (p1.x + p2.x) / 2 - length / 2,
              top: (p1.y + p2.y) / 2 - 0.75,
              width: length,
              height: 0,
              borderTopWidth: isHighlight ? 2 : 1.3,
              borderTopColor: strokeColor,
              borderStyle: isSemantic ? 'dashed' : 'solid',
              opacity: isHighlight ? 0.95 : isSemantic ? 0.72 : 0.65,
              transform: [{ rotate: `${angle}rad` }],
            }}
          />
        );
      })
      .filter(Boolean);

    return {
      nodePositions: positions,
      lineElements: lines,
    };
  }, [
    nodes,
    links,
    focusNodeId,
    centerX,
    centerY,
    canvasWidth,
    canvasHeight,
    isDepth2,
    selectedNodeId,
    showLegend,
  ]);

  return (
    <View style={[styles.container, { width: canvasWidth, height: canvasHeight }]}>
      {/* Stitch 07 左上角悬浮图例条：实线显式双链 + 虚线青碧 AI 语义引力 */}
      {showLegend ? (
        <View style={styles.legendBar}>
          <View style={styles.legendItem}>
            <View style={styles.legendLineSolid} />
            <Text style={styles.legendText}>显式双链</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.legendLineDashed} />
            <Text style={styles.legendText}>AI 语义引力</Text>
          </View>
        </View>
      ) : null}

      {/* 连线层 */}
      {lineElements}

      {/* 卫星纯白胶囊节点层 */}
      {nodes.map(node => {
        if (node.id === focusNodeId) return null;
        const pos = nodePositions.get(node.id);
        if (!pos) return null;

        const isSelected = selectedNodeId === node.id;
        return (
          <TouchableOpacity
            key={`galaxy-node-${node.id}`}
            style={[
              styles.satellitePill,
              isSelected && styles.satellitePillSelected,
              {
                left: Math.max(8, Math.min(canvasWidth - 118, pos.x - 54)),
                top: Math.max(showLegend ? 38 : 8, Math.min(canvasHeight - 34, pos.y - 14)),
                zIndex: isSelected ? 22 : 10,
              },
            ]}
            onPress={() => onSelectNode(node)}
            activeOpacity={0.82}
          >
            <View
              style={[
                styles.satelliteDot,
                { backgroundColor: isSelected ? '#ffffff' : Daylight.brandAccent },
              ]}
            />
            <Text
              style={[styles.satelliteLabel, isSelected && styles.satelliteLabelSelected]}
              numberOfLines={1}
            >
              {node.title}
            </Text>
          </TouchableOpacity>
        );
      })}

      {/* 中心 Brand Cobalt 枢纽恒星节点 */}
      <TouchableOpacity
        style={[
          styles.centerHubWrap,
          {
            left: Math.max(16, Math.min(canvasWidth - 156, centerX - 70)),
            top: centerY - 18,
            zIndex: 18,
          },
        ]}
        onPress={onSelectCenter}
        activeOpacity={0.88}
      >
        <Animated.View
          style={[
            styles.centerHaloRing,
            { transform: [{ scale: pulseAnim }] },
          ]}
        />
        <View style={styles.centerHubPill}>
          <Ionicons name="git-network-outline" size={13} color="#ffffff" />
          <Text style={styles.centerHubTitle} numberOfLines={1}>
            {focusNodeTitle || '核心知识枢纽'}
          </Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    backgroundColor: Daylight.canvas,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Daylight.border,
    alignSelf: 'center',
    ...EditorialShadow.card,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        } as unknown as ViewStyle)
      : {}),
  },
  legendBar: {
    position: 'absolute',
    top: 10,
    left: 10,
    zIndex: 25,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendLineSolid: {
    width: 14,
    height: 2,
    backgroundColor: Daylight.brandCta,
    borderRadius: 1,
  },
  legendLineDashed: {
    width: 14,
    height: 0,
    borderTopWidth: 2,
    borderTopColor: Daylight.teal,
    borderStyle: 'dashed',
  },
  legendText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  centerHubWrap: {
    position: 'absolute',
    width: 140,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerHaloRing: {
    position: 'absolute',
    width: 146,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(219, 234, 254, 0.72)',
  },
  centerHubPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: Daylight.brandCta,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: 140,
    ...EditorialShadow.card,
  },
  centerHubTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#ffffff',
    flexShrink: 1,
  },
  satellitePill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
    maxWidth: 112,
    ...EditorialShadow.card,
  },
  satellitePillSelected: {
    backgroundColor: Daylight.brandCta,
    borderColor: Daylight.brandCta,
  },
  satelliteDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    flexShrink: 0,
  },
  satelliteLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.inkBody,
    flexShrink: 1,
  },
  satelliteLabelSelected: {
    color: '#ffffff',
  },
});

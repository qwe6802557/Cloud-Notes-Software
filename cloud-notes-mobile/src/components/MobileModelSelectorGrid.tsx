import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ActiveAIModel } from '../api/aiApi';
import { Daylight, EditorialShadow, MonoFont } from '../constants/theme';

export interface MobileModelSelectorGridProps {
  models: ActiveAIModel[];
  selectedModelId: string;
  isLoading: boolean;
  onSelectModel: (modelId: string) => void;
  /** 是否直接内嵌在设置主页（内嵌态不套限高 ScrollView，支持默认展示前 4 项并展开） */
  inline?: boolean;
  /** 内嵌态默认展示模型数量上限 */
  defaultVisibleCount?: number;
}

const resolveCapabilityTag = (
  model: ActiveAIModel
): { label: string; variant: 'reasoning' | 'vision' | 'balanced' } => {
  if (model.supportsVision) {
    return { label: '视觉识图', variant: 'vision' };
  }
  if (model.supportsReasoning) {
    return { label: '深度思考', variant: 'reasoning' };
  }
  return { label: '长文均衡', variant: 'balanced' };
};

const formatModelMetric = (model: ActiveAIModel): { text: string; isLatency: boolean } => {
  if (typeof model.lastLatencyMs === 'number' && model.lastLatencyMs > 0) {
    return { text: `${Math.round(model.lastLatencyMs)} ms`, isLatency: true };
  }
  return { text: model.providerName || '系统网关', isLatency: false };
};

/**
 * 移动端 2 列动态 AI 模型选择网格（对齐 Stitch 08 语义能力徽章与等宽延迟探针）
 */
export function MobileModelSelectorGrid({
  models,
  selectedModelId,
  isLoading,
  onSelectModel,
  inline = false,
  defaultVisibleCount = 4,
}: MobileModelSelectorGridProps) {
  const [expanded, setExpanded] = useState(false);

  const visibleModels = useMemo(() => {
    if (!inline || expanded || models.length <= defaultVisibleCount) {
      return models;
    }
    const baseSlice = models.slice(0, defaultVisibleCount);
    const selectedIndex = models.findIndex(m => m.modelId === selectedModelId);
    if (selectedIndex >= defaultVisibleCount) {
      return [...models.slice(0, defaultVisibleCount - 1), models[selectedIndex]];
    }
    return baseSlice;
  }, [models, selectedModelId, inline, expanded, defaultVisibleCount]);

  if (isLoading) {
    return (
      <View style={styles.loadingBox}>
        <ActivityIndicator size="small" color={Daylight.brandCta} />
      </View>
    );
  }

  if (models.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyText}>当前暂无可用系统模型，请联系管理员同步并启用模型</Text>
      </View>
    );
  }

  const gridNodes = (
    <View style={styles.gridContainer}>
      {visibleModels.map(item => {
        const isSelected = selectedModelId === item.modelId;
        const cap = resolveCapabilityTag(item);
        const metric = formatModelMetric(item);

        return (
          <TouchableOpacity
            key={item.modelId}
            style={[styles.card, isSelected && styles.cardSelected]}
            onPress={() => onSelectModel(item.modelId)}
            activeOpacity={0.78}
          >
            <View style={styles.cardHeader}>
              <Text
                style={[styles.cardName, isSelected && styles.cardNameSelected]}
                numberOfLines={1}
              >
                {item.modelName}
              </Text>
              {isSelected ? (
                <Ionicons name="checkmark-circle" size={14} color={Daylight.brandCta} />
              ) : null}
            </View>

            <View style={styles.capabilityRow}>
              <View
                style={[
                  styles.capTag,
                  cap.variant === 'reasoning' && styles.capReasoning,
                  cap.variant === 'vision' && styles.capVision,
                  cap.variant === 'balanced' && styles.capBalanced,
                ]}
              >
                <Text
                  style={[
                    styles.capTagText,
                    cap.variant === 'reasoning' && styles.capReasoningText,
                    cap.variant === 'vision' && styles.capVisionText,
                    cap.variant === 'balanced' && styles.capBalancedText,
                  ]}
                  numberOfLines={1}
                >
                  {cap.label}
                </Text>
              </View>
              {item.supportsReasoning && item.supportsVision ? (
                <View style={[styles.capTag, styles.capReasoning]}>
                  <Text style={[styles.capTagText, styles.capReasoningText]} numberOfLines={1}>
                    思考
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.metricRow}>
              {metric.isLatency ? (
                <View style={styles.latencyWrap}>
                  <View style={styles.latencyDot} />
                  <Text style={styles.latencyText} numberOfLines={1}>
                    {metric.text}
                  </Text>
                </View>
              ) : (
                <Text style={styles.providerText} numberOfLines={1}>
                  {metric.text}
                </Text>
              )}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  if (inline) {
    return (
      <View>
        {gridNodes}
        {models.length > defaultVisibleCount ? (
          <TouchableOpacity
            style={styles.expandToggleBtn}
            onPress={() => setExpanded(prev => !prev)}
            activeOpacity={0.75}
          >
            <Text style={styles.expandToggleText}>
              {expanded ? '收起模型列表' : `展开全部 ${models.length} 个在线模型`}
            </Text>
            <Ionicons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={Daylight.brandCta}
            />
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scrollWrap}
      contentContainerStyle={styles.scrollInner}
      nestedScrollEnabled
      showsVerticalScrollIndicator
    >
      {gridNodes}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loadingBox: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  emptyBox: {
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 10,
    backgroundColor: Daylight.canvas,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  emptyText: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    textAlign: 'center',
  },
  scrollWrap: {
    maxHeight: 220,
    marginBottom: 6,
  },
  scrollInner: {
    paddingBottom: 2,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  card: {
    width: '48.4%',
    minHeight: 82,
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 10,
    justifyContent: 'space-between',
    ...EditorialShadow.card,
  },
  cardSelected: {
    borderWidth: 1.5,
    borderColor: Daylight.brandCta,
    backgroundColor: Daylight.brandTint,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  cardName: {
    fontSize: 13,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    flex: 1,
    letterSpacing: -0.1,
  },
  cardNameSelected: {
    color: Daylight.brandCta,
  },
  capabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  capTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
  },
  capTagText: {
    fontSize: 10,
    fontWeight: '600',
  },
  capReasoning: {
    backgroundColor: Daylight.brandSoft,
    borderColor: '#bfdbfe',
  },
  capReasoningText: {
    color: Daylight.brandCta,
  },
  capVision: {
    backgroundColor: Daylight.tealTint,
    borderColor: Daylight.tealBorder,
  },
  capVisionText: {
    color: Daylight.teal,
  },
  capBalanced: {
    backgroundColor: Daylight.subtle,
    borderColor: Daylight.border,
  },
  capBalancedText: {
    color: Daylight.inkSecondary,
  },
  metricRow: {
    marginTop: 7,
    flexDirection: 'row',
    alignItems: 'center',
  },
  latencyWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  latencyDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: Daylight.emerald,
  },
  latencyText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.emeraldInk,
    fontFamily: MonoFont,
  },
  providerText: {
    fontSize: 11,
    fontWeight: '500',
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
  expandToggleBtn: {
    marginTop: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 9,
    backgroundColor: Daylight.canvas,
    borderWidth: 1,
    borderColor: Daylight.border,
  },
  expandToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
});

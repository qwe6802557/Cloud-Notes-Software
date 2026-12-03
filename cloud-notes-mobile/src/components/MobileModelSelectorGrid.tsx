import React from 'react';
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
import { EditorialShadow, MonoFont } from '../constants/theme';

export interface MobileModelSelectorGridProps {
  models: ActiveAIModel[];
  selectedModelId: string;
  isLoading: boolean;
  onSelectModel: (modelId: string) => void;
}

const getModelIconMeta = (
  model: ActiveAIModel,
): { iconName: keyof typeof Ionicons.glyphMap; iconColor: string } => {
  const lower = String(model.modelId || '').toLowerCase();
  if (lower.includes('coder') || lower.includes('build')) {
    return { iconName: 'code-slash-outline', iconColor: '#0f766e' };
  }
  if (model.supportsReasoning || lower.includes('deepseek') || lower.includes('qwen')) {
    return { iconName: 'bulb-outline', iconColor: '#0958d9' };
  }
  if (lower.includes('grok')) {
    return { iconName: 'rocket-outline', iconColor: '#1890ff' };
  }
  return { iconName: 'flash-outline', iconColor: '#0958d9' };
};

/**
 * 移动端 AI 模型限高可滚动网格选择器，防止多模型展开导致弹窗纵向溢出
 */
export function MobileModelSelectorGrid({
  models,
  selectedModelId,
  isLoading,
  onSelectModel,
}: MobileModelSelectorGridProps) {
  if (isLoading) {
    return (
      <View style={styles.loadingBox}>
        <ActivityIndicator size="small" color="#0958d9" />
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

  return (
    <ScrollView
      style={styles.scrollWrap}
      contentContainerStyle={styles.gridContainer}
      nestedScrollEnabled
      showsVerticalScrollIndicator
    >
      {models.map(item => {
        const isSelected = selectedModelId === item.modelId;
        const iconMeta = getModelIconMeta(item);
        return (
          <TouchableOpacity
            key={item.modelId}
            style={[styles.card, isSelected && styles.cardSelected]}
            onPress={() => onSelectModel(item.modelId)}
            activeOpacity={0.75}
          >
            <View style={styles.cardHeader}>
              <Ionicons name={iconMeta.iconName} size={15} color={iconMeta.iconColor} />
              <Text
                style={[styles.cardName, isSelected && styles.cardNameSelected]}
                numberOfLines={1}
              >
                {item.modelName}
              </Text>
              {isSelected && (
                <Ionicons name="checkmark-circle" size={14} color="#0958d9" />
              )}
            </View>

            <View style={styles.cardFooter}>
              <Text style={[styles.badge, item.isDefault && styles.badgeDefault]} numberOfLines={1}>
                {item.isDefault ? '默认' : (item.providerName || '系统')}
              </Text>
              <View style={styles.capabilityRow}>
                {Boolean(item.supportsReasoning) && (
                  <Text style={[styles.capTag, styles.capReasoning]}>思考</Text>
                )}
                {Boolean(item.supportsVision) && (
                  <Text style={[styles.capTag, styles.capVision]}>视觉</Text>
                )}
              </View>
            </View>
          </TouchableOpacity>
        );
      })}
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
    borderColor: '#e2e8f0',
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    paddingVertical: 14,
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
  },
  scrollWrap: {
    maxHeight: 220,
    marginBottom: 6,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 2,
  },
  card: {
    width: '48%',
    minHeight: 62,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 9,
    justifyContent: 'space-between',
    ...EditorialShadow.card,
  },
  cardSelected: {
    borderColor: '#0958d9',
    backgroundColor: '#eff6ff',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 6,
  },
  cardName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
    flex: 1,
  },
  cardNameSelected: {
    color: '#0958d9',
    fontWeight: '700',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  badge: {
    fontSize: 10,
    color: '#64748b',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    fontWeight: '500',
    maxWidth: 72,
    overflow: 'hidden',
    fontFamily: MonoFont,
  },
  badgeDefault: {
    backgroundColor: '#ecfdf5',
    color: '#059669',
  },
  capabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
  },
  capTag: {
    fontSize: 9.5,
    fontWeight: '600',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    overflow: 'hidden',
  },
  capReasoning: {
    backgroundColor: '#dbeafe',
    color: '#0958d9',
  },
  capVision: {
    backgroundColor: '#f0fdfa',
    color: '#0f766e',
  },
});

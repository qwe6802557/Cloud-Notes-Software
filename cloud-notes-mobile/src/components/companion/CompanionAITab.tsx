import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import { companionStyles as styles } from './companion.styles';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const AI_QUICK_ACTIONS: readonly {
  key: string;
  icon: IoniconName;
  title: string;
  desc: string;
}[] = [
  { key: 'full_summary', icon: 'document-text-outline', title: '核心摘要提炼', desc: '提炼全文关键论点与核心结论' },
  { key: 'extract_todos', icon: 'checkbox-outline', title: '行动待办提取', desc: '结构化梳理正文所有任务待办清单' },
  { key: 'mindmap_outline', icon: 'git-network-outline', title: '思维导图大纲', desc: '生成层次分明的概念思维框架' },
  { key: 'continue', icon: 'pencil-outline', title: '承接脉络续写', desc: '依循上下文深度拓展下文思考' },
];

export interface CompanionAITabProps {
  onClose: () => void;
  onOpenAIAction: (actionKey: string) => void;
  onOpenRAG?: () => void;
}

export default function CompanionAITab({
  onClose,
  onOpenAIAction,
  onOpenRAG,
}: CompanionAITabProps) {
  return (
    <ScrollView
      style={styles.scrollArea}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator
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
              <Ionicons name={action.icon} size={18} color={Daylight.brandCta} />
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
  );
}

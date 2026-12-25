import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Markdown from 'react-native-markdown-display';
import { Daylight, MonoFont } from '../../constants/theme';
import { RAGMessage } from './useRAGChat';
import { ragStyles as styles } from './rag.styles';

const RAG_MARKDOWN_STYLES = {
  body: { color: Daylight.inkBody, fontSize: 14, lineHeight: 22 },
  heading1: { fontSize: 16, fontWeight: '700' as const, marginVertical: 5, color: Daylight.inkPrimary },
  heading2: { fontSize: 15, fontWeight: '600' as const, marginVertical: 4, color: Daylight.inkPrimary },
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
  link: { color: Daylight.brandCta, textDecorationLine: 'none' as const },
};

export interface RAGMessageBubbleProps {
  item: RAGMessage;
  fallbackModelLabel: string;
  onCopy: (text: string) => void;
  onNavigateNote: (noteId: string) => void;
}

/**
 * 知识库 RAG 单条用户提问气泡或可溯源 AI 回答卡片
 */
function RAGMessageBubble({
  item,
  fallbackModelLabel,
  onCopy,
  onNavigateNote,
}: RAGMessageBubbleProps) {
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
            {item.modelName || fallbackModelLabel}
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
            onPress={() => onCopy(item.content)}
            hitSlop={8}
          >
            <Ionicons name="copy-outline" size={14} color={Daylight.inkMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {item.content ? <Markdown style={RAG_MARKDOWN_STYLES}>{item.content}</Markdown> : null}

      {item.citations && item.citations.length > 0 ? (
        <View style={styles.sourcePillsWrap}>
          {item.citations.map(c => (
            <TouchableOpacity
              key={`${c.noteId}-${c.citationIndex}`}
              style={styles.sourcePill}
              onPress={() => onNavigateNote(c.noteId)}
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
}

export default React.memo(RAGMessageBubble);

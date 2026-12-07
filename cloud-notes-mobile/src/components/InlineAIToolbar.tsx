import React, { useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight, MonoFont } from '../constants/theme';

export interface InlineAIActionItem {
  key: string;
  label: string;
}

const SECONDARY_AI_ACTIONS: InlineAIActionItem[] = [
  { key: 'continue', label: '续写' },
  { key: 'summarize_text', label: '提炼要点' },
  { key: 'translate', label: '翻译' },
  { key: 'grammar', label: '纠错' },
  { key: 'custom', label: '指令' },
];

export interface InlineAIToolbarProps {
  hasSelection: boolean;
  selectedTextLength: number;
  isGenerating?: boolean;
  isUploadingImage?: boolean;
  activeModelName?: string;
  onInsertMarkdown: (prefix: string, suffix?: string) => void;
  onPickImage: () => void;
  onOpenFullAIModal: () => void;
  onTriggerAIAction: (actionKey: string, customPrompt?: string) => void;
  onTriggerWikiLink?: () => void;
  onTriggerGhostLink?: () => void;
}

/**
 * 编辑器底部双轨工具栏：第二层行内 AI 动作 + 活跃模型标签，第三层极简无边框 Markdown 排版条
 */
export default function InlineAIToolbar({
  hasSelection,
  selectedTextLength,
  isGenerating = false,
  isUploadingImage = false,
  activeModelName,
  onInsertMarkdown,
  onPickImage,
  onOpenFullAIModal,
  onTriggerAIAction,
  onTriggerWikiLink,
  onTriggerGhostLink,
}: InlineAIToolbarProps) {
  const [isInputtingCustomPrompt, setIsInputtingCustomPrompt] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');

  const handleActionClick = (actionKey: string) => {
    if (actionKey === 'custom') {
      setIsInputtingCustomPrompt(true);
      return;
    }
    onTriggerAIAction(actionKey);
  };

  const handleSendCustomPrompt = () => {
    const trimmed = customPrompt.trim();
    if (!trimmed) return;
    setIsInputtingCustomPrompt(false);
    setCustomPrompt('');
    onTriggerAIAction('custom', trimmed);
  };

  return (
    <View style={styles.container}>
      {isInputtingCustomPrompt ? (
        <View style={styles.customPromptRow}>
          <TextInput
            style={styles.customPromptInput}
            placeholder={hasSelection ? '输入对所选内容的改写要求...' : '输入起草或润色要求...'}
            placeholderTextColor={Daylight.inkMuted}
            value={customPrompt}
            onChangeText={setCustomPrompt}
            autoFocus
            onSubmitEditing={handleSendCustomPrompt}
            returnKeyType="send"
          />
          <TouchableOpacity
            style={[
              styles.customPromptBtn,
              !customPrompt.trim() && styles.customPromptBtnDisabled,
            ]}
            onPress={handleSendCustomPrompt}
            disabled={!customPrompt.trim()}
            activeOpacity={0.75}
          >
            <Text style={styles.customPromptBtnText}>发送</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.customPromptCancelBtn}
            onPress={() => {
              setIsInputtingCustomPrompt(false);
              setCustomPrompt('');
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="close" size={17} color={Daylight.inkSecondary} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 第二层：行内 AI 动作栏 + 右侧真实活跃模型标签 */}
      <View style={styles.aiRail}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.aiScroll}
          contentContainerStyle={styles.aiScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <TouchableOpacity
            style={[styles.primaryAiPill, isGenerating && styles.pillDisabled]}
            onPress={() => handleActionClick('polish')}
            disabled={isGenerating}
            activeOpacity={0.8}
          >
            <Ionicons name="sparkles" size={12.5} color={Daylight.surface} />
            <Text style={styles.primaryAiPillText}>
              {hasSelection ? `润色 (${selectedTextLength}字)` : 'AI 润色'}
            </Text>
          </TouchableOpacity>

          {SECONDARY_AI_ACTIONS.map(action => (
            <TouchableOpacity
              key={action.key}
              style={[styles.secondaryAiPill, isGenerating && styles.pillDisabled]}
              onPress={() => handleActionClick(action.key)}
              disabled={isGenerating}
              activeOpacity={0.75}
            >
              <Text style={styles.secondaryAiPillText}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <TouchableOpacity
          style={styles.modelChip}
          onPress={onOpenFullAIModal}
          activeOpacity={0.75}
          accessibilityLabel="打开完整 AI 助手"
        >
          <View style={styles.modelDot} />
          <Text style={styles.modelChipText} numberOfLines={1}>
            {activeModelName || 'AI 助手'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* 第三层：极简无边框 Markdown 排版底栏 */}
      <View style={styles.formatRail}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.formatScroll}
          contentContainerStyle={styles.formatScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('## ')}
            activeOpacity={0.65}
            accessibilityLabel="二级标题"
          >
            <Text style={styles.formatLabelBold}>H2</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('**', '**')}
            activeOpacity={0.65}
            accessibilityLabel="加粗"
          >
            <Text style={styles.formatLabelStrong}>B</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('*', '*')}
            activeOpacity={0.65}
            accessibilityLabel="斜体"
          >
            <Text style={styles.formatLabelItalic}>I</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.formatBtn, styles.formatWikiBtn]}
            onPress={onTriggerWikiLink ? onTriggerWikiLink : () => onInsertMarkdown('[[', ']]')}
            activeOpacity={0.65}
            accessibilityLabel="插入双链"
          >
            <Text style={styles.formatWikiText}>[[]]</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('`', '`')}
            activeOpacity={0.65}
            accessibilityLabel="行内代码"
          >
            <Ionicons name="code-slash-outline" size={17} color={Daylight.inkBody} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={onPickImage}
            disabled={isUploadingImage}
            activeOpacity={0.65}
            accessibilityLabel="插入图片"
          >
            {isUploadingImage ? (
              <ActivityIndicator size="small" color={Daylight.brandCta} />
            ) : (
              <Ionicons name="image-outline" size={17} color={Daylight.inkBody} />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('- ')}
            activeOpacity={0.65}
            accessibilityLabel="无序列表"
          >
            <Ionicons name="list-outline" size={18} color={Daylight.inkBody} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('- [ ] ')}
            activeOpacity={0.65}
            accessibilityLabel="待办清单"
          >
            <Ionicons name="checkbox-outline" size={17} color={Daylight.inkBody} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.formatBtn}
            onPress={() => onInsertMarkdown('> ')}
            activeOpacity={0.65}
            accessibilityLabel="引用"
          >
            <Ionicons name="chatbox-ellipses-outline" size={16} color={Daylight.inkBody} />
          </TouchableOpacity>

          {onTriggerGhostLink ? (
            <TouchableOpacity
              style={styles.formatBtn}
              onPress={onTriggerGhostLink}
              activeOpacity={0.65}
              accessibilityLabel="概念感知双链扫描"
            >
              <Ionicons name="link-outline" size={17} color={Daylight.teal} />
            </TouchableOpacity>
          ) : null}
        </ScrollView>

        <View style={styles.formatDivider} />

        <TouchableOpacity
          style={styles.keyboardDismissBtn}
          onPress={() => Keyboard.dismiss()}
          activeOpacity={0.65}
          accessibilityLabel="收起键盘"
        >
          <Ionicons name="chevron-down" size={17} color={Daylight.inkSecondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Daylight.surface,
  },
  customPromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Daylight.brandTint,
    borderTopWidth: 1,
    borderTopColor: Daylight.brandSoft,
    gap: 8,
  },
  customPromptInput: {
    flex: 1,
    height: 34,
    backgroundColor: Daylight.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingHorizontal: 12,
    fontSize: 13,
    color: Daylight.inkBody,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  customPromptBtn: {
    backgroundColor: Daylight.brandCta,
    paddingHorizontal: 13,
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customPromptBtnDisabled: {
    opacity: 0.45,
  },
  customPromptBtnText: {
    color: Daylight.surface,
    fontSize: 12.5,
    fontWeight: '600',
  },
  customPromptCancelBtn: {
    width: 30,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiRail: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.surface,
    borderTopWidth: 1,
    borderTopColor: Daylight.border,
    paddingLeft: 12,
    paddingRight: 10,
    gap: 8,
  },
  aiScroll: {
    flex: 1,
  },
  aiScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 4,
  },
  primaryAiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Daylight.brandCta,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 999,
  },
  primaryAiPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.surface,
  },
  secondaryAiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.canvas,
    borderWidth: 1,
    borderColor: Daylight.border,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  secondaryAiPillText: {
    fontSize: 12,
    fontWeight: '500',
    color: Daylight.inkBody,
  },
  pillDisabled: {
    opacity: 0.55,
  },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Daylight.subtle,
    borderWidth: 1,
    borderColor: Daylight.border,
    height: 26,
    paddingHorizontal: 8,
    borderRadius: 999,
    maxWidth: 108,
    flexShrink: 0,
  },
  modelDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: Daylight.emerald,
  },
  modelChipText: {
    fontFamily: MonoFont,
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  formatRail: {
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.canvas,
    borderTopWidth: 1,
    borderTopColor: Daylight.border,
    paddingLeft: 8,
    paddingRight: 6,
  },
  formatScroll: {
    flex: 1,
  },
  formatScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 4,
  },
  formatBtn: {
    minWidth: 34,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  formatLabelBold: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Daylight.inkBody,
  },
  formatLabelStrong: {
    fontSize: 14,
    fontWeight: '800',
    color: Daylight.inkPrimary,
  },
  formatLabelItalic: {
    fontSize: 14,
    fontStyle: 'italic',
    fontWeight: '600',
    color: Daylight.inkBody,
  },
  formatWikiBtn: {
    paddingHorizontal: 6,
  },
  formatWikiText: {
    fontFamily: MonoFont,
    fontSize: 12,
    fontWeight: '700',
    color: Daylight.brandCta,
  },
  formatDivider: {
    width: 1,
    height: 18,
    backgroundColor: Daylight.border,
    marginHorizontal: 4,
  },
  keyboardDismissBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

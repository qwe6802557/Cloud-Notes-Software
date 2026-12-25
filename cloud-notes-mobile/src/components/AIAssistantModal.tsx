import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Markdown from 'react-native-markdown-display';
import { streamAICall } from '../api/aiApi';
import { useActiveAIModelLabel } from '../hooks/useActiveAIModelLabel';
import {
  DOC_ACTIONS,
  formatDocInsertionHeading,
  SELECTION_ACTIONS,
} from './aiAssistant/aiAssistantActions';
import { aiAssistantStyles as styles } from './aiAssistant/aiAssistant.styles';

const RESULT_MARKDOWN_STYLES = {
  body: { color: '#1e293b', fontSize: 14, lineHeight: 22 },
  heading1: { fontSize: 18, fontWeight: '700' as const, marginVertical: 6, color: '#0f172a' },
  heading2: { fontSize: 16, fontWeight: '600' as const, marginVertical: 4, color: '#0f172a' },
  bullet_list: { marginVertical: 4 },
  code_block: { backgroundColor: '#f1f5f9', padding: 8, borderRadius: 6 },
};

export interface AIAssistantModalProps {
  visible: boolean;
  onClose: () => void;
  noteTitle?: string;
  noteContent?: string;
  selectedText?: string;
  isEditable?: boolean;
  initialAction?: string;
  onReplaceSelection?: (newText: string) => void;
  onInsertContent?: (newText: string) => void;
}

export default function AIAssistantModal(props: AIAssistantModalProps) {
  if (!props.visible) return null;
  const scopeKey = `${props.initialAction || ''}_${props.selectedText?.trim() ? 'sel' : 'doc'}`;
  return <AIAssistantModalContent key={scopeKey} {...props} />;
}

function AIAssistantModalContent({
  visible,
  onClose,
  noteTitle = '',
  noteContent = '',
  selectedText = '',
  isEditable = false,
  initialAction,
  onReplaceSelection,
  onInsertContent,
}: AIAssistantModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  const { activeModelLabel } = useActiveAIModelLabel(visible);
  const modelTag = activeModelLabel || '系统默认';

  const hasSelection = Boolean(selectedText && selectedText.trim());
  const [targetScope, setTargetScope] = useState<'doc' | 'selection'>(
    hasSelection ? 'selection' : 'doc'
  );
  const [currentAction, setCurrentAction] = useState<string>(
    initialAction || (hasSelection ? 'polish' : 'full_summary')
  );
  const [customPrompt, setCustomPrompt] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [resultText, setResultText] = useState('');
  const [copied, setCopied] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultScrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const startStream = useCallback(
    async (
      act: string = currentAction,
      scope: 'doc' | 'selection' = targetScope,
      promptText: string = customPrompt
    ) => {
      const activeText = scope === 'selection' ? selectedText : noteContent;

      if (!activeText.trim() && !promptText.trim()) {
        Alert.alert('提示', '分析内容为空，请输入笔记内容或指令');
        return;
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsStreaming(true);
      setResultText('');
      setCopied(false);

      try {
        await streamAICall(
          {
            action: act,
            text: activeText,
            noteTitle,
            customPrompt: promptText,
          },
          {
            signal: controller.signal,
            onDelta: (_delta, full) => {
              setResultText(full);
              resultScrollRef.current?.scrollToEnd({ animated: true });
            },
            onFinish: full => {
              setIsStreaming(false);
              setResultText(full);
            },
            onError: err => {
              if (err.name === 'AbortError') return;
              setIsStreaming(false);
              Alert.alert('AI 服务提示', err.message || '生成异常，请稍后重试');
            },
          }
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setIsStreaming(false);
      }
    },
    [currentAction, targetScope, customPrompt, selectedText, noteContent, noteTitle]
  );

  const handleStopStream = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  };

  const handleSelectAction = (actKey: string) => {
    if (isStreaming) handleStopStream();
    setCurrentAction(actKey);
    setResultText('');
  };

  const handleSwitchScope = (scope: 'doc' | 'selection') => {
    if (isStreaming) handleStopStream();
    setTargetScope(scope);
    setCurrentAction(scope === 'selection' ? 'polish' : 'full_summary');
    setResultText('');
  };

  const handleCopy = async () => {
    if (!resultText) return;
    try {
      await Clipboard.setStringAsync(resultText);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
      Alert.alert('复制成功', 'AI 创作内容已存入剪贴板');
    } catch {
      Alert.alert('内容', resultText);
    }
  };

  const handleReplace = () => {
    if (!resultText || !onReplaceSelection) return;
    onReplaceSelection(resultText);
    Alert.alert('提示', targetScope === 'selection' ? '已替换所选文本' : '已替换全文内容');
    onClose();
  };

  const handleInsert = () => {
    if (!resultText || !onInsertContent) return;
    const insertion =
      targetScope === 'doc'
        ? formatDocInsertionHeading(currentAction) + resultText
        : resultText;
    onInsertContent(insertion);
    Alert.alert('提示', '已插入至文档');
    onClose();
  };

  const actionList = targetScope === 'selection' ? SELECTION_ACTIONS : DOC_ACTIONS;
  const activeActionLabel = actionList.find(a => a.key === currentAction)?.label || '智能创作';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        handleStopStream();
        onClose();
      }}
    >
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardContainer}
        >
          <View style={[styles.modalSheet, { maxHeight: windowHeight * 0.88 }]}>
            <View style={styles.sheetHeader}>
              <View style={styles.headerTitleRow}>
                <View style={styles.headerIconBox}>
                  <Ionicons name="sparkles" size={18} color="#0958d9" />
                </View>
                <Text style={styles.headerTitle}>AI 创作</Text>
                {modelTag ? (
                  <View style={styles.modelBadge}>
                    <Text style={styles.modelBadgeText} numberOfLines={1}>
                      {modelTag}
                    </Text>
                  </View>
                ) : null}
              </View>

              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => {
                  handleStopStream();
                  onClose();
                }}
              >
                <Ionicons name="close" size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            {hasSelection ? (
              <View style={styles.scopeTabs}>
                <TouchableOpacity
                  style={[
                    styles.scopeTabBtn,
                    targetScope === 'selection' && styles.scopeTabBtnActive,
                  ]}
                  onPress={() => handleSwitchScope('selection')}
                >
                  <Ionicons
                    name="text-outline"
                    size={14}
                    color={targetScope === 'selection' ? '#0958d9' : '#64748b'}
                  />
                  <Text
                    style={[
                      styles.scopeTabText,
                      targetScope === 'selection' && styles.scopeTabTextActive,
                    ]}
                  >
                    针对选中文本
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.scopeTabBtn, targetScope === 'doc' && styles.scopeTabBtnActive]}
                  onPress={() => handleSwitchScope('doc')}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={14}
                    color={targetScope === 'doc' ? '#0958d9' : '#64748b'}
                  />
                  <Text
                    style={[
                      styles.scopeTabText,
                      targetScope === 'doc' && styles.scopeTabTextActive,
                    ]}
                  >
                    针对整篇文档
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.actionsScroll}
              contentContainerStyle={styles.actionsContent}
            >
              {actionList.map(item => {
                const isActive = currentAction === item.key;
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[styles.actionChip, isActive && styles.actionChipActive]}
                    onPress={() => handleSelectAction(item.key)}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name={item.icon}
                      size={15}
                      color={isActive ? '#ffffff' : '#475569'}
                      style={styles.actionChipIcon}
                    />
                    <Text style={[styles.actionChipText, isActive && styles.actionChipTextActive]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {currentAction === 'custom' ? (
              <View style={styles.customInputRow}>
                <TextInput
                  style={styles.customInput}
                  placeholder={
                    targetScope === 'selection'
                      ? '输入针对所选文本的具体指令...'
                      : '针对全篇笔记输入您的问题或要求...'
                  }
                  placeholderTextColor="#94a3b8"
                  value={customPrompt}
                  onChangeText={setCustomPrompt}
                  onSubmitEditing={() => void startStream('custom', targetScope, customPrompt)}
                />
                <TouchableOpacity
                  style={[
                    styles.customSendBtn,
                    (!customPrompt.trim() || isStreaming) && styles.customSendBtnDisabled,
                  ]}
                  onPress={() => void startStream('custom', targetScope, customPrompt)}
                  disabled={!customPrompt.trim() || isStreaming}
                >
                  {isStreaming ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Ionicons name="send" size={16} color="#ffffff" />
                  )}
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.statusBar}>
              <View style={styles.statusLeft}>
                {isStreaming ? (
                  resultText ? (
                    <Text style={styles.statusStreamingText}>正在实时推流生成中...</Text>
                  ) : null
                ) : resultText ? (
                  <>
                    <Ionicons
                      name="checkmark-circle"
                      size={15}
                      color="#10b981"
                      style={styles.inlineIconRight4}
                    />
                    <Text style={styles.statusDoneText}>生成完成</Text>
                  </>
                ) : (
                  <Text style={styles.statusIdleText}>已选：{activeActionLabel}</Text>
                )}
              </View>

              {isStreaming ? (
                <TouchableOpacity
                  style={styles.stopBtn}
                  onPress={handleStopStream}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="stop-circle-outline"
                    size={16}
                    color="#ef4444"
                    style={styles.inlineIconRight3}
                  />
                  <Text style={styles.stopBtnText}>停止</Text>
                </TouchableOpacity>
              ) : currentAction !== 'custom' ? (
                <TouchableOpacity
                  style={styles.generateBtn}
                  onPress={() => void startStream(currentAction, targetScope, '')}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="sparkles"
                    size={13}
                    color="#ffffff"
                    style={styles.inlineIconRight4}
                  />
                  <Text style={styles.generateBtnText}>生成</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <ScrollView
              ref={resultScrollRef}
              style={styles.resultScroll}
              contentContainerStyle={styles.resultScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {resultText ? (
                <Markdown style={RESULT_MARKDOWN_STYLES}>{resultText}</Markdown>
              ) : isStreaming ? (
                <View style={styles.emptyCenter}>
                  <ActivityIndicator size="large" color="#0958d9" />
                  <Text style={styles.emptyThinkingText}>正在实时推流生成中...</Text>
                </View>
              ) : (
                <View style={styles.emptyCenter}>
                  <Ionicons name="sparkles-outline" size={36} color="#cbd5e1" />
                  <Text style={styles.emptyPlaceholderText}>
                    {currentAction === 'custom'
                      ? '在上方输入指令后点击发送开始'
                      : `已选「${activeActionLabel}」，点击上方「生成」按钮开始`}
                  </Text>
                </View>
              )}
            </ScrollView>

            {Boolean(resultText) ? (
              <View style={styles.footerRow}>
                <TouchableOpacity
                  style={styles.footerActionBtn}
                  onPress={() => void handleCopy()}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={copied ? 'checkmark' : 'copy-outline'}
                    size={16}
                    color="#475569"
                    style={styles.inlineIconRight4}
                  />
                  <Text style={styles.footerActionText}>{copied ? '已复制' : '复制'}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.footerActionBtn}
                  onPress={() => void startStream(currentAction, targetScope, customPrompt)}
                  activeOpacity={0.7}
                  disabled={isStreaming}
                >
                  <Ionicons
                    name="refresh-outline"
                    size={16}
                    color="#475569"
                    style={styles.inlineIconRight4}
                  />
                  <Text style={styles.footerActionText}>重试</Text>
                </TouchableOpacity>

                {isEditable && onInsertContent ? (
                  <TouchableOpacity
                    style={[styles.footerActionBtn, styles.insertBtn]}
                    onPress={handleInsert}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name="arrow-down-outline"
                      size={16}
                      color="#0958d9"
                      style={styles.inlineIconRight4}
                    />
                    <Text style={[styles.footerActionText, styles.insertBtnText]}>插入正文</Text>
                  </TouchableOpacity>
                ) : null}

                {isEditable && onReplaceSelection ? (
                  <TouchableOpacity
                    style={[styles.footerActionBtn, styles.replaceBtn]}
                    onPress={handleReplace}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name="swap-horizontal-outline"
                      size={16}
                      color="#ffffff"
                      style={styles.inlineIconRight4}
                    />
                    <Text style={[styles.footerActionText, styles.replaceBtnText]}>
                      {targetScope === 'selection' ? '替换选区' : '替换全文'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

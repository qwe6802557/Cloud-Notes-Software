import React, { RefObject } from 'react';
import {
  ActivityIndicator,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { QuickMemoStorageType } from '../../../api/quickNotesApi';
import { Daylight } from '../../../constants/theme';
import { useTheme } from '../../../hooks/use-theme';
import { formatBytes } from '../../../utils/quickNoteHelper';
import { PendingLongText } from '../hooks/useQuickMemoComposer';
import { stashStyles as styles } from '../stash.styles';

interface StashComposerDockProps {
  accentColor: string;
  composerInputRef: RefObject<TextInput | null>;
  composerText: string;
  pendingLongText: PendingLongText | null;
  sendStorageType: QuickMemoStorageType;
  isSending: boolean;
  isBatchUploading: boolean;
  batchCurrentIndex: number;
  batchTotalCount: number;
  currentUploadingName: string;
  showAttachSheet: boolean;
  onToggleStorageType: () => void;
  onComposerTextChange: (text: string) => void;
  onClearPendingLongText: () => void;
  onSend: () => void;
  onPasteClipboard: () => void;
  onPickFromLibrary: () => void;
  onPickFromDocuments: () => void;
  onPickFolder: () => void;
  onOpenAttachSheet: () => void;
  onCloseAttachSheet: () => void;
}

export default function StashComposerDock({
  accentColor,
  composerInputRef,
  composerText,
  pendingLongText,
  sendStorageType,
  isSending,
  isBatchUploading,
  batchCurrentIndex,
  batchTotalCount,
  currentUploadingName,
  showAttachSheet,
  onToggleStorageType,
  onComposerTextChange,
  onClearPendingLongText,
  onSend,
  onPasteClipboard,
  onPickFromLibrary,
  onPickFromDocuments,
  onPickFolder,
  onOpenAttachSheet,
  onCloseAttachSheet,
}: StashComposerDockProps) {
  const theme = useTheme();
  const hasSendableInput = composerText.trim().length > 0 || Boolean(pendingLongText);

  return (
    <>
      <View
        style={[
          styles.composerContainer,
          { backgroundColor: theme.card, borderTopColor: theme.border },
        ]}
      >
        <View style={styles.composerTopRow}>
          <TouchableOpacity
            style={[
              styles.ttlPill,
              {
                backgroundColor:
                  sendStorageType === 'temp' ? Daylight.amberTint : Daylight.emeraldTint,
                borderColor:
                  sendStorageType === 'temp' ? Daylight.amberBorder : Daylight.emeraldBorder,
              },
            ]}
            onPress={onToggleStorageType}
            hitSlop={6}
            activeOpacity={0.75}
          >
            <Ionicons
              name={sendStorageType === 'temp' ? 'time-outline' : 'shield-checkmark-outline'}
              size={12}
              color={sendStorageType === 'temp' ? Daylight.amberInk : Daylight.emeraldInk}
            />
            <Text
              style={[
                styles.ttlText,
                { color: sendStorageType === 'temp' ? Daylight.amberInk : Daylight.emeraldInk },
              ]}
            >
              {sendStorageType === 'temp' ? '20分钟临时' : '永久保存'}
            </Text>
          </TouchableOpacity>

          <View style={styles.composerMediaActions}>
            {!hasSendableInput && (
              <TouchableOpacity
                style={styles.mediaIconBtn}
                onPress={onPasteClipboard}
                hitSlop={6}
                activeOpacity={0.7}
                accessibilityLabel="粘贴剪贴板"
              >
                <Ionicons name="clipboard-outline" size={17} color={theme.textSecondary} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.mediaIconBtn}
              onPress={onPickFromLibrary}
              disabled={isBatchUploading}
              hitSlop={6}
              activeOpacity={0.7}
              accessibilityLabel="上传图片"
            >
              <Ionicons name="image-outline" size={18} color={theme.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.mediaIconBtn}
              onPress={onOpenAttachSheet}
              disabled={isBatchUploading}
              hitSlop={6}
              activeOpacity={0.7}
              accessibilityLabel="上传附件"
            >
              <Ionicons name="attach-outline" size={19} color={theme.textSecondary} />
            </TouchableOpacity>
          </View>
        </View>

        {pendingLongText && (
          <View style={styles.pendingTxtCapsule}>
            <Ionicons name="document-text-outline" size={18} color={accentColor} />
            <View style={styles.pendingTxtMeta}>
              <Text style={[styles.pendingTxtName, { color: theme.text }]} numberOfLines={1}>
                {pendingLongText.filename}
              </Text>
              <Text style={[styles.pendingTxtSub, { color: theme.textSecondary }]}>
                {formatBytes(pendingLongText.bytes)} · 超过 200KB 已自动转为 .txt 文件
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClearPendingLongText}
              hitSlop={8}
              style={styles.pendingTxtClose}
            >
              <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.composerInputRow}>
          <TextInput
            ref={composerInputRef}
            style={[
              styles.composerInput,
              {
                color: theme.text,
                backgroundColor: theme.backgroundElement,
                borderColor: theme.border,
              },
            ]}
            value={composerText}
            onChangeText={onComposerTextChange}
            placeholder={
              pendingLongText
                ? '补充简短附言后发送 .txt 文件...'
                : '输入灵感、链接或上传文件...'
            }
            placeholderTextColor={Daylight.inkMuted}
            multiline
          />

          <TouchableOpacity
            style={[styles.sendBtn, (!hasSendableInput || isSending) && styles.disabledBtn]}
            onPress={onSend}
            disabled={!hasSendableInput || isSending}
            activeOpacity={0.85}
            accessibilityLabel="发送"
          >
            {isSending ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Ionicons name="paper-plane-outline" size={18} color="#ffffff" />
            )}
          </TouchableOpacity>
        </View>
      </View>

      <Modal
        visible={showAttachSheet}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={onCloseAttachSheet}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={onCloseAttachSheet}
        >
          <View
            style={[styles.attachSheet, { backgroundColor: theme.card, borderColor: theme.border }]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
            <Text style={[styles.sheetTitle, { color: theme.textSecondary }]}>
              选择附件发送（单文件上限 100MB）
            </Text>

            <TouchableOpacity
              style={[styles.sheetOption, { borderBottomColor: theme.border }]}
              onPress={onPickFromLibrary}
            >
              <View style={[styles.sheetIconBox, { backgroundColor: Daylight.brandTint }]}>
                <Ionicons name="images-outline" size={21} color={accentColor} />
              </View>
              <View style={styles.sheetOptionCol}>
                <Text style={[styles.sheetOptionPrimary, { color: theme.text }]}>
                  从手机相册选取
                </Text>
                <Text style={[styles.sheetOptionSub, { color: theme.textSecondary }]}>
                  发送图片或视频
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sheetOption, { borderBottomColor: theme.border }]}
              onPress={onPickFromDocuments}
            >
              <View style={[styles.sheetIconBox, { backgroundColor: Daylight.emeraldTint }]}>
                <Ionicons name="document-text-outline" size={21} color={Daylight.emerald} />
              </View>
              <View style={styles.sheetOptionCol}>
                <Text style={[styles.sheetOptionPrimary, { color: theme.text }]}>选取系统文件</Text>
                <Text style={[styles.sheetOptionSub, { color: theme.textSecondary }]}>
                  支持 PDF、文档、代码或压缩包
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sheetOption, { borderBottomWidth: 0 }]}
              onPress={onPickFolder}
            >
              <View style={[styles.sheetIconBox, { backgroundColor: Daylight.amberTint }]}>
                <Ionicons name="folder-open-outline" size={21} color={Daylight.amber} />
              </View>
              <View style={styles.sheetOptionCol}>
                <Text style={[styles.sheetOptionPrimary, { color: theme.text }]}>
                  上传完整文件夹
                </Text>
                <Text style={[styles.sheetOptionSub, { color: theme.textSecondary }]}>
                  保留目录层级，支持一键打包 ZIP
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sheetCancelBtn, { backgroundColor: theme.backgroundElement }]}
              onPress={onCloseAttachSheet}
            >
              <Text style={[styles.sheetCancelText, { color: theme.textSecondary }]}>取消</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={isBatchUploading} transparent animationType="fade" statusBarTranslucent>
        <View style={styles.progressOverlay}>
          <View
            style={[styles.progressCard, { backgroundColor: theme.card, borderColor: theme.border }]}
          >
            <ActivityIndicator size="large" color={accentColor} />
            <Text style={[styles.progressTitle, { color: theme.text }]}>
              正在上传 ({batchCurrentIndex} / {batchTotalCount})
            </Text>
            <Text style={[styles.progressSub, { color: accentColor }]} numberOfLines={1}>
              {currentUploadingName}
            </Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import * as Clipboard from 'expo-clipboard';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  computeRemainingSeconds,
  formatBytes,
  formatCountdown,
  isSafeHttpUrl,
} from '../utils/quickNoteHelper';
import {
  getFileCategory,
  MOBILE_TEXT_CHUNK_CHARS,
  normalizePreviewMeta,
  PreviewableFile,
} from './filePreview/filePreviewMeta';
import { filePreviewStyles as styles } from './filePreview/filePreview.styles';
import ZoomableImage from './filePreview/ZoomableImage';
import TextPreviewStage from './filePreview/TextPreviewStage';

export type { PreviewableFile };

export interface FilePreviewModalProps {
  visible: boolean;
  file: PreviewableFile | null;
  serverOffsetMs?: number;
  onClose: () => void;
  onPromote?: (file: PreviewableFile) => void;
  onConvertToNote?: (file: PreviewableFile) => void;
}

export default function FilePreviewModal({
  visible,
  file,
  serverOffsetMs = 0,
  onClose,
  onPromote,
  onConvertToNote,
}: FilePreviewModalProps) {
  const insets = useSafeAreaInsets();
  const [textState, setTextState] = useState<{
    url: string;
    content: string;
    error: boolean;
  }>({ url: '', content: '', error: false });
  const [wordWrap, setWordWrap] = useState(true);

  const meta = file ? normalizePreviewMeta(file) : null;
  const category = meta
    ? meta.isInlineMemo
      ? 'text'
      : getFileCategory(meta.originalName, meta.mimetype)
    : 'unsupported';
  const isTemp = meta?.storageType === 'temp';
  const targetUrl = meta?.url || '';
  const previewScopeKey = `${targetUrl || 'inline'}::${meta?.originalName || ''}::${visible ? '1' : '0'}`;
  const [chunkLimitState, setChunkLimitState] = useState<{ scopeKey: string; limit: number }>({
    scopeKey: '',
    limit: MOBILE_TEXT_CHUNK_CHARS,
  });
  const visibleCharLimit =
    chunkLimitState.scopeKey === previewScopeKey
      ? chunkLimitState.limit
      : MOBILE_TEXT_CHUNK_CHARS;
  const shouldLoadText = Boolean(
    visible && targetUrl && !meta?.isInlineMemo && category === 'text'
  );
  const textLoading = shouldLoadText && textState.url !== targetUrl;
  const textError = shouldLoadText && textState.url === targetUrl && textState.error;
  const fullTextContent = meta?.isInlineMemo
    ? meta.inlineContent
    : shouldLoadText && textState.url === targetUrl
    ? textState.content
    : '';
  const hasMoreTextChars = fullTextContent.length > visibleCharLimit;
  const displayedTextContent = hasMoreTextChars
    ? fullTextContent.slice(0, visibleCharLimit)
    : fullTextContent;

  useEffect(() => {
    if (!shouldLoadText) return;

    const controller = new AbortController();
    fetch(targetUrl, { signal: controller.signal })
      .then(res => {
        if (!res.ok) throw new Error('网络异常');
        return res.text();
      })
      .then(text => {
        if (controller.signal.aborted) return;
        setTextState({ url: targetUrl, content: text, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTextState({ url: targetUrl, content: '', error: true });
        }
      });

    return () => {
      controller.abort();
    };
  }, [shouldLoadText, targetUrl]);

  const handleCopyUrl = async () => {
    if (!meta?.url) return;
    try {
      await Clipboard.setStringAsync(meta.url);
      Alert.alert('复制成功', '文件直链已复制到剪贴板');
    } catch {
      Alert.alert('文件链接', meta.url);
    }
  };

  const handleCopyText = async () => {
    if (!fullTextContent) return;
    try {
      await Clipboard.setStringAsync(fullTextContent);
      Alert.alert('提示', '已复制完整文本');
    } catch {
      Alert.alert('提示', '复制失败');
    }
  };

  const handleOpenExternally = () => {
    if (!meta?.url || !isSafeHttpUrl(meta.url)) {
      Alert.alert('提示', '无效的文件下载链接');
      return;
    }
    Linking.openURL(meta.url).catch(() => {
      Alert.alert('打开失败', '无法打开此文件链接');
    });
  };

  if (!file || !meta) return null;

  const remaining = isTemp
    ? computeRemainingSeconds(meta.expireAt, serverOffsetMs) ?? meta.remainingSeconds
    : null;
  const tempBadgeLabel =
    remaining !== null ? `临时 · 剩余 ${formatCountdown(remaining)}` : '临时保存';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.modalRoot}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="close" size={22} color="#f8fafc" />
          </TouchableOpacity>

          <View style={styles.titleCol}>
            <Text style={styles.titleText} numberOfLines={1} ellipsizeMode="middle">
              {meta.originalName}
            </Text>
            <View style={styles.metaRow}>
              <Text style={styles.metaText}>{formatBytes(meta.size)}</Text>
              <View style={[styles.statusPill, isTemp ? styles.tempPill : styles.permPill]}>
                <Text style={[styles.statusText, isTemp ? styles.tempText : styles.permText]}>
                  {isTemp ? tempBadgeLabel : '永久'}
                </Text>
              </View>
            </View>
          </View>

          {!meta.isInlineMemo ? (
            <View style={styles.headerRightCluster}>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={() => void handleCopyUrl()}
                activeOpacity={0.7}
              >
                <Ionicons name="copy-outline" size={19} color="#f8fafc" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={handleOpenExternally}
                activeOpacity={0.7}
              >
                <Ionicons name="cloud-download-outline" size={20} color="#f8fafc" />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        <View style={styles.viewport}>
          {category === 'image' ? <ZoomableImage uri={meta.url} /> : null}

          {category === 'text' ? (
            <TextPreviewStage
              meta={meta}
              textLoading={textLoading}
              textError={textError}
              wordWrap={wordWrap}
              fullTextContent={fullTextContent}
              displayedTextContent={displayedTextContent}
              hasMoreTextChars={hasMoreTextChars}
              onToggleWordWrap={() => setWordWrap(prev => !prev)}
              onCopyText={() => void handleCopyText()}
              onLoadMoreChunk={() =>
                setChunkLimitState({
                  scopeKey: previewScopeKey,
                  limit: visibleCharLimit + MOBILE_TEXT_CHUNK_CHARS,
                })
              }
              onExpandAllText={() =>
                setChunkLimitState({
                  scopeKey: previewScopeKey,
                  limit: fullTextContent.length,
                })
              }
            />
          ) : null}

          {['video', 'audio', 'pdf', 'unsupported'].includes(category) ? (
            <View style={styles.cardStage}>
              <View style={styles.infoCard}>
                <View style={styles.infoCardIcon}>
                  <Ionicons
                    name={
                      category === 'video'
                        ? 'videocam-outline'
                        : category === 'audio'
                        ? 'musical-notes-outline'
                        : category === 'pdf'
                        ? 'document-text-outline'
                        : 'document-outline'
                    }
                    size={44}
                    color="#38bdf8"
                  />
                </View>
                <Text style={styles.infoCardTitle} numberOfLines={2}>
                  {meta.originalName}
                </Text>
                <Text style={styles.infoCardSub}>
                  {category === 'video'
                    ? '视频文件 · 可调用系统播放器打开'
                    : category === 'audio'
                    ? '音频文件 · 可调用系统播放器打开'
                    : category === 'pdf'
                    ? 'PDF 文档 · 可调用系统查看器打开'
                    : '二进制文件 · 支持直接下载到本地'}
                </Text>

                <View style={styles.infoCardTable}>
                  <View style={styles.tableRow}>
                    <Text style={styles.tableKey}>文件体积</Text>
                    <Text style={styles.tableVal}>{formatBytes(meta.size)}</Text>
                  </View>
                  <View style={styles.tableRow}>
                    <Text style={styles.tableKey}>保留状态</Text>
                    <Text style={styles.tableVal}>{isTemp ? tempBadgeLabel : '永久保留'}</Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.cardPrimaryBtn}
                  onPress={handleOpenExternally}
                  activeOpacity={0.8}
                >
                  <Ionicons name="open-outline" size={18} color="#ffffff" />
                  <Text style={styles.cardPrimaryBtnText}>在系统应用中打开 / 下载</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>

        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          {meta.isInlineMemo ? (
            <TouchableOpacity
              style={styles.bottomActionBtn}
              onPress={() => void handleCopyText()}
              activeOpacity={0.75}
            >
              <Ionicons name="copy-outline" size={16} color="#f8fafc" />
              <Text style={styles.bottomActionText}>复制全文</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                style={styles.bottomActionBtn}
                onPress={() => void handleCopyUrl()}
                activeOpacity={0.75}
              >
                <Ionicons name="copy-outline" size={16} color="#f8fafc" />
                <Text style={styles.bottomActionText}>复制直链</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.bottomActionBtn}
                onPress={handleOpenExternally}
                activeOpacity={0.75}
              >
                <Ionicons name="download-outline" size={16} color="#f8fafc" />
                <Text style={styles.bottomActionText}>下载</Text>
              </TouchableOpacity>
            </>
          )}

          {isTemp && onPromote ? (
            <TouchableOpacity
              style={[styles.bottomActionBtn, styles.promoteBtn]}
              onPress={() => onPromote(file)}
              activeOpacity={0.75}
            >
              <Ionicons name="bookmark-outline" size={16} color="#d97706" />
              <Text style={[styles.bottomActionText, styles.promoteActionText]}>转永久</Text>
            </TouchableOpacity>
          ) : null}

          {onConvertToNote ? (
            <TouchableOpacity
              style={[styles.bottomActionBtn, styles.convertBtn]}
              onPress={() => onConvertToNote(file)}
              activeOpacity={0.75}
            >
              <Ionicons name="document-text-outline" size={16} color="#38bdf8" />
              <Text style={[styles.bottomActionText, styles.convertActionText]}>
                {meta.convertedNoteId ? '再存笔记' : '转存笔记'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

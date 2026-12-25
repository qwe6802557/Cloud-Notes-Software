import React from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NormalizedPreviewMeta } from './filePreviewMeta';
import { filePreviewStyles as styles } from './filePreview.styles';

export interface TextPreviewStageProps {
  meta: NormalizedPreviewMeta;
  textLoading: boolean;
  textError: boolean;
  wordWrap: boolean;
  fullTextContent: string;
  displayedTextContent: string;
  hasMoreTextChars: boolean;
  onToggleWordWrap: () => void;
  onCopyText: () => void;
  onLoadMoreChunk: () => void;
  onExpandAllText: () => void;
}

/**
 * 文本与源码附件的分块预览舞台
 */
export default function TextPreviewStage({
  meta,
  textLoading,
  textError,
  wordWrap,
  fullTextContent,
  displayedTextContent,
  hasMoreTextChars,
  onToggleWordWrap,
  onCopyText,
  onLoadMoreChunk,
  onExpandAllText,
}: TextPreviewStageProps) {
  return (
    <View style={styles.textStage}>
      <View style={styles.textSubHeader}>
        <View style={styles.textHeaderMeta}>
          <Text style={styles.codeExtTag}>
            {meta.isInlineMemo
              ? '文本随心记'
              : meta.originalName.split('.').pop()?.toUpperCase() || 'TXT'}
          </Text>
          {!textLoading && !textError ? (
            <Text style={styles.charCountTag}>
              {fullTextContent.length.toLocaleString()} 字
            </Text>
          ) : null}
        </View>
        <View style={styles.textHeaderActions}>
          <TouchableOpacity style={styles.wrapToggleBtn} onPress={onToggleWordWrap}>
            <Text style={styles.wrapToggleText}>{wordWrap ? '不换行' : '换行'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.copyTextBtn}
            onPress={onCopyText}
            disabled={!fullTextContent}
          >
            <Ionicons name="copy-outline" size={14} color="#38bdf8" />
            <Text style={styles.copyTextBtnText}>复制全文</Text>
          </TouchableOpacity>
        </View>
      </View>

      {textLoading ? (
        <View style={styles.centerOverlay}>
          <ActivityIndicator size="large" color="#38bdf8" />
          <Text style={styles.loadingText}>正在载入文本...</Text>
        </View>
      ) : textError ? (
        <View style={styles.centerOverlay}>
          <Text style={styles.errorText}>文本拉取失败，请检查网络</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.textScrollView}
          contentContainerStyle={styles.textContentContainer}
        >
          {wordWrap ? (
            <Text style={styles.codeText} selectable>
              {displayedTextContent}
            </Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <Text style={styles.codeText} selectable>
                {displayedTextContent}
              </Text>
            </ScrollView>
          )}

          {hasMoreTextChars ? (
            <View style={styles.chunkFooterCard}>
              <Text style={styles.chunkProgressText}>
                已显示 {displayedTextContent.length.toLocaleString()} /{' '}
                {fullTextContent.length.toLocaleString()} 字
              </Text>
              <View style={styles.chunkActionRow}>
                <TouchableOpacity
                  style={styles.chunkLoadBtn}
                  onPress={onLoadMoreChunk}
                  activeOpacity={0.8}
                >
                  <Text style={styles.chunkLoadBtnText}>继续加载 8 万字</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.chunkAllBtn}
                  onPress={onExpandAllText}
                  activeOpacity={0.8}
                >
                  <Text style={styles.chunkAllBtnText}>展开全部</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

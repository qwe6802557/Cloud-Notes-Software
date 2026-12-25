import React from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Markdown from 'react-native-markdown-display';
import { NoteHistoryItem } from '../../api/types';
import DiffViewer from '../DiffViewer';
import { versionHistoryStyles as styles } from './versionHistory.styles';

export type HistoryViewMode = 'diff' | 'preview' | 'raw';
export type HistoryBaselineMode = 'current' | 'previous';
export type HistoryDiffLayout = 'unified' | 'split';

export interface HistoryDetailViewProps {
  selectedHistory: NoteHistoryItem | null;
  viewMode: HistoryViewMode;
  baselineMode: HistoryBaselineMode;
  diffLayout: HistoryDiffLayout;
  baselineText: string;
  baselineTitle: string;
  isLoadingDetail: boolean;
  isRollingBack: boolean;
  onChangeViewMode: (mode: HistoryViewMode) => void;
  onChangeBaselineMode: (mode: HistoryBaselineMode) => void;
  onToggleDiffLayout: () => void;
  onCopyContent: () => void;
  onRollback: () => void;
}

/**
 * 历史快照详情对比、Markdown 渲染预览与安全回滚操作区
 */
export default function HistoryDetailView({
  selectedHistory,
  viewMode,
  baselineMode,
  diffLayout,
  baselineText,
  baselineTitle,
  isLoadingDetail,
  isRollingBack,
  onChangeViewMode,
  onChangeBaselineMode,
  onToggleDiffLayout,
  onCopyContent,
  onRollback,
}: HistoryDetailViewProps) {
  return (
    <View style={styles.detailContainer}>
      <View style={styles.modeTabBar}>
        <View style={styles.modeSegmented}>
          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'diff' && styles.segmentBtnActive]}
            onPress={() => onChangeViewMode('diff')}
          >
            <Ionicons
              name="git-compare-outline"
              size={14}
              color={viewMode === 'diff' ? '#1890ff' : '#64748b'}
            />
            <Text
              style={[
                styles.segmentBtnText,
                viewMode === 'diff' && styles.segmentBtnTextActive,
              ]}
            >
              差异对比
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'preview' && styles.segmentBtnActive]}
            onPress={() => onChangeViewMode('preview')}
          >
            <Ionicons
              name="eye-outline"
              size={14}
              color={viewMode === 'preview' ? '#1890ff' : '#64748b'}
            />
            <Text
              style={[
                styles.segmentBtnText,
                viewMode === 'preview' && styles.segmentBtnTextActive,
              ]}
            >
              渲染预览
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'raw' && styles.segmentBtnActive]}
            onPress={() => onChangeViewMode('raw')}
          >
            <Ionicons
              name="code-outline"
              size={14}
              color={viewMode === 'raw' ? '#1890ff' : '#64748b'}
            />
            <Text
              style={[
                styles.segmentBtnText,
                viewMode === 'raw' && styles.segmentBtnTextActive,
              ]}
            >
              纯文本
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {viewMode === 'diff' ? (
        <View style={styles.diffSubToolbar}>
          <View style={styles.baselineSwitchGroup}>
            <Text style={styles.toolbarLabel}>基准：</Text>
            <TouchableOpacity
              style={[
                styles.baselineBtn,
                baselineMode === 'current' && styles.baselineBtnActive,
              ]}
              onPress={() => onChangeBaselineMode('current')}
            >
              <Text
                style={[
                  styles.baselineBtnText,
                  baselineMode === 'current' && styles.baselineBtnTextActive,
                ]}
              >
                当前工作区
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.baselineBtn,
                baselineMode === 'previous' && styles.baselineBtnActive,
              ]}
              onPress={() => onChangeBaselineMode('previous')}
            >
              <Text
                style={[
                  styles.baselineBtnText,
                  baselineMode === 'previous' && styles.baselineBtnTextActive,
                ]}
              >
                上一快照
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.layoutToggleBtn}
            onPress={onToggleDiffLayout}
            activeOpacity={0.7}
          >
            <Ionicons
              name={diffLayout === 'unified' ? 'list-outline' : 'grid-outline'}
              size={13}
              color="#475569"
            />
            <Text style={styles.layoutToggleText}>
              {diffLayout === 'unified' ? '单列' : '并排'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {isLoadingDetail ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#1890ff" />
          <Text style={styles.loadingText}>正在载入快照内容...</Text>
        </View>
      ) : viewMode === 'diff' ? (
        <DiffViewer
          oldValue={baselineText}
          newValue={selectedHistory?.content || ''}
          oldTitle={baselineTitle}
          newTitle="历史快照"
          layout={diffLayout}
        />
      ) : viewMode === 'preview' ? (
        <ScrollView style={styles.previewScroll} contentContainerStyle={styles.previewContent}>
          <Text style={styles.previewTitle}>{selectedHistory?.title || '无标题快照'}</Text>
          <Markdown>{selectedHistory?.content || '*快照内容为空*'}</Markdown>
        </ScrollView>
      ) : (
        <ScrollView style={styles.rawScroll} contentContainerStyle={styles.rawContent}>
          <Text selectable style={styles.rawText}>
            {selectedHistory?.content || ''}
          </Text>
        </ScrollView>
      )}

      <View style={styles.footerActionBar}>
        <TouchableOpacity style={styles.copyBtn} onPress={onCopyContent} activeOpacity={0.7}>
          <Ionicons name="copy-outline" size={17} color="#0f172a" />
          <Text style={styles.copyBtnText}>复制内容</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.rollbackBtn, isRollingBack && styles.rollbackBtnDisabled]}
          onPress={onRollback}
          disabled={isRollingBack}
          activeOpacity={0.8}
        >
          {isRollingBack ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <>
              <Ionicons name="refresh-outline" size={17} color="#ffffff" />
              <Text style={styles.rollbackBtnText}>恢复此版本</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

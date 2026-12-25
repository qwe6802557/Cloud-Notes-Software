import React from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import { isItemWeaved } from '../../utils/weavingUtils';
import {
  BacklinkEntry,
  BacklinksState,
} from '../../features/noteDetail/noteMarkdownHelper';
import { companionStyles as styles } from './companion.styles';

export interface CompanionBacklinksTabProps {
  noteTitle: string;
  noteContent: string;
  backlinksData: BacklinksState;
  unweavedBacklinks: BacklinkEntry[];
  isWeaving: boolean;
  onClose: () => void;
  onOpenNote: (targetNoteId: string, title?: string) => void;
  onWeaveBacklink: (item: BacklinkEntry) => Promise<void> | void;
  onWeaveAllBacklinks: (items: BacklinkEntry[]) => Promise<void> | void;
  onSwitchToRadar: () => void;
}

function resolveNotebookName(item: BacklinkEntry): string | undefined {
  if (item.notebook?.name) return item.notebook.name;
  if (typeof item.notebookId === 'object' && item.notebookId !== null) {
    return item.notebookId.name;
  }
  return undefined;
}

export default function CompanionBacklinksTab({
  noteTitle,
  noteContent,
  backlinksData,
  unweavedBacklinks,
  isWeaving,
  onClose,
  onOpenNote,
  onWeaveBacklink,
  onWeaveAllBacklinks,
  onSwitchToRadar,
}: CompanionBacklinksTabProps) {
  return (
    <ScrollView
      style={styles.scrollArea}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator
    >
      <View style={styles.sectionHeaderRow}>
        <View style={styles.sectionTitleWrap}>
          <Text style={styles.sectionTitle}>反向双链引用</Text>
          <Text style={styles.sectionSubTitle}>
            {backlinksData.backlinks.length} 篇显式引用
          </Text>
        </View>

        {backlinksData.backlinks.length > 0 ? (
          <TouchableOpacity
            style={[
              styles.weaveAllBtn,
              unweavedBacklinks.length === 0 && styles.weaveAllBtnDisabled,
            ]}
            disabled={unweavedBacklinks.length === 0 || isWeaving}
            onPress={() => onWeaveAllBacklinks(unweavedBacklinks)}
            activeOpacity={0.8}
          >
            {isWeaving ? (
              <ActivityIndicator size="small" color={Daylight.brandCta} />
            ) : unweavedBacklinks.length > 0 ? (
              <>
                <Ionicons
                  name="link"
                  size={12}
                  color={Daylight.surface}
                  style={styles.inlineIconRight4}
                />
                <Text style={styles.weaveAllBtnText}>
                  全部回织 ({unweavedBacklinks.length})
                </Text>
              </>
            ) : (
              <>
                <Ionicons
                  name="checkmark"
                  size={12}
                  color={Daylight.inkMuted}
                  style={styles.inlineIconRight3}
                />
                <Text style={styles.weaveAllBtnDisabledText}>已全部回织</Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}
      </View>

      {backlinksData.backlinks.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="git-network-outline" size={32} color={Daylight.borderStrong} />
          <Text style={styles.emptyTitle}>暂无显式反向链接</Text>
          <Text style={styles.emptyDesc}>
            在其他笔记中输入 [[{noteTitle || '当前笔记'}]] 即可建立双向引用，或前往局部图谱查看 AI 语义关联
          </Text>
        </View>
      ) : (
        backlinksData.backlinks.map(item => {
          const isWeaved = isItemWeaved(noteContent, item.title);
          const nbName = resolveNotebookName(item);
          const snippet = (item.snippet || item.contextSnippet || '').replace(/==([^=]+)==/g, '$1');

          return (
            <View
              key={item._id}
              style={[styles.backlinkCard, isWeaved && styles.backlinkCardWeaved]}
            >
              <TouchableOpacity
                style={styles.cardHeader}
                onPress={() => {
                  onClose();
                  onOpenNote(item._id, item.title);
                }}
                activeOpacity={0.75}
              >
                <View style={styles.cardTitleWrap}>
                  <Ionicons
                    name="document-text-outline"
                    size={15}
                    color={Daylight.brandCta}
                    style={styles.inlineIconRight6}
                  />
                  <Text style={styles.cardNoteTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                </View>
                {nbName ? (
                  <View style={styles.notebookTag}>
                    <Text style={styles.notebookTagText} numberOfLines={1}>
                      {nbName}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>

              {snippet ? (
                <Text style={styles.cardSnippet} numberOfLines={2}>
                  “{snippet}”
                </Text>
              ) : null}

              <View style={styles.cardFooter}>
                <TouchableOpacity
                  style={styles.previewLinkBtn}
                  onPress={() => {
                    onClose();
                    onOpenNote(item._id, item.title);
                  }}
                >
                  <Ionicons
                    name="open-outline"
                    size={13}
                    color={Daylight.inkSecondary}
                    style={styles.inlineIconRight3}
                  />
                  <Text style={styles.previewLinkText}>打开原笔记</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.weaveSingleBtn, isWeaved && styles.weaveSingleBtnDisabled]}
                  disabled={isWeaved || isWeaving}
                  onPress={() => onWeaveBacklink(item)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={isWeaved ? 'checkmark-circle-outline' : 'link-outline'}
                    size={13}
                    color={isWeaved ? Daylight.inkMuted : Daylight.brandCta}
                    style={styles.inlineIconRight3}
                  />
                  <Text
                    style={
                      isWeaved ? styles.weaveSingleBtnDisabledText : styles.weaveSingleBtnText
                    }
                  >
                    {isWeaved ? '已回织' : '一键回织'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}

      {backlinksData.unresolvedMentions && backlinksData.unresolvedMentions.length > 0 ? (
        <View style={styles.mentionsBlock}>
          <Text style={styles.mentionsTitle}>
            未建链接提及 ({backlinksData.unresolvedMentions.length})
          </Text>
          {backlinksData.unresolvedMentions.map(item => {
            const snippet = (item.snippet || item.contextSnippet || '').replace(/==([^=]+)==/g, '$1');
            return (
              <TouchableOpacity
                key={`mention-${item._id}`}
                style={[styles.backlinkCard, styles.mentionCard]}
                onPress={() => {
                  onClose();
                  onOpenNote(item._id, item.title);
                }}
                activeOpacity={0.75}
              >
                <View style={styles.cardTitleWrap}>
                  <Ionicons
                    name="at-circle-outline"
                    size={15}
                    color={Daylight.amber}
                    style={styles.inlineIconRight6}
                  />
                  <Text style={styles.cardNoteTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                </View>
                {snippet ? (
                  <Text style={[styles.cardSnippet, styles.mentionSnippet]} numberOfLines={2}>
                    “{snippet}”
                  </Text>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <TouchableOpacity
        style={styles.galaxyCtaRow}
        onPress={onSwitchToRadar}
        activeOpacity={0.8}
      >
        <Ionicons name="git-network-outline" size={15} color={Daylight.brandCta} />
        <Text style={styles.galaxyCtaText}>在局部星系图谱中查看全部关联 →</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

import React from 'react';
import { StyleProp, Text, TextStyle, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Note } from '../../../api/types';
import { Daylight } from '../../../constants/theme';
import * as cryptoVault from '../../../utils/cryptoVault';
import { SearchResultItem } from '../../../utils/search/mobileSearchEngine';
import {
  formatEditorialDate,
  parseDisplayTitle,
  parseExcerptTokens,
  resolveNoteExcerpt,
} from '../../../utils/noteSnippet';
import { splitHighlightSegments } from '../highlightHelper';
import { notesListStyles as styles } from '../notesList.styles';

export type NoteListItem = Note | (SearchResultItem & { _id?: string; type?: 'note' | 'folder' });

export interface NoteListCardProps {
  item: NoteListItem;
  notebookName?: string;
  showNotebookInMeta?: boolean;
  showEncryptedPlaceholder?: boolean;
  highlightQuery?: string;
  onPressFolder: (item: NoteListItem) => void;
  onPressNote: (noteId: string) => void;
  onLongPress: (item: NoteListItem) => void;
  onToggleStar: (item: NoteListItem) => void;
}

function HighlightedText({
  text,
  query,
  style,
  numberOfLines,
}: {
  text: string;
  query: string;
  style: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const segments = splitHighlightSegments(text, query);
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <Text key={idx} style={styles.highlightMark}>
            {seg.text}
          </Text>
        ) : (
          <Text key={idx}>{seg.text}</Text>
        )
      )}
    </Text>
  );
}

/**
 * 笔记与文件夹统一列表卡片（复用于首页工作台与文件夹详情页，内置 React.memo 稳定渲染）
 */
const NoteListCard = React.memo(function NoteListCard({
  item,
  notebookName,
  showNotebookInMeta = true,
  showEncryptedPlaceholder = false,
  highlightQuery = '',
  onPressFolder,
  onPressNote,
  onLongPress,
  onToggleStar,
}: NoteListCardProps) {
  const noteRecord = item as Note & { id?: string; snippet?: string; notebookName?: string };
  const entityId = noteRecord._id || noteRecord.id || '';
  const isFolder = noteRecord.type === 'folder';
  const { title: displayTitle, isWarning } = parseDisplayTitle(noteRecord.title);

  if (isFolder) {
    return (
      <TouchableOpacity
        style={styles.folderCard}
        onPress={() => onPressFolder(item)}
        onLongPress={() => onLongPress(item)}
        delayLongPress={400}
        activeOpacity={0.76}
      >
        <View style={styles.folderCardLeft}>
          <View style={styles.folderIconWrap}>
            <Ionicons name="folder-outline" size={16} color={Daylight.brandCta} />
          </View>
          <Text style={styles.folderTitle} numberOfLines={1}>
            {displayTitle || '未命名文件夹'}
          </Text>
        </View>
        <View style={styles.folderCardRight}>
          <View style={styles.folderCountPill}>
            <Text style={styles.folderCountText}>{noteRecord.childCount ?? 0} 项</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color={Daylight.inkMuted} />
        </View>
      </TouchableOpacity>
    );
  }

  const isSearching = Boolean(highlightQuery.trim());
  const excerpt = resolveNoteExcerpt(noteRecord);
  const dateLabel = formatEditorialDate(noteRecord.updatedAt || noteRecord.createdAt);
  const backlinkCount = Number(noteRecord.backlinkCount || 0);
  const outlinkCount = Number(noteRecord.outlinkCount || 0);
  const totalLinks = backlinkCount + outlinkCount;

  const metaSegments: string[] = [];
  if (dateLabel) metaSegments.push(dateLabel);
  if (noteRecord.isEncrypted) {
    metaSegments.push('AES-256');
  } else if (backlinkCount > 0) {
    metaSegments.push(`${backlinkCount} 反向链接`);
  } else if (totalLinks > 0) {
    metaSegments.push(`${totalLinks} 双链`);
  }
  if (showNotebookInMeta && notebookName) {
    metaSegments.push(notebookName);
  }

  const renderExcerpt = () => {
    if (isSearching) {
      return (
        <HighlightedText
          text={excerpt || '无摘要预览'}
          query={highlightQuery}
          style={styles.cardSnippet}
          numberOfLines={2}
        />
      );
    }
    if (noteRecord.isEncrypted && !cryptoVault.hasSessionKey()) {
      return showEncryptedPlaceholder ? (
        <Text style={styles.cardSnippet} numberOfLines={2}>
          私密内容（端到端加密保护）
        </Text>
      ) : null;
    }
    if (!excerpt) return null;

    const tokens = parseExcerptTokens(excerpt);
    return (
      <Text style={styles.cardSnippet} numberOfLines={2}>
        {tokens.map((tok, idx) =>
          tok.type === 'wikilink' ? (
            <Text key={idx} style={styles.inlineWikilink}>
              {tok.value}
            </Text>
          ) : (
            <Text key={idx}>{tok.value}</Text>
          )
        )}
      </Text>
    );
  };

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPressNote(entityId)}
      onLongPress={() => onLongPress(item)}
      delayLongPress={400}
      activeOpacity={0.76}
    >
      {noteRecord.isEncrypted ? (
        <View style={styles.encryptedPill}>
          <Ionicons name="lock-closed-outline" size={11} color={Daylight.amberInk} />
          <Text style={styles.encryptedPillText}>安全箱已加密</Text>
        </View>
      ) : null}

      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderTitleRow}>
          {isWarning ? (
            <Ionicons
              name="warning-outline"
              size={15}
              color={Daylight.amber}
              style={{ marginRight: 5 }}
            />
          ) : null}
          {isSearching ? (
            <HighlightedText
              text={displayTitle || '无标题笔记'}
              query={highlightQuery}
              style={styles.cardTitle}
              numberOfLines={1}
            />
          ) : (
            <Text style={styles.cardTitle} numberOfLines={1}>
              {displayTitle || '无标题笔记'}
            </Text>
          )}
        </View>
        <TouchableOpacity
          onPress={() => onToggleStar(item)}
          style={styles.starButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons
            name={noteRecord.isStarred ? 'star' : 'star-outline'}
            size={16}
            color={noteRecord.isStarred ? Daylight.amber : Daylight.borderStrong}
          />
        </TouchableOpacity>
      </View>

      {renderExcerpt()}

      <Text style={styles.cardMetaMono} numberOfLines={1}>
        {metaSegments.join(' · ')}
      </Text>
    </TouchableOpacity>
  );
});

export default NoteListCard;

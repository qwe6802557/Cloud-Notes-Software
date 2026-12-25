import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../../constants/theme';
import { isItemWeaved } from '../../../utils/weavingUtils';
import { BacklinkEntry, BacklinksState } from '../noteMarkdownHelper';
import { noteDetailStyles as styles } from '../noteDetail.styles';

interface BacklinksSectionProps {
  backlinksData: BacklinksState;
  currentBodyText: string;
  isWeaving: boolean;
  onOpenCompanion: () => void;
  onPressBacklink: (targetNoteId: string, title: string) => void;
  onWeaveBacklink: (item: BacklinkEntry) => void;
}

function getNotebookName(item: BacklinkEntry): string | undefined {
  if (item.notebook?.name) return item.notebook.name;
  if (item.notebookId && typeof item.notebookId === 'object') return item.notebookId.name;
  return undefined;
}

export default function BacklinksSection({
  backlinksData,
  currentBodyText,
  isWeaving,
  onOpenCompanion,
  onPressBacklink,
  onWeaveBacklink,
}: BacklinksSectionProps) {
  if (backlinksData.totalCount <= 0) return null;

  return (
    <View style={styles.backlinksContainer}>
      <View style={styles.backlinksHeader}>
        <View style={styles.backlinksHeaderLeft}>
          <Ionicons name="git-network-outline" size={16} color={Daylight.brandCta} />
          <Text style={styles.backlinksTitle}>反向链接 (Backlinks)</Text>
          <View style={styles.backlinksBadge}>
            <Text style={styles.backlinksBadgeText}>{backlinksData.totalCount}</Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.openCompanionBtn}
          onPress={onOpenCompanion}
          activeOpacity={0.7}
        >
          <Ionicons name="sparkles" size={13} color={Daylight.brandCta} style={{ marginRight: 4 }} />
          <Text style={styles.openCompanionBtnText}>知识伴侣</Text>
        </TouchableOpacity>
      </View>

      {backlinksData.backlinks.map(item => {
        const nbName = getNotebookName(item);
        const nbColor = item.notebook?.color || Daylight.brandAccent;
        const snippet = item.snippet || item.contextSnippet;
        const isWeaved = isItemWeaved(currentBodyText, item.title);

        return (
          <View key={item._id} style={styles.backlinkCard}>
            <TouchableOpacity
              onPress={() => onPressBacklink(item._id, item.title)}
              activeOpacity={0.7}
            >
              <View style={styles.backlinkTopRow}>
                <Ionicons name="document-text-outline" size={14} color={Daylight.brandAccent} />
                <Text style={styles.backlinkNoteTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                {nbName && (
                  <View
                    style={[
                      styles.backlinkNotebookTag,
                      { borderColor: `${nbColor}30`, borderWidth: 1 },
                    ]}
                  >
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: nbColor,
                        marginRight: 4,
                      }}
                    />
                    <Text style={styles.backlinkNotebookText}>{nbName}</Text>
                  </View>
                )}
              </View>
              {snippet && (
                <Text style={styles.backlinkSnippet} numberOfLines={2}>
                  “{snippet.replace(/==/g, '')}”
                </Text>
              )}
            </TouchableOpacity>

            <View style={styles.backlinkCardActionRow}>
              <TouchableOpacity
                style={[styles.backlinkWeaveBtn, isWeaved && styles.backlinkWeaveBtnDisabled]}
                disabled={isWeaved || isWeaving}
                onPress={() => onWeaveBacklink(item)}
              >
                <Ionicons
                  name={isWeaved ? 'checkmark-circle-outline' : 'link-outline'}
                  size={12}
                  color={isWeaved ? Daylight.inkMuted : Daylight.brandAccent}
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.backlinkWeaveBtnText,
                    isWeaved && styles.backlinkWeaveBtnDisabledText,
                  ]}
                >
                  {isWeaved ? '已回织' : '一键回织'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}

      {backlinksData.unresolvedMentions.map(item => {
        const nbName = getNotebookName(item);
        const snippet = item.snippet || item.contextSnippet;

        return (
          <TouchableOpacity
            key={`unresolved-${item._id}`}
            style={[styles.backlinkCard, styles.unresolvedCard]}
            onPress={() => onPressBacklink(item._id, item.title)}
            activeOpacity={0.7}
          >
            <View style={styles.backlinkTopRow}>
              <Ionicons name="at-circle-outline" size={14} color={Daylight.amber} />
              <Text style={styles.backlinkNoteTitle} numberOfLines={1}>
                {item.title}
              </Text>
              <View style={[styles.backlinkNotebookTag, styles.unresolvedTag]}>
                <Text style={[styles.backlinkNotebookText, styles.unresolvedTagText]}>文本提及</Text>
              </View>
              {nbName && (
                <View style={styles.backlinkNotebookTag}>
                  <Text style={styles.backlinkNotebookText}>{nbName}</Text>
                </View>
              )}
            </View>
            {snippet && (
              <Text style={styles.backlinkSnippet} numberOfLines={2}>
                “{snippet.replace(/==/g, '')}”
              </Text>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

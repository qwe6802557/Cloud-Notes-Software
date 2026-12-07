import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getNoteDictionary } from '../api/notesApi';
import { Daylight } from '../constants/theme';

interface GhostLinkSuggestStripProps {
  visible: boolean;
  /** 检测到命中词条时自动展示，无命中保持收起 */
  autoDisplay?: boolean;
  dismissed?: boolean;
  onClose: () => void;
  content: string;
  currentNoteId?: string;
  currentNoteTitle?: string;
  onConvertWord: (word: string) => void;
  onConvertAll: (words: string[]) => void;
}

interface DictItem {
  _id: string;
  title: string;
  notebookName?: string;
}

// 排除代码块、行内代码、已有双链与链接区间，避免重复包裹
const getProtectedRanges = (text: string) => {
  const ranges: { start: number; end: number }[] = [];
  if (!text) return ranges;

  const patterns = [
    /```[\s\S]*?```/g,
    /`[^`\n]+`/g,
    /\[\[[^\]\r\n]+\]\]/g,
    /!?\[[^\]\r\n]*\]\([^)\r\n]*\)/g,
    /<[^>\r\n]+>/g,
  ];

  patterns.forEach(regex => {
    let match;
    while ((match = regex.exec(text)) !== null) {
      ranges.push({
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  });

  return ranges;
};

const isRangeProtected = (
  start: number,
  end: number,
  protectedRanges: { start: number; end: number }[]
) => protectedRanges.some(r => Math.max(start, r.start) < Math.min(end, r.end));

/**
 * 编辑器第一层底栏：语义双链建议条（命中知识库词条时单行展示）
 */
export default function GhostLinkSuggestStrip({
  visible,
  autoDisplay = false,
  dismissed = false,
  onClose,
  content,
  currentNoteId,
  currentNoteTitle,
  onConvertWord,
  onConvertAll,
}: GhostLinkSuggestStripProps) {
  const [dictionary, setDictionary] = useState<DictItem[]>([]);
  const [loading, setLoading] = useState(false);

  const shouldFetchDict = visible || (autoDisplay && !dismissed && content.length >= 4);

  useEffect(() => {
    let isMounted = true;
    const fetchDict = async () => {
      try {
        setLoading(true);
        const res = await getNoteDictionary();
        if (isMounted && res?.data?.dictionary) {
          setDictionary(res.data.dictionary);
        }
      } catch {
        // 离线或词典暂不可用时保持收起
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    if (shouldFetchDict && dictionary.length === 0) {
      void fetchDict();
    }

    return () => {
      isMounted = false;
    };
  }, [shouldFetchDict, dictionary.length]);

  const matchedWords = useMemo(() => {
    if (!content || dictionary.length === 0) return [];
    if (!visible && (!autoDisplay || dismissed)) return [];

    const protectedRanges = getProtectedRanges(content);
    const wordsFound: string[] = [];
    const normalizedCurrentTitle = (currentNoteTitle || '').trim().toLowerCase();

    const sortedDict = [...dictionary]
      .filter(item => {
        const t = (item.title || '').trim();
        return (
          t.length >= 2 &&
          (!currentNoteId || item._id !== currentNoteId) &&
          t.toLowerCase() !== normalizedCurrentTitle
        );
      })
      .sort((a, b) => b.title.length - a.title.length);

    sortedDict.forEach(item => {
      const term = item.title.trim();
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'gi');
      let match;

      while ((match = regex.exec(content)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (!isRangeProtected(start, end, protectedRanges)) {
          if (!wordsFound.includes(term)) {
            wordsFound.push(term);
          }
          break;
        }
      }
    });

    return wordsFound;
  }, [visible, autoDisplay, dismissed, content, dictionary, currentNoteId, currentNoteTitle]);

  const shouldRender = visible || (autoDisplay && !dismissed && matchedWords.length > 0);
  if (!shouldRender) return null;

  return (
    <View style={styles.container}>
      <View style={styles.labelWrap}>
        <Ionicons name="link-outline" size={13} color={Daylight.brandCta} />
        <Text style={styles.labelText}>语义双链建议</Text>
      </View>

      {loading ? (
        <View style={styles.inlineStatus}>
          <ActivityIndicator size="small" color={Daylight.brandCta} />
          <Text style={styles.statusText}>扫描词条...</Text>
        </View>
      ) : matchedWords.length === 0 ? (
        <Text style={styles.emptyText} numberOfLines={1}>
          正文暂无未织入的知识库词条
        </Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsScroll}
          contentContainerStyle={styles.scrollList}
          keyboardShouldPersistTaps="handled"
        >
          {matchedWords.length > 1 ? (
            <TouchableOpacity
              style={styles.convertAllBtn}
              onPress={() => onConvertAll(matchedWords)}
              activeOpacity={0.75}
            >
              <Text style={styles.convertAllText}>全转 ({matchedWords.length})</Text>
            </TouchableOpacity>
          ) : null}

          {matchedWords.map(word => (
            <TouchableOpacity
              key={word}
              style={styles.wordPill}
              onPress={() => onConvertWord(word)}
              activeOpacity={0.75}
            >
              <Text style={styles.wordText} numberOfLines={1}>
                + [[{word}]]
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <TouchableOpacity
        style={styles.closeBtn}
        onPress={onClose}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityLabel="收起语义双链建议"
      >
        <Ionicons name="close" size={14} color={Daylight.inkSecondary} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    borderTopWidth: 1,
    borderTopColor: Daylight.brandSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 8,
    minHeight: 40,
  },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  labelText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Daylight.brandCta,
  },
  inlineStatus: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusText: {
    fontSize: 11.5,
    color: Daylight.brandCta,
  },
  emptyText: {
    flex: 1,
    fontSize: 11.5,
    color: Daylight.inkSecondary,
  },
  chipsScroll: {
    flex: 1,
  },
  scrollList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 4,
  },
  convertAllBtn: {
    backgroundColor: Daylight.brandCta,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  convertAllText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.surface,
  },
  wordPill: {
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 999,
    maxWidth: 170,
  },
  wordText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  closeBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});

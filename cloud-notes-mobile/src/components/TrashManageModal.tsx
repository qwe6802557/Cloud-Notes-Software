import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as notesApi from '../api/notesApi';
import { Note } from '../api/types';
import { Daylight, MonoFont } from '../constants/theme';
import { getErrorMessage, showNotice } from '../utils/uiFeedback';

export interface TrashManageModalProps {
  visible: boolean;
  onClose: () => void;
}

/**
 * 移动端回收站管理弹窗：支持浏览已删笔记/目录、一键还原、单篇彻底删除与清空回收站
 */
export default function TrashManageModal({ visible, onClose }: TrashManageModalProps) {
  if (!visible) return null;
  return <TrashManageModalContent onClose={onClose} />;
}

function TrashManageModalContent({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emptying, setEmptying] = useState(false);

  const loadTrash = async () => {
    try {
      setLoading(true);
      const res = await notesApi.getDeletedNotes({ limit: 100 });
      setNotes(res.data?.notes || []);
    } catch (err: unknown) {
      showNotice('加载失败', getErrorMessage(err, '获取回收站列表失败'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void notesApi
      .getDeletedNotes({ limit: 100 })
      .then(res => {
        if (active) setNotes(res.data?.notes || []);
      })
      .catch((err: unknown) => {
        if (active) showNotice('加载失败', getErrorMessage(err, '获取回收站列表失败'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRestore = async (noteId: string) => {
    try {
      setBusyId(noteId);
      await notesApi.restoreNote(noteId);
      setNotes(prev => prev.filter(n => n._id !== noteId));
      showNotice('已还原', '笔记已恢复到原位置并重新同步索引');
    } catch (err: unknown) {
      showNotice('还原失败', getErrorMessage(err, '请稍后重试'));
    } finally {
      setBusyId(null);
    }
  };

  const handlePermanentDelete = (note: Note) => {
    const noteId = note._id;
    Alert.alert('彻底删除', `确定永久删除「${note.title}」吗？此操作无法撤销。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '彻底删除',
        style: 'destructive',
        onPress: async () => {
          try {
            setBusyId(noteId);
            await notesApi.permanentlyDeleteNote(noteId);
            setNotes(prev => prev.filter(n => n._id !== noteId));
          } catch (err: unknown) {
            showNotice('删除失败', getErrorMessage(err, '请稍后重试'));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const handleEmptyTrash = () => {
    if (notes.length === 0) return;
    Alert.alert('清空回收站', `确定永久清空全部 ${notes.length} 项记录吗？此操作不可恢复。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: async () => {
          try {
            setEmptying(true);
            await notesApi.emptyTrash();
            setNotes([]);
            showNotice('已清空', '回收站记录及历史快照已彻底清理');
          } catch (err: unknown) {
            showNotice('清空失败', getErrorMessage(err, '请稍后重试'));
          } finally {
            setEmptying(false);
          }
        },
      },
    ]);
  };

  return (
    <Modal visible transparent={false} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 12) }]}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={20} color={Daylight.inkPrimary} />
            <Text style={styles.backText}>返回</Text>
          </TouchableOpacity>
          <Text style={styles.title}>
            回收站 <Text style={styles.count}>({notes.length})</Text>
          </Text>
          <TouchableOpacity
            style={styles.emptyBtn}
            onPress={handleEmptyTrash}
            disabled={notes.length === 0 || emptying}
          >
            <Text
              style={[
                styles.emptyBtnText,
                (notes.length === 0 || emptying) && styles.emptyBtnTextDisabled,
              ]}
            >
              {emptying ? '清空中' : '清空'}
            </Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="small" color={Daylight.brandCta} />
          </View>
        ) : notes.length === 0 ? (
          <View style={styles.center}>
            <Ionicons name="trash-outline" size={36} color={Daylight.inkMuted} />
            <Text style={styles.emptyHint}>回收站为空</Text>
            <Text style={styles.emptySubHint}>删除的笔记将在此保留 30 天</Text>
          </View>
        ) : (
          <FlatList
            data={notes}
            keyExtractor={item => item._id}
            refreshing={loading}
            onRefresh={() => void loadTrash()}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const noteId = item._id;
              const isBusy = busyId === noteId;
              return (
                <View style={styles.row}>
                  <View style={styles.rowMain}>
                    <Ionicons
                      name={item.type === 'folder' ? 'folder-outline' : 'document-text-outline'}
                      size={18}
                      color={Daylight.inkSecondary}
                    />
                    <View style={styles.rowTextWrap}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.title || '无标题笔记'}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {item.isEncrypted ? '私密加密笔记' : item.excerpt || '暂无摘要'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.rowActions}>
                    {isBusy ? (
                      <ActivityIndicator size="small" color={Daylight.brandCta} />
                    ) : (
                      <>
                        <TouchableOpacity
                          style={styles.actionPill}
                          onPress={() => void handleRestore(noteId)}
                        >
                          <Text style={styles.restoreText}>还原</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.actionPill, styles.dangerPill]}
                          onPress={() => handlePermanentDelete(item)}
                        >
                          <Ionicons name="trash-outline" size={14} color={Daylight.crimson} />
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              );
            }}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Daylight.canvas,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    backgroundColor: Daylight.surface,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.border,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 64,
  },
  backText: {
    fontSize: 15,
    color: Daylight.inkPrimary,
    marginLeft: 2,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: Daylight.inkPrimary,
  },
  count: {
    fontFamily: MonoFont,
    fontSize: 13,
    color: Daylight.inkSecondary,
  },
  emptyBtn: {
    minWidth: 64,
    alignItems: 'flex-end',
  },
  emptyBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.crimson,
  },
  emptyBtnTextDisabled: {
    color: Daylight.inkMuted,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyHint: {
    fontSize: 15,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  emptySubHint: {
    fontSize: 12,
    color: Daylight.inkMuted,
  },
  listContent: {
    padding: 14,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Daylight.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowTextWrap: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.inkPrimary,
  },
  rowMeta: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    marginTop: 2,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: Daylight.brandTint,
  },
  dangerPill: {
    paddingHorizontal: 8,
    backgroundColor: Daylight.crimsonTint,
  },
  restoreText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
});

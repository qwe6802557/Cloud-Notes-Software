import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as notesApi from '../api/notesApi';
import { Note, NoteHistoryItem } from '../api/types';
import { confirmAction, getErrorMessage } from '../utils/uiFeedback';
import { versionHistoryStyles as styles } from './versionHistory/versionHistory.styles';
import HistoryTimelineList, { formatHistoryTime } from './versionHistory/HistoryTimelineList';
import HistoryDetailView, {
  HistoryBaselineMode,
  HistoryDiffLayout,
  HistoryViewMode,
} from './versionHistory/HistoryDetailView';

export interface VersionHistoryModalProps {
  visible: boolean;
  onClose: () => void;
  noteId: string;
  currentContent?: string;
  onRollbackSuccess?: (updatedNote: Note) => void;
}

/**
 * 历史版本快照管理与 Diff 差异对比弹窗
 */
export default function VersionHistoryModal(props: VersionHistoryModalProps) {
  if (!props.visible) return null;
  return <VersionHistoryModalContent key={props.noteId} {...props} />;
}

function VersionHistoryModalContent({
  visible,
  onClose,
  noteId,
  currentContent = '',
  onRollbackSuccess,
}: VersionHistoryModalProps) {
  const insets = useSafeAreaInsets();
  const topPadding = Math.max(
    insets.top,
    Platform.OS === 'android' ? StatusBar.currentHeight || 0 : 0
  );

  const [viewStage, setViewStage] = useState<'list' | 'detail'>('list');
  const [histories, setHistories] = useState<NoteHistoryItem[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(Boolean(noteId));
  const [selectedHistory, setSelectedHistory] = useState<NoteHistoryItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);

  const [viewMode, setViewMode] = useState<HistoryViewMode>('diff');
  const [baselineMode, setBaselineMode] = useState<HistoryBaselineMode>('current');
  const [diffLayout, setDiffLayout] = useState<HistoryDiffLayout>('unified');

  const detailSeqRef = useRef(0);

  useEffect(() => {
    if (!noteId) return;
    let active = true;
    void notesApi
      .getNoteHistories(noteId)
      .then(res => {
        if (active) setHistories(res?.data?.histories || []);
      })
      .catch((err: unknown) => {
        if (active) Alert.alert('加载失败', getErrorMessage(err, '获取历史版本列表失败'));
      })
      .finally(() => {
        if (active) setIsLoadingList(false);
      });
    return () => {
      active = false;
    };
  }, [noteId]);

  const handleSelectHistory = async (item: NoteHistoryItem) => {
    const seq = ++detailSeqRef.current;
    setSelectedHistory(item);
    setViewStage('detail');

    if (item.content !== undefined) {
      setIsLoadingDetail(false);
      return;
    }

    try {
      setIsLoadingDetail(true);
      const res = await notesApi.getNoteHistoryDetail(noteId, item._id);
      if (seq !== detailSeqRef.current) return;
      if (res?.data?.history) {
        setSelectedHistory(res.data.history);
        setHistories(prev =>
          prev.map(h =>
            h._id === item._id ? { ...h, content: res.data.history.content } : h
          )
        );
      }
    } catch (err: unknown) {
      if (seq === detailSeqRef.current) {
        Alert.alert('获取详情失败', getErrorMessage(err, '无法获取快照完整内容'));
      }
    } finally {
      if (seq === detailSeqRef.current) {
        setIsLoadingDetail(false);
      }
    }
  };

  // 切换至「上一快照」基准时按需懒加载上一版本正文，防止与空串对比产生全绿误报
  useEffect(() => {
    if (baselineMode !== 'previous' || !selectedHistory) return;
    const currentIndex = histories.findIndex(h => h._id === selectedHistory._id);
    if (currentIndex < 0 || currentIndex >= histories.length - 1) return;
    const prevItem = histories[currentIndex + 1];
    if (!prevItem || prevItem.content !== undefined) return;

    let active = true;
    void notesApi
      .getNoteHistoryDetail(noteId, prevItem._id)
      .then(res => {
        if (!active || !res?.data?.history) return;
        const loadedContent = res.data.history.content ?? '';
        setHistories(prev =>
          prev.map(h => (h._id === prevItem._id ? { ...h, content: loadedContent } : h))
        );
      })
      .catch((err: unknown) => {
        if (active) {
          Alert.alert('加载失败', getErrorMessage(err, '无法加载上一版本正文'));
        }
      });

    return () => {
      active = false;
    };
  }, [baselineMode, selectedHistory, histories, noteId]);

  const previousHistoryContent = useMemo(() => {
    if (!selectedHistory) return '';
    const currentIndex = histories.findIndex(h => h._id === selectedHistory._id);
    if (currentIndex >= 0 && currentIndex < histories.length - 1) {
      return histories[currentIndex + 1].content || '';
    }
    return '';
  }, [selectedHistory, histories]);

  const baselineText = baselineMode === 'previous' ? previousHistoryContent : currentContent;
  const baselineTitle = baselineMode === 'previous' ? '上一快照' : '当前工作区';

  const handleCopyContent = async () => {
    if (!selectedHistory?.content) return;
    await Clipboard.setStringAsync(selectedHistory.content);
    if (Platform.OS === 'web') {
      window.alert('快照内容已成功复制至剪贴板');
    } else {
      Alert.alert('复制成功', '快照内容已复制至系统剪贴板');
    }
  };

  const handleRollback = () => {
    if (!selectedHistory) return;

    const executeRollback = async () => {
      try {
        setIsRollingBack(true);
        const res = await notesApi.rollbackNoteHistory(noteId, selectedHistory._id);
        if (res.code === 200) {
          Alert.alert('恢复成功', '笔记已成功回滚至该历史版本');
          onRollbackSuccess?.(res.data.note);
          onClose();
        } else {
          throw new Error(res.message);
        }
      } catch (err: unknown) {
        Alert.alert('回滚失败', getErrorMessage(err, '网络连接异常'));
      } finally {
        setIsRollingBack(false);
      }
    };

    confirmAction(
      '恢复历史版本',
      '确定要恢复至此快照版本吗？若当前工作区有未保存的最新变动，服务端将自动为您生成安全备份快照。',
      executeRollback,
      '确定恢复'
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
      <View style={[styles.modalRoot, { paddingTop: topPadding, paddingBottom: insets.bottom }]}>
        <View style={styles.navBar}>
          <View style={styles.navLeft}>
            {viewStage === 'detail' ? (
              <TouchableOpacity
                style={styles.navIconBtn}
                onPress={() => setViewStage('list')}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-back" size={22} color="#0f172a" />
              </TouchableOpacity>
            ) : (
              <View style={styles.navBrandCluster}>
                <Ionicons name="time-outline" size={20} color="#1890ff" />
                <Text style={styles.navTitle}>版本快照历史</Text>
              </View>
            )}

            {viewStage === 'detail' ? (
              <View style={styles.navDetailTitleCluster}>
                <Text style={styles.navTitle} numberOfLines={1}>
                  快照详情
                </Text>
                {selectedHistory?.createdAt ? (
                  <Text style={styles.navSubtitle}>
                    {formatHistoryTime(selectedHistory.createdAt)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <TouchableOpacity style={styles.navIconBtn} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="close" size={22} color="#64748b" />
          </TouchableOpacity>
        </View>

        {viewStage === 'list' ? (
          <HistoryTimelineList
            histories={histories}
            isLoading={isLoadingList}
            onSelectHistory={item => void handleSelectHistory(item)}
          />
        ) : (
          <HistoryDetailView
            selectedHistory={selectedHistory}
            viewMode={viewMode}
            baselineMode={baselineMode}
            diffLayout={diffLayout}
            baselineText={baselineText}
            baselineTitle={baselineTitle}
            isLoadingDetail={isLoadingDetail}
            isRollingBack={isRollingBack}
            onChangeViewMode={setViewMode}
            onChangeBaselineMode={setBaselineMode}
            onToggleDiffLayout={() =>
              setDiffLayout(prev => (prev === 'unified' ? 'split' : 'unified'))
            }
            onCopyContent={() => void handleCopyContent()}
            onRollback={handleRollback}
          />
        )}
      </View>
    </Modal>
  );
}
